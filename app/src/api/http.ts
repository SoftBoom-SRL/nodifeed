import type { Connection, Decision, Me, Person, Question, Report } from '@/domain/types';

import { ApiError, type Api, type AccessLink, type HistoryPage, type Invite, type Session } from './types';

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

export type SignUp = { name: string } & ({ invite: string } | { organization: string });

/** Le chiamate pubbliche, prima di avere un token. */
export const auth = {
  /** Lo stesso request_id non crea una seconda persona, se la prima risposta si è persa. */
  signUp: (server: string, request_id: string, who: SignUp) =>
    call<{ token: string; me: Me }>(server, 'POST', '/auth/signup', { body: { request_id, ...who } }),
  access: (server: string, token: string) =>
    call<{ token: string; me: Me }>(server, 'POST', '/auth/access', { body: { token } }),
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
  leaveOrganization = (org: string) => this.go<void>('DELETE', `/organization/membership?organization=${enc(org)}`);
  createInvite = (org: string) => this.go<Invite>('POST', `/invites?organization=${enc(org)}`);
  people = () => this.go<{ people: Person[] }>('GET', '/people').then((r) => r.people);
  removePerson = (id: string, org: string) => this.go<void>('DELETE', `/people/${enc(id)}?organization=${enc(org)}`);

  block = (id: string) => this.go<void>('PUT', `/people/${enc(id)}/block`);
  unblock = (id: string) => this.go<void>('DELETE', `/people/${enc(id)}/block`);
  report = (report: Report) => this.go<void>('POST', '/reports', report);

  accessLink = (permanent: boolean) => this.go<AccessLink>('POST', '/me/access-link', permanent ? { permanent } : {});
  accessLinkFor = (id: string) => this.go<AccessLink>('POST', `/people/${enc(id)}/access-link`, {});

  connectCode = () => this.go<{ code: string; expires_in: number }>('POST', '/me/connect-code');
  connections = () => this.go<{ connections: Connection[] }>('GET', '/connections').then((r) => r.connections);
  disconnect = (id: string) => this.go<void>('DELETE', `/connections/${enc(id)}`);

  todo = () => this.go<{ decisions: Decision[] }>('GET', '/decisions/todo').then((r) => r.decisions);
  history = (cursor?: string) =>
    this.go<HistoryPage>('GET', `/decisions/history?limit=30${cursor ? `&cursor=${enc(cursor)}` : ''}`);

  answer = (id: string, option: number, reason = '') =>
    this.go<Decision>('PUT', `/decisions/${enc(id)}/answer`, { option, reason });
  reply = (id: string, text: string) => this.go<Decision>('PUT', `/decisions/${enc(id)}/reply`, { text });
  pass = (id: string, to: string) => this.go<Decision>('POST', `/decisions/${enc(id)}/pass`, { to });
  withdraw = (id: string, reason = '') =>
    this.go<Decision>('PUT', `/decisions/${enc(id)}/withdrawal`, { reason });
  edit = (id: string, question: Question) => this.go<Decision>('PUT', `/decisions/${enc(id)}/question`, question);
  undo = (d: Pick<Decision, 'id'>, what: 'answer' | 'pass' | 'withdrawal') =>
    this.go<Decision>('DELETE', `/decisions/${enc(d.id)}/${what}`);

  registerDevice = (token: string, platform: 'ios' | 'android') =>
    this.go<void>('PUT', '/devices', { token, platform });
}
