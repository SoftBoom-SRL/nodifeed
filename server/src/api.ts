import { Hono, type Context } from 'hono'
import * as z from 'zod'
import * as auth from './auth.js'
import type { Ctx } from './ctx.js'
import * as decisions from './decisions.js'
import { AppError } from './errors.js'
import type { Limiter } from './limit.js'
import * as people from './people.js'
import { openReview } from './review.js'
import * as safety from './safety.js'
import { HOUR } from './util.js'

type Env = { Variables: { user: auth.User; sessionId: string } }

const Reason = z.string().trim().max(500, 'Il motivo può avere al massimo 500 caratteri.').default('')
const Name = z.string().trim().min(1, 'Scrivi un nome.').max(60, 'Il nome può avere al massimo 60 caratteri.')

const Body = {
  signup: z.intersection(
    z.object({ request_id: z.uuidv4(), name: Name }),
    z.union([z.object({ invite: z.string().min(1) }), z.object({ organization: Name })]),
  ),
  access: z.object({ token: z.string() }),
  accessLink: z.object({ permanent: z.boolean().default(false) }),
  me: z.object({
    name: Name,
    bio: z.string().trim().max(1000, 'La scheda può avere al massimo 1000 caratteri.'),
    timezone: z.string().max(64),
    reminders: z.boolean(),
    reminder_hour: z.number().int().min(9).max(17),
  }).partial(),
  organization: z.object({ name: Name }),
  answer: z.object({ option: z.number().int().min(0), reason: Reason }),
  reply: z.object({ text: z.string().trim().min(1, 'Scrivi la risposta.').max(500, 'La risposta può avere al massimo 500 caratteri.') }),
  question: z.object({
    question: z.string().trim().min(1, 'Scrivi la domanda.').max(200, 'La domanda può avere al massimo 200 caratteri.'),
    context: z.string().trim().max(1000, 'Il contesto può avere al massimo 1000 caratteri.'),
    options: z.array(z.object({
      label: z.string().trim().min(1, 'Scrivi il testo di ogni opzione.').max(80, 'Un’opzione può avere al massimo 80 caratteri.'),
      detail: z.string().trim().max(120, 'Il dettaglio può avere al massimo 120 caratteri.').default(''),
    })).min(2, 'Servono almeno due opzioni.').max(6, 'Le opzioni possono essere al massimo sei.')
      .refine(all => new Set(all.map(o => o.label.toLowerCase())).size === all.length, 'Due opzioni hanno lo stesso testo.')
      .optional(),
  }),
  pass: z.object({ to: z.uuid() }),
  withdrawal: z.object({ reason: Reason }),
  report: z.object({
    person: z.uuid(),
    decision: z.uuid().nullable().default(null),
    category: z.enum(safety.CATEGORIES),
    note: z.string().trim().max(500, 'La nota può avere al massimo 500 caratteri.').default(''),
  }),
  device: z.object({ token: z.string().regex(/^Expo(nent)?PushToken\[[^\]]{1,200}\]$/), platform: z.enum(['ios', 'android']) }),
}

async function read<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T>> {
  const raw = await c.req.text()
  let json: unknown
  try { json = raw ? JSON.parse(raw) : {} } catch { throw new AppError('invalid') }
  const r = schema.safeParse(json)
  if (r.success) return r.data
  // I messaggi scritti da noi sono in italiano; quelli di zod no, quindi non si mostrano
  const own = r.error.issues.flatMap(i => i.code === 'invalid_union' ? i.errors.flat() : [i]).find(i => /[.]$/.test(i.message))
  throw new AppError('invalid', own?.message)
}

export function apiRoutes(ctx: Ctx, limit: Limiter, ip: (c: Context) => string) {
  const enterWithLink = async (token: string) => await openReview(ctx, token) ?? auth.useAccessLink(ctx, token)
  const open = new Hono()
    .post('/auth/signup', async c => {
      limit(`signup:${ip(c)}`, 60, HOUR)
      const { token, user } = await people.signUp(ctx, await read(c, Body.signup))
      return c.json({ token, me: await people.me(ctx, user) }, 201)
    })
    .post('/auth/access', async c => {
      limit(`access:${ip(c)}`, 60, HOUR)
      const { token, user } = await enterWithLink((await read(c, Body.access)).token)
      return c.json({ token, me: await people.me(ctx, user) })
    })
    .get('/invites/:token', async c => {
      limit(`invite:${ip(c)}`, 300, HOUR)
      return c.json(await people.readInvite(ctx, c.req.param('token')))
    })

  const app = new Hono<Env>()
  app.route('/', open)
  app.use(async (c, next) => {
    const { user, sessionId } = await auth.authenticate(ctx, c.req.header('authorization'))
    // L'app aperta chiede novità ogni 20 secondi: resta lontana dal limite anche con più telefoni
    limit(`user:${user.id}`, 5000, HOUR)
    c.set('user', user)
    c.set('sessionId', sessionId)
    await next()
  })
  const actor = (c: Context<Env>) => people.requireActor(c.get('user'))
  /** Per le azioni che riguardano una sola organizzazione, indicata con `?organization=`. */
  const member = (c: Context<Env>) => people.requireMember(c.get('user'), c.req.query('organization'))
  const joining = (c: Context<Env>) => ({ id: c.get('user').id, sessionId: c.get('sessionId') })
  /** Il profilo riletto dal database, dopo una modifica. */
  const freshMe = async (c: Context<Env>) =>
    people.me(ctx, (await auth.authenticate(ctx, c.req.header('authorization'))).user)

  app.post('/auth/logout', async c => { await auth.signOut(ctx, c.get('sessionId')); return c.body(null, 204) })

  app.get('/me', async c => c.json(await people.me(ctx, c.get('user'))))
  app.patch('/me', async c => {
    await people.updateMe(ctx, c.get('user').id, await read(c, Body.me))
    return c.json(await freshMe(c))
  })
  app.delete('/me', async c => { await people.deleteAccount(ctx, c.get('user')); return c.body(null, 204) })

  app.post('/me/access-link', async c => {
    const { permanent } = await read(c, Body.accessLink)
    const id = c.get('user').id
    return c.json(await auth.createAccessLink(ctx, ctx.db, id, id, permanent ? 'permanent' : 'self'), 201)
  })
  app.post('/me/connect-code', async c => c.json(await auth.createConnectCode(ctx, actor(c).id), 201))
  app.get('/connections', async c => c.json({ connections: await auth.listConnections(ctx, c.get('user').id) }))
  app.delete('/connections/:id', async c => { await auth.removeConnection(ctx, c.get('user').id, c.req.param('id')); return c.body(null, 204) })

  app.post('/organization', async c => {
    limit(`organizations:${c.get('user').id}`, 20, HOUR)
    await people.createOrganization(ctx, joining(c), (await read(c, Body.organization)).name)
    return c.json(await freshMe(c), 201)
  })
  app.delete('/organization/membership', async c => { await people.leaveOrganization(ctx, member(c)); return c.body(null, 204) })
  app.get('/people', async c => c.json({ people: await people.listPeople(ctx, actor(c)) }))
  app.delete('/people/:id', async c => { await people.removeMember(ctx, member(c), c.req.param('id')); return c.body(null, 204) })

  app.post('/people/:id/access-link', async c => c.json(await people.createMemberLink(ctx, actor(c), c.req.param('id')), 201))

  app.put('/people/:id/block', async c => { await safety.block(ctx, actor(c), c.req.param('id')); return c.body(null, 204) })
  app.delete('/people/:id/block', async c => { await safety.unblock(ctx, actor(c), c.req.param('id')); return c.body(null, 204) })
  app.post('/reports', async c => {
    limit(`report:${actor(c).id}`, 20, HOUR)
    return c.json(await safety.report(ctx, actor(c), await read(c, Body.report)), 201)
  })

  app.post('/invites', async c => {
    limit(`invites:${c.get('user').id}`, 60, HOUR)
    return c.json(await people.createInvite(ctx, member(c)), 201)
  })
  app.delete('/invites/:id', async c => { await people.revokeInvite(ctx, actor(c), c.req.param('id')); return c.body(null, 204) })
  app.post('/invites/:token/accept', async c => {
    await people.acceptInvite(ctx, joining(c), c.req.param('token'))
    return c.json(await freshMe(c))
  })

  app.get('/decisions/todo', async c => c.json({ decisions: await decisions.listTodo(ctx, actor(c)) }))
  app.get('/decisions/history', async c => {
    const q = z.object({ limit: z.coerce.number().int().min(1).max(100).default(30), cursor: z.string().optional() }).safeParse(c.req.query())
    if (!q.success) throw new AppError('invalid')
    return c.json(await decisions.listHistory(ctx, actor(c), q.data.limit, q.data.cursor))
  })
  app.get('/decisions/:id', async c => c.json(await decisions.getDecision(ctx, actor(c), c.req.param('id'))))
  app.put('/decisions/:id/answer', async c => {
    const b = await read(c, Body.answer)
    return c.json(await decisions.answer(ctx, actor(c), c.req.param('id'), b.option, b.reason))
  })
  // Si annulla come una scelta, con DELETE …/answer
  app.put('/decisions/:id/reply', async c =>
    c.json(await decisions.reply(ctx, actor(c), c.req.param('id'), (await read(c, Body.reply)).text)))
  app.delete('/decisions/:id/answer', async c => c.json(await decisions.undoAnswer(ctx, actor(c), c.req.param('id'))))
  app.put('/decisions/:id/question', async c => {
    // Ogni modifica avvisa un'altra persona
    limit(`edit:${actor(c).id}`, 60, HOUR)
    return c.json(await decisions.edit(ctx, actor(c), c.req.param('id'), await read(c, Body.question)))
  })
  app.post('/decisions/:id/pass', async c => {
    const b = await read(c, Body.pass)
    return c.json(await decisions.pass(ctx, actor(c), c.req.param('id'), b.to))
  })
  app.delete('/decisions/:id/pass', async c => c.json(await decisions.undoPass(ctx, actor(c), c.req.param('id'))))
  app.put('/decisions/:id/withdrawal', async c => {
    const b = await read(c, Body.withdrawal)
    return c.json(await decisions.withdraw(ctx, actor(c), c.req.param('id'), b.reason))
  })
  app.delete('/decisions/:id/withdrawal', async c => c.json(await decisions.undoWithdrawal(ctx, actor(c), c.req.param('id'))))

  app.put('/devices', async c => {
    const b = await read(c, Body.device)
    // Lo stesso telefono può cambiare persona: il token passa alla sessione che lo registra per ultima
    await ctx.db.query('delete from devices where token = $1 and session_id <> $2', [b.token, c.get('sessionId')])
    await ctx.db.query(
      `insert into devices (session_id, token, platform) values ($1, $2, $3)
       on conflict (session_id) do update set token = excluded.token, platform = excluded.platform`,
      [c.get('sessionId'), b.token, b.platform])
    return c.body(null, 204)
  })
  app.delete('/devices', async c => {
    await ctx.db.query('delete from devices where session_id = $1', [c.get('sessionId')])
    return c.body(null, 204)
  })
  return app
}
