import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { createDecision } from '../src/decisions.js'
import { migrate } from '../src/db.js'
import { MIGRATIONS } from '../src/migrations.js'
import { cleanup, queueReminders } from '../src/push.js'
import { mcp } from './mcp-client.js'
import { setup, type Env, type Person } from './helpers.js'

let e: Env
beforeEach(async () => { e = await setup() })
afterEach(() => e.close())

type Me = { organization: { id: string; name: string } | null; organizations: { id: string; name: string; is_owner: boolean }[] }
const tokenOf = (l: { url: string }) => l.url.split('/').at(-1)!
const me = (p: Person) => p.ok<Me>('GET', '/me')
const orgOf = async (p: Person) => (await me(p)).organizations[0]!.id
const names = async (p: Person) => (await p.ok<{ people: { name: string }[] }>('GET', '/people')).people.map(x => x.name)
const ask = async (from: Person, to: Person, org_id: string, question: string) =>
  (await createDecision(e.ctx, { id: from.id, org_id }, { to: to.id, question, context: '', options: null, source: 'Claude' })).decision

/** Fausto sta in Softboom (di Matteo, con Sara) e in Aurora (di Giulia, con Luca). */
async function two() {
  const t = await e.team()
  const { body } = await e.call(null, 'POST', '/auth/signup', { request_id: randomUUID(), name: 'Giulia', organization: 'Aurora' })
  const giulia = e.client(body.token, body.me.id)
  const invite = tokenOf(await giulia.ok<{ url: string }>('POST', '/invites'))
  const luca = await e.person('Luca', invite)
  await t.fausto.ok('POST', `/invites/${invite}/accept`)
  return { ...t, giulia, luca, aurora: await orgOf(giulia), softboom: await orgOf(t.matteo), auroraInvite: invite }
}

test('si entra in una seconda organizzazione e la prima resta quella delle app vecchie', async () => {
  const { fausto, softboom, aurora, auroraInvite } = await two()
  expect(await me(fausto)).toMatchObject({
    organization: { id: softboom }, organizations: [{ id: softboom, name: 'Softboom', is_owner: false }, { id: aurora, name: 'Aurora', is_owner: false }],
  })
  expect((await fausto.raw('POST', `/invites/${auroraInvite}/accept`)).body.error.code).toBe('already_in_organization')
  e.pass(1)
  const third = await fausto.ok<Me>('POST', '/organization', { name: 'Mia' })
  expect(third.organizations.map(o => [o.name, o.is_owner])).toEqual([['Softboom', false], ['Aurora', false], ['Mia', true]])
  expect(await names(fausto)).toEqual(['Fausto', 'Giulia', 'Luca', 'Matteo', 'Sara'])
})

test('i colleghi di un’organizzazione non vedono niente dell’altra', async () => {
  const { matteo, fausto, sara, giulia, luca, softboom, aurora } = await two()
  expect(await names(sara)).toEqual(['Fausto', 'Matteo', 'Sara'])
  expect(await names(luca)).toEqual(['Fausto', 'Giulia', 'Luca'])
  const seen = await luca.ok<{ people: { name: string; organizations: string[] }[] }>('GET', '/people')
  expect(seen.people.find(p => p.name === 'Fausto')!.organizations).toEqual([aurora])

  const a = await ask(matteo, fausto, softboom, 'Di Softboom?')
  e.pass(1)
  const b = await ask(giulia, fausto, aurora, 'Di Aurora?')
  expect((await fausto.todo()).map(d => [d.question, d.organization.name])).toEqual([['Di Softboom?', 'Softboom'], ['Di Aurora?', 'Aurora']])
  for (const p of [giulia, luca]) expect((await p.raw('GET', `/decisions/${a.id}`)).status).toBe(404)
  for (const p of [matteo, sara]) expect((await p.raw('GET', `/decisions/${b.id}`)).status).toBe(404)

  // Una decisione si passa solo dentro la sua organizzazione
  expect((await fausto.raw('POST', `/decisions/${b.id}/pass`, { to: sara.id })).status).toBe(404)
  await fausto.ok('POST', `/decisions/${b.id}/pass`, { to: luca.id })
  expect((await luca.todo()).map(d => d.id)).toEqual([b.id])
  expect((await luca.raw('PUT', `/people/${matteo.id}/block`)).status).toBe(404)
  await expect(ask(matteo, luca, softboom, 'No?')).rejects.toThrow('non è nell’organizzazione')
  expect((await luca.raw('POST', `/invites?organization=${softboom}`)).status).toBe(404)
})

test('invitare, togliere e uscire riguardano una sola organizzazione', async () => {
  const { matteo, fausto, giulia, softboom, aurora } = await two()
  const link = await fausto.ok<{ url: string }>('POST', `/invites?organization=${aurora}`)
  expect((await e.call(null, 'GET', `/invites/${tokenOf(link)}`)).body.organization).toBe('Aurora')
  const a = await ask(matteo, fausto, softboom, 'Di Softboom?')
  const b = await ask(giulia, fausto, aurora, 'Di Aurora?')

  await giulia.ok('DELETE', `/people/${fausto.id}`)
  expect((await me(fausto)).organizations.map(o => o.name)).toEqual(['Softboom'])
  expect((await fausto.todo()).map(d => d.id)).toEqual([a.id])
  expect((await fausto.raw('GET', `/decisions/${b.id}`)).status).toBe(404)
  expect((await giulia.todo()).map(d => d.id)).toEqual([b.id])

  const again = await fausto.ok<Me>('POST', '/organization', { name: 'Mia' })
  await fausto.ok('DELETE', `/organization/membership?organization=${again.organizations[1]!.id}`)
  expect((await me(fausto)).organizations.map(o => o.name)).toEqual(['Softboom'])
  expect((await e.ctx.db.query(`select 1 from organizations where name = 'Mia'`)).rowCount).toBe(0)
  await fausto.ok('DELETE', '/organization/membership')
  expect(await me(fausto)).toMatchObject({ organization: null, organizations: [] })
})

test('il nome deve essere libero in tutte le organizzazioni', async () => {
  const { fausto, matteo } = await two()
  expect((await fausto.raw('PATCH', '/me', { name: 'Luca' })).body.error.code).toBe('name_taken')
  expect((await fausto.raw('PATCH', '/me', { name: 'Sara' })).body.error.code).toBe('name_taken')
  await fausto.ok('PATCH', '/me', { name: 'Fausto Rossi' })
  const other = await e.person('Matteo')
  const { url } = await other.ok<{ url: string }>('POST', '/invites')
  expect((await matteo.raw('POST', `/invites/${tokenOf({ url })}/accept`)).body.error.code).toBe('name_taken')
  expect((await me(matteo)).organizations).toHaveLength(1)
})

test('chi ha creato un’organizzazione non arriva alle altre con un link di rientro', async () => {
  const { matteo, fausto, sara, giulia, auroraInvite } = await two()
  for (const p of [matteo, giulia]) {
    expect((await p.raw('POST', `/people/${fausto.id}/access-link`)).body.error).toMatchObject({ code: 'not_allowed', message: expect.stringContaining('un’altra organizzazione') })
  }
  // Un link preparato prima che la persona entri altrove smette di valere
  const early = await matteo.ok<{ url: string }>('POST', `/people/${sara.id}/access-link`)
  await sara.ok('POST', `/invites/${auroraInvite}/accept`)
  expect((await e.call(null, 'POST', '/auth/access', { token: tokenOf(early) })).status).toBe(400)
})

test('un accesso tenuto da chi ha fatto rientrare la persona si chiude quando lei entra altrove', async () => {
  const { matteo, sara, auroraInvite } = await two()
  const link = await matteo.ok<{ url: string }>('POST', `/people/${sara.id}/access-link`)
  const kept = e.client((await e.call(null, 'POST', '/auth/access', { token: tokenOf(link) })).body.token, sara.id)
  await mcp(e, kept)
  const phone = await kept.ok<{ url: string }>('POST', '/me/access-link')
  const real = e.client((await e.call(null, 'POST', '/auth/access', { token: tokenOf(phone) })).body.token, sara.id)
  await real.ok('POST', `/invites/${auroraInvite}/accept`)
  expect((await kept.raw('GET', '/me')).status).toBe(401)
  expect((await me(real)).organizations).toHaveLength(2)
  expect(await real.ok('GET', '/connections')).toEqual({ connections: [] })
})

test('bloccare una persona vale in tutte le organizzazioni in comune', async () => {
  const { matteo, fausto, softboom } = await two()
  const { organizations } = await matteo.ok<Me>('POST', '/organization', { name: 'Seconda' })
  const { url } = await matteo.ok<{ url: string }>('POST', `/invites?organization=${organizations[1]!.id}`)
  await fausto.ok('POST', `/invites/${tokenOf({ url })}/accept`)
  for (const o of [softboom, organizations[1]!.id]) await ask(matteo, fausto, o, `In ${o}?`)
  await fausto.ok('PUT', `/people/${matteo.id}/block`)
  expect(await fausto.todo()).toEqual([])
  expect(await matteo.todo()).toHaveLength(2)
})

test('le notifiche dicono di quale organizzazione si tratta solo a chi sta in più di una', async () => {
  const { matteo, fausto, sara, giulia, softboom, aurora } = await two()
  await ask(giulia, fausto, aurora, 'Di Aurora?')
  await ask(matteo, fausto, softboom, 'Di Softboom?')
  await ask(matteo, sara, softboom, 'Per Sara?')
  expect((await e.flush()).map(m => [m.title, m.badge])).toEqual([
    ['Giulia ti chiede di decidere · Aurora', 2], ['Matteo ti chiede di decidere · Softboom', 2], ['Matteo ti chiede di decidere', 1],
  ])
  e.setClock('2026-12-28T10:00:00.000Z')
  await queueReminders(e.ctx)
  expect((await e.flush()).filter(m => m.to.includes('Fausto')).map(m => [m.title, m.body])).toEqual([['Nodifeed', 'Ci sono ancora 2 scelte che aspettano te']])
})

test('eliminare l’account fa uscire da tutte le organizzazioni', async () => {
  const { matteo, fausto, giulia, sara, luca, softboom, aurora } = await two()
  await ask(matteo, fausto, softboom, 'Uno?')
  await ask(giulia, fausto, aurora, 'Due?')
  await fausto.ok('DELETE', '/me')
  expect(await names(sara)).toEqual(['Matteo', 'Sara'])
  expect(await names(luca)).toEqual(['Giulia', 'Luca'])
  expect([(await matteo.todo()).length, (await giulia.todo()).length]).toEqual([1, 1])
  expect((await e.ctx.db.query('select 1 from memberships where user_id = $1', [fausto.id])).rowCount).toBe(0)
})

test('l’azienda di prova che scade non tocca le altre', async () => {
  const { fausto, aurora } = await two()
  await e.ctx.db.query(`update organizations set demo = true, created_at = '2026-01-01' where id = $1`, [aurora])
  await cleanup(e.ctx)
  expect((await me(fausto)).organizations.map(o => o.name)).toEqual(['Softboom'])
})

test('Claude manda la richiesta nell’organizzazione giusta e nel dubbio chiede', async () => {
  const { matteo, fausto, auroraInvite, softboom, aurora } = await two()
  const call = await mcp(e, fausto)
  expect((await call('list_people')).data.people.find((p: any) => p.name === 'Luca').organizations).toEqual(['Aurora'])
  const sent = await call('send_decision', { to: 'Luca', question: 'Va bene?' })
  expect(sent).toMatchObject({ error: false, text: expect.stringContaining('Mandata a Luca di Aurora'), data: { decision: { organization: 'Aurora' } } })
  expect(await call('send_decision', { to: 'Luca', organization: 'Softboom', question: 'Va bene?' })).toMatchObject({ error: true, text: expect.stringContaining('non è nell’organizzazione') })
  expect(await call('send_decision', { to: 'Luca', organization: 'Altra', question: 'Va bene?' })).toMatchObject({ error: true, text: expect.stringContaining('Softboom, Aurora') })

  await matteo.ok('POST', `/invites/${auroraInvite}/accept`)
  const q = { to: 'Matteo', question: 'Procediamo?' }
  const doubt = await call('send_decision', q)
  expect(doubt).toMatchObject({ error: true, text: expect.stringContaining('è in più organizzazioni') })
  expect(doubt.text).toContain(softboom)
  expect((await e.ctx.db.query(`select 1 from decisions where question = 'Procediamo?'`)).rowCount).toBe(0)
  expect((await call('send_decision', { ...q, organization: 'aurora' })).data.decision.organization).toBe('Aurora')
  e.pass(1)
  expect((await call('send_decision', { ...q, organization: softboom })).data).toMatchObject({ already_sent: false, decision: { organization: 'Softboom' } })
  expect((await matteo.todo()).map(d => d.organization.id)).toEqual([aurora, softboom])
})

test('la migrazione porta le persone nelle organizzazioni in cui già erano', async () => {
  const { matteo, fausto, softboom } = await two()
  const { db } = e.ctx
  await db.query('drop table memberships; alter table users drop column let_in; delete from schema_migrations where version >= 4')
  await db.query('alter table decisions drop column edited_at, drop column first_id, drop column replaced_by')
  await db.query(`update users set org_id = $1, joined_at = created_at where id = any($2)`, [softboom, [matteo.id, fausto.id]])
  await migrate(db)
  expect(MIGRATIONS).toHaveLength(6)
  expect((await me(fausto)).organizations.map(o => o.name)).toEqual(['Softboom'])
  expect(await names(matteo)).toEqual(['Fausto', 'Matteo'])
})
