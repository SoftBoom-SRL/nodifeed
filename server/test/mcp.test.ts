import { createHash, randomBytes } from 'node:crypto'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { redirectMatches, validRedirect } from '../src/oauth.js'
import { setup, URL_BASE, type Env, type Person } from './helpers.js'

let e: Env
beforeEach(async () => { e = await setup() })
afterEach(() => e.close())

const CALLBACK = 'https://claude.ai/api/mcp/auth_callback'
const verifier = randomBytes(32).toString('base64url')
const challenge = createHash('sha256').update(verifier).digest('base64url')
const post = (path: string, body: Record<string, string>) => e.app.request(path, { method: 'POST', body: new URLSearchParams(body) })
const field = (html: string, name: string) => new RegExp(`name="${name}" value="([^"]*)"`).exec(html)![1]!

const register = async (name = 'Claude', uri = CALLBACK) => (await (await e.app.request('/oauth/register', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: name, redirect_uris: [uri] }),
})).json() as { client_id: string }).client_id

const authorizeUrl = (client_id: string, extra: Record<string, string> = {}) => `/oauth/authorize?${new URLSearchParams({
  client_id, redirect_uri: CALLBACK, response_type: 'code', state: 'abc', code_challenge: challenge, code_challenge_method: 'S256', resource: `${URL_BASE}/mcp`, ...extra,
})}`

async function consent(client_id: string, who: Person) {
  const html = await (await e.app.request(authorizeUrl(client_id))).text()
  const { code } = await who.ok<{ code: string }>('POST', '/me/connect-code')
  return post('/oauth/approve', { request: field(html, 'request'), code: code.toLowerCase().replace('-', ' ') })
}
async function connect(who: Person, name = 'Claude') {
  const client_id = await register(name)
  const to = new URL((await consent(client_id, who)).headers.get('location')!)
  const code = to.searchParams.get('code')!
  const token = (extra: Record<string, string> = {}) =>
    post('/oauth/token', { grant_type: 'authorization_code', client_id, code, redirect_uri: CALLBACK, code_verifier: verifier, ...extra })
  return { client_id, to, token }
}
async function mcp(who: Person, name?: string) {
  const { token } = await connect(who, name)
  const { access_token } = await (await token()).json() as { access_token: string }
  const client = new Client({ name: 'test', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL(`${URL_BASE}/mcp`), {
    fetch: async (u, i) => e.app.request(String(u), i as RequestInit),
    requestInit: { headers: { authorization: `Bearer ${access_token}` } },
  }))
  return async (tool: string, args: object = {}) => {
    const r = await client.callTool({ name: tool, arguments: args as Record<string, unknown> })
    return { error: r.isError ?? false, text: (r.content as { text: string }[])[0]!.text, data: r.structuredContent as any, client }
  }
}

test('giro completo: Claude manda, Fausto risponde, Claude legge la inbox', async () => {
  const { matteo, fausto } = await e.team()
  const call = await mcp(matteo)
  const sent = await call('send_decision', { to: 'fausto', question: 'Quale modello usiamo?', options: [{ label: 'Claude', recommended: true }, { label: 'GPT' }] })
  expect(sent).toMatchObject({ error: false, data: { already_sent: false } })
  const id = sent.data.decision.id
  expect((await call('send_decision', { to: 'Fausto', question: 'Quale modello usiamo?', options: [{ label: 'Claude', recommended: true }, { label: 'GPT' }] })).data).toMatchObject({ already_sent: true, decision: { id } })
  expect(await e.flush()).toHaveLength(1)
  expect(await fausto.todo()).toMatchObject([{ id, source: 'Claude', kind: 'choice', options: [{ recommended: true }, {}] }])

  await fausto.ok('PUT', `/decisions/${id}/answer`, { option: 1, reason: 'Costa meno' })
  // Nel minuto il modello non sa ancora niente, nemmeno che qualcuno ha risposto
  expect((await call('check_inbox')).data).toEqual({ answers: [] })
  expect((await call('list_sent_decisions')).data.decisions).toMatchObject([{ status: 'in_attesa', answer: null, decided_by: null }])
  e.pass(60_000)
  expect((await call('check_inbox')).data.answers).toMatchObject([{ id, answer: 'GPT', decided_by: 'Fausto', reason: 'Costa meno' }])
  expect((await call('mark_inbox_read', { ids: [id] })).data).toEqual({ marked: 1 })
  expect((await call('check_inbox')).data).toEqual({ answers: [] })
})

test('un nome assente o ambiguo non invia nulla', async () => {
  const { matteo, invite } = await e.team()
  await e.person('Fausto Bianchi', invite)
  const call = await mcp(matteo, 'ChatGPT')
  const q = { question: 'Va bene?' }
  expect(await call('send_decision', { to: 'Giulia', ...q })).toMatchObject({ error: true, text: expect.stringContaining('non è nell’organizzazione') })
  expect(await call('send_decision', { to: 'Fausto', ...q })).toMatchObject({ error: true, text: expect.stringMatching(/più di una persona[^]*- Fausto \(id[^]*- Fausto Bianchi \(id/) })
  expect((await e.ctx.db.query('select 1 from decisions')).rowCount).toBe(0)
  expect((await call('send_decision', { to: 'fausto bianchi', ...q })).error).toBe(false)
  expect((await e.ctx.db.query('select source from decisions')).rows).toEqual([{ source: 'ChatGPT' }])
})

test('gli strumenti sono quelli del contratto e nessuno risponde al posto delle persone', async () => {
  const { matteo, sara } = await e.team()
  const call = await mcp(matteo)
  const { client, data } = await call('list_people')
  expect(data.people).toHaveLength(3)
  expect((await client.listTools()).tools.map(t => t.name).sort()).toEqual(
    ['check_inbox', 'list_people', 'list_sent_decisions', 'mark_inbox_read', 'send_decision', 'withdraw_decision'])
  // Una richiesta di altri non si può ritirare né scoprire
  const other = await mcp(sara)
  const { id } = (await other('send_decision', { to: 'Fausto', question: 'Va bene?' })).data.decision
  expect(await call('withdraw_decision', { id })).toMatchObject({ error: true, text: 'Non trovato.' })
  expect((await other('withdraw_decision', { id })).error).toBe(false)
  await sara.ok('DELETE', '/organization/membership')
  expect(await other('list_people')).toMatchObject({ error: true, text: 'Prima entra in un’organizzazione.' })
})

test('troppe richieste in un’ora si fermano, e dopo un’ora ripartono', async () => {
  const { matteo } = await e.team()
  const call = await mcp(matteo)
  const send = (i: number) => call('send_decision', { to: 'Fausto', question: `Domanda ${i}?` })
  for (let i = 0; i < 60; i++) expect((await send(i)).error).toBe(false)
  expect(await send(60)).toMatchObject({ error: true, text: 'Troppi tentativi. Riprova più tardi.' })
  expect((await call('check_inbox')).error).toBe(false)
  expect(await e.flush()).toHaveLength(60)
  e.pass(3_600_000)
  const later = await mcp(matteo)
  expect((await later('send_decision', { to: 'Fausto', question: 'Domanda 61?' })).error).toBe(false)
})

test('OAuth: scoperta, errori e ritorno', async () => {
  const { matteo } = await e.team()
  const no = await e.app.request('/mcp', { method: 'POST', body: '{}' })
  expect(no.status).toBe(401)
  const meta = /resource_metadata="([^"]+)"/.exec(no.headers.get('www-authenticate')!)![1]!
  const resource = await (await e.app.request(new URL(meta).pathname)).json() as any
  expect(resource).toMatchObject({ resource: `${URL_BASE}/mcp`, authorization_servers: [URL_BASE] })
  expect(await (await e.app.request('/.well-known/oauth-authorization-server')).json()).toMatchObject({ issuer: URL_BASE, code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'] })

  const id = await register()
  expect((await e.app.request(authorizeUrl('finto'))).status).toBe(400)
  const evil = await e.app.request(authorizeUrl(id, { redirect_uri: 'https://evil.example/cb' }))
  expect([evil.status, evil.headers.get('location')]).toEqual([400, null])
  const plain = new URL((await e.app.request(authorizeUrl(id, { code_challenge_method: 'plain' }))).headers.get('location')!)
  expect(plain.searchParams.get('error')).toBe('invalid_request')
  const other = new URL((await e.app.request(authorizeUrl(id, { resource: 'https://altro.example/mcp' }))).headers.get('location')!)
  expect(other.searchParams.get('error')).toBe('invalid_target')

  const { to } = await connect(matteo)
  expect(to.origin + to.pathname).toBe(CALLBACK)
  expect([to.searchParams.get('state'), to.searchParams.get('iss')]).toEqual(['abc', URL_BASE])

  // Il codice dell'app vale una volta, scade e non si indovina
  const html = await (await e.app.request(authorizeUrl(id))).text()
  const approve = (code: string) => post('/oauth/approve', { request: field(html, 'request'), code })
  const old = (await matteo.ok<{ code: string }>('POST', '/me/connect-code')).code
  const { code } = await matteo.ok<{ code: string }>('POST', '/me/connect-code')
  expect((await approve(old)).status).toBe(400)
  e.pass(5 * 60_000)
  expect((await approve(code)).status).toBe(400)
})

test('un programma che si spaccia per Claude si riconosce dall’indirizzo', async () => {
  const page = async (uri: string) => (await e.app.request(authorizeUrl(await register('Claude', uri), { redirect_uri: uri }))).text()
  expect(await page('https://claude-login.example/cb')).toContain('Questo programma sta su claude-login.example')
  for (const uri of [CALLBACK, 'http://localhost:3118/callback']) expect(await page(uri)).not.toContain('Questo programma sta su')
})

test('OAuth: PKCE, codici e token di rinnovo non si riusano', async () => {
  const { matteo } = await e.team()
  const a = await connect(matteo)
  expect(await (await a.token({ code_verifier: 'sbagliato' })).json()).toEqual({ error: 'invalid_grant' })
  expect((await a.token({ client_id: await register() })).status).toBe(400)
  const t1 = await (await a.token()).json() as { access_token: string; refresh_token: string }
  const works = async (t: string) => (await e.app.request('/mcp', {
    method: 'POST', headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  })).status
  expect(await works(t1.access_token)).toBe(200)
  const refresh = async (r: string) => post('/oauth/token', { grant_type: 'refresh_token', client_id: a.client_id, refresh_token: r })
  const t2 = await (await refresh(t1.refresh_token)).json() as typeof t1
  expect((await refresh(t1.refresh_token)).status).toBe(200) // due rinnovi quasi insieme
  e.pass(3_600_000)
  expect(await works(t1.access_token)).toBe(401)
  // Un token già usato che ricompare dopo ore è stato rubato: si chiude tutto il collegamento
  expect(await (await refresh(t1.refresh_token)).json()).toEqual({ error: 'invalid_grant' })
  expect((await refresh(t2.refresh_token)).status).toBe(400)

  const b = await connect(matteo)
  const tb = await (await b.token()).json() as typeof t1
  expect((await b.token()).status).toBe(400)
  expect(await works(tb.access_token)).toBe(401)
})

test('i collegamenti si vedono e si tolgono dall’app', async () => {
  const { matteo, fausto } = await e.team()
  const call = await mcp(matteo, 'ChatGPT')
  const { connections } = await matteo.ok<{ connections: { id: string }[] }>('GET', '/connections')
  expect(connections).toMatchObject([{ name: 'ChatGPT', connected_at: expect.any(String) }])
  expect((await fausto.raw('DELETE', `/connections/${connections[0]!.id}`)).status).toBe(404)
  await matteo.ok('DELETE', `/connections/${connections[0]!.id}`)
  await expect(call('list_people')).rejects.toThrow()
})

test('indirizzi di ritorno', () => {
  expect(['https://claude.ai/x', 'http://localhost:3118/callback', 'http://127.0.0.1/callback'].every(validRedirect)).toBe(true)
  expect(['http://claude.ai/x', 'javascript:alert(1)', 'data:text/html,x', 'https://a@b.c/', 'https://a.b/#x', 'boh'].some(validRedirect)).toBe(false)
  expect(redirectMatches('http://localhost/callback', 'http://localhost:3118/callback')).toBe(true)
  expect(redirectMatches('http://localhost/callback', 'http://localhost:3118/altro')).toBe(false)
  expect(redirectMatches('https://claude.ai/a', 'https://claude.ai:8443/a')).toBe(false)
})
