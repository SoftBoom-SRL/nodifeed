import { randomInt } from 'node:crypto'
import type { Ctx } from './ctx.js'
import { tx, type Queryable } from './db.js'
import { AppError } from './errors.js'
import { after, DAY, HOUR, MINUTE, newToken, sha256, UUID } from './util.js'

const SESSION_TTL = 180 * DAY
const CONNECT_TTL = 5 * MINUTE

export type User = {
  id: string
  name: string
  bio: string
  timezone: string
  reminders: boolean
  reminder_hour: number
  /** Le organizzazioni in cui si trova, dalla prima in cui è entrata. */
  org_ids: string[]
}
export const USER_COLUMNS = `u.id, u.name, u.bio, u.timezone, u.reminders, u.reminder_hour,
  array(select m.org_id::text from memberships m where m.user_id = u.id order by m.joined_at, m.org_id) org_ids`

export async function openSession(ctx: Ctx, q: Queryable, userId: string) {
  const token = newToken('dls')
  const now = ctx.now()
  await q.query('insert into sessions (user_id, token_hash, created_at, expires_at) values ($1, $2, $3, $4)',
    [userId, sha256(token), now, after(now, SESSION_TTL)])
  return token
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

/**
 * Link per rientrare da un altro telefono. `self` lo crea la persona dal vecchio telefono, `permanent` lo
 * conserva da parte, `owner` lo crea per lei chi ha creato l'organizzazione.
 */
export async function createAccessLink(ctx: Ctx, q: Queryable, userId: string, createdBy: string, kind: 'self' | 'owner' | 'permanent') {
  const token = newToken('dle')
  const expires = kind === 'permanent' ? null : after(ctx.now(), kind === 'self' ? 10 * MINUTE : DAY)
  await q.query(
    `insert into access_links (user_id, created_by, kind, token_hash, expires_at) values ($1, $2, $3, $4, $5)
     on conflict (user_id, kind) do update set created_by = excluded.created_by, token_hash = excluded.token_hash,
       expires_at = excluded.expires_at`,
    [userId, createdBy, kind, sha256(token), expires])
  return { url: `${ctx.config.PUBLIC_URL}/a/${token}`, expires_at: expires?.toISOString() ?? null }
}

/** Si può leggere senza consumarlo: le anteprime dei messaggi aprono i link da sole. */
export async function readAccessLink(ctx: Ctx, token: string) {
  const { rows } = await ctx.db.query<{ name: string }>(
    `select u.name from access_links a join users u on u.id = a.user_id
     where a.token_hash = $1 and (a.expires_at is null or a.expires_at > $2)`, [sha256(token), ctx.now()])
  if (!rows[0]) throw new AppError('wrong_code')
  return rows[0]
}

export const useAccessLink = (ctx: Ctx, token: string) =>
  tx(ctx.db, async t => {
    const { rows } = await t.query<{ user_id: string; kind: string }>(
      'delete from access_links where token_hash = $1 and (expires_at is null or expires_at > $2) returning user_id, kind',
      [sha256(token), ctx.now()])
    const link = rows[0]
    if (!link) throw new AppError('wrong_code')
    // Il vecchio telefono è perso: non deve poter decidere. Così la persona si accorge anche di un link creato a sua insaputa
    if (link.kind !== 'self') await t.query('delete from sessions where user_id = $1', [link.user_id])
    if (link.kind === 'owner') await t.query('update users set let_in = true where id = $1', [link.user_id])
    const session = await openSession(ctx, t, link.user_id)
    const user = await t.query<User>(`select ${USER_COLUMNS} from users u where u.id = $1`, [link.user_id])
    return { token: session, user: user.rows[0]! }
  })

// Senza lettere e cifre che si confondono: 31 simboli, 8 posizioni, circa 40 bit
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ2345678'
const normalizeCode = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, '')

/** Codice da scrivere nella pagina che collega Claude o ChatGPT. */
export async function createConnectCode(ctx: Ctx, userId: string) {
  const code = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')
  await ctx.db.query(
    `insert into connect_codes (user_id, code_hash, expires_at) values ($1, $2, $3)
     on conflict (user_id) do update set code_hash = excluded.code_hash, expires_at = excluded.expires_at`,
    [userId, sha256(code), after(ctx.now(), CONNECT_TTL)])
  return { code: `${code.slice(0, 4)}-${code.slice(4)}`, expires_in: CONNECT_TTL / 1000 }
}

export async function useConnectCode(ctx: Ctx, code: string) {
  const { rows } = await ctx.db.query<{ user_id: string }>(
    'delete from connect_codes where code_hash = $1 and expires_at > $2 returning user_id', [sha256(normalizeCode(code)), ctx.now()])
  if (!rows[0]) throw new AppError('wrong_code', 'Codice sbagliato o scaduto. Creane uno nuovo nell’app.')
  return rows[0].user_id
}

export async function listConnections(ctx: Ctx, userId: string) {
  const { rows } = await ctx.db.query<{ id: string; name: string; connected_at: Date }>(
    `select t.family id, c.name, min(t.connected_at) connected_at from oauth_tokens t join oauth_clients c on c.id = t.client_id
     where t.user_id = $1 and t.kind = 'refresh' and t.expires_at > $2 group by t.family, c.name order by 3 desc`,
    [userId, ctx.now()])
  return rows
}

export async function removeConnection(ctx: Ctx, userId: string, id: string) {
  const r = UUID.test(id) && await ctx.db.query('delete from oauth_tokens where user_id = $1 and family = $2', [userId, id])
  if (!r || !r.rowCount) throw new AppError('not_found')
}

/** Per quanto tempo l'app può ripetere la registrazione se la prima risposta si è persa. */
export const SIGNUP_RETRY = HOUR
