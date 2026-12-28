import { createAccessLink, openSession, SIGNUP_RETRY, USER_COLUMNS, type User } from './auth.js'
import type { Ctx } from './ctx.js'
import { tx, type Tx } from './db.js'
import { releaseDecisions, type Actor, type Member } from './decisions.js'
import { AppError } from './errors.js'
import { after, DAY, newToken, sha256, UUID } from './util.js'

const INVITE_TTL = 7 * DAY

/** `organizations`: gli id delle organizzazioni che questa persona ha in comune con chi chiama. */
export type Person = { id: string; name: string; bio: string; is_me: boolean; blocked: boolean; organizations: string[] }
export type Organization = { id: string; name: string; is_owner: boolean }

export async function listOrganizations(ctx: Ctx, user: Pick<User, 'id' | 'org_ids'>): Promise<Organization[]> {
  const { rows } = await ctx.db.query<Organization>(
    'select id, name, owner_id = $2 as is_owner from organizations where id = any($1::uuid[]) order by array_position($1::uuid[], id)',
    [user.org_ids, user.id])
  return rows
}

export async function me(ctx: Ctx, user: User) {
  const organizations = await listOrganizations(ctx, user)
  const link = await ctx.db.query(`select 1 from access_links where user_id = $1 and kind = 'permanent'`, [user.id])
  const { org_ids: _, ...rest } = user
  // `organization` è la prima: la leggono le versioni dell'app che ne conoscono una sola
  return { ...rest, has_permanent_link: link.rowCount === 1, organizations, organization: organizations[0] ?? null }
}

export function requireActor(user: User): Actor {
  if (!user.org_ids.length) throw new AppError('no_organization')
  return { id: user.id, org_ids: user.org_ids }
}

/** L'organizzazione indicata, oppure la prima per le versioni dell'app che non la indicano. */
export function requireMember(user: User, orgId?: string): Member {
  const { id, org_ids } = requireActor(user)
  if (orgId !== undefined && !org_ids.includes(orgId)) throw new AppError('not_found')
  return { id, org_id: orgId ?? org_ids[0]! }
}

/** I colleghi di tutte le organizzazioni di chi chiama, ognuno una volta sola. */
export async function listPeople(ctx: Ctx, actor: Actor): Promise<Person[]> {
  const { rows } = await ctx.db.query<Person>(
    `select u.id, u.name, u.bio, u.id = $2 as is_me,
       exists (select 1 from blocks b where b.user_id = $2 and b.blocked_id = u.id) as blocked,
       array_agg(m.org_id::text order by m.org_id) as organizations
     from memberships m join users u on u.id = m.user_id where m.org_id = any($1) group by u.id`, [actor.org_ids, actor.id])
  return rows.sort((a, b) => a.name.localeCompare(b.name, 'it'))
}

export type ProfilePatch = Partial<Pick<User, 'name' | 'bio' | 'timezone' | 'reminders' | 'reminder_hour'>>

export async function updateMe(ctx: Ctx, userId: string, p: ProfilePatch) {
  if (p.timezone !== undefined) {
    const ok = await ctx.db.query('select 1 from pg_timezone_names where name = $1', [p.timezone])
    if (!ok.rowCount) throw new AppError('invalid', 'Fuso orario sconosciuto.')
  }
  await tx(ctx.db, async t => {
    if (p.name !== undefined) {
      const { rows } = await t.query<{ id: string }>(
        'select o.id from organizations o join memberships m on m.org_id = o.id where m.user_id = $1 order by o.id for update of o', [userId])
      for (const o of rows) await assertNameFree(t, o.id, p.name, userId)
    }
    await t.query(
      `update users set name = coalesce($2, name), bio = coalesce($3, bio), timezone = coalesce($4, timezone),
         reminders = coalesce($5, reminders), reminder_hour = coalesce($6, reminder_hour) where id = $1`,
      [userId, p.name ?? null, p.bio ?? null, p.timezone ?? null, p.reminders ?? null, p.reminder_hour ?? null])
  })
}

const words = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase() || (words(a).length > 0 && words(a).join(' ') === words(b).join(' '))

/** L'organizzazione va già bloccata da chi chiama, così due persone non prendono lo stesso nome insieme. */
async function assertNameFree(t: Tx, orgId: string, name: string, except?: string) {
  const { rows } = await t.query<{ id: string; name: string }>(
    'select u.id, u.name from memberships m join users u on u.id = m.user_id where m.org_id = $1', [orgId])
  if (!rows.some(r => r.id !== except && sameName(r.name, name))) return
  const owner = await t.query<{ name: string }>('select u.name from organizations o join users u on u.id = o.owner_id where o.id = $1', [orgId])
  throw new AppError('name_taken',
    `C’è già ${name}. Se sei tu e hai cambiato telefono, chiedi a ${owner.rows[0]!.name} il link di rientro. Altrimenti aggiungi il cognome.`)
}

/** Chi entra, e con quale telefono. Alla registrazione il telefono non c'è ancora. */
type Joining = { id: string; sessionId?: string }

/** Entra in un'organizzazione già bloccata. */
async function join(t: Tx, who: Joining, orgId: string, now: Date) {
  const { rows } = await t.query<{ name: string; let_in: boolean }>('select name, let_in from users where id = $1 for update', [who.id])
  if (!rows[0]) throw new AppError('unauthorized')
  const added = await t.query('insert into memberships (user_id, org_id, joined_at) values ($1, $2, $3) on conflict do nothing', [who.id, orgId, now])
  if (!added.rowCount) throw new AppError('already_in_organization')
  await assertNameFree(t, orgId, rows[0].name, who.id)
  // Chi ha creato un'altra organizzazione non deve arrivare a questa con un link di rientro già pronto
  await t.query(`delete from access_links where kind = 'owner' and user_id = $1`, [who.id])
  // né con un accesso che si era tenuto facendo rientrare la persona: resta solo il telefono che sta entrando
  if (rows[0].let_in) {
    await t.query('delete from sessions where user_id = $1 and id is distinct from $2', [who.id, who.sessionId ?? null])
    for (const table of ['access_links', 'connect_codes', 'oauth_codes', 'oauth_tokens']) {
      await t.query(`delete from ${table} where user_id = $1`, [who.id])
    }
    await t.query('update users set let_in = false where id = $1', [who.id])
  }
}

async function found(t: Tx, who: Joining, name: string, now: Date) {
  const { rows } = await t.query<{ id: string }>(
    'insert into organizations (name, owner_id, created_at) values ($1, $2, $3) returning id', [name, who.id, now])
  await join(t, who, rows[0]!.id, now)
}

async function enter(t: Tx, who: Joining, invite: string, now: Date) {
  const { rows } = await t.query<{ org_id: string }>(
    `select o.id org_id from invites i join organizations o on o.id = i.org_id
     where i.token_hash = $1 and i.expires_at > $2 for update of o`, [sha256(invite), now])
  if (!rows[0]) throw new AppError('invite_expired')
  await join(t, who, rows[0].org_id, now)
}

export const createOrganization = (ctx: Ctx, who: Joining, name: string) => tx(ctx.db, t => found(t, who, name, ctx.now()))
export const acceptInvite = (ctx: Ctx, who: Joining, invite: string) => tx(ctx.db, t => enter(t, who, invite, ctx.now()))

/** Crea la persona e la fa entrare in un solo passo: se l'invito non vale, non resta un account a metà. */
export const signUp = (ctx: Ctx, s: { request_id: string; name: string } & ({ invite: string } | { organization: string })) =>
  tx(ctx.db, async t => {
    const now = ctx.now()
    const hash = sha256(s.request_id.toLowerCase())
    const added = await t.query<{ id: string }>(
      'insert into users (name, signup_hash, created_at) values ($1, $2, $3) on conflict (signup_hash) do nothing returning id',
      [s.name, hash, now])
    let id = added.rows[0]?.id
    if (id) {
      if ('invite' in s) await enter(t, { id }, s.invite, now)
      else await found(t, { id }, s.organization, now)
    } else {
      const old = await t.query<{ id: string }>(
        'select id from users where signup_hash = $1 and created_at > $2', [hash, after(now, -SIGNUP_RETRY)])
      id = old.rows[0]?.id
      if (!id) throw new AppError('invalid')
    }
    const { rows } = await t.query<User>(`select ${USER_COLUMNS} from users u where u.id = $1`, [id])
    return { token: await openSession(ctx, t, id), user: rows[0]! }
  })

export async function createInvite(ctx: Ctx, actor: Member) {
  const token = newToken('dli')
  const expires = after(ctx.now(), INVITE_TTL)
  const { rows } = await ctx.db.query<{ id: string }>(
    'insert into invites (org_id, created_by, token_hash, created_at, expires_at) values ($1, $2, $3, $4, $5) returning id',
    [actor.org_id, actor.id, sha256(token), ctx.now(), expires])
  return { id: rows[0]!.id, url: `${ctx.config.PUBLIC_URL}/i/${token}`, expires_at: expires.toISOString() }
}

export async function revokeInvite(ctx: Ctx, actor: Actor, id: string) {
  const r = UUID.test(id) && await ctx.db.query('delete from invites where id = $1 and org_id = any($2)', [id, actor.org_ids])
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

async function leave(t: Tx, userId: string, orgId: string, now: Date) {
  const org = await t.query<{ owner_id: string }>('select owner_id from organizations where id = $1 for update', [orgId])
  const left = await t.query('delete from memberships where user_id = $1 and org_id = $2', [userId, orgId])
  if (!org.rows[0] || !left.rowCount) throw new AppError('not_found')
  // Gli inviti creati da chi esce smettono di valere, così non può rientrare con il suo link
  await t.query('delete from invites where org_id = $1 and created_by = $2', [orgId, userId])
  // Né chi esce né chi l'aveva creato può più usare un link di rientro nato in questa organizzazione
  await t.query(`delete from access_links where kind = 'owner' and (user_id = $1 or created_by = $1)`, [userId])
  const next = await t.query<{ id: string }>(
    'select user_id id from memberships where org_id = $1 order by joined_at, user_id limit 1', [orgId])
  if (!next.rows[0]) return void (await t.query('delete from organizations where id = $1', [orgId]))
  if (org.rows[0].owner_id === userId) {
    await t.query('update organizations set owner_id = $2 where id = $1', [orgId, next.rows[0].id])
  }
  await releaseDecisions(t, userId, orgId, now)
}

export async function leaveOrganization(ctx: Ctx, actor: Member) {
  await tx(ctx.db, t => leave(t, actor.id, actor.org_id, ctx.now()))
  ctx.wake()
}

const ONLY_OWNER = 'Può farlo solo chi ha creato l’organizzazione.'
async function assertOwner(t: Tx, actor: Member) {
  const { rows } = await t.query<{ owner_id: string }>('select owner_id from organizations where id = $1 for update', [actor.org_id])
  if (rows[0]?.owner_id !== actor.id) throw new AppError('not_allowed', ONLY_OWNER)
}

/**
 * Link di rientro per chi ha perso il telefono. Apre tutto l'account, quindi lo crea solo chi ha creato
 * tutte le organizzazioni in cui la persona si trova: nessuno deve leggere le decisioni di un'altra azienda.
 */
export const createMemberLink = (ctx: Ctx, actor: Actor, id: string) =>
  tx(ctx.db, async t => {
    if (!UUID.test(id)) throw new AppError('not_found')
    // Il lock impedisce che la persona entri altrove mentre il link nasce
    await t.query('select 1 from users where id = $1 for update', [id])
    const { rows } = await t.query<{ org_id: string; owner_id: string }>(
      'select o.id org_id, o.owner_id from memberships m join organizations o on o.id = m.org_id where m.user_id = $1', [id])
    const shared = rows.filter(o => actor.org_ids.includes(o.org_id))
    if (!shared.length) throw new AppError('not_found')
    if (!shared.some(o => o.owner_id === actor.id)) throw new AppError('not_allowed', ONLY_OWNER)
    if (rows.some(o => o.owner_id !== actor.id)) {
      throw new AppError('not_allowed', 'Questa persona è anche in un’altra organizzazione, quindi può rientrare solo con il suo link. Se non ce l’ha, toglila e invitala di nuovo.')
    }
    return createAccessLink(ctx, t, id, actor.id, 'owner')
  })

export async function removeMember(ctx: Ctx, actor: Member, id: string) {
  if (!UUID.test(id)) throw new AppError('not_found')
  if (id === actor.id) throw new AppError('invalid', 'Per uscire usa “Esci dall’organizzazione”.')
  await tx(ctx.db, async t => {
    await assertOwner(t, actor)
    await leave(t, id, actor.org_id, ctx.now())
    // Chi è stato tolto potrebbe avere ancora un link mandato da altri
    await t.query('delete from invites where org_id = $1', [actor.org_id])
  })
  ctx.wake()
}

/** Cancella i dati personali. La riga resta senza nome, perché lo storico degli altri la cita. */
export async function deleteAccount(ctx: Ctx, user: User) {
  await tx(ctx.db, async t => {
    // Sempre nello stesso ordine: due uscite insieme non si bloccano a vicenda
    for (const org of [...user.org_ids].sort()) await leave(t, user.id, org, ctx.now())
    await t.query('delete from sessions where user_id = $1', [user.id])
    await t.query('delete from oauth_tokens where user_id = $1', [user.id])
    await t.query('delete from oauth_codes where user_id = $1', [user.id])
    await t.query('delete from access_links where user_id = $1', [user.id])
    await t.query('delete from connect_codes where user_id = $1', [user.id])
    await t.query('delete from notifications where user_id = $1', [user.id])
    await t.query('delete from blocks where user_id = $1 or blocked_id = $1', [user.id])
    await t.query(`update users set signup_hash = null, name = null, bio = '', deleted_at = $2 where id = $1`, [user.id, ctx.now()])
  })
  ctx.wake()
}

/** Le organizzazioni con questo id o questo nome. Due possono chiamarsi allo stesso modo. */
export const matchOrganizations = (names: Map<string, string>, query: string) =>
  names.has(query) ? [query] : [...names].filter(([, name]) => sameName(name, query)).map(([id]) => id)

/**
 * Trova la persona nominata nella chat. Con un solo nome ("Fausto") basta che sia unico;
 * nel dubbio restituisce tutti i candidati e non sceglie.
 */
export function matchPeople(people: Person[], query: string): Person[] {
  const q = query.trim()
  const exact = people.filter(p => p.id === q)
  if (exact.length) return exact
  const wanted = words(q)
  if (!wanted.length) return []
  const found = people.filter(p => { const w = words(p.name); return wanted.every(x => w.includes(x)) })
  const full = wanted.length > 1 ? found.filter(p => words(p.name).length === wanted.length) : []
  return full.length === 1 ? full : found
}
