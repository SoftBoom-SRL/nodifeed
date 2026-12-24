import { getConnInfo } from '@hono/node-server/conninfo'
import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { cors } from 'hono/cors'
import { apiRoutes } from './api.js'
import type { Ctx } from './ctx.js'
import { AppError } from './errors.js'
import { createLimiter } from './limit.js'
import { mcpEndpoint } from './mcp.js'
import { authorizationServerMetadata, oauthRoutes, resourceMetadata } from './oauth.js'
import { invitePage, messagePage } from './pages.js'
import { readInvite } from './people.js'

export function createApp(ctx: Ctx) {
  const app = new Hono()
  const limit = createLimiter(ctx)
  const mcp = mcpEndpoint(ctx)
  const ip = (c: Context) => {
    if (ctx.config.IP_HEADER) return c.req.header(ctx.config.IP_HEADER) ?? 'sconosciuto'
    try { return getConnInfo(c).remote.address ?? 'sconosciuto' } catch { return 'sconosciuto' }
  }

  app.use(bodyLimit({ maxSize: 64 * 1024, onError: c => c.json({ error: { code: 'invalid', message: 'Richiesta troppo grande.' } }, 413) }))
  app.onError((e, c) => {
    if (e instanceof AppError) {
      if (e.retryAfter) c.header('retry-after', String(e.retryAfter))
      return c.json({ error: { code: e.code, message: e.message } }, e.status)
    }
    console.error(e)
    return c.json({ error: { code: 'internal', message: 'C’è stato un problema. Riprova tra poco.' } }, 500)
  })
  app.notFound(c => c.json({ error: { code: 'not_found', message: 'Non trovato.' } }, 404))

  app.get('/health', async c => { await ctx.db.query('select 1'); return c.json({ ok: true }) })
  app.route('/v1', apiRoutes(ctx, limit, ip))

  app.get('/i/:token', async c => {
    c.header('referrer-policy', 'no-referrer')
    c.header('cache-control', 'no-store')
    limit(`invite:${ip(c)}`, 300, 3_600_000)
    const token = c.req.param('token')
    try {
      const invite = await readInvite(ctx, token)
      return c.html(invitePage({ ...invite, token, server: ctx.config.PUBLIC_URL, ios: ctx.config.APP_STORE_URL, android: ctx.config.PLAY_STORE_URL }))
    } catch (e) {
      if (!(e instanceof AppError)) throw e
      return c.html(messagePage('Invito non valido', e.message), e.status)
    }
  })

  // Anche i client MCP che girano in un browser devono poter leggere queste risposte
  const open = cors({
    origin: '*',
    allowHeaders: ['authorization', 'content-type', 'accept', 'mcp-protocol-version', 'mcp-method', 'mcp-name', 'mcp-session-id', 'last-event-id'],
    exposeHeaders: ['www-authenticate', 'mcp-session-id'],
  })
  for (const path of ['/.well-known/*', '/oauth/token', '/oauth/register', '/oauth/revoke', '/mcp']) app.use(path, open)
  app.get('/.well-known/oauth-authorization-server', c => c.json(authorizationServerMetadata(ctx)))
  app.get('/.well-known/oauth-protected-resource', c => c.json(resourceMetadata(ctx)))
  app.get('/.well-known/oauth-protected-resource/mcp', c => c.json(resourceMetadata(ctx)))
  app.route('/oauth', oauthRoutes(ctx, limit, ip))
  app.all('/mcp', c => mcp.fetch(c.req.raw))

  return { fetch: app.fetch, request: app.request, close: mcp.close }
}
