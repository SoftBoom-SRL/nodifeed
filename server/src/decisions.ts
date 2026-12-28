import type { Ctx } from './ctx.js'
import { tx, type Queryable, type Tx } from './db.js'
import { AppError } from './errors.js'
import { enqueue, unqueue } from './notify.js'
import { after, MINUTE, UUID } from './util.js'

/** Il tempo per annullare o modificare. */
export const UNDO_WINDOW = MINUTE
/** Se il modello ripete la stessa richiesta entro questo tempo, non parte una seconda volta. */
const DUPLICATE_WINDOW = 10 * MINUTE

export type Option = { label: string; detail: string; recommended: boolean }
export type Ref = { id: string; name: string }
export type Action = 'answer' | 'pass' | 'withdraw' | 'edit' | 'undo_answer' | 'undo_pass' | 'undo_withdrawal'
export type Decision = {
  id: string
  question: string
  context: string
  kind: 'yes_no' | 'choice'
  options: Option[]
  source: string
  organization: Ref
  requester: Ref
  assignee: Ref
  path: { from: Ref; to: Ref; at: string }[]
  state: 'waiting' | 'closing' | 'answered' | 'withdrawn'
  outcome: null | { type: 'answered' | 'withdrawn'; option: number | null; by: Ref; reason: string; at: string }
  can: Action[]
  undo: null | { what: 'answer' | 'pass' | 'withdrawal'; until: string; remaining_ms: number }
  /** Se la domanda è stata modificata: quando, e l'id che aveva all'invio. */
  edited: null | { at: string; first_id: string }
  created_at: string
  updated_at: string
}

export type Row = {
  id: string
  org_id: string
  requester_id: string
  assignee_id: string
  source: string
  question: string
  context: string
  kind: 'yes_no' | 'choice'
  options: Option[]
  created_at: Date
  updated_at: Date
  outcome_type: 'answered' | 'withdrawn' | null
  outcome_option: number | null
  outcome_by: string | null
  outcome_reason: string
  outcome_at: Date | null
  final_at: Date | null
  edited_at: Date | null
  first_id: string | null
  replaced_by: string | null
}
type Pass = { id: string; decision_id: string; from_id: string; to_id: string; at: Date; undo_until: Date }
/** Chi agisce, con tutte le organizzazioni in cui si trova. */
export type Actor = { id: string; org_ids: string[] }
/** Chi agisce dentro una sola organizzazione. */
export type Member = { id: string; org_id: string }

const YES_NO: Option[] = ['Sì', 'No'].map(label => ({ label, detail: '', recommended: false }))
export const GONE = 'Utente eliminato'

const INVOLVED = `(d.requester_id = $1 or d.assignee_id = $1 or exists (
  select 1 from passes p where p.decision_id = d.id and p.undone_at is null and $1 in (p.from_id, p.to_id)))`

const livePasses = async (q: Queryable, ids: string[]) =>
  (await q.query<Pass>('select * from passes where decision_id = any($1) and undone_at is null order by id', [ids])).rows

const isFinal = (d: Row, now: Date) => d.final_at !== null && d.final_at <= now

/** Il passaggio che questa persona può ancora annullare, se c'è. */
function undoablePass(d: Row, passes: Pass[], me: string, now: Date) {
  const last = passes.at(-1)
  return !d.outcome_type && last?.from_id === me && last.undo_until > now ? last : undefined
}

/** Prepara le decisioni come le deve vedere una persona. */
async function present(q: Queryable, rows: Row[], me: string, now: Date): Promise<Decision[]> {
  if (!rows.length) return []
  const all = await livePasses(q, rows.map(r => r.id))
  const ids = new Set(rows.flatMap(r => [r.requester_id, r.assignee_id, ...(r.outcome_by ? [r.outcome_by] : [])]))
  for (const p of all) ids.add(p.from_id).add(p.to_id)
  const people = await q.query<{ id: string; name: string | null; deleted_at: Date | null }>(
    'select id, name, deleted_at from users where id = any($1)', [[...ids]])
  const names = new Map(people.rows.map(p => [p.id, p.deleted_at ? GONE : p.name ?? GONE]))
  const ref = (id: string): Ref => ({ id, name: names.get(id) ?? GONE })
  const orgs = await q.query<Ref>('select id, name from organizations where id = any($1)', [[...new Set(rows.map(r => r.org_id))]])
  const orgNames = new Map(orgs.rows.map(o => [o.id, o.name]))

  return rows.map(d => {
    const passes = all.filter(p => p.decision_id === d.id)
    const final = isFinal(d, now)
    const mine = d.outcome_by === me
    const undoPass = undoablePass(d, passes, me, now)

    const can: Action[] = []
    if (!d.outcome_type) {
      if (me === d.assignee_id || me === d.requester_id) can.push('answer')
      if (me === d.assignee_id) can.push('pass')
      if (me === d.requester_id) can.push('withdraw', 'edit')
      if (undoPass) can.push('undo_pass')
    } else if (!final && mine) {
      can.push(...(d.outcome_type === 'answered' ? ['answer', 'undo_answer'] as const : ['undo_withdrawal'] as const))
    }

    const undo = d.outcome_type && !final && mine
      ? { what: d.outcome_type === 'answered' ? 'answer' as const : 'withdrawal' as const, until: d.final_at! }
      : undoPass ? { what: 'pass' as const, until: undoPass.undo_until } : null

    return {
      id: d.id,
      question: d.question,
      context: d.context,
      kind: d.kind,
      options: d.options,
      source: d.source,
      organization: { id: d.org_id, name: orgNames.get(d.org_id) ?? '' },
      requester: ref(d.requester_id),
      assignee: ref(d.assignee_id),
      path: passes.map(p => ({ from: ref(p.from_id), to: ref(p.to_id), at: p.at.toISOString() })),
      state: !d.outcome_type ? 'waiting' : final ? d.outcome_type : 'closing',
      // Finché il minuto non è finito, l'esito lo vede solo chi l'ha dato
      outcome: d.outcome_type && (final || mine)
        ? {
            type: d.outcome_type,
            option: d.outcome_option,
            by: ref(d.outcome_by!),
            reason: d.outcome_reason,
            at: d.outcome_at!.toISOString(),
          }
        : null,
      can,
      undo: undo && { what: undo.what, until: undo.until.toISOString(), remaining_ms: undo.until.getTime() - now.getTime() },
      edited: d.edited_at && { at: d.edited_at.toISOString(), first_id: d.first_id! },
      created_at: d.created_at.toISOString(),
      updated_at: d.updated_at.toISOString(),
    }
  })
}

const presentOne = async (q: Queryable, d: Row, me: string, now: Date) => (await present(q, [d], me, now))[0]!

/** Blocca la decisione fino a fine transazione: due azioni insieme passano una dopo l'altra. */
async function lock(t: Tx, id: string, actor: Actor): Promise<Row> {
  if (!UUID.test(id)) throw new AppError('not_found')
  const { rows } = await t.query<Row>('select * from decisions where id = $1 and org_id = any($2) for update', [id, actor.org_ids])
  const d = rows[0]
  if (!d) throw new AppError('not_found')
  // Il controllo viene dopo il lock, per leggere i passaggi già confermati dagli altri
  const seen = await t.query(`select 1 from decisions d where d.id = $2 and ${INVOLVED}`, [actor.id, id])
  if (!seen.rowCount) throw new AppError('not_found')
  if (d.replaced_by) throw new AppError('closed', 'La domanda è stata modificata. Rileggila prima di continuare.')
  return d
}

const log = (t: Tx, decisionId: string, actorId: string, type: string, at: Date, data: object = {}) =>
  t.query('insert into events (decision_id, actor_id, type, data, at) values ($1, $2, $3, $4, $5)',
    [decisionId, actorId, type, JSON.stringify(data), at])

/** Controlla che la persona sia nell'organizzazione e che non ne esca durante la transazione. */
async function assertMembers(t: Tx, orgId: string, ids: string[]) {
  await t.query('select 1 from organizations where id = $1 for share', [orgId])
  const { rows } = await t.query<{ n: number }>(
    'select count(*)::int n from memberships where org_id = $1 and user_id = any($2)', [orgId, [...new Set(ids)]])
  return rows[0]!.n === new Set(ids).size
}

/** Chi ha bloccato una persona non riceve le sue richieste, nemmeno se gliele passa un altro. */
async function assertNotBlocked(t: Tx, to: string, from: string[]) {
  const { rowCount } = await t.query('select 1 from blocks where user_id = $1 and blocked_id = any($2)', [to, from])
  if (rowCount) throw new AppError('not_allowed', 'Questa persona ha scelto di non ricevere queste richieste.')
}

export type NewDecision = { to: string; question: string; context: string; options: Option[] | null; source: string }

export async function insertDecision(t: Tx, actor: Member, n: NewDecision, now: Date, notifyAt: Date): Promise<Row> {
  const { rows } = await t.query<Row>(
    `insert into decisions (org_id, requester_id, assignee_id, assigned_at, source, question, context, kind, options, created_at, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $4, $4) returning *`,
    [actor.org_id, actor.id, n.to, now, n.source, n.question, n.context, n.options ? 'choice' : 'yes_no',
      JSON.stringify(n.options ?? YES_NO)])
  const d = rows[0]!
  await log(t, d.id, actor.id, 'created', now, { to: n.to })
  await enqueue(t, n.to, 'request', d.id, notifyAt)
  return d
}

export async function createDecision(ctx: Ctx, actor: Member, n: NewDecision): Promise<{ decision: Decision; duplicate: boolean }> {
  const result = await tx(ctx.db, async t => {
    if (!(await assertMembers(t, actor.org_id, [actor.id, n.to]))) {
      throw new AppError('not_found', 'Questa persona non è nell’organizzazione.')
    }
    // Una richiesta per volta per persona: due chiamate identiche in parallelo non creano doppioni
    await t.query('select 1 from users where id = $1 for update', [actor.id])
    const now = ctx.now()
    const same = await t.query<Row>(
      `select d.* from decisions d where d.requester_id = $1 and d.org_id = $2 and d.question = $3 and d.context = $4
         and d.outcome_type is null and d.created_at > $5
         and $6 = coalesce((select p.from_id from passes p where p.decision_id = d.id order by p.id limit 1), d.assignee_id)
         and d.options = $7::jsonb`,
      [actor.id, actor.org_id, n.question, n.context, after(now, -DUPLICATE_WINDOW), n.to, JSON.stringify(n.options ?? YES_NO)])
    if (same.rows[0]) return { decision: await presentOne(t, same.rows[0], actor.id, now), duplicate: true }

    await assertNotBlocked(t, n.to, [actor.id])
    const d = await insertDecision(t, actor, n, now, now)
    return { decision: await presentOne(t, d, actor.id, now), duplicate: false }
  })
  ctx.wake()
  return result
}

/** Esegue un'azione su una decisione bloccata e restituisce la decisione aggiornata. */
async function act(ctx: Ctx, actor: Actor, id: string, fn: (t: Tx, d: Row, now: Date) => Promise<void>, before?: (t: Tx) => Promise<void>) {
  const r = await tx(ctx.db, async t => {
    await before?.(t)
    const d = await lock(t, id, actor)
    // L'ora si legge dopo il lock: chi ha aspettato non può sfruttare un minuto già finito
    const now = ctx.now()
    await fn(t, d, now)
    const { rows } = await t.query<Row>('select * from decisions where id = $1', [id])
    return presentOne(t, rows[0]!, actor.id, now)
  })
  ctx.wake()
  return r
}

async function close(t: Tx, d: Row, by: string, now: Date, o: { type: 'answered' | 'withdrawn'; option: number | null; reason: string }) {
  const finalAt = after(now, UNDO_WINDOW)
  await t.query(
    `update decisions set outcome_type = $2, outcome_option = $3, outcome_by = $4, outcome_reason = $5,
       outcome_at = $6, final_at = $7, updated_at = $6 where id = $1`,
    [d.id, o.type, o.option, by, o.reason, now, finalAt])
  await log(t, d.id, by, o.type, now, { option: o.option, reason: o.reason })
  // Chi va avvisato: l'altra persona tra chi ha chiesto e chi doveva decidere
  const other = by === d.requester_id ? d.assignee_id : d.requester_id
  if (other !== by) await enqueue(t, other, o.type, d.id, finalAt)
}

async function reopen(t: Tx, d: Row, by: string, now: Date) {
  await t.query(
    `update decisions set outcome_type = null, outcome_option = null, outcome_by = null, outcome_reason = '',
       outcome_at = null, final_at = null, updated_at = $2 where id = $1`, [d.id, now])
  await unqueue(t, d.id, ['answered', 'withdrawn'])
  await log(t, d.id, by, `${d.outcome_type}_undone`, now)
}

const assertUndoable = (d: Row, type: 'answered' | 'withdrawn', me: string, now: Date) => {
  if (d.outcome_type && isFinal(d, now)) throw new AppError('closed')
  if (d.outcome_type !== type || d.outcome_by !== me) throw new AppError('not_allowed', 'Non c’è niente da annullare.')
}
const busy = () => new AppError('closed', 'Un’altra persona ha già chiuso questa richiesta.')

export const answer = (ctx: Ctx, actor: Actor, id: string, option: number, reason: string) =>
  act(ctx, actor, id, async (t, d, now) => {
    if (option >= d.options.length) throw new AppError('invalid', 'Questa opzione non esiste.')
    if (d.outcome_type) {
      if (d.outcome_type !== 'answered' || d.outcome_by !== actor.id) throw busy()
      if (d.outcome_option === option && d.outcome_reason === reason) return
      if (isFinal(d, now)) throw new AppError('closed')
      await t.query('update decisions set outcome_option = $2, outcome_reason = $3, updated_at = $4 where id = $1',
        [id, option, reason, now])
      await log(t, id, actor.id, 'answer_changed', now, { option, reason })
      return
    }
    if (actor.id !== d.assignee_id && actor.id !== d.requester_id) {
      throw new AppError('not_allowed', 'Questa richiesta ora aspetta un’altra persona.')
    }
    await close(t, d, actor.id, now, { type: 'answered', option, reason })
  })

export const undoAnswer = (ctx: Ctx, actor: Actor, id: string) =>
  act(ctx, actor, id, async (t, d, now) => {
    assertUndoable(d, 'answered', actor.id, now)
    await reopen(t, d, actor.id, now)
  })

export const withdraw = (ctx: Ctx, actor: Actor, id: string, reason: string) =>
  act(ctx, actor, id, async (t, d, now) => {
    if (d.requester_id !== actor.id) throw new AppError('not_allowed', 'Può ritirarla solo chi l’ha mandata.')
    if (d.outcome_type === 'withdrawn' && d.outcome_by === actor.id) return
    if (d.outcome_type) throw d.outcome_by === actor.id ? new AppError('closed', 'Hai già deciso tu questa richiesta.') : busy()
    await close(t, d, actor.id, now, { type: 'withdrawn', option: null, reason })
  })

export type Edit = { question: string; context: string; options?: { label: string; detail: string }[] }

const sameText = (d: Row, e: { question: string; context: string; options: Option[] }) =>
  d.question === e.question && d.context === e.context && d.options.length === e.options.length
  && d.options.every((o, i) => o.label === e.options[i]!.label && o.detail === e.options[i]!.detail)

/**
 * Chi ha chiesto modifica la domanda, finché nessuno ha risposto. La versione nuova prende il posto della vecchia
 * con un altro id: chi risponde a quella che aveva sullo schermo, o nella notifica, riceve `closed` e la rilegge.
 */
export async function edit(ctx: Ctx, actor: Actor, id: string, e: Edit): Promise<Decision> {
  if (!UUID.test(id)) throw new AppError('not_found')
  const r = await tx(ctx.db, async t => {
    // Prima l'organizzazione e poi la decisione: chi esce o blocca nello stesso momento trova già la versione nuova
    await t.query('select 1 from organizations where id = (select org_id from decisions where id = $1) for update', [id])
    // Se la risposta alla prima chiamata si è persa, l'app riprova con l'id vecchio
    const { rows: [replaced] } = await t.query<Row>(
      `select n.* from decisions o join decisions n on n.id = o.replaced_by
       where o.id = $1 and o.requester_id = $2 and o.org_id = any($3)`, [id, actor.id, actor.org_ids])
    const d = replaced ?? await lock(t, id, actor)
    const now = ctx.now()
    if (d.requester_id !== actor.id) throw new AppError('not_allowed', 'Può modificarla solo chi l’ha mandata.')
    if (d.kind === 'yes_no' && e.options) throw new AppError('invalid', 'A questa domanda si risponde solo Sì o No.')
    // Il consiglio vale per il testo che il modello ha scritto: un'opzione cambiata non è più consigliata
    const options = d.kind === 'yes_no' || !e.options ? d.options : e.options.map(o => ({
      ...o, recommended: d.options.some(x => x.recommended && x.label === o.label && x.detail === o.detail),
    }))
    if (sameText(d, { ...e, options })) return presentOne(t, d, actor.id, now)
    if (replaced) throw new AppError('closed', 'La domanda è stata modificata. Rileggila prima di continuare.')
    if (d.outcome_type) throw d.outcome_by === actor.id ? new AppError('closed', 'Hai già chiuso tu questa richiesta.') : busy()

    const { rows } = await t.query<Row>(
      `insert into decisions (org_id, requester_id, assignee_id, assigned_at, source, question, context, kind, options,
         created_at, updated_at, edited_at, first_id)
       select org_id, requester_id, assignee_id, assigned_at, source, $2, $3, kind, $4, created_at, $5, $5, coalesce(first_id, id)
       from decisions where id = $1 returning *`, [id, e.question, e.context, JSON.stringify(options), now])
    const next = rows[0]!
    await t.query(
      `insert into passes (decision_id, from_id, to_id, at, undo_until)
       select $2, from_id, to_id, at, undo_until from passes where decision_id = $1 and undone_at is null order by id`, [id, next.id])
    // Le versioni precedenti puntano sempre all'ultima
    await t.query('update decisions set replaced_by = $2 where replaced_by = $1', [id, next.id])
    await t.query(
      `update decisions set outcome_type = 'withdrawn', outcome_by = $2, outcome_at = $3, final_at = $3, updated_at = $3,
         replaced_by = $4 where id = $1`, [id, actor.id, now, next.id])
    await unqueue(t, id, ['request', 'passed', 'returned', 'edited'])
    await log(t, id, actor.id, 'edited', now, { to: next.id })
    if (next.assignee_id !== actor.id) await enqueue(t, next.assignee_id, 'edited', next.id, now)
    return presentOne(t, next, actor.id, now)
  })
  ctx.wake()
  return r
}

/** L'id attuale di una richiesta che dopo l'invio può essere stata modificata. */
export async function currentId(ctx: Ctx, id: string): Promise<string> {
  if (!UUID.test(id)) return id
  const { rows } = await ctx.db.query<{ id: string }>('select coalesce(replaced_by, id) id from decisions where id = $1', [id])
  return rows[0]?.id ?? id
}

export const undoWithdrawal = (ctx: Ctx, actor: Actor, id: string) =>
  act(ctx, actor, id, async (t, d, now) => {
    assertUndoable(d, 'withdrawn', actor.id, now)
    await reopen(t, d, actor.id, now)
  })

export const pass = (ctx: Ctx, actor: Actor, id: string, to: string) => {
  let ok = false
  return act(ctx, actor, id, async (t, d, now) => {
    const last = (await livePasses(t, [id])).at(-1)
    if (last?.from_id === actor.id && last.to_id === to && d.assignee_id === to) return
    if (d.outcome_type) throw d.outcome_by === actor.id ? new AppError('closed', 'Hai già risposto a questa richiesta.') : busy()
    if (d.assignee_id !== actor.id) throw new AppError('not_allowed', 'Questa richiesta ora aspetta un’altra persona.')
    if (to === actor.id) throw new AppError('invalid', 'Scegli un’altra persona.')
    if (!ok) throw new AppError('not_found', 'Questa persona non è nell’organizzazione.')
    await assertNotBlocked(t, to, [actor.id, d.requester_id])
    await t.query('insert into passes (decision_id, from_id, to_id, at, undo_until) values ($1, $2, $3, $4, $5)',
      [id, actor.id, to, now, after(now, UNDO_WINDOW)])
    await t.query('update decisions set assignee_id = $2, assigned_at = $3, updated_at = $3 where id = $1', [id, to, now])
    await unqueue(t, id, ['request', 'passed', 'returned', 'edited'])
    await log(t, id, actor.id, 'passed', now, { to })
    await enqueue(t, to, 'passed', id, now)
    // Prima l'organizzazione e poi la decisione, nello stesso ordine di `removeMember`: niente deadlock
  }, async t => {
    if (!UUID.test(id)) return
    // L'organizzazione è quella della decisione e non cambia mai: si può leggere prima del lock
    const { rows } = await t.query<{ org_id: string }>('select org_id from decisions where id = $1', [id])
    ok = !!rows[0] && await assertMembers(t, rows[0].org_id, [actor.id, to])
  })
}

export const undoPass = (ctx: Ctx, actor: Actor, id: string) =>
  act(ctx, actor, id, async (t, d, now) => {
    const last = undoablePass(d, await livePasses(t, [id]), actor.id, now)
    if (!last) throw new AppError('closed', 'Non puoi più annullare questo passaggio.')
    await t.query('update passes set undone_at = $2 where id = $1', [last.id, now])
    await t.query('update decisions set assignee_id = $2, assigned_at = $3, updated_at = $3 where id = $1', [id, actor.id, now])
    await unqueue(t, id, ['passed', 'edited'])
    await log(t, id, actor.id, 'pass_undone', now, { to: last.to_id })
  })

async function returnToRequester(t: Tx, d: Row, from: string, now: Date) {
  await t.query('insert into passes (decision_id, from_id, to_id, at, undo_until) values ($1, $2, $3, $4, $4)',
    [d.id, from, d.requester_id, now])
  await t.query('update decisions set assignee_id = requester_id, assigned_at = $2, updated_at = $2 where id = $1', [d.id, now])
  await unqueue(t, d.id, ['request', 'passed', 'edited'])
  await log(t, d.id, from, 'returned', now, { to: d.requester_id })
  await enqueue(t, d.requester_id, 'returned', d.id, now)
}

/** Le richieste aperte di chi viene bloccato tornano a lui. */
export async function returnRequests(t: Tx, from: string, requester: string, orgIds: string[], now: Date) {
  const { rows } = await t.query<Row>(
    `select * from decisions where org_id = any($1) and assignee_id = $2 and requester_id = $3 and outcome_type is null
     order by id for update`, [orgIds, from, requester])
  for (const d of rows) await returnToRequester(t, d, from, now)
}

/**
 * Sistema le decisioni di chi lascia l'organizzazione, che va già bloccata da chi chiama.
 * Le sue richieste aperte si ritirano; quelle che aspettavano lui tornano a chi le ha mandate.
 */
export async function releaseDecisions(t: Tx, userId: string, orgId: string, now: Date) {
  const { rows } = await t.query<Row>(
    `select * from decisions where org_id = $1 and (requester_id = $2 or assignee_id = $2)
       and (final_at is null or final_at > $3) order by id for update`, [orgId, userId, now])
  for (const d of rows) {
    if (d.outcome_type) {
      // Un esito nel suo minuto diventa definitivo: riaprirlo lo lascerebbe senza una delle due persone
      await t.query('update decisions set final_at = $2 where id = $1', [d.id, now])
      await t.query('update notifications set send_after = $2 where decision_id = $1 and done_at is null', [d.id, now])
    } else if (d.requester_id === userId) {
      await unqueue(t, d.id, ['request', 'passed', 'returned', 'edited'])
      await close(t, d, userId, now, { type: 'withdrawn', option: null, reason: '' })
      await t.query('update decisions set final_at = $2 where id = $1', [d.id, now])
      await t.query('update notifications set send_after = $2 where decision_id = $1 and done_at is null', [d.id, now])
    } else {
      await returnToRequester(t, d, userId, now)
    }
  }
}

export async function getDecision(ctx: Ctx, actor: Actor, id: string): Promise<Decision> {
  if (!UUID.test(id)) throw new AppError('not_found')
  const { rows } = await ctx.db.query<Row>(
    `select d.* from decisions d where d.id = $2 and d.org_id = any($3) and ${INVOLVED}`, [actor.id, id, actor.org_ids])
  if (!rows[0]) throw new AppError('not_found')
  return presentOne(ctx.db, rows[0], actor.id, ctx.now())
}

export async function listTodo(ctx: Ctx, actor: Actor) {
  const { rows } = await ctx.db.query<Row>(
    'select * from decisions where assignee_id = $1 and org_id = any($2) and outcome_type is null order by assigned_at, id',
    [actor.id, actor.org_ids])
  return present(ctx.db, rows, actor.id, ctx.now())
}

export async function listHistory(ctx: Ctx, actor: Actor, limit: number, cursor?: string) {
  let at: Date | null = null
  let id: string | null = null
  if (cursor) {
    const [ms, c] = Buffer.from(cursor, 'base64url').toString().split(' ')
    if (!ms || !/^\d{1,15}$/.test(ms) || !c || !UUID.test(c)) throw new AppError('invalid', 'Cursore non valido.')
    at = new Date(Number(ms))
    id = c
  }
  const { rows } = await ctx.db.query<Row>(
    `select d.* from decisions d where d.org_id = any($2) and d.replaced_by is null and ${INVOLVED}
       and not (d.assignee_id = $1 and d.outcome_type is null)
       and ($3::timestamptz is null or (d.updated_at, d.id) < ($3, $4::uuid))
     order by d.updated_at desc, d.id desc limit $5`, [actor.id, actor.org_ids, at, id, limit + 1])
  const page = rows.slice(0, limit)
  const last = page.at(-1)
  return {
    decisions: await present(ctx.db, page, actor.id, ctx.now()),
    next_cursor: rows.length > limit && last
      ? Buffer.from(`${last.updated_at.getTime()} ${last.id}`).toString('base64url') : null,
  }
}

/** Richieste mandate da una persona, per l'MCP. */
export async function listSent(ctx: Ctx, actor: Actor, which: 'open' | 'closed' | 'all', limit: number) {
  const { rows } = await ctx.db.query<Row>(
    `select * from decisions where requester_id = $1 and org_id = any($2) and replaced_by is null
       and ($3 = 'all' or (coalesce(final_at, 'infinity') <= $4) = ($3 = 'closed'))
     order by updated_at desc, id desc limit $5`, [actor.id, actor.org_ids, which, ctx.now(), limit])
  return present(ctx.db, rows, actor.id, ctx.now())
}

/** Risposte definitive non ancora segnate come lette, dalla più vecchia. */
export async function listInbox(ctx: Ctx, actor: Actor, limit: number) {
  const { rows } = await ctx.db.query<Row>(
    `select * from decisions where requester_id = $1 and org_id = any($2) and outcome_type = 'answered'
       and final_at <= $3 and inbox_read_at is null order by final_at, id limit $4`,
    [actor.id, actor.org_ids, ctx.now(), limit])
  return present(ctx.db, rows, actor.id, ctx.now())
}

export async function markInboxRead(ctx: Ctx, actor: Actor, ids: string[]) {
  const r = await ctx.db.query(
    `update decisions set inbox_read_at = $3 where requester_id = $1 and org_id = any($2) and id = any($4)
       and outcome_type = 'answered' and final_at <= $3 and inbox_read_at is null`,
    [actor.id, actor.org_ids, ctx.now(), ids])
  return r.rowCount ?? 0
}
