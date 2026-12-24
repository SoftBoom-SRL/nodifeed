import pg from 'pg'
import { MIGRATIONS } from './migrations.js'

export type Db = pg.Pool
export type Tx = pg.PoolClient
export type Queryable = Pick<pg.Pool, 'query'>

export const connect = (url: string): Db => {
  const pool = new pg.Pool({ connectionString: url, max: 10 })
  // Senza ascoltatore, una connessione inattiva che cade fermerebbe il processo
  pool.on('error', e => console.error('Connessione al database persa', e.message))
  return pool
}

export async function tx<T>(db: Db, fn: (t: Tx) => Promise<T>): Promise<T> {
  const c = await db.connect()
  let broken: Error | undefined
  try {
    await c.query('begin')
    const r = await fn(c)
    await c.query('commit')
    return r
  } catch (e) {
    await c.query('rollback').catch((err: Error) => { broken = err })
    throw e
  } finally {
    c.release(broken)
  }
}

/** Applica le migrazioni mancanti. Il lock evita che due istanze partano insieme. */
export async function migrate(db: Db) {
  await tx(db, async t => {
    await t.query('select pg_advisory_xact_lock(727001)')
    await t.query('create table if not exists schema_migrations (version int primary key, applied_at timestamptz not null default now())')
    const { rows } = await t.query<{ v: number }>('select coalesce(max(version), 0) v from schema_migrations')
    for (let i = rows[0]!.v; i < MIGRATIONS.length; i++) {
      await t.query(MIGRATIONS[i]!)
      await t.query('insert into schema_migrations (version) values ($1)', [i + 1])
    }
  })
}
