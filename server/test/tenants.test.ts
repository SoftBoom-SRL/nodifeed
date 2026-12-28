import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { PUSH_PROJECT } from '../src/brand.js'
import { createDecision } from '../src/decisions.js'
import { createPush, PushRejected, type PushMessage } from '../src/push.js'
import { newToken, sha256 } from '../src/util.js'
import { setup, URL_BASE, type Env, type Person } from './helpers.js'

let e: Env
beforeEach(async () => { e = await setup() })
afterEach(async () => { vi.unstubAllGlobals(); await e.close() })

const orgOf = async (p: Person) => (await p.ok<{ organization: { id: string } }>('GET', '/me')).organization.id
const ask = async (from: Person, to: Person, question = 'Va bene?') =>
  (await createDecision(e.ctx, { id: from.id, org_id: await orgOf(from) }, { to: to.id, question, context: 'riservato', options: null, source: 'Claude' })).decision.id

/** Due aziende separate, ognuna con due persone e una richiesta aperta. */
async function two() {
  const make = async (boss: string, colleague: string) => {
    const a = await e.person(boss)
    const { url, id: invite } = await a.ok<{ url: string; id: string }>('POST', '/invites')
    const b = await e.person(colleague, url.split('/').at(-1)!)
    return { boss: a, colleague: b, invite, decision: await ask(a, b, `Domanda di ${boss}?`) }
  }
  return { red: await make('Rosa', 'Rino'), blue: await make('Bianca', 'Bruno') }
}

test('dall’app non si vede e non si tocca nulla di un’altra azienda', async () => {
  const { red, blue } = await two()
  for (const p of [red.boss, red.colleague]) {
    const seen = JSON.stringify([await p.ok('GET', '/people'), await p.ok('GET', '/me'), await p.todo(), await p.history()])
    expect(seen).not.toMatch(/Bianca|Bruno/)
    const d = `/decisions/${blue.decision}`
    const tries: [string, string, unknown?][] = [
      ['GET', d], ['PUT', `${d}/answer`, { option: 0 }], ['DELETE', `${d}/answer`], ['POST', `${d}/pass`, { to: p.id }],
      ['DELETE', `${d}/pass`], ['PUT', `${d}/withdrawal`, {}], ['DELETE', `${d}/withdrawal`],
      ['PUT', `/people/${blue.colleague.id}/block`], ['POST', '/reports', { person: blue.colleague.id, category: 'spam' }],
      ['POST', '/reports', { person: p === red.boss ? red.colleague.id : red.boss.id, decision: blue.decision, category: 'spam' }],
      ['DELETE', `/invites/${blue.invite}`],
    ]
    for (const [method, path, body] of tries) expect([method, path, (await p.raw(method, path, body)).status]).toEqual([method, path, 404])
  }
  // Nemmeno chi ha creato un'azienda può agire sulle persone di un'altra
  expect((await red.boss.raw('DELETE', `/people/${blue.colleague.id}`)).status).toBe(404)
  expect((await red.boss.raw('POST', `/people/${blue.colleague.id}/access-link`)).status).toBe(404)
  // Una richiesta propria non può uscire dall'azienda
  expect((await red.colleague.raw('POST', `/decisions/${red.decision}/pass`, { to: blue.colleague.id })).status).toBe(404)
  await expect(ask(red.boss, blue.colleague)).rejects.toThrow('non è nell’organizzazione')
  expect(await blue.colleague.todo()).toMatchObject([{ id: blue.decision, state: 'waiting' }])
})

test('Claude e ChatGPT vedono solo l’azienda di chi li ha collegati', async () => {
  const { red, blue } = await two()
  const token = newToken('dla')
  await e.ctx.db.query(`insert into oauth_clients (id, name, redirect_uris, created_at) values ('c', 'Claude', '[]', now())`)
  await e.ctx.db.query(
    `insert into oauth_tokens (hash, kind, family, client_id, user_id, expires_at, connected_at) values ($1, 'access', gen_random_uuid(), 'c', $2, $3, $3)`,
    [sha256(token), red.boss.id, new Date(e.ctx.now().getTime() + 3_600_000)])
  const client = new Client({ name: 'test', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL(`${URL_BASE}/mcp`), {
    fetch: async (u, i) => e.app.request(String(u), i as RequestInit),
    requestInit: { headers: { authorization: `Bearer ${token}` } },
  }))
  const call = (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: args })
  await blue.colleague.ok('PUT', `/decisions/${blue.decision}/answer`, { option: 0 })
  e.pass(60_000)
  const all = [await call('list_people'), await call('list_sent_decisions', { status: 'all' }), await call('check_inbox')]
  expect(JSON.stringify(all)).not.toMatch(/Bianca|Bruno/)
  expect(JSON.stringify(all)).toContain('Rino')
  for (const to of ['Bruno', blue.colleague.id]) {
    const r = await call('send_decision', { to, question: 'Va bene?' })
    expect(r.isError).toBe(true)
    expect(JSON.stringify(r)).not.toContain('Bianca')
  }
  expect((await call('withdraw_decision', { id: blue.decision })).isError).toBe(true)
  expect((await call('mark_inbox_read', { ids: [blue.decision] })).structuredContent).toEqual({ marked: 0 })
})

test('le notifiche di due aziende vanno ognuna alle sue persone', async () => {
  await two()
  expect((await e.flush()).map(m => [m.to, m.title, m.body]).sort()).toEqual([
    ['ExponentPushToken[Bruno]', 'Bianca ti chiede di decidere', 'Domanda di Bianca?'],
    ['ExponentPushToken[Rino]', 'Rosa ti chiede di decidere', 'Domanda di Rosa?'],
  ])
})

const TOKEN = (n: string) => `ExponentPushToken[${n}]`
const tokens = async () => (await e.ctx.db.query('select token from devices order by token')).rows.map(r => r.token)
/** Come Expo: se nel gruppo c'è qualcosa che non va, rifiuta tutto il gruppo. */
const rejecting = (bad: string, byProject?: Record<string, string[]>) => {
  const delivered: PushMessage[] = []
  e.fake.reply = ms => {
    if (ms.some(m => m.to === bad)) throw new PushRejected('rifiutato', byProject)
    delivered.push(...ms)
    return ms.map(m => ({ status: 'ok', id: m.to }))
  }
  return delivered
}

test('il telefono di un’altra app si toglie e non ferma le notifiche delle altre aziende', async () => {
  await two()
  const delivered = rejecting(TOKEN('Rino'), { [PUSH_PROJECT]: [TOKEN('Bruno')], '@altro/app': [TOKEN('Rino')] })
  await e.flush()
  expect(delivered.map(m => m.to)).toEqual([TOKEN('Bruno')])
  expect(await tokens()).toEqual([TOKEN('Bianca'), TOKEN('Bruno'), TOKEN('Rosa')])
  expect((await e.ctx.db.query('select 1 from notifications where done_at is null')).rowCount).toBe(0)
})

test('un messaggio rifiutato senza spiegazioni non ferma gli altri', async () => {
  await two()
  const delivered = rejecting(TOKEN('Rino'))
  await e.flush()
  expect(delivered.map(m => m.to)).toEqual([TOKEN('Bruno')])
  expect(await tokens()).toHaveLength(4)
  expect((await e.ctx.db.query('select 1 from notifications where done_at is null')).rowCount).toBe(0)
})

test('le risposte di Expo: cosa si divide e cosa si ritenta', async () => {
  const push = createPush({ ...e.ctx.config, PUSH: 'expo' })
  const reply = (status: number, body: unknown) => vi.stubGlobal('fetch', async () => new Response(JSON.stringify(body), { status }))
  const details = { [PUSH_PROJECT]: ['a'], '@altro/app': ['b'] }
  reply(400, { errors: [{ code: 'PUSH_TOO_MANY_EXPERIENCE_IDS', message: 'x', details }] })
  await expect(push.send([])).rejects.toMatchObject({ byProject: details })
  reply(400, { errors: [{ code: 'VALIDATION_ERROR', message: 'x' }] })
  await expect(push.send([])).rejects.toBeInstanceOf(PushRejected)
  for (const status of [429, 401, 503]) {
    reply(status, {})
    await expect(push.send([])).rejects.not.toBeInstanceOf(PushRejected)
  }
})
