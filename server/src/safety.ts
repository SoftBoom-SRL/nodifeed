import { APP_NAME } from './brand.js'
import type { Ctx } from './ctx.js'
import { tx } from './db.js'
import { getDecision, returnRequests, type Actor } from './decisions.js'
import { AppError } from './errors.js'
import { UUID } from './util.js'

export const CATEGORIES = ['offensive', 'harassment', 'spam', 'other'] as const

/** Da qui in poi le richieste di questa persona non arrivano più; quelle aperte tornano a lei. */
export async function block(ctx: Ctx, actor: Actor, id: string) {
  if (!UUID.test(id)) throw new AppError('not_found')
  if (id === actor.id) throw new AppError('invalid')
  await tx(ctx.db, async t => {
    // Prima l'organizzazione e poi le decisioni, come in tutte le altre azioni
    await t.query('select 1 from organizations where id = any($1) order by id for share', [actor.org_ids])
    const { rowCount } = await t.query('select 1 from memberships where user_id = $1 and org_id = any($2)', [id, actor.org_ids])
    if (!rowCount) throw new AppError('not_found')
    await t.query('insert into blocks (user_id, blocked_id, created_at) values ($1, $2, $3) on conflict do nothing',
      [actor.id, id, ctx.now()])
    await returnRequests(t, actor.id, id, actor.org_ids, ctx.now())
  })
  ctx.wake()
}

export async function unblock(ctx: Ctx, actor: Actor, id: string) {
  if (!UUID.test(id)) throw new AppError('not_found')
  await ctx.db.query('delete from blocks where user_id = $1 and blocked_id = $2', [actor.id, id])
}

type NewReport = { person: string; decision: string | null; category: (typeof CATEGORIES)[number]; note: string }

/** Una segnalazione arriva a chi gestisce il server, non a chi ha creato l'organizzazione: potrebbe riguardare lui. */
export async function report(ctx: Ctx, actor: Actor, r: NewReport) {
  const { rows } = await ctx.db.query<{ name: string; bio: string }>(
    
    'select name, bio from users where id = $1 and exists (select 1 from memberships where user_id = $1 and org_id = any($2))',
    [r.person, actor.org_ids])
  if (!rows[0] || r.person === actor.id) throw new AppError('not_found')
  // getDecision controlla anche che chi segnala la possa vedere
  const d = r.decision ? await getDecision(ctx, actor, r.decision) : null
  const content = {
    person: rows[0],
    decision: d && { question: d.question, context: d.context, options: d.options, reason: d.outcome?.reason ?? '' },
  }
  const saved = await ctx.db.query<{ id: string }>(
    `insert into reports (reporter_id, person_id, decision_id, category, note, content, created_at)
     values ($1, $2, $3, $4, $5, $6, $7) returning id`,
    [actor.id, r.person, r.decision, r.category, r.note, JSON.stringify(content), ctx.now()])
  const id = saved.rows[0]!.id
  void announce(ctx, `${APP_NAME}: nuova segnalazione (${r.category}), id ${id}`)
  return { id }
}

/** L'avviso non contiene nomi né testi: si leggono nel database. */
async function announce(ctx: Ctx, text: string) {
  console.warn(text)
  if (!ctx.config.REPORTS_WEBHOOK) return
  try {
    const r = await fetch(ctx.config.REPORTS_WEBHOOK, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: text, text }),
      signal: AbortSignal.timeout(10_000),
    })
    if (!r.ok) console.error('Avviso di segnalazione non inviato', r.status)
  } catch (e) {
    console.error('Avviso di segnalazione non inviato', e instanceof Error ? e.message : e)
  }
}
