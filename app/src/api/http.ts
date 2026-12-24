import type { Decision, Me, Person } from '@/domain/types';

import { ApiError, type Api, type HistoryPage, type Invite, type Session } from './types';

const TIMEOUT = 15_000;
const enc = encodeURIComponent;

async function call<T>(
  server: string,
  method: string,
  path: string,
  { body, token }: { body?: unknown; token?: string } = {},
): Promise<T> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT);
  try {
    let res: Response;
    let text: string;
    try {
      res = await fetch(`${server}/v1${path}`, {
        method,
        signal: abort.signal,
        headers: {
          Accept: 'application/json',
          ...(body !== undefined && { 'Content-Type': 'application/json' }),
          ...(token && { Authorization: `Bearer ${token}` }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      text = await res.text();
    } catch {
      throw new ApiError('offline', 'Non riesco a collegarmi. Controlla la connessione e riprova.');
    }
    let json: any;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      json = undefined;
    }
    if (!res.ok) {
      // Un 5xx o un proxy che non risponde si può riprovare come se mancasse la rete
      const fallback = res.status >= 500 ? 'offline' : 'unknown';
      throw new ApiError(
        json?.error?.code ?? fallback,
        json?.error?.message ?? 'Qualcosa non ha funzionato. Riprova tra poco.',
      );
    }
    return json as T;
  } finally {
    clearTimeout(timer);
  }
}

/** Le chiamate pubbliche, prima di avere un token. */
export const auth = {
  sendCode: (server: string, email: string) =>
    call<{ login_id: string; expires_in: number }>(server, 'POST', '/auth/code', { body: { email } }),
  verify: (server: string, login_id: string, code: string) =>
    call<{ token: string; me: Me }>(server, 'POST', '/auth/verify', { body: { login_id, code } }),
  invite: (server: string, token: string) =>
    call<{ organization: string; invited_by: string }>(server, 'GET', `/invites/${enc(token)}`),
};

export class HttpApi implements Api {
  constructor(private readonly session: Session) {}

  private go<T>(method: string, path: string, body?: unknown) {
    return call<T>(this.session.server, method, path, { body, token: this.session.token });
  }

  me = () => this.go<Me>('GET', '/me');
  updateMe = (patch: Parameters<Api['updateMe']>[0]) => this.go<Me>('PATCH', '/me', patch);
  deleteMe = () => this.go<void>('DELETE', '/me');
  logout = () => this.go<void>('POST', '/auth/logout');

  createOrganization = (name: string) => this.go<Me>('POST', '/organization', { name });
  acceptInvite = (token: string) => this.go<Me>('POST', `/invites/${enc(token)}/accept`);
  leaveOrganization = () => this.go<void>('DELETE', '/organization/membership');
  createInvite = () => this.go<Invite>('POST', '/invites');
  people = () => this.go<{ people: Person[] }>('GET', '/people').then((r) => r.people);

  todo = () => this.go<{ decisions: Decision[] }>('GET', '/decisions/todo').then((r) => r.decisions);
  history = (cursor?: string) =>
    this.go<HistoryPage>('GET', `/decisions/history?limit=30${cursor ? `&cursor=${enc(cursor)}` : ''}`);

  answer = (id: string, option: number, reason = '') =>
    this.go<Decision>('PUT', `/decisions/${enc(id)}/answer`, { option, reason });
  pass = (id: string, to: string) => this.go<Decision>('POST', `/decisions/${enc(id)}/pass`, { to });
  withdraw = (id: string, reason = '') =>
    this.go<Decision>('PUT', `/decisions/${enc(id)}/withdrawal`, { reason });
  undo = (d: Pick<Decision, 'id'>, what: 'answer' | 'pass' | 'withdrawal') =>
    this.go<Decision>('DELETE', `/decisions/${enc(d.id)}/${what}`);

  registerDevice = (token: string, platform: 'ios' | 'android') =>
    this.go<void>('PUT', '/devices', { token, platform });
}
