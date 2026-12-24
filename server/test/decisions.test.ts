import { afterEach, beforeEach, expect, test } from 'vitest'
import { createDecision } from '../src/decisions.js'
import { checkReceipts, queueReminders } from '../src/push.js'
import { setup, type Env } from './helpers.js'

let e: Env
let t: Awaited<ReturnType<Env['team']>>
beforeEach(async () => { e = await setup(); t = await e.team() })
afterEach(() => e.close())

const org = async () => (await e.ctx.db.query('select id from organizations')).rows[0].id as string
const ask = async (from: { id: string }, to: { id: string }, extra: object = {}) =>
  (await createDecision(e.ctx, { id: from.id, org_id: await org() },
    { to: to.id, question: 'Diamo il 10% di sconto?', context: '', options: null, source: 'Claude', ...extra })).decision.id
const MODELS = { question: 'Quale modello usiamo?', options: ['Claude', 'GPT', 'Altro'].map(label => ({ label, detail: '', recommended: label === 'Claude' })) }

test('la risposta arriva a chi ha chiesto solo a minuto finito', async () => {
  const id = await ask(t.matteo, t.fausto)
  expect(await e.flush()).toMatchObject([{ to: 'ExponentPushToken[Fausto]', title: 'Matteo ti chiede di decidere', body: 'Diamo il 10% di sconto?', categoryId: 'yes_no', badge: 1, data: { type: 'request', decision_id: id } }])
  expect(await t.fausto.todo()).toMatchObject([{ id, can: ['answer', 'pass'], state: 'waiting' }])

  const a = await t.fausto.ok('PUT', `/decisions/${id}/answer`, { option: 0, reason: 'Cliente storico' })
  expect(a).toMatchObject({ state: 'closing', outcome: { option: 0, by: { name: 'Fausto' } }, can: ['answer', 'undo_answer'], undo: { what: 'answer', remaining_ms: 60_000 } })
  expect(await t.matteo.ok('GET', `/decisions/${id}`)).toMatchObject({ state: 'closing', outcome: null, can: [], undo: null })
  expect(await t.fausto.todo()).toEqual([])
  e.pass(59_999)
  expect(await e.flush()).toEqual([])
  e.pass(1)
  expect(await e.flush()).toMatchObject([{ to: 'ExponentPushToken[Matteo]', title: 'Fausto ha scelto: Sì', body: 'Diamo il 10% di sconto?\n“Cliente storico”' }])
  expect(await t.matteo.ok('GET', `/decisions/${id}`)).toMatchObject({ state: 'answered', outcome: { option: 0, reason: 'Cliente storico' }, can: [] })
  expect((await t.fausto.raw('DELETE', `/decisions/${id}/answer`)).body.error.code).toBe('closed')
  expect((await t.fausto.raw('PUT', `/decisions/${id}/answer`, { option: 1 })).body.error.code).toBe('closed')
  // Ripetere la stessa risposta, per esempio dalla notifica senza rete, non è un errore
  expect((await t.fausto.raw('PUT', `/decisions/${id}/answer`, { option: 0, reason: 'Cliente storico' })).status).toBe(200)
  expect(await e.flush()).toEqual([])
})

test('modificare non fa ripartire il minuto, annullare sì', async () => {
  const id = await ask(t.matteo, t.fausto)
  await e.flush()
  await t.fausto.ok('PUT', `/decisions/${id}/answer`, { option: 0 })
  e.pass(40_000)
  expect(await t.fausto.ok('PUT', `/decisions/${id}/answer`, { option: 1 })).toMatchObject({ undo: { remaining_ms: 20_000 } })
  expect(await t.fausto.ok('DELETE', `/decisions/${id}/answer`)).toMatchObject({ state: 'waiting', outcome: null, undo: null })
  e.pass(60_000)
  expect(await e.flush()).toEqual([])
  await t.fausto.ok('PUT', `/decisions/${id}/answer`, { option: 1 })
  e.pass(60_000)
  expect(await e.flush()).toMatchObject([{ title: 'Fausto ha scelto: No' }])
})

test('passaggio, percorso, annullo e riservatezza', async () => {
  const id = await ask(t.matteo, t.fausto, MODELS)
  expect((await t.sara.raw('GET', `/decisions/${id}`)).status).toBe(404)
  expect((await t.sara.raw('PUT', `/decisions/${id}/answer`, { option: 0 })).status).toBe(404)
  await e.flush()
  const p = await t.fausto.ok('POST', `/decisions/${id}/pass`, { to: t.sara.id })
  expect(p).toMatchObject({ assignee: { name: 'Sara' }, can: ['undo_pass'], undo: { what: 'pass' } })
  await t.fausto.ok('POST', `/decisions/${id}/pass`, { to: t.sara.id })
  expect(await e.flush()).toMatchObject([{ to: 'ExponentPushToken[Sara]', title: 'Fausto ti passa una richiesta di Matteo', categoryId: 'choice' }])
  expect(await t.sara.todo()).toHaveLength(1)

  await t.fausto.ok('DELETE', `/decisions/${id}/pass`)
  expect((await t.sara.raw('GET', `/decisions/${id}`)).status).toBe(404)
  expect(await t.fausto.todo()).toMatchObject([{ path: [] }])

  await t.fausto.ok('POST', `/decisions/${id}/pass`, { to: t.sara.id })
  expect((await t.fausto.raw('PUT', `/decisions/${id}/answer`, { option: 0 })).status).toBe(403)
  await t.sara.ok('PUT', `/decisions/${id}/answer`, { option: 2 })
  expect((await t.fausto.raw('DELETE', `/decisions/${id}/pass`)).status).toBe(409)
  e.pass(60_000)
  expect(await t.matteo.history()).toMatchObject([{ state: 'answered', path: [{ from: { name: 'Fausto' }, to: { name: 'Sara' } }], outcome: { by: { name: 'Sara' } } }])
  expect(await t.fausto.history()).toHaveLength(1)
})

test('si può ripassare la richiesta a chi l’ha mandata, che la vede da decidere', async () => {
  const id = await ask(t.matteo, t.fausto)
  await e.flush()
  await t.fausto.ok('POST', `/decisions/${id}/pass`, { to: t.matteo.id })
  expect(await e.flush()).toMatchObject([{ to: 'ExponentPushToken[Matteo]', title: 'Fausto ti passa una richiesta che avevi mandato tu' }])
  expect(await t.matteo.todo()).toMatchObject([{ can: ['answer', 'pass', 'withdraw'] }])
  expect((await t.matteo.raw('POST', `/decisions/${id}/pass`, { to: t.matteo.id })).status).toBe(400)
})

test('chi ha chiesto decide da sé, con il motivo', async () => {
  const id = await ask(t.matteo, t.fausto, MODELS)
  await e.flush()
  await t.matteo.ok('PUT', `/decisions/${id}/answer`, { option: 0, reason: 'Lo usiamo già' })
  expect(await t.fausto.todo()).toEqual([])
  expect(await t.fausto.history()).toMatchObject([{ state: 'closing', outcome: null }])
  expect((await t.fausto.raw('PUT', `/decisions/${id}/answer`, { option: 1 })).body.error).toMatchObject({ code: 'closed' })
  e.pass(60_000)
  expect(await e.flush()).toMatchObject([{ to: 'ExponentPushToken[Fausto]', title: 'Matteo ha scelto: Claude', body: 'Quale modello usiamo?\n“Lo usiamo già”' }])
})

test('ritiro e annullo del ritiro', async () => {
  const id = await ask(t.matteo, t.fausto)
  await e.flush()
  expect((await t.fausto.raw('PUT', `/decisions/${id}/withdrawal`, {})).status).toBe(403)
  await t.matteo.ok('PUT', `/decisions/${id}/withdrawal`, { reason: 'Ne abbiamo parlato' })
  await t.matteo.ok('DELETE', `/decisions/${id}/withdrawal`)
  expect(await t.fausto.todo()).toHaveLength(1)
  await t.matteo.ok('PUT', `/decisions/${id}/withdrawal`, { reason: 'Ne abbiamo parlato' })
  e.pass(60_000)
  expect(await e.flush()).toMatchObject([{ to: 'ExponentPushToken[Fausto]', title: 'Matteo ha ritirato la richiesta' }])
  expect((await t.matteo.raw('DELETE', `/decisions/${id}/withdrawal`)).body.error.code).toBe('closed')
  expect(await t.fausto.history()).toMatchObject([{ state: 'withdrawn', outcome: { reason: 'Ne abbiamo parlato' } }])
})

test('azioni nello stesso istante: ne vince una sola', async () => {
  for (let i = 0; i < 8; i++) {
    const id = await ask(t.matteo, t.fausto, { question: `Domanda ${i}?` })
    const r = await Promise.all([
      t.fausto.raw('PUT', `/decisions/${id}/answer`, { option: 0 }),
      t.matteo.raw('PUT', `/decisions/${id}/answer`, { option: 1 }),
      t.matteo.raw('PUT', `/decisions/${id}/withdrawal`, {}),
      t.fausto.raw('POST', `/decisions/${id}/pass`, { to: t.sara.id }),
    ])
    const closing = r.slice(0, 3).filter(x => x.status === 200)
    expect(closing).toHaveLength(1)
    const n = await e.ctx.db.query(`select 1 from notifications where decision_id = $1 and type in ('answered', 'withdrawn')`, [id])
    expect(n.rowCount).toBe(1)
  }
})

test('storico a pagine, senza salti né ripetizioni', async () => {
  const ids: string[] = []
  for (let i = 0; i < 7; i++) { ids.push(await ask(t.matteo, t.fausto, { question: `Domanda ${i}?` })); if (i % 2) e.pass(5) }
  const got: string[] = []
  let cursor = ''
  do {
    const p = await t.matteo.ok<{ decisions: { id: string }[]; next_cursor: string | null }>('GET', `/decisions/history?limit=3${cursor && `&cursor=${cursor}`}`)
    got.push(...p.decisions.map(d => d.id))
    cursor = p.next_cursor ?? ''
  } while (cursor)
  expect(got).toHaveLength(7)
  expect(new Set(got)).toEqual(new Set(ids))
  expect((await t.matteo.raw('GET', '/decisions/history?cursor=zzz')).status).toBe(400)
})

test('chi lascia l’organizzazione non blocca nessuno', async () => {
  const toSara = await ask(t.matteo, t.sara)
  const fromSara = await ask(t.sara, t.fausto, { question: 'Prenotiamo Milano?' })
  const settling = await ask(t.matteo, t.sara, { question: 'Rinnoviamo?' })
  await t.sara.ok('PUT', `/decisions/${settling}/answer`, { option: 0 })
  await e.flush()
  expect((await t.fausto.raw('DELETE', `/people/${t.sara.id}`)).status).toBe(403)
  await t.matteo.ok('DELETE', `/people/${t.sara.id}`)
  const sent = await e.flush()
  expect(sent.map(m => m.title).sort()).toEqual(['La richiesta è tornata a te', 'Sara ha ritirato la richiesta', 'Sara ha scelto: Sì'])
  expect(await t.matteo.todo()).toMatchObject([{ id: toSara, path: [{ from: { name: 'Sara' }, to: { name: 'Matteo' } }] }])
  expect(await t.fausto.ok('GET', `/decisions/${fromSara}`)).toMatchObject({ state: 'withdrawn' })
  expect((await t.sara.raw('GET', '/decisions/todo')).body.error.code).toBe('no_organization')
  expect((await t.sara.raw('POST', `/invites/${t.invite}/accept`)).status).toBe(410)
})

test('eliminare l’account toglie i dati e passa la proprietà', async () => {
  const id = await ask(t.matteo, t.fausto)
  await t.fausto.ok('PUT', `/decisions/${id}/answer`, { option: 0 })
  e.pass(60_000)
  await t.matteo.ok('DELETE', '/me')
  expect((await t.matteo.raw('GET', '/me')).status).toBe(401)
  expect(await t.fausto.history()).toMatchObject([{ requester: { name: 'Utente eliminato' } }])
  expect(await t.fausto.ok('GET', '/me')).toMatchObject({ organization: { is_owner: true } })
  const left = await e.ctx.db.query(`select 1 from users where email like 'matteo%' or name = 'Matteo'`)
  expect(left.rowCount).toBe(0)
  await t.fausto.ok('DELETE', '/me')
  await t.sara.ok('DELETE', '/organization/membership')
  expect((await e.ctx.db.query('select 1 from organizations')).rowCount).toBe(0)
})

test('un promemoria al giorno, raggruppato, in orario di lavoro', async () => {
  await ask(t.matteo, t.fausto)
  await ask(t.sara, t.fausto, { question: 'Altra domanda?' })
  await e.flush()
  expect(await queueReminders(e.ctx)).toBe(0) // appena arrivate
  e.setClock('2026-12-25T08:59:00Z') // 9:59 di venerdì in Italia
  expect(await queueReminders(e.ctx)).toBe(0)
  e.setClock('2026-12-25T09:00:00Z')
  expect((await Promise.all([queueReminders(e.ctx), queueReminders(e.ctx)])).sort()).toEqual([0, 1])
  expect(await e.flush()).toMatchObject([{ to: 'ExponentPushToken[Fausto]', body: 'Ci sono ancora 2 scelte che aspettano te', channelId: 'reminders' }])
  e.setClock('2026-12-26T10:00:00Z') // sabato
  expect(await queueReminders(e.ctx)).toBe(0)
  e.setClock('2026-12-28T17:00:00Z') // lunedì alle 18
  expect(await queueReminders(e.ctx)).toBe(0)
  e.setClock('2026-12-29T10:00:00Z')
  await t.fausto.ok('PATCH', '/me', { reminders: false })
  expect(await queueReminders(e.ctx)).toBe(0)
  await t.fausto.ok('PATCH', '/me', { reminders: true, timezone: 'America/New_York' })
  expect(await queueReminders(e.ctx)).toBe(0)
  expect((await t.fausto.raw('PATCH', '/me', { timezone: 'Marte/Base' })).status).toBe(400)
})

test('una notifica non riuscita si ritenta, un telefono sparito si toglie', async () => {
  const id = await ask(t.matteo, t.fausto)
  e.fake.reply = () => { throw new Error('Expo non risponde') }
  expect(await e.flush()).toEqual([])
  e.fake.reply = undefined
  e.pass(5000)
  expect(await e.flush()).toHaveLength(1)
  const ticket = (await e.ctx.db.query('select id from push_tickets')).rows[0].id
  e.fake.receiptsBy[ticket] = { status: 'error', details: { error: 'DeviceNotRegistered' } }
  e.pass(16 * 60_000)
  await checkReceipts(e.ctx, e.fake)
  expect((await e.ctx.db.query(`select 1 from devices where token like '%Fausto%'`)).rowCount).toBe(0)
  await t.fausto.ok('PUT', `/decisions/${id}/answer`, { option: 0 })
  e.fake.reply = ms => ms.map(() => ({ status: 'error', details: { error: 'DeviceNotRegistered' } }))
  e.pass(60_000)
  await e.flush()
  expect((await e.ctx.db.query('select 1 from devices')).rowCount).toBe(1)
})

test('il contenuto delle notifiche si può nascondere', async () => {
  e.ctx.config.PUSH_SHOW_CONTENT = 'no'
  const id = await ask(t.matteo, t.fausto)
  const [m] = await e.flush()
  expect(m).toMatchObject({ title: 'Matteo ti chiede di decidere', body: 'Tocca per leggerla' })
  expect(m).not.toHaveProperty('categoryId')
  await t.fausto.ok('PUT', `/decisions/${id}/answer`, { option: 0, reason: 'segreto' })
  e.pass(60_000)
  expect(JSON.stringify(await e.flush())).not.toMatch(/segreto|sconto|Sì/)
})
