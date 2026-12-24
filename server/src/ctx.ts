import type { Config } from './config.js'
import type { Db } from './db.js'

/** Quello che serve a tutte le funzioni del server. `now` è qui perché i test possano spostare l'orologio. */
export type Ctx = {
  config: Config
  db: Db
  now: () => Date
  /** Avvisa chi manda le notifiche che ce n'è una nuova. */
  wake: () => void
}
