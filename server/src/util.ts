import { createHash, randomBytes } from 'node:crypto'

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')
/** Token opaco: al client va il testo, nel database resta solo l'hash. */
export const newToken = (prefix: string) => `${prefix}_${randomBytes(32).toString('base64url')}`
export const after = (d: Date, ms: number) => new Date(d.getTime() + ms)

export const SECOND = 1000
export const MINUTE = 60 * SECOND
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
