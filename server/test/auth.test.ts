import { afterEach, beforeEach, expect, test } from 'vitest'
import { setup, type Env } from './helpers.js'

let e: Env
beforeEach(async () => { e = await setup() })
afterEach(() => e.close())

const wrong = (c: string) => (c === '000000' ? '111111' : '000000')

test('ingresso: codice monouso, limitato e con scadenza', async () => {
  const { body } = await e.call(null, 'POST', '/auth/code', { email: ' Fausto@Example.com ' })
  const code = e.lastCode()
  const verify = (c: string, id = body.login_id) => e.call(null, 'POST', '/auth/verify', { login_id: id, code: c })
  expect((await verify(wrong(code))).body.error.code).toBe('wrong_code')
  const both = await Promise.all([verify(code), verify(code)])
  expect(both.map(r => r.status).sort()).toEqual([200, 400])
  expect(both.find(r => r.status === 200)!.body.me).toMatchObject({ email: 'fausto@example.com', name: null, organization: null })

  const second = (await e.call(null, 'POST', '/auth/code', { email: 'fausto@example.com' })).body.login_id
  const c2 = e.lastCode()
  for (let i = 0; i < 5; i++) await verify(wrong(c2), second)
  expect((await verify(c2, second)).status).toBe(400)

  const third = (await e.call(null, 'POST', '/auth/code', { email: 'fausto@example.com' })).body.login_id
  e.pass(10 * 60_000)
  expect((await verify(e.lastCode(), third)).status).toBe(400)

  for (let i = 0; i < 2; i++) await e.call(null, 'POST', '/auth/code', { email: 'fausto@example.com' })
  const blocked = await e.call(null, 'POST', '/auth/code', { email: 'fausto@example.com' })
  expect(blocked.status).toBe(429)
  expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0)
})

test('dati non validi e accessi senza token', async () => {
  expect((await e.call(null, 'GET', '/me')).body.error.code).toBe('unauthorized')
  expect((await e.call('dls_finto', 'GET', '/decisions/todo')).status).toBe(401)
  expect((await e.call(null, 'POST', '/auth/code', { email: 'no' })).body.error.message).toBe('Controlla l’indirizzo email.')
  const p = await e.login('nuovo@example.com')
  expect((await p.raw('GET', '/people')).body.error.code).toBe('no_organization')
  expect((await p.raw('POST', '/organization', { name: 'X' })).body.error.message).toBe('Prima scrivi il tuo nome.')
  expect((await p.raw('PATCH', '/me', { reminder_hour: 22 })).status).toBe(400)
  expect((await e.app.request('/v1/auth/code', { method: 'POST', body: '{' })).status).toBe(400)
})

test('inviti: pagina, ingresso, revoca e scadenza', async () => {
  const { matteo, fausto, invite } = await e.team()
  expect((await e.call(null, 'GET', `/invites/${invite}`)).body).toEqual({ organization: 'Softboom', invited_by: 'Matteo' })
  const html = await (await e.app.request(`/i/${invite}`)).text()
  expect(html).toContain(`dlist://invite/${invite}?server=https%3A%2F%2Fd-list.test`)
  expect((await fausto.raw('POST', `/invites/${invite}/accept`)).body.error.code).toBe('already_in_organization')
  expect((await fausto.ok<{ people: { name: string }[] }>('GET', '/people')).people.map(p => p.name)).toEqual(['Fausto', 'Matteo', 'Sara'])
  const second = await matteo.ok<{ id: string; url: string }>('POST', '/invites')
  await fausto.ok('DELETE', `/invites/${second.id}`)
  expect((await e.app.request(new URL(second.url).pathname)).status).toBe(410)
  e.pass(7 * 86_400_000)
  expect((await e.call(null, 'GET', `/invites/${invite}`)).status).toBe(410)
})

test('un nome con codice HTML resta testo nella pagina di invito', async () => {
  const p = await e.login('x@example.com')
  await p.ok('PATCH', '/me', { name: '<script>alert(1)</script>' })
  await p.ok('POST', '/organization', { name: 'A&B' })
  const { url } = await p.ok<{ url: string }>('POST', '/invites')
  const html = await (await e.app.request(new URL(url).pathname)).text()
  expect(html).not.toContain('<script>')
})

test('uscire toglie il telefono dalle notifiche', async () => {
  const { fausto } = await e.team()
  await fausto.ok('POST', '/auth/logout')
  expect((await fausto.raw('GET', '/me')).status).toBe(401)
  expect((await e.ctx.db.query(`select 1 from devices where token like '%Fausto%'`)).rowCount).toBe(0)
})
