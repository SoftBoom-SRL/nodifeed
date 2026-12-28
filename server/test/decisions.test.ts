import { afterEach, beforeEach, expect, test } from 'vitest'
import { createDecision, currentId } from '../src/decisions.js'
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
  expect(await t.fausto.todo()).toMatchObject([{ id, can: ['answer', 'reply', 'pass'], state: 'waiting' }])

  const a = await t.fausto.ok('PUT', `/decisions/${id}/answer`, { option: 0, reason: 'Cliente storico' })
  expect(a).toMatchObject({ state: 'closing', outcome: { option: 0, by: { name: 'Fausto' } }, can: ['answer', 'reply', 'undo_answer'], undo: { what: 'answer', remaining_ms: 60_000 } })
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
  expect(await t.matteo.todo()).toMatchObject([{ can: ['answer', 'pass', 'withdraw', 'edit'] }])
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
  const left = await e.ctx.db.query(`select 1 from users where name = 'Matteo'`)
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

const edited = (extra: object = {}) => ({ question: 'Quale modello usiamo nel 2027?', context: 'Per tutti.', options: ['Claude', 'Gemini', 'GPT'].map(label => ({ label, detail: '' })), ...extra })

test('chi ha chiesto modifica la domanda, e una risposta alla versione vecchia non vale', async () => {
  const id = await ask(t.matteo, t.fausto, MODELS)
  await e.flush()
  e.pass(5_000)
  const d = await t.matteo.ok('PUT', `/decisions/${id}/question`, edited())
  expect(d).toMatchObject({
    question: 'Quale modello usiamo nel 2027?', context: 'Per tutti.', state: 'waiting', edited: { first_id: id }, can: ['answer', 'withdraw', 'edit'],
    options: [{ label: 'Claude', recommended: true }, { label: 'Gemini', recommended: false }, { label: 'GPT', recommended: false }],
  })
  expect(d.id).not.toBe(id)
  // La notifica nuova sostituisce quella con cui la domanda era arrivata
  expect(await e.flush()).toMatchObject([{ to: 'ExponentPushToken[Fausto]', title: 'Matteo ha modificato la domanda', body: 'Quale modello usiamo nel 2027?', collapseId: `request:${id}`, data: { type: 'edited', decision_id: d.id }, badge: 1 }])

  const late = await t.fausto.raw('PUT', `/decisions/${id}/answer`, { option: 1 })
  expect(late).toMatchObject({ status: 409, body: { error: { code: 'closed', message: 'La domanda è stata modificata. Rileggila prima di continuare.' } } })
  expect((await t.matteo.raw('PUT', `/decisions/${id}/withdrawal`, {})).status).toBe(409)
  expect(await t.fausto.todo()).toMatchObject([{ id: d.id, edited: { first_id: id } }])
  expect((await t.matteo.history()).map(x => x.id)).toEqual([d.id])
  expect(await t.fausto.history()).toEqual([])

  await t.fausto.ok('PUT', `/decisions/${d.id}/answer`, { option: 1 })
  e.pass(60_000)
  expect(await e.flush()).toMatchObject([{ title: 'Fausto ha scelto: Gemini' }])
})

test('ripetere la stessa modifica non crea doppioni, e da più modifiche resta una sola richiesta', async () => {
  const id = await ask(t.matteo, t.fausto, MODELS)
  const first = await t.matteo.ok('PUT', `/decisions/${id}/question`, edited())
  expect((await t.matteo.ok('PUT', `/decisions/${id}/question`, edited())).id).toBe(first.id)
  expect((await t.matteo.ok('PUT', `/decisions/${first.id}/question`, edited())).id).toBe(first.id)
  expect((await t.matteo.raw('PUT', `/decisions/${id}/question`, edited({ context: 'Altro' }))).status).toBe(409)
  const last = await t.matteo.ok('PUT', `/decisions/${first.id}/question`, edited({ context: '' }))
  expect(last.edited!.first_id).toBe(id)
  expect(await currentId(e.ctx, id)).toBe(last.id)
  // La prima notifica non era ancora partita: arriva solo l'ultima versione
  expect(await e.flush()).toMatchObject([{ data: { type: 'edited', decision_id: last.id } }])
  expect(await t.fausto.todo()).toHaveLength(1)
  expect(await t.matteo.history()).toHaveLength(1)
})

test('modifica solo chi ha chiesto, finché nessuno ha risposto, e i passaggi restano', async () => {
  const id = await ask(t.matteo, t.fausto)
  expect((await t.fausto.raw('PUT', `/decisions/${id}/question`, { question: 'Altro?', context: '' })).status).toBe(403)
  expect((await t.sara.raw('PUT', `/decisions/${id}/question`, { question: 'Altro?', context: '' })).status).toBe(404)
  expect((await t.matteo.raw('PUT', `/decisions/${id}/question`, edited())).status).toBe(400)
  await t.fausto.ok('POST', `/decisions/${id}/pass`, { to: t.sara.id })
  await e.flush()
  const d = await t.matteo.ok('PUT', `/decisions/${id}/question`, { question: 'Diamo il 15%?', context: '' })
  expect(d).toMatchObject({ assignee: { name: 'Sara' }, path: [{ from: { name: 'Fausto' } }], options: [{ label: 'Sì' }, { label: 'No' }] })
  expect(await e.flush()).toMatchObject([{ to: 'ExponentPushToken[Sara]', categoryId: 'yes_no', collapseId: `passed:${id}` }])
  // Il minuto per annullare il passaggio vale anche sulla versione nuova
  expect(await t.fausto.history()).toMatchObject([{ id: d.id, can: ['undo_pass'] }])
  await t.sara.ok('PUT', `/decisions/${d.id}/answer`, { option: 0 })
  expect((await t.matteo.raw('PUT', `/decisions/${d.id}/question`, { question: 'Diamo il 20%?', context: '' })).status).toBe(409)
  e.pass(60_000)
  expect((await t.matteo.raw('PUT', `/decisions/${d.id}/question`, { question: 'Diamo il 20%?', context: '' })).status).toBe(409)
})

test('risposta e modifica nello stesso momento: ne passa una sola', async () => {
  const id = await ask(t.matteo, t.fausto)
  const all = await Promise.all([
    t.fausto.raw('PUT', `/decisions/${id}/answer`, { option: 0 }),
    t.matteo.raw('PUT', `/decisions/${id}/question`, { question: 'Diamo il 15%?', context: '' }),
  ])
  expect(all.map(r => r.status).sort()).toEqual([200, 409])
})

test('una modifica con opzioni non valide si rifiuta con un messaggio chiaro', async () => {
  const id = await ask(t.matteo, t.fausto, MODELS)
  const send = async (labels: string[]) =>
    (await t.matteo.raw('PUT', `/decisions/${id}/question`, edited({ options: labels.map(label => ({ label })) }))).body.error?.message
  expect(await send(['Una'])).toBe('Servono almeno due opzioni.')
  expect(await send(['Una', 'una'])).toBe('Due opzioni hanno lo stesso testo.')
  expect(await send(['Una', ' '])).toBe('Scrivi il testo di ogni opzione.')
})

test('chi deve decidere risponde a parole, senza scegliere, e può ripensarci entro il minuto', async () => {
  const id = await ask(t.matteo, t.fausto)
  await e.flush()
  expect((await t.fausto.todo())[0]!.can).toEqual(['answer', 'reply', 'pass'])
  expect((await t.fausto.raw('PUT', `/decisions/${id}/reply`, { text: ' ' })).body.error.message).toBe('Scrivi la risposta.')
  expect((await t.matteo.raw('PUT', `/decisions/${id}/reply`, { text: 'Rispondo io' })).status).toBe(403)

  const d = await t.fausto.ok('PUT', `/decisions/${id}/reply`, { text: 'Se ne occupa già il commerciale' })
  expect(d).toMatchObject({ state: 'closing', outcome: { type: 'replied', option: null, reason: 'Se ne occupa già il commerciale' }, undo: { what: 'answer' }, can: ['answer', 'reply', 'undo_answer'] })
  expect(await t.matteo.history()).toMatchObject([{ state: 'closing', outcome: null, can: [] }])
  expect(await t.fausto.ok('DELETE', `/decisions/${id}/answer`)).toMatchObject({ state: 'waiting', outcome: null })

  // Dalla scelta al testo e ritorno: il minuto e la notifica restano gli stessi
  await t.fausto.ok('PUT', `/decisions/${id}/answer`, { option: 0 })
  e.pass(30_000)
  expect(await t.fausto.ok('PUT', `/decisions/${id}/reply`, { text: 'Per quanti anni?' })).toMatchObject({ outcome: { type: 'replied' }, undo: { remaining_ms: 30_000 } })
  expect(await t.fausto.ok('PUT', `/decisions/${id}/answer`, { option: 1 })).toMatchObject({ outcome: { type: 'answered', option: 1 } })
  await t.fausto.ok('PUT', `/decisions/${id}/reply`, { text: 'Per quanti anni?' })
  e.pass(30_000)
  expect(await e.flush()).toMatchObject([{ to: 'ExponentPushToken[Matteo]', title: 'Fausto ti ha risposto', body: expect.stringMatching(/^“Per quanti anni\?”\n/), data: { type: 'answered', decision_id: id } }])
  expect(await t.fausto.ok('PUT', `/decisions/${id}/reply`, { text: 'Per quanti anni?' })).toMatchObject({ state: 'replied', can: [] })
  expect((await t.fausto.raw('PUT', `/decisions/${id}/reply`, { text: 'Altro' })).status).toBe(409)
  expect((await t.fausto.raw('PUT', `/decisions/${id}/answer`, { option: 0 })).status).toBe(409)
  expect((await t.fausto.raw('DELETE', `/decisions/${id}/answer`)).status).toBe(409)
  expect((await t.matteo.raw('PUT', `/decisions/${id}/withdrawal`, {})).status).toBe(409)
})

test('chi decide al posto dell’altro deve scegliere', async () => {
  const id = await ask(t.matteo, t.fausto)
  expect(await t.matteo.ok('PUT', `/decisions/${id}/answer`, { option: 0 })).toMatchObject({ can: ['answer', 'undo_answer'] })
  expect((await t.matteo.raw('PUT', `/decisions/${id}/reply`, { text: 'Ci penso' })).status).toBe(403)
})

test('dopo una risposta scritta chi ha chiesto chiarisce la domanda, che torna alla stessa persona', async () => {
  const id = await ask(t.matteo, t.fausto)
  await t.fausto.ok('PUT', `/decisions/${id}/reply`, { text: 'Per quanti anni?' })
  const clear = { question: 'Diamo il 10% per due anni?', context: '' }
  expect((await t.matteo.raw('PUT', `/decisions/${id}/question`, clear)).status).toBe(409) // il minuto non è finito
  e.pass(60_000)
  await e.flush()
  expect(await t.matteo.history()).toMatchObject([{ state: 'replied', can: ['edit'] }])
  expect((await t.fausto.raw('PUT', `/decisions/${id}/question`, clear)).status).toBe(403)

  const d = await t.matteo.ok('PUT', `/decisions/${id}/question`, clear)
  expect((await t.matteo.ok('PUT', `/decisions/${id}/question`, clear)).id).toBe(d.id)
  expect(await e.flush()).toMatchObject([{ to: 'ExponentPushToken[Fausto]', title: 'Matteo ha modificato la domanda' }])
  expect(await t.fausto.todo()).toMatchObject([{ id: d.id, state: 'waiting', edited: { first_id: id, reply: { by: { name: 'Fausto' }, text: 'Per quanti anni?' } } }])
  expect(await t.fausto.history()).toEqual([])
  expect(await t.matteo.history()).toHaveLength(1)

  // Si vede sempre l'ultima risposta scritta
  await t.fausto.ok('PUT', `/decisions/${d.id}/reply`, { text: 'E a che prezzo?' })
  e.pass(60_000)
  const last = await t.matteo.ok('PUT', `/decisions/${d.id}/question`, { ...clear, context: '1.080 € al mese.' })
  expect(last.edited).toMatchObject({ first_id: id, reply: { text: 'E a che prezzo?' } })
  expect((await t.matteo.ok('GET', `/decisions/${id}`)).can).toEqual([])
})

test('non si rimanda una domanda a chi è uscito o ha bloccato chi chiede', async () => {
  const clear = { question: 'Più chiara?', context: '' }
  const [a, b] = [await ask(t.matteo, t.fausto), await ask(t.matteo, t.sara)]
  await t.fausto.ok('PUT', `/decisions/${a}/reply`, { text: 'Non serve più' })
  await t.sara.ok('PUT', `/decisions/${b}/reply`, { text: 'Non serve più' })
  e.pass(60_000)
  await t.fausto.ok('PUT', `/people/${t.matteo.id}/block`)
  await t.sara.ok('DELETE', '/organization/membership')
  expect((await t.matteo.raw('PUT', `/decisions/${a}/question`, clear)).status).toBe(403)
  expect((await t.matteo.raw('PUT', `/decisions/${b}/question`, clear)).status).toBe(404)
})
