import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { setup, type Env } from './helpers.js'

let e: Env
beforeEach(async () => { e = await setup() })
afterEach(() => e.close())

const tokenOf = (l: { url: string }) => l.url.split('/').at(-1)!
type Link = { url: string; expires_at: string | null }
const enter = (l: Link) => e.call(null, 'POST', '/auth/access', { token: tokenOf(l) })
const signup = (body: object) => e.call(null, 'POST', '/auth/signup', { request_id: randomUUID(), ...body })

test('si entra con un link di invito e un nome, in un solo passo', async () => {
  const { invite } = await e.team()
  const request_id = randomUUID()
  const both = await Promise.all([signup({ request_id, name: 'Giulia', invite }), signup({ request_id, name: 'Giulia', invite })])
  expect(both.map(r => r.status)).toEqual([201, 201])
  expect(both[0]!.body.me).toMatchObject({ name: 'Giulia', has_permanent_link: false, organization: { name: 'Softboom', is_owner: false } })
  expect(both[0]!.body.me).toEqual(both[1]!.body.me) // ripetere non crea una seconda persona
  e.pass(3_600_000)
  expect((await signup({ request_id, name: 'Giulia', invite })).status).toBe(400)

  expect((await signup({ name: 'Luca', invite: 'finto' })).body.error.code).toBe('invite_expired')
  expect((await signup({ name: 'Luca' })).status).toBe(400)
  expect((await signup({ name: ' ', invite })).body.error.message).toBe('Scrivi un nome.')
  expect((await e.ctx.db.query(`select 1 from users where name = 'Luca'`)).rowCount).toBe(0)
})

test('due persone con lo stesso nome non si confondono', async () => {
  const { sara, invite } = await e.team()
  const r = await signup({ name: 'fausto ', invite })
  expect(r).toMatchObject({ status: 409, body: { error: { code: 'name_taken', message: expect.stringContaining('chiedi a Matteo il link di rientro') } } })
  expect((await sara.raw('PATCH', '/me', { name: 'Fàusto' })).status).toBe(409)
  await sara.ok('PATCH', '/me', { name: 'SARA' })
  const race = await Promise.all([signup({ name: 'Anna', invite }), signup({ name: 'Anna', invite })])
  expect(race.map(x => x.status).sort()).toEqual([201, 409])
})

test('cambio telefono dal vecchio: il link vale poco e una volta sola', async () => {
  const { fausto } = await e.team()
  const link = await fausto.ok<Link>('POST', '/me/access-link')
  const html = await (await e.app.request(new URL(link.url).pathname)).text() // l'anteprima non lo consuma
  expect(html).toContain(`dlist://access/${tokenOf(link)}?server=https%3A%2F%2Fd-list.test`)
  const both = await Promise.all([enter(link), enter(link)])
  expect(both.map(r => r.status).sort()).toEqual([200, 400])
  expect(both.find(r => r.status === 200)!.body.me.id).toBe(fausto.id)
  expect((await fausto.raw('GET', '/me')).status).toBe(200)
  const late = await fausto.ok<Link>('POST', '/me/access-link')
  e.pass(600_000)
  expect((await enter(late)).body.error.code).toBe('wrong_code')
  expect((await e.app.request(new URL(late.url).pathname)).status).toBe(400)
})

test('telefono perso: lo sblocca chi ha creato l’organizzazione', async () => {
  const { matteo, fausto, sara } = await e.team()
  expect((await sara.raw('POST', `/people/${fausto.id}/access-link`)).status).toBe(403)
  const first = await matteo.ok<Link>('POST', `/people/${fausto.id}/access-link`)
  const link = await matteo.ok<Link>('POST', `/people/${fausto.id}/access-link`)
  expect((await enter(first)).status).toBe(400)
  const r = await enter(link)
  expect(r.body.me).toMatchObject({ id: fausto.id, name: 'Fausto' })
  expect((await fausto.raw('GET', '/me')).status).toBe(401)
  expect((await e.ctx.db.query(`select 1 from devices where token like '%Fausto%'`)).rowCount).toBe(0)
  // Dopo l'uscita dall'organizzazione il link non deve aprire l'account
  const again = await matteo.ok<Link>('POST', `/people/${fausto.id}/access-link`)
  await e.client(r.body.token, fausto.id).ok('DELETE', '/organization/membership')
  expect((await enter(again)).status).toBe(400)
  expect((await matteo.raw('POST', `/people/${fausto.id}/access-link`)).status).toBe(404)
})

test('link da conservare, per chi ha creato l’organizzazione', async () => {
  const { matteo } = await e.team()
  const link = await matteo.ok<Link>('POST', '/me/access-link', { permanent: true })
  expect(link.expires_at).toBeNull()
  expect(await matteo.ok('GET', '/me')).toMatchObject({ has_permanent_link: true })
  e.pass(170 * 86_400_000)
  const r = await enter(link)
  expect(r.body.me).toMatchObject({ id: matteo.id, has_permanent_link: false })
  expect((await matteo.raw('GET', '/me')).status).toBe(401)
})

test('dati non validi e accessi senza token', async () => {
  expect((await e.call(null, 'GET', '/me')).body.error.code).toBe('unauthorized')
  expect((await e.call('dls_finto', 'GET', '/decisions/todo')).status).toBe(401)
  const p = await e.person('Nuovo')
  expect((await p.raw('PATCH', '/me', { reminder_hour: 22 })).status).toBe(400)
  await p.ok('DELETE', '/organization/membership')
  expect((await p.raw('GET', '/people')).body.error.code).toBe('no_organization')
  expect(await p.ok('POST', '/organization', { name: 'Altra' })).toMatchObject({ organization: { name: 'Altra', is_owner: true } })
  expect((await e.app.request('/v1/auth/signup', { method: 'POST', body: '{' })).status).toBe(400)
})

test('inviti: pagina, revoca e scadenza', async () => {
  const { matteo, fausto, invite } = await e.team()
  expect((await e.call(null, 'GET', `/invites/${invite}`)).body).toEqual({ organization: 'Softboom', invited_by: 'Matteo' })
  expect(await (await e.app.request(`/i/${invite}`)).text()).toContain(`dlist://invite/${invite}?server=https%3A%2F%2Fd-list.test`)
  expect((await fausto.raw('POST', `/invites/${invite}/accept`)).body.error.code).toBe('already_in_organization')
  expect((await fausto.ok<{ people: { name: string }[] }>('GET', '/people')).people.map(p => p.name)).toEqual(['Fausto', 'Matteo', 'Sara'])
  const second = await matteo.ok<{ id: string; url: string }>('POST', '/invites')
  await fausto.ok('DELETE', `/invites/${second.id}`)
  expect((await e.app.request(new URL(second.url).pathname)).status).toBe(410)
  e.pass(7 * 86_400_000)
  expect((await e.call(null, 'GET', `/invites/${invite}`)).status).toBe(410)
})

test('un nome con codice HTML resta testo nelle pagine', async () => {
  const p = await e.person('<script>alert(1)</script>')
  for (const path of ['/invites', '/me/access-link']) {
    const { url } = await p.ok<Link>('POST', path)
    expect(await (await e.app.request(new URL(url).pathname)).text()).not.toContain('<script>')
  }
})

test('uscire toglie il telefono dalle notifiche', async () => {
  const { fausto } = await e.team()
  await fausto.ok('POST', '/auth/logout')
  expect((await fausto.raw('GET', '/me')).status).toBe(401)
  expect((await e.ctx.db.query(`select 1 from devices where token like '%Fausto%'`)).rowCount).toBe(0)
})
