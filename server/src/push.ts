import * as z from 'zod'
import { APP_NAME, PUSH_PROJECT } from './brand.js'
import type { Config } from './config.js'
import type { Ctx } from './ctx.js'
import type { Option } from './decisions.js'
import { GONE } from './decisions.js'
import type { NotificationType } from './notify.js'
import { after, DAY, HOUR, MINUTE, SECOND } from './util.js'

const EXPO = 'https://exp.host/--/api/v2/push'
const MAX_ATTEMPTS = 6
const BATCH = 50

export type PushMessage = {
  to: string
  title: string
  body: string
  data: { type: NotificationType; decision_id?: string }
  categoryId?: 'yes_no' | 'choice'
  channelId: 'decisions' | 'reminders'
  collapseId: string
  tag: string
  badge: number
  sound: 'default'
  priority: 'high' | 'default'
}
export type Ticket = { status: 'ok'; id: string } | { status: 'error'; message?: string; details?: { error?: string } }
export type Receipt = { status: 'ok' | 'error'; message?: string; details?: { error?: string } }
export type Push = {
  send: (m: PushMessage[]) => Promise<Ticket[]>
  receipts: (ids: string[]) => Promise<Record<string, Receipt>>
}

/** Expo ha rifiutato l'intera richiesta: rimandarla uguale non serve. */
export class PushRejected extends Error {
  /** `byProject`: se i telefoni appartengono ad app diverse, quali sono di ognuna. */
  constructor(message: string, readonly byProject?: Record<string, string[]>) { super(message) }
}

const Rejection = z.object({
  errors: z.array(z.object({ code: z.literal('PUSH_TOO_MANY_EXPERIENCE_IDS'), details: z.record(z.string(), z.array(z.string())) })).min(1),
})

export function createPush(c: Config): Push {
  if (c.PUSH === 'log') {
    return {
      send: async ms => {
        for (const m of ms) console.log(`[notifica] ${m.title} | ${m.body}`)
        return ms.map(() => ({ status: 'ok', id: '' }))
      },
      receipts: async () => ({}),
    }
  }
  const post = async (path: string, body: unknown) => {
    const r = await fetch(`${EXPO}/${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        ...(c.EXPO_ACCESS_TOKEN ? { authorization: `Bearer ${c.EXPO_ACCESS_TOKEN}` } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    })
    if (!r.ok) {
      const text = await r.text()
      const message = `Expo ha risposto ${r.status}: ${text.slice(0, 300)}`
      // 401, 403 e 429 non dipendono dai messaggi: si ritenta più tardi
      if (r.status < 400 || r.status >= 500 || [401, 403, 408, 429].includes(r.status)) throw new Error(message)
      let json: unknown
      try { json = JSON.parse(text) } catch { /* resta senza dettagli */ }
      throw new PushRejected(message, Rejection.safeParse(json).data?.errors[0]!.details)
    }
    return (await r.json() as { data: unknown }).data
  }
  return {
    send: async ms => await post('send', ms) as Ticket[],
    receipts: async ids => await post('getReceipts', { ids }) as Record<string, Receipt>,
  }
}

type Due = {
  id: string
  user_id: string
  type: NotificationType
  attempts: number
  decision_id: string | null
  question: string | null
  kind: 'yes_no' | 'choice' | null
  options: Option[] | null
  assignee_id: string | null
  outcome_type: string | null
  outcome_option: number | null
  outcome_reason: string | null
  requester_id: string | null
  first_id: string | null
  requester: string | null
  decider: string | null
  passer: string | null
  /** Solo per chi sta in più organizzazioni. */
  organization: string | null
  todo: number
}

/** Il testo di una notifica, o null se nel frattempo non serve più. */
export function compose(n: Due, showContent: boolean): Pick<PushMessage, 'title' | 'body' | 'categoryId' | 'channelId'> | null {
  if (n.type === 'reminder') {
    if (!n.todo) return null
    return {
      title: APP_NAME,
      body: n.todo === 1 ? 'C’è ancora una scelta che aspetta te' : `Ci sono ancora ${n.todo} scelte che aspettano te`,
      channelId: 'reminders',
    }
  }
  const question = n.question ?? ''
  const requester = n.requester ?? GONE
  if (n.type === 'request' || n.type === 'edited' || n.type === 'passed' || n.type === 'returned') {
    if (n.outcome_type || n.assignee_id !== n.user_id) return null
    const title = n.type === 'request' ? (n.requester_id === n.user_id ? 'Hai una decisione da prendere' : `${requester} ti chiede di decidere`)
      : n.type === 'edited' ? `${requester} ha modificato la domanda`
      : n.type === 'returned' ? 'La richiesta è tornata a te'
      : `${n.passer ?? GONE} ti passa una richiesta${n.requester_id === n.user_id ? ' che avevi mandato tu' : n.passer === requester ? '' : ` di ${requester}`}`
    // Senza la domanda non ci sono nemmeno i pulsanti: nessuno risponde a qualcosa che non ha letto
    return showContent
      ? { title, body: question, categoryId: n.kind!, channelId: 'decisions' }
      : { title, body: 'Tocca per leggerla', channelId: 'decisions' }
  }
  // Scelta e risposta scritta viaggiano con lo stesso tipo, che anche l'app 1.0.0 sa aprire
  const replied = n.outcome_type === 'replied'
  if ((replied ? 'answered' : n.outcome_type) !== n.type) return null
  const who = n.decider ?? GONE
  if (!showContent) {
    return {
      title: n.type === 'withdrawn' ? `${who} ha ritirato la richiesta` : replied ? `${who} ha risposto` : `${who} ha deciso`,
      body: 'Tocca per aprirla',
      channelId: 'decisions',
    }
  }
  if (replied) return { title: `${who} ti ha risposto`, body: `“${n.outcome_reason}”\n${question}`, channelId: 'decisions' }
  return {
    title: n.type === 'withdrawn' ? `${who} ha ritirato la richiesta` : `${who} ha scelto: ${n.options![n.outcome_option!]!.label}`,
    body: n.outcome_reason ? `${question}\n“${n.outcome_reason}”` : question,
    channelId: 'decisions',
  }
}

type Queued = { n: Due; m: PushMessage }
type Sent = { q: Queued; ticket: Ticket }

/**
 * Manda un gruppo di messaggi. Expo rifiuta tutto il gruppo se anche uno solo non va bene, per esempio il telefono
 * di un'altra app: si divide, così un messaggio sbagliato non ferma quelli delle altre organizzazioni.
 */
async function sendGroup(push: Push, group: Queued[]): Promise<Sent[]> {
  try {
    const tickets = await push.send(group.map(q => q.m))
    return group.map((q, i) => ({ q, ticket: tickets[i] ?? { status: 'error', message: 'Risposta mancante' } }))
  } catch (e) {
    if (!(e instanceof PushRejected)) throw e
    if (group.length === 1) return [{ q: group[0]!, ticket: { status: 'error', message: e.message } }]
    const projects = e.byProject
    const foreign = new Set(projects && PUSH_PROJECT in projects
      ? Object.entries(projects).flatMap(([name, tokens]) => name === PUSH_PROJECT ? [] : tokens) : [])
    const [ours, others] = [group.filter(q => !foreign.has(q.m.to)), group.filter(q => foreign.has(q.m.to))]
    // Un telefono di un'altra app non può ricevere da questa: si toglie, come uno che non esiste più
    const gone = others.map((q): Sent => ({ q, ticket: { status: 'error', details: { error: 'DeviceNotRegistered' } } }))
    if (gone.length) return [...gone, ...(ours.length ? await sendGroup(push, ours) : [])]
    const half = Math.ceil(group.length / 2)
    return [...await sendGroup(push, group.slice(0, half)), ...await sendGroup(push, group.slice(half))]
  }
}

/** Manda le notifiche pronte. Restituisce quante ne ha prese in carico. */
export async function sendDue(ctx: Ctx, push: Push): Promise<number> {
  const now = ctx.now()
  // Spostare send_after in avanti prenota la notifica: se il processo cade, un altro la riprende
  const claimed = await ctx.db.query<{ id: string }>(
    `update notifications set attempts = attempts + 1, send_after = $2
     where id in (select id from notifications where done_at is null and send_after <= $1
                  order by send_after, id limit ${BATCH} for update skip locked) returning id`,
    [now, after(now, MINUTE)])
  const ids = claimed.rows.map(r => r.id)
  if (!ids.length) return 0

  const { rows } = await ctx.db.query<Due>(
    `select n.id, n.user_id, n.type, n.attempts, n.decision_id, d.question, d.kind, d.options, d.assignee_id,
       d.outcome_type, d.outcome_option, d.outcome_reason, d.requester_id, d.first_id, r.name requester, o.name decider,
       (select u.name from passes p join users u on u.id = p.from_id
        where p.decision_id = d.id and p.undone_at is null order by p.id desc limit 1) passer,
       (select g.name from organizations g where g.id = d.org_id
          and (select count(*) from memberships m where m.user_id = n.user_id) > 1) organization,
       (select count(*)::int from decisions x join memberships m on m.org_id = x.org_id and m.user_id = x.assignee_id
        where x.assignee_id = n.user_id and x.outcome_type is null) todo
     from notifications n left join decisions d on d.id = n.decision_id
       left join users r on r.id = d.requester_id left join users o on o.id = d.outcome_by
     where n.id = any($1) order by n.id`, [ids])
  const devices = await ctx.db.query<{ user_id: string; token: string }>(
    `select s.user_id, v.token from devices v join sessions s on s.id = v.session_id
     where s.user_id = any($1) and s.expires_at > $2`, [rows.map(r => r.user_id), now])

  const done: string[] = []
  const queue: Queued[] = []
  for (const n of rows) {
    const text = compose(n, ctx.config.PUSH_SHOW_CONTENT === 'yes')
    const to = devices.rows.filter(d => d.user_id === n.user_id)
    if (!text || !to.length) { done.push(n.id); continue }
    // La domanda modificata prende il posto della notifica con cui era arrivata, che non serve più
    const key = n.type === 'edited' ? `${n.passer ? 'passed' : 'request'}:${n.first_id}` : `${n.type}:${n.decision_id ?? 'all'}`
    for (const d of to) {
      queue.push({
        n,
        m: {
          to: d.token,
          ...text,
          title: n.organization ? `${text.title} · ${n.organization}` : text.title,
          data: { type: n.type, ...(n.decision_id ? { decision_id: n.decision_id } : {}) },
          // Se un invio viene ripetuto, il telefono sostituisce la notifica invece di mostrarne due
          collapseId: key,
          tag: key,
          badge: n.todo,
          sound: 'default',
          priority: n.type === 'reminder' ? 'default' : 'high',
        },
      })
    }
  }

  const failed = new Set<string>()
  for (let i = 0; i < queue.length; i += 100) {
    const chunk = queue.slice(i, i + 100)
    try {
      for (const { q, ticket } of await sendGroup(push, chunk)) {
        const token = q.m.to
        if (ticket.status === 'ok') {
          if (ticket.id) {
            await ctx.db.query('insert into push_tickets (id, token, created_at) values ($1, $2, $3) on conflict do nothing',
              [ticket.id, token, now])
          }
        } else if (ticket.details?.error === 'DeviceNotRegistered') {
          await ctx.db.query('delete from devices where token = $1', [token])
        } else {
          console.error('Notifica rifiutata', ticket.details?.error ?? ticket.message)
        }
      }
    } catch (e) {
      console.error('Invio notifiche non riuscito', e instanceof Error ? e.message : e)
      for (const q of chunk) failed.add(q.n.id)
    }
  }
  for (const n of rows) {
    if (!failed.has(n.id)) { if (!done.includes(n.id)) done.push(n.id) }
    else if (n.attempts >= MAX_ATTEMPTS) done.push(n.id)
    else {
      await ctx.db.query('update notifications set send_after = $2 where id = $1',
        [n.id, after(now, 5 * SECOND * 4 ** (n.attempts - 1))])
    }
  }
  await ctx.db.query('update notifications set done_at = $2 where id = any($1)', [done, now])
  return ids.length
}

/** Un promemoria al giorno, dal lunedì al venerdì, dall'ora scelta fino alle 18 locali. */
export async function queueReminders(ctx: Ctx) {
  const now = ctx.now()
  const { rowCount } = await ctx.db.query(
    `with due as (
       update users u set last_reminder_on = ($1::timestamptz at time zone u.timezone)::date
       where u.reminders
         and extract(isodow from $1::timestamptz at time zone u.timezone) < 6
         and extract(hour from $1::timestamptz at time zone u.timezone) between u.reminder_hour and 17
         and u.last_reminder_on is distinct from ($1::timestamptz at time zone u.timezone)::date
         -- Una richiesta appena arrivata ha già la sua notifica
         and exists (select 1 from decisions d join memberships m on m.org_id = d.org_id and m.user_id = d.assignee_id
                     where d.assignee_id = u.id and d.outcome_type is null and d.assigned_at < $2)
       returning u.id)
     insert into notifications (user_id, type, send_after) select id, 'reminder', $1 from due`,
    [now, after(now, -3 * HOUR)])
  if (rowCount) ctx.wake()
  return rowCount ?? 0
}

/** Le ricevute di Expo dicono quali telefoni non esistono più. Sono pronte dopo circa 15 minuti. */
export async function checkReceipts(ctx: Ctx, push: Push) {
  const now = ctx.now()
  const { rows } = await ctx.db.query<{ id: string; token: string }>(
    'select id, token from push_tickets where created_at < $1 order by created_at limit 1000', [after(now, -15 * MINUTE)])
  if (!rows.length) return
  const receipts = await push.receipts(rows.map(r => r.id))
  for (const { id, token } of rows) {
    const r = receipts[id]
    if (r?.status !== 'error') continue
    if (r.details?.error === 'DeviceNotRegistered') await ctx.db.query('delete from devices where token = $1', [token])
    else console.error('Notifica non consegnata', r.details?.error ?? r.message)
  }
  await ctx.db.query('delete from push_tickets where id = any($1)', [rows.map(r => r.id)])
}

/** Toglie ciò che è scaduto. */
export async function cleanup(ctx: Ctx) {
  const now = ctx.now()
  await ctx.db.query('delete from access_links where expires_at < $1', [now])
  await ctx.db.query('delete from connect_codes where expires_at < $1', [now])
  await ctx.db.query('delete from sessions where expires_at < $1', [now])
  await ctx.db.query('delete from invites where expires_at < $1', [now])
  await ctx.db.query('delete from notifications where done_at < $1', [after(now, -30 * DAY)])
  await ctx.db.query('delete from reports where created_at < $1', [after(now, -365 * DAY)])
  await ctx.db.query('delete from organizations where demo and created_at < $1', [after(now, -30 * DAY)])
  await ctx.db.query('delete from oauth_requests where expires_at < $1', [now])
  await ctx.db.query('delete from oauth_codes where expires_at < $1', [after(now, -DAY)])
  await ctx.db.query('delete from oauth_tokens where expires_at < $1', [now])
  await ctx.db.query('delete from oauth_clients where used_at is null and created_at < $1', [after(now, -30 * DAY)])
}

/** Fa partire i lavori periodici. `wake` manda subito le notifiche appena create. */
export function startWorker(ctx: Ctx, push: Push) {
  let stopped = false
  let running: Promise<void> | null = null
  let again = false
  const drain = () => {
    if (running) { again = true; return }
    running = (async () => {
      do {
        again = false
        while (!stopped && await sendDue(ctx, push) === BATCH);
      } while (again && !stopped)
    })().catch(e => console.error('Errore nelle notifiche', e)).finally(() => { running = null })
  }
  const every = (ms: number, name: string, fn: () => unknown) =>
    setInterval(() => { Promise.resolve().then(fn).catch(e => console.error(`Errore in ${name}`, e)) }, ms)
  const timers = [
    every(2 * SECOND, 'notifiche', drain),
    every(MINUTE, 'promemoria', () => queueReminders(ctx)),
    every(5 * MINUTE, 'ricevute', () => checkReceipts(ctx, push)),
    every(HOUR, 'pulizia', () => cleanup(ctx)),
  ]
  return {
    wake: drain,
    stop: async () => { stopped = true; timers.forEach(clearInterval); await running },
  }
}
