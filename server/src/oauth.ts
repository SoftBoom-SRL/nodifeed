import { APP_NAME } from './brand.js'
import { randomUUID } from 'node:crypto'
import { OAuthError, OAuthErrorCode, type AuthInfo } from '@modelcontextprotocol/server'
import { Hono, type Context } from 'hono'
import * as z from 'zod'
import { checkCode, normalizeEmail, sendCode } from './auth.js'
import type { Ctx } from './ctx.js'
import { tx, type Queryable } from './db.js'
import { AppError } from './errors.js'
import type { Limiter } from './limit.js'
import { codePage, emailPage, messagePage } from './pages.js'
import { after, DAY, HOUR, MINUTE, newToken, sha256 } from './util.js'

/**
 * Il server fa anche da authorization server OAuth 2.1 per Claude e ChatGPT: solo client pubblici,
 * registrazione dinamica (RFC 7591), PKCE S256 e refresh token che cambiano a ogni uso.
 */
export const SCOPE = 'decisions'
const ACCESS_TTL = HOUR
const REFRESH_TTL = 90 * DAY
/** Due richieste di rinnovo quasi insieme sono normali; più tardi, un token già usato è stato rubato. */
const REUSE_GRACE = MINUTE

export const mcpUrl = (ctx: Ctx) => `${ctx.config.PUBLIC_URL}/mcp`

export const authorizationServerMetadata = (ctx: Ctx) => {
  const u = ctx.config.PUBLIC_URL
  return {
    issuer: u,
    authorization_endpoint: `${u}/oauth/authorize`,
    token_endpoint: `${u}/oauth/token`,
    registration_endpoint: `${u}/oauth/register`,
    revocation_endpoint: `${u}/oauth/revoke`,
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none'],
    revocation_endpoint_auth_methods_supported: ['none'],
    code_challenge_methods_supported: ['S256'],
    scopes_supported: [SCOPE],
    authorization_response_iss_parameter_supported: true,
  }
}
export const resourceMetadata = (ctx: Ctx) => ({
  resource: mcpUrl(ctx),
  authorization_servers: [ctx.config.PUBLIC_URL],
  scopes_supported: [SCOPE],
  bearer_methods_supported: ['header'],
  resource_name: APP_NAME,
})

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])
const isLoopback = (u: URL) => u.protocol === 'http:' && LOOPBACK.has(u.hostname)

/** https, oppure un programma sullo stesso computer. Niente altri schemi, che potrebbero eseguire codice. */
export function validRedirect(raw: string) {
  if (!URL.canParse(raw)) return false
  const u = new URL(raw)
  return !u.hash && !u.username && !u.password && (u.protocol === 'https:' || u.protocol === 'cursor:' || isLoopback(u))
}
/** Confronto esatto; per i programmi locali la porta cambia ogni volta (RFC 8252). */
export function redirectMatches(registered: string, asked: string) {
  if (registered === asked) return true
  if (!URL.canParse(asked)) return false
  const [a, b] = [new URL(registered), new URL(asked)]
  if (!isLoopback(a) || !isLoopback(b)) return false
  a.port = b.port = ''
  return a.href === b.href
}

class TokenError extends Error {
  constructor(readonly code: 'invalid_request' | 'invalid_grant' | 'invalid_client' | 'unsupported_grant_type' | 'invalid_target') { super(code) }
}

const Registration = z.object({
  client_name: z.string().trim().min(1).max(100).catch('Programma sconosciuto'),
  redirect_uris: z.array(z.string().max(2000)).min(1).max(10),
})

type Request = { id: string; client_id: string; redirect_uri: string; state: string | null; challenge: string; name: string }

export function oauthRoutes(ctx: Ctx, limit: Limiter, ip: (c: Context) => string) {
  const app = new Hono()
  const issuer = ctx.config.PUBLIC_URL

  app.use(async (c, next) => {
    await next()
    c.header('cache-control', 'no-store')
    c.header('referrer-policy', 'no-referrer')
    c.header('x-frame-options', 'DENY')
    // Manca form-action: Chrome lo applica anche al ritorno verso Claude o ChatGPT e lo bloccherebbe
    c.header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
  })
  app.onError((e, c) => {
    if (e instanceof TokenError) return c.json({ error: e.code }, 400)
    if (e instanceof AppError) {
      if (e.retryAfter) c.header('retry-after', String(e.retryAfter))
      return c.html(messagePage('Non è andata', e.message), e.status)
    }
    console.error(e)
    return c.html(messagePage('Non è andata', 'C’è stato un problema. Riprova tra poco.'), 500)
  })

  const back = (r: Pick<Request, 'redirect_uri' | 'state'>, params: Record<string, string>) => {
    const u = new URL(r.redirect_uri)
    for (const [k, v] of Object.entries({ ...params, iss: issuer })) u.searchParams.set(k, v)
    if (r.state !== null) u.searchParams.set('state', r.state)
    return u.href
  }
  const host = (uri: string) => { const u = new URL(uri); return isLoopback(u) ? 'questo computer' : u.host || u.protocol.replace(':', '') }

  app.post('/register', async c => {
    limit(`register:${ip(c)}`, 60, HOUR)
    const r = Registration.safeParse(await c.req.json().catch(() => null))
    if (!r.success) return c.json({ error: 'invalid_client_metadata' }, 400)
    if (!r.data.redirect_uris.every(validRedirect)) return c.json({ error: 'invalid_redirect_uri' }, 400)
    const id = newToken('dlc')
    await ctx.db.query('insert into oauth_clients (id, name, redirect_uris, created_at) values ($1, $2, $3, $4)',
      [id, r.data.client_name, JSON.stringify(r.data.redirect_uris), ctx.now()])
    return c.json({
      client_id: id,
      client_id_issued_at: Math.floor(ctx.now().getTime() / 1000),
      client_name: r.data.client_name,
      redirect_uris: r.data.redirect_uris,
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      scope: SCOPE,
    }, 201)
  })

  app.get('/authorize', async c => {
    const q = c.req.query()
    const { rows } = await ctx.db.query<{ name: string; redirect_uris: string[] }>(
      'select name, redirect_uris from oauth_clients where id = $1', [q.client_id ?? ''])
    const client = rows[0]
    const redirect = q.redirect_uri ?? (client?.redirect_uris.length === 1 ? client.redirect_uris[0]! : '')
    // Senza un indirizzo di ritorno sicuro l'errore si mostra qui, non si rimanda a nessuno
    if (!client || !client.redirect_uris.some(u => redirectMatches(u, redirect))) {
      throw new AppError('invalid', 'Il collegamento non è valido. Riparti da Claude o ChatGPT.')
    }
    const r = { redirect_uri: redirect, state: q.state ?? null }
    if (q.response_type !== 'code') return c.redirect(back(r, { error: 'unsupported_response_type' }))
    if (q.code_challenge_method !== 'S256' || !/^[\w-]{43}$/.test(q.code_challenge ?? '')) {
      return c.redirect(back(r, { error: 'invalid_request', error_description: 'PKCE S256 required' }))
    }
    if (q.resource !== undefined && !sameResource(ctx, q.resource)) return c.redirect(back(r, { error: 'invalid_target' }))
    const id = newToken('dlr')
    await ctx.db.query(
      'insert into oauth_requests (id, client_id, redirect_uri, state, challenge, expires_at) values ($1, $2, $3, $4, $5, $6)',
      [id, q.client_id, redirect, r.state, q.code_challenge, after(ctx.now(), 30 * MINUTE)])
    return c.html(emailPage({ request: id, client: client.name, host: host(redirect) }))
  })

  const form = async (c: Context) => {
    const b = await c.req.parseBody()
    return (k: string) => (typeof b[k] === 'string' ? b[k] : '')
  }
  const find = async (q: Queryable, id: string) => {
    const { rows } = await q.query<Request>(
      `select r.*, c.name from oauth_requests r join oauth_clients c on c.id = r.client_id
       where r.id = $1 and r.expires_at > $2`, [id, ctx.now()])
    if (!rows[0]) throw new AppError('invalid', 'Il collegamento è scaduto. Riparti da Claude o ChatGPT.')
    return rows[0]
  }
  const shown = (r: Request) => ({ request: r.id, client: r.name, host: host(r.redirect_uri) })

  app.post('/email', async c => {
    limit(`code:${ip(c)}`, 60, HOUR)
    const f = await form(c)
    const r = await find(ctx.db, f('request'))
    const email = z.email().max(254).safeParse(normalizeEmail(f('email')))
    if (!email.success) return c.html(emailPage({ ...shown(r), error: 'Controlla l’indirizzo email.' }), 400)
    const { login_id } = await sendCode(ctx, email.data, `Serve per collegare ${r.name} al tuo account ${APP_NAME}.`)
    return c.html(codePage({ ...shown(r), login: login_id, email: email.data }))
  })

  // Codice e consenso arrivano insieme: approva solo chi legge quella casella di posta
  app.post('/approve', async c => {
    limit(`verify:${ip(c)}`, 60, HOUR)
    const f = await form(c)
    const r = await find(ctx.db, f('request'))
    let email: string
    try {
      email = await checkCode(ctx, f('login'), f('code'))
    } catch (e) {
      if (!(e instanceof AppError)) throw e
      return c.html(codePage({ ...shown(r), login: f('login'), email: f('email'), error: e.message }), 400)
    }
    const user = await ctx.db.query<{ id: string }>('select id from users where email = $1 and org_id is not null', [email])
    if (!user.rows[0]) {
      return c.html(messagePage(`Prima entra in ${APP_NAME}`, `Questa email non è ancora in un’organizzazione. Apri ${APP_NAME} sul telefono, entra con la stessa email e poi ripeti il collegamento.`), 403)
    }
    const code = newToken('dlx')
    await tx(ctx.db, async t => {
      const used = await t.query('delete from oauth_requests where id = $1', [r.id])
      if (!used.rowCount) throw new AppError('invalid', 'Il collegamento è già stato usato.')
      await t.query(
        `insert into oauth_codes (hash, client_id, user_id, redirect_uri, challenge, family, expires_at)
         values ($1, $2, $3, $4, $5, $6, $7)`,
        [sha256(code), r.client_id, user.rows[0]!.id, r.redirect_uri, r.challenge, randomUUID(), after(ctx.now(), 5 * MINUTE)])
      await t.query('update oauth_clients set used_at = $2 where id = $1', [r.client_id, ctx.now()])
    })
    return c.redirect(back(r, { code }), 303)
  })

  app.post('/cancel', async c => {
    const r = await find(ctx.db, (await form(c))('request'))
    await ctx.db.query('delete from oauth_requests where id = $1', [r.id])
    return c.redirect(back(r, { error: 'access_denied' }), 303)
  })

  app.post('/token', async c => {
    limit(`token:${ip(c)}`, 600, HOUR)
    const f = await form(c)
    if (f('resource') && !sameResource(ctx, f('resource'))) throw new TokenError('invalid_target')
    if (f('grant_type') === 'authorization_code') return c.json(await exchangeCode(ctx, f))
    if (f('grant_type') === 'refresh_token') return c.json(await refresh(ctx, f))
    throw new TokenError('unsupported_grant_type')
  })

  app.post('/revoke', async c => {
    const f = await form(c)
    await ctx.db.query(
      'delete from oauth_tokens where family in (select family from oauth_tokens where hash = $1)', [sha256(f('token'))])
    return c.body(null, 200)
  })
  return app
}

const sameResource = (ctx: Ctx, r: string) => r.replace(/\/$/, '') === mcpUrl(ctx)

async function issue(ctx: Ctx, q: Queryable, o: { family: string; client_id: string; user_id: string }) {
  const [access, refreshToken] = [newToken('dla'), newToken('dlf')]
  const now = ctx.now()
  await q.query(
    `insert into oauth_tokens (hash, kind, family, client_id, user_id, expires_at)
     values ($1, 'access', $3, $4, $5, $6), ($2, 'refresh', $3, $4, $5, $7)`,
    [sha256(access), sha256(refreshToken), o.family, o.client_id, o.user_id, after(now, ACCESS_TTL), after(now, REFRESH_TTL)])
  return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_TTL / 1000, refresh_token: refreshToken, scope: SCOPE }
}

type Form = (k: string) => string
/** `revoke` si applica fuori dalla transazione, che con l'errore verrebbe annullata. */
type Outcome = { tokens: Awaited<ReturnType<typeof issue>> } | { revoke?: string }

async function settle(ctx: Ctx, r: Outcome) {
  if ('tokens' in r) return r.tokens
  if (r.revoke) await ctx.db.query('delete from oauth_tokens where family = $1', [r.revoke])
  throw new TokenError('invalid_grant')
}

async function exchangeCode(ctx: Ctx, f: Form) {
  return settle(ctx, await tx<Outcome>(ctx.db, async t => {
    const { rows } = await t.query<{ client_id: string; user_id: string; redirect_uri: string; challenge: string; family: string; expires_at: Date; used_at: Date | null }>(
      'select * from oauth_codes where hash = $1 for update', [sha256(f('code'))])
    const code = rows[0]
    if (!code || code.client_id !== f('client_id')) return {}
    if (code.used_at) return { revoke: code.family }
    const challenge = Buffer.from(sha256(f('code_verifier')), 'hex').toString('base64url')
    if (code.expires_at <= ctx.now() || challenge !== code.challenge) return {}
    if (f('redirect_uri') && f('redirect_uri') !== code.redirect_uri) return {}
    await t.query('update oauth_codes set used_at = $2 where hash = $1', [sha256(f('code')), ctx.now()])
    return { tokens: await issue(ctx, t, code) }
  }))
}

async function refresh(ctx: Ctx, f: Form) {
  return settle(ctx, await tx<Outcome>(ctx.db, async t => {
    const { rows } = await t.query<{ client_id: string; user_id: string; family: string; expires_at: Date; used_at: Date | null }>(
      `select * from oauth_tokens where hash = $1 and kind = 'refresh' for update`, [sha256(f('refresh_token'))])
    const old = rows[0]
    if (!old || old.client_id !== f('client_id') || old.expires_at <= ctx.now()) return {}
    if (old.used_at && after(old.used_at, REUSE_GRACE) < ctx.now()) return { revoke: old.family }
    await t.query('update oauth_tokens set used_at = coalesce(used_at, $2) where hash = $1', [sha256(f('refresh_token')), ctx.now()])
    return { tokens: await issue(ctx, t, old) }
  }))
}

/** Controlla il token che Claude o ChatGPT mandano all'MCP. */
export async function verifyAccessToken(ctx: Ctx, token: string): Promise<AuthInfo> {
  const { rows } = await ctx.db.query<{ client_id: string; user_id: string; expires_at: Date; name: string }>(
    `select t.client_id, t.user_id, t.expires_at, c.name from oauth_tokens t join oauth_clients c on c.id = t.client_id
     where t.hash = $1 and t.kind = 'access' and t.expires_at > $2`, [sha256(token), ctx.now()])
  const r = rows[0]
  if (!r) throw new OAuthError(OAuthErrorCode.InvalidToken, 'Token non valido o scaduto')
  return {
    token,
    clientId: r.client_id,
    scopes: [SCOPE],
    expiresAt: Math.floor(r.expires_at.getTime() / 1000),
    resource: new URL(mcpUrl(ctx)),
    extra: { userId: r.user_id, clientName: r.name },
  }
}
