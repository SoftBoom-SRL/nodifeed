import { AppError } from './errors.js'
import type { Ctx } from './ctx.js'

/** Limite di tentativi in memoria, per istanza. I limiti sulle email stanno nel database. */
export function createLimiter(ctx: Pick<Ctx, 'now'>) {
  const seen = new Map<string, { n: number; until: number }>()
  return (key: string, max: number, windowMs: number) => {
    const now = ctx.now().getTime()
    if (seen.size > 10_000) for (const [k, v] of seen) if (v.until <= now) seen.delete(k)
    const e = seen.get(key)
    if (!e || e.until <= now) return void seen.set(key, { n: 1, until: now + windowMs })
    if (++e.n > max) throw new AppError('too_many_requests', undefined, Math.ceil((e.until - now) / 1000))
  }
}
export type Limiter = ReturnType<typeof createLimiter>
