import { APP_NAME } from './brand.js'
import { serve } from '@hono/node-server'
import { createApp } from './app.js'
import { loadConfig } from './config.js'
import type { Ctx } from './ctx.js'
import { connect, migrate } from './db.js'
import { createMailer } from './mail.js'
import { createPush, startWorker } from './push.js'

const config = loadConfig()
const db = connect(config.DATABASE_URL)
await migrate(db)

const ctx: Ctx = { config, db, mail: createMailer(config), now: () => new Date(), wake: () => {} }
const worker = startWorker(ctx, createPush(config))
ctx.wake = worker.wake

const app = createApp(ctx)
const server = serve({ fetch: app.fetch, port: config.PORT }, i => console.log(`${APP_NAME} in ascolto sulla porta ${i.port}`))

let stopping = false
const stop = async () => {
  if (stopping) return
  stopping = true
  // Railway concede poco tempo: si chiude in ordine, ma senza aspettare all'infinito
  setTimeout(() => process.exit(1), 8000).unref()
  server.close()
  await app.close()
  await worker.stop()
  await db.end()
  process.exit(0)
}
process.on('SIGTERM', stop)
process.on('SIGINT', stop)
