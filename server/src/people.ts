import type { User } from './auth.js'
import type { Ctx } from './ctx.js'
import { tx, type Tx } from './db.js'
import { releaseDecisions, type Actor } from './decisions.js'
import { AppError } from './errors.js'
import { after, DAY, newToken, sha256, UUID } from './util.js'

const INVITE_TTL = 7 * DAY

export type Person = { id: string; name: string; bio: string; email: string; is_me: boolean }

export async function me(ctx: Ctx, user: User) {
  const { rows } = await ctx.db.query<{ id: string; name: string; owner_id: string }>(
    'select o.id, o.name, o.owner_id from organizations o join users u on u.org_id = o.id where u.id = $1', [user.id])
  const o = rows[0]
  const { org_id: _, ...rest } = user
  return { ...rest, organization: o ? { id: o.id, name: o.name, is_owner: o.owner_id === user.id } : null }
}

export function requireActor(user: User): Actor {
  if (!user.org_id) throw new AppError('no_organization')
  return { id: user.id, org_id: user.org_id }
}

export async function listPeople(ctx: Ctx, actor: Actor): Promise<Person[]> {
  const { rows } = await ctx.db.query<Person>(
    'select id, name, bio, email, id = $2 as is_me from users where org_id = $1', [actor.org_id, actor.id])
  return rows.sort((a, b) => a.name.localeCompare(b.name, 'it'))
}

export type ProfilePatch = Partial<Pick<User, 'name' | 'bio' | 'timezone' | 'reminders' | 'reminder_hour'>>

export async function updateMe(ctx: Ctx, userId: string, p: ProfilePatch) {
  if (p.timezone !== undefined) {
    const ok = await ctx.db.query('select 1 from pg_timezone_names where name = $1', [p.timezone])
    if (!ok.rowCount) throw new AppError('invalid', 'Fuso orario sconosciuto.')
  }
  await ctx.db.query(
    `update users set name = coalesce($2, name), bio = coalesce($3, bio), timezone = coalesce($4, timezone),
       reminders = coalesce($5, reminders), reminder_hour = coalesce($6, reminder_hour) where id = $1`,
    [userId, p.name ?? null, p.bio ?? null, p.timezone ?? null, p.reminders ?? null, p.reminder_hour ?? null])
}

/** Entra in un'organizzazione. La condizione su org_id copre due richieste arrivate insieme. */
async function join(t: Tx, userId: string, orgId: string, now: Date) {
  const { rows } = await t.query<{ name: string | null; org_id: string | null }>(
    'select name, org_id from users where id = $1 for update', [userId])
  if (rows[0]?.org_id) throw new AppError('already_in_organization')
  if (!rows[0]?.name) throw new AppError('invalid', 'Prima scrivi il tuo nome.')
  await t.query('update users set org_id = $2, joined_at = $3 where id = $1', [userId, orgId, now])
}

export const createOrganization = (ctx: Ctx, userId: string, name: string) =>
  tx(ctx.db, async t => {
    const now = ctx.now()
    const { rows } = await t.query<{ id: string }>(
      'insert into organizations (name, owner_id, created_at) values ($1, $2, $3) returning id', [name, userId, now])
    await join(t, userId, rows[0]!.id, now)
  })

export async function createInvite(ctx: Ctx, actor: Actor) {
  const token = newToken('dli')
  const expires = after(ctx.now(), INVITE_TTL)
  const { rows } = await ctx.db.query<{ id: string }>(
    'insert into invites (org_id, created_by, token_hash, created_at, expires_at) values ($1, $2, $3, $4, $5) returning id',
    [actor.org_id, actor.id, sha256(token), ctx.now(), expires])
  return { id: rows[0]!.id, url: `${ctx.config.PUBLIC_URL}/i/${token}`, expires_at: expires.toISOString() }
}

export async function revokeInvite(ctx: Ctx, actor: Actor, id: string) {
  const r = UUID.test(id) && await ctx.db.query('delete from invites where id = $1 and org_id = $2', [id, actor.org_id])
  if (!r || !r.rowCount) throw new AppError('not_found')
}

export async function readInvite(ctx: Ctx, token: string) {
  const { rows } = await ctx.db.query<{ organization: string; invited_by: string }>(
    `select o.name organization, coalesce(u.name, 'Un collega') invited_by from invites i
       join organizations o on o.id = i.org_id join users u on u.id = i.created_by
     where i.token_hash = $1 and i.expires_at > $2`, [sha256(token), ctx.now()])
  if (!rows[0]) throw new AppError('invite_expired')
  return rows[0]
}

export const acceptInvite = (ctx: Ctx, userId: string, token: string) =>
  tx(ctx.db, async t => {
    const { rows } = await t.query<{ org_id: string }>(
      `select o.id org_id from invites i join organizations o on o.id = i.org_id
       where i.token_hash = $1 and i.expires_at > $2 for share of o`, [sha256(token), ctx.now()])
    if (!rows[0]) throw new AppError('invite_expired')
    await join(t, userId, rows[0].org_id, ctx.now())
  })

async function leave(t: Tx, userId: string, orgId: string, now: Date) {
  const org = await t.query<{ owner_id: string }>('select owner_id from organizations where id = $1 for update', [orgId])
  const left = await t.query('update users set org_id = null, joined_at = null where id = $1 and org_id = $2', [userId, orgId])
  if (!org.rows[0] || !left.rowCount) throw new AppError('not_found')
  // Gli inviti creati da chi esce smettono di valere, così non può rientrare con il suo link
  await t.query('delete from invites where org_id = $1 and created_by = $2', [orgId, userId])
  const next = await t.query<{ id: string }>('select id from users where org_id = $1 order by joined_at, id limit 1', [orgId])
  if (!next.rows[0]) return void (await t.query('delete from organizations where id = $1', [orgId]))
  if (org.rows[0].owner_id === userId) {
    await t.query('update organizations set owner_id = $2 where id = $1', [orgId, next.rows[0].id])
  }
  await releaseDecisions(t, userId, orgId, now)
}

export async function leaveOrganization(ctx: Ctx, actor: Actor) {
  await tx(ctx.db, t => leave(t, actor.id, actor.org_id, ctx.now()))
  ctx.wake()
}

export async function removeMember(ctx: Ctx, actor: Actor, id: string) {
  if (!UUID.test(id)) throw new AppError('not_found')
  if (id === actor.id) throw new AppError('invalid', 'Per uscire usa “Esci dall’organizzazione”.')
  await tx(ctx.db, async t => {
    const { rows } = await t.query<{ owner_id: string }>('select owner_id from organizations where id = $1 for update', [actor.org_id])
    if (rows[0]?.owner_id !== actor.id) throw new AppError('not_allowed', 'Può farlo solo chi ha creato l’organizzazione.')
    await leave(t, id, actor.org_id, ctx.now())
    // Chi è stato tolto potrebbe avere ancora un link mandato da altri
    await t.query('delete from invites where org_id = $1', [actor.org_id])
  })
  ctx.wake()
}

/** Cancella i dati personali. La riga resta senza nome né email, perché lo storico degli altri la cita. */
export async function deleteAccount(ctx: Ctx, user: User) {
  await tx(ctx.db, async t => {
    if (user.org_id) await leave(t, user.id, user.org_id, ctx.now())
    await t.query('delete from sessions where user_id = $1', [user.id])
    await t.query('delete from oauth_tokens where user_id = $1', [user.id])
    await t.query('delete from oauth_codes where user_id = $1', [user.id])
    await t.query('delete from login_codes where email = $1', [user.email])
    await t.query('delete from notifications where user_id = $1', [user.id])
    await t.query(`update users set email = null, name = null, bio = '', deleted_at = $2 where id = $1`, [user.id, ctx.now()])
  })
  ctx.wake()
}

const words = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)

/**
 * Trova la persona nominata nella chat. Con un solo nome ("Fausto") basta che sia unico;
 * nel dubbio restituisce tutti i candidati e non sceglie.
 */
export function matchPeople(people: Person[], query: string): Person[] {
  const q = query.trim()
  const exact = people.filter(p => p.id === q || p.email === q.toLowerCase())
  if (exact.length) return exact
  const wanted = words(q)
  if (!wanted.length) return []
  const found = people.filter(p => { const w = words(p.name); return wanted.every(x => w.includes(x)) })
  const full = wanted.length > 1 ? found.filter(p => words(p.name).length === wanted.length) : []
  return full.length === 1 ? full : found
}
