import { createHash, randomBytes } from 'node:crypto'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { URL_BASE, type Env, type Person } from './helpers.js'

export const CALLBACK = 'https://claude.ai/api/mcp/auth_callback'
const verifier = randomBytes(32).toString('base64url')
const challenge = createHash('sha256').update(verifier).digest('base64url')
export const post = (e: Env, path: string, body: Record<string, string>) => e.app.request(path, { method: 'POST', body: new URLSearchParams(body) })
export const field = (html: string, name: string) => new RegExp(`name="${name}" value="([^"]*)"`).exec(html)![1]!

export const register = async (e: Env, name = 'Claude', uri = CALLBACK) => (await (await e.app.request('/oauth/register', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: name, redirect_uris: [uri] }),
})).json() as { client_id: string }).client_id

export const authorizeUrl = (client_id: string, extra: Record<string, string> = {}) => `/oauth/authorize?${new URLSearchParams({
  client_id, redirect_uri: CALLBACK, response_type: 'code', state: 'abc', code_challenge: challenge, code_challenge_method: 'S256', resource: `${URL_BASE}/mcp`, ...extra,
})}`

async function consent(e: Env, client_id: string, who: Person) {
  const html = await (await e.app.request(authorizeUrl(client_id))).text()
  const { code } = await who.ok<{ code: string }>('POST', '/me/connect-code')
  return post(e, '/oauth/approve', { request: field(html, 'request'), code: code.toLowerCase().replace('-', ' ') })
}
export async function connect(e: Env, who: Person, name = 'Claude') {
  const client_id = await register(e, name)
  const to = new URL((await consent(e, client_id, who)).headers.get('location')!)
  const code = to.searchParams.get('code')!
  const token = (extra: Record<string, string> = {}) =>
    post(e, '/oauth/token', { grant_type: 'authorization_code', client_id, code, redirect_uri: CALLBACK, code_verifier: verifier, ...extra })
  return { client_id, to, token }
}
export async function mcp(e: Env, who: Person, name?: string) {
  const { token } = await connect(e, who, name)
  const { access_token } = await (await token()).json() as { access_token: string }
  const client = new Client({ name: 'test', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL(`${URL_BASE}/mcp`), {
    fetch: async (u, i) => e.app.request(String(u), i as RequestInit),
    requestInit: { headers: { authorization: `Bearer ${access_token}` } },
  }))
  return async (tool: string, args: object = {}) => {
    const r = await client.callTool({ name: tool, arguments: args as Record<string, unknown> })
    return { error: r.isError ?? false, text: (r.content as { text: string }[])[0]!.text, data: r.structuredContent as any, client }
  }
}
