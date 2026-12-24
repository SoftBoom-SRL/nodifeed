import { randomBytes } from 'node:crypto'
import pg from 'pg'
import { createApp } from '../src/app.js'
import { loadConfig } from '../src/config.js'
import type { Ctx } from '../src/ctx.js'
import { connect, migrate } from '../src/db.js'
import type { Decision } from '../src/decisions.js'
import type { Mail } from '../src/mail.js'
import { sendDue, type Push, type PushMessage, type Receipt, type Ticket } from '../src/push.js'

const ADMIN = process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@127.0.0.1:5432/postgres'
export const URL_BASE = 'https://d-list.test'

export async function setup(env: Record<string, string> = {}) {
  const name = `dlist_test_${randomBytes(6).toString('hex')}`
  const admin = new pg.Client({ connectionString: ADMIN })
  await admin.connect()
  await admin.query(`create database ${name}`)
  const url = new URL(ADMIN)
  url.pathname = `/${name}`

  // Giovedì 24 dicembre 2026, le 13 in Italia
  const clock = { t: new Date('2026-12-24T12:00:00.000Z').getTime() }
  const mails: Mail[] = []
  const sent: PushMessage[] = []
  const fake: Push & { reply?: (m: PushMessage[]) => Ticket[]; receiptsBy: Record<string, Receipt> } = {
    receiptsBy: {},
    send: async ms => {
      const r = fake.reply ? fake.reply(ms) : ms.map(() => ({ status: 'ok' as const, id: randomBytes(8).toString('hex') }))
      sent.push(...ms)
      return r
    },
    receipts: async ids => Object.fromEntries(ids.flatMap(i => (fake.receiptsBy[i] ? [[i, fake.receiptsBy[i]!]] : []))),
  }
  const config = loadConfig({ DATABASE_URL: url.href, PUBLIC_URL: URL_BASE, IP_HEADER: 'x-real-ip', ...env })
  const db = connect(url.href)
  await migrate(db)
  const ctx: Ctx = { config, db, mail: async m => void mails.push(m), now: () => new Date(clock.t), wake: () => {} }
  const app = createApp(ctx)

  const call = async (token: string | null, method: string, path: string, body?: unknown) => {
    const r = await app.request(path.startsWith('/v1') ? path : `/v1${path}`, {
      method,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    const text = await r.text()
    return { status: r.status, body: text ? JSON.parse(text) : null, headers: r.headers }
  }
  const lastCode = () => /\d{6}/.exec(mails.at(-1)!.subject)![0]
  const client = (token: string, id: string) => {
    const ok = async <T = Decision>(method: string, path: string, body?: unknown): Promise<T> => {
      const r = await call(token, method, path, body)
      if (r.status >= 400) throw new Error(`${method} ${path}: ${r.status} ${JSON.stringify(r.body)}`)
      return r.body
    }
    return {
      token, id, ok,
      raw: (method: string, path: string, body?: unknown) => call(token, method, path, body),
      todo: async () => (await ok<{ decisions: Decision[] }>('GET', '/decisions/todo')).decisions,
      history: async () => (await ok<{ decisions: Decision[] }>('GET', '/decisions/history')).decisions,
    }
  }
  const login = async (email: string) => {
    const { body } = await call(null, 'POST', '/auth/code', { email })
    const r = await call(null, 'POST', '/auth/verify', { login_id: body.login_id, code: lastCode() })
    if (r.status !== 200) throw new Error(JSON.stringify(r.body))
    return client(r.body.token, r.body.me.id)
  }
  const person = async (name: string, invite?: string) => {
    const p = await login(`${name.toLowerCase().replaceAll(' ', '.')}@example.com`)
    await p.ok('PATCH', '/me', { name })
    if (invite) await p.ok('POST', `/invites/${invite}/accept`)
    else await p.ok('POST', '/organization', { name: 'Softboom' })
    await p.ok('PUT', '/devices', { token: `ExponentPushToken[${name}]`, platform: 'ios' })
    clock.t += 1 // chi entra dopo ha una data diversa
    return p
  }
  const team = async () => {
    const matteo = await person('Matteo')
    const { url } = await matteo.ok<{ url: string }>('POST', '/invites')
    const token = url.split('/').at(-1)!
    return { matteo, fausto: await person('Fausto', token), sara: await person('Sara', token), invite: token }
  }
  return {
    ctx, app, call, mails, sent, fake, login, person, team, lastCode,
    pass: (ms: number) => { clock.t += ms },
    setClock: (iso: string) => { clock.t = new Date(iso).getTime() },
    /** Manda le notifiche pronte e restituisce solo quelle nuove. */
    flush: async () => { const n = sent.length; while (await sendDue(ctx, fake)); return sent.slice(n) },
    close: async () => {
      await app.close()
      await db.end()
      await admin.query(`drop database ${name} with (force)`)
      await admin.end()
    },
  }
}
export type Env = Awaited<ReturnType<typeof setup>>
