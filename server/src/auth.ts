import { APP_NAME } from './brand.js'
import { randomInt, timingSafeEqual } from 'node:crypto'
import type { Ctx } from './ctx.js'
import { AppError } from './errors.js'
import { after, DAY, HOUR, MINUTE, newToken, sha256, UUID } from './util.js'

const CODE_TTL = 10 * MINUTE
const SESSION_TTL = 180 * DAY
const MAX_ATTEMPTS = 5
const MAX_CODES_PER_HOUR = 5

export type User = {
  id: string
  email: string
  name: string | null
  bio: string
  timezone: string
  reminders: boolean
  reminder_hour: number
  org_id: string | null
}
export const USER_COLUMNS = 'u.id, u.email, u.name, u.bio, u.timezone, u.reminders, u.reminder_hour, u.org_id'

export const normalizeEmail = (e: string) => e.trim().toLowerCase()

/** Manda un codice via email. `why` spiega a chi lo riceve a cosa serve. */
export async function sendCode(ctx: Ctx, rawEmail: string, why: string) {
  const email = normalizeEmail(rawEmail)
  const now = ctx.now()
  const { rows } = await ctx.db.query<{ n: number; first: Date }>(
    'select count(*)::int n, min(created_at) as first from login_codes where email = $1 and created_at > $2',
    [email, after(now, -HOUR)],
  )
  if (rows[0]!.n >= MAX_CODES_PER_HOUR) {
    throw new AppError('too_many_requests', 'Hai chiesto troppi codici. Riprova tra un’ora.',
      Math.ceil((rows[0]!.first.getTime() + HOUR - now.getTime()) / 1000))
  }
  const code = String(randomInt(1_000_000)).padStart(6, '0')
  const r = await ctx.db.query<{ id: string }>(
    'insert into login_codes (email, code_hash, created_at, expires_at) values ($1, $2, $3, $4) returning id',
    [email, sha256(`${email}:${code}`), now, after(now, CODE_TTL)],
  )
  await ctx.mail({
    to: email,
    subject: `${code} è il tuo codice ${APP_NAME}`,
    text: `Il tuo codice è ${code}\n\n${why}\nVale 10 minuti. Non darlo a nessuno: ${APP_NAME} non te lo chiederà mai.\n\nSe non l’hai chiesto tu, ignora questa email.`,
  })
  return { login_id: r.rows[0]!.id, expires_in: CODE_TTL / 1000 }
}

/** Controlla il codice e restituisce l'email confermata. Ogni codice si usa una volta sola. */
export async function checkCode(ctx: Ctx, loginId: string, code: string): Promise<string> {
  if (!UUID.test(loginId)) throw new AppError('wrong_code')
  // Il tentativo si conta prima del confronto, così richieste in parallelo non aggirano il limite
  const { rows } = await ctx.db.query<{ email: string; code_hash: string }>(
    'update login_codes set attempts = attempts + 1 where id = $1 and attempts < $2 and expires_at > $3 returning email, code_hash',
    [loginId, MAX_ATTEMPTS, ctx.now()],
  )
  const row = rows[0]
  if (!row || !timingSafeEqual(Buffer.from(row.code_hash), Buffer.from(sha256(`${row.email}:${code.trim()}`)))) {
    throw new AppError('wrong_code')
  }
  const used = await ctx.db.query(
    'update login_codes set attempts = $2, expires_at = $3 where id = $1 and expires_at > $3',
    [loginId, MAX_ATTEMPTS, ctx.now()],
  )
  if (!used.rowCount) throw new AppError('wrong_code')
  return row.email
}

export async function signIn(ctx: Ctx, loginId: string, code: string) {
  const email = await checkCode(ctx, loginId, code)
  const now = ctx.now()
  const { rows } = await ctx.db.query<User>(
    `insert into users as u (email, created_at) values ($1, $2)
     on conflict (email) do update set email = excluded.email returning ${USER_COLUMNS}`,
    [email, now],
  )
  const token = newToken('dls')
  await ctx.db.query('insert into sessions (user_id, token_hash, created_at, expires_at) values ($1, $2, $3, $4)',
    [rows[0]!.id, sha256(token), now, after(now, SESSION_TTL)])
  return { token, user: rows[0]! }
}

export async function authenticate(ctx: Ctx, header: string | undefined): Promise<{ user: User; sessionId: string }> {
  const token = /^Bearer (.+)$/i.exec(header ?? '')?.[1]
  if (!token) throw new AppError('unauthorized')
  const now = ctx.now()
  const { rows } = await ctx.db.query<User & { session_id: string; expires_at: Date }>(
    `select ${USER_COLUMNS}, s.id session_id, s.expires_at from sessions s join users u on u.id = s.user_id
     where s.token_hash = $1 and s.expires_at > $2`,
    [sha256(token), now],
  )
  const row = rows[0]
  if (!row) throw new AppError('unauthorized')
  // Chi usa l'app non esce mai: la scadenza si sposta in avanti, al massimo una volta al giorno
  if (row.expires_at < after(now, SESSION_TTL - DAY)) {
    await ctx.db.query('update sessions set expires_at = $2 where id = $1', [row.session_id, after(now, SESSION_TTL)])
  }
  const { session_id, expires_at: _, ...user } = row
  return { user, sessionId: session_id }
}

export const signOut = (ctx: Ctx, sessionId: string) => ctx.db.query('delete from sessions where id = $1', [sessionId])
