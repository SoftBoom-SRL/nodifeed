import { AppError } from './errors.js'
import type { Ctx } from './ctx.js'
import { MINUTE } from './util.js'

/** Limite di tentativi in memoria, per istanza. */
export function createLimiter(ctx: Pick<Ctx, 'now'>) {
  const seen = new Map<string, { n: number; until: number }>()
  let swept = 0
  return (key: string, max: number, windowMs: number) => {
    const now = ctx.now().getTime()
    // Al massimo una volta al minuto: con molti indirizzi diversi scorrerli a ogni richiesta fermerebbe il server
    if (seen.size > 10_000 && now - swept > MINUTE) {
      swept = now
      for (const [k, v] of seen) if (v.until <= now) seen.delete(k)
    }
    const e = seen.get(key)
    if (!e || e.until <= now) return void seen.set(key, { n: 1, until: now + windowMs })
    if (++e.n > max) throw new AppError('too_many_requests', undefined, Math.ceil((e.until - now) / 1000))
  }
}
export type Limiter = ReturnType<typeof createLimiter>

/** Chi ha un indirizzo IPv6 ne ha miliardi, tutti nella stessa rete /64: per i limiti conta la rete. */
export function network(ip: string) {
  const v4 = /^::ffff:(\d+(?:\.\d+){3})$/i.exec(ip)?.[1]
  if (v4 || !ip.includes(':')) return v4 ?? ip
  const [head = '', tail] = ip.toLowerCase().split('::')
  const start = head ? head.split(':') : []
  const end = tail ? tail.split(':') : []
  const full = tail === undefined ? start : [...start, ...Array(Math.max(0, 8 - start.length - end.length)).fill('0'), ...end]
  return full.slice(0, 4).map(g => g.replace(/^0+(?=.)/, '')).join(':')
}
