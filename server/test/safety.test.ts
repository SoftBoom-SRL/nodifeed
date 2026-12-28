import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createDecision } from '../src/decisions.js'
import { cleanup } from '../src/push.js'
import { setup, URL_BASE, type Person } from './helpers.js'

const REVIEW = 'prova_prova_prova_prova_prova_123'
let e: Awaited<ReturnType<typeof setup>>
beforeEach(async () => { e = await setup({ REVIEW_TOKEN: REVIEW, SUPPORT_EMAIL: 'aiuto@d-list.test', OPERATOR_NAME: 'Softboom' }) })
afterEach(() => e.close())

const send = async (from: Person, to: Person, question = 'Procediamo?') => {
  const { rows } = await e.ctx.db.query<{ org_id: string }>('select org_id from memberships where user_id = $1', [from.id])
  return (await createDecision(e.ctx, { id: from.id, org_id: rows[0]!.org_id }, { to: to.id, question, context: '', options: null, source: 'Claude' })).decision
}

test('chi è bloccato non può più mandare né far arrivare richieste', async () => {
  const { matteo, fausto, sara } = await e.team()
  const open = await send(matteo, fausto)
  const other = await send(matteo, sara, 'E questa?')
  await e.flush()
  await fausto.ok('PUT', `/people/${matteo.id}/block`)
  expect(await fausto.todo()).toEqual([])
  expect((await matteo.todo()).map(d => d.id)).toEqual([open.id])
  expect((await e.flush()).map(m => m.data.type)).toEqual(['returned'])
  await expect(send(matteo, fausto, 'Di nuovo?')).rejects.toThrow('non ricevere')
  expect((await sara.raw('POST', `/decisions/${other.id}/pass`, { to: fausto.id })).status).toBe(403)
  const people = (await fausto.ok<{ people: { name: string; blocked: boolean }[] }>('GET', '/people')).people
  expect(people.filter(p => p.blocked).map(p => p.name)).toEqual(['Matteo'])
  // Chi è bloccato non lo legge nell'elenco
  expect((await matteo.ok<{ people: { blocked: boolean }[] }>('GET', '/people')).people.some(p => p.blocked)).toBe(false)
  await fausto.ok('DELETE', `/people/${matteo.id}/block`)
  await send(matteo, fausto, 'Adesso?')
  expect(await fausto.todo()).toHaveLength(1)
  expect((await fausto.raw('PUT', `/people/${fausto.id}/block`)).status).toBe(400)
})

test('una segnalazione conserva il contenuto e scade dopo un anno', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const { matteo, fausto, sara } = await e.team()
  const d = await send(matteo, fausto, 'Testo offensivo')
  const body = { person: matteo.id, decision: d.id, category: 'offensive', note: 'Ecco' }
  expect((await sara.raw('POST', '/reports', body)).status).toBe(404)
  expect((await fausto.raw('POST', '/reports', { ...body, category: 'boh' })).status).toBe(400)
  await fausto.ok('POST', '/reports', body)
  const { rows } = await e.ctx.db.query('select * from reports')
  expect(rows).toMatchObject([{ reporter_id: fausto.id, person_id: matteo.id, note: 'Ecco', content: { decision: { question: 'Testo offensivo' } } }])
  expect(warn.mock.calls.flat().join()).not.toContain('Testo')
  warn.mockRestore()
  e.pass(366 * 86_400_000)
  await cleanup(e.ctx)
  expect((await e.ctx.db.query('select 1 from reports')).rowCount).toBe(0)
})

test('il link per i revisori apre ogni volta un’azienda nuova', async () => {
  expect(await (await e.app.request(`/a/${REVIEW}`)).text()).toContain('Rientra come Alex')
  const enter = () => e.call(null, 'POST', '/auth/access', { token: REVIEW })
  const [a, b] = [await enter(), await enter()]
  expect(a.body.me.organization.id).not.toBe(b.body.me.organization.id)
  const alex = e.client(a.body.token, a.body.me.id)
  await alex.ok('PUT', '/devices', { token: 'ExponentPushToken[alex]', platform: 'ios' })
  expect(await alex.todo()).toHaveLength(3)
  expect((await alex.history())[0]).toMatchObject({ state: 'answered', outcome: { reason: 'Costa il doppio dell’ultima volta' } })
  e.pass(90_000)
  expect((await e.flush()).map(m => m.to)).toContain('ExponentPushToken[alex]')
  await alex.ok('DELETE', '/me')
  expect((await e.client(b.body.token, b.body.me.id).todo())).toHaveLength(3)
  e.pass(31 * 86_400_000)
  await cleanup(e.ctx)
  expect((await e.ctx.db.query('select 1 from organizations')).rowCount).toBe(0)
})

test('pagine pubbliche ed eliminazione dell’account senza app', async () => {
  for (const p of ['/privacy', '/terms', '/support', '/delete-account']) {
    const r = await e.app.request(p)
    expect(r.status).toBe(200)
    expect(await r.text()).toContain('aiuto@d-list.test')
  }
  const { matteo, fausto } = await e.team()
  const { url } = await matteo.ok<{ url: string }>('POST', `/people/${fausto.id}/access-link`)
  expect(url).toContain(URL_BASE)
  const remove = (b: Record<string, string>) => e.app.request('/delete-account', { method: 'POST', body: new URLSearchParams(b) })
  expect((await remove({ link: url })).status).toBe(400)
  expect((await remove({ link: `${URL_BASE}/a/${REVIEW}`, confirm: 'yes' })).status).toBe(400)
  expect((await fausto.raw('GET', '/me')).status).toBe(200)
  expect(await (await remove({ link: url, confirm: 'yes' })).text()).toContain('L’account di Fausto non c’è più')
  expect((await fausto.raw('GET', '/me')).status).toBe(401)
  expect((await remove({ link: url, confirm: 'yes' })).status).toBe(400)
})
