import type { Connection, Decision, Me, Person, Question, Report } from '@/domain/types';

export type Session = {
  server: string;
  token: string;
  /** Di chi è l’accesso: l’id della persona. */
  account: string;
};

export type HistoryPage = { decisions: Decision[]; next_cursor: string | null };
export type MePatch = Partial<Pick<Me, 'name' | 'bio' | 'timezone' | 'reminders' | 'reminder_hour'>>;
export type Invite = { id: string; url: string; expires_at: string };
export type AccessLink = { url: string; expires_at: string | null };

/** Le chiamate che servono dopo l'ingresso. Le realizzano http.ts e demo.ts. */
export interface Api {
  me(): Promise<Me>;
  updateMe(patch: MePatch): Promise<Me>;
  deleteMe(): Promise<void>;
  logout(): Promise<void>;

  createOrganization(name: string): Promise<Me>;
  acceptInvite(token: string): Promise<Me>;
  leaveOrganization(organizationId: string): Promise<void>;
  createInvite(organizationId: string): Promise<Invite>;
  /** I colleghi di tutte le aziende. */
  people(): Promise<Person[]>;
  removePerson(id: string, organizationId: string): Promise<void>;
  /** Le sue richieste aperte tornano a lui e non ne arrivano altre. */
  block(personId: string): Promise<void>;
  unblock(personId: string): Promise<void>;
  report(report: Report): Promise<void>;

  /** Un link per entrare da un altro telefono: subito, oppure da tenere da parte. */
  accessLink(permanent: boolean): Promise<AccessLink>;
  /** Fa rientrare chi ha perso il telefono. Solo per chi ha creato l'organizzazione. */
  accessLinkFor(personId: string): Promise<AccessLink>;

  connectCode(): Promise<{ code: string; expires_in: number }>;
  connections(): Promise<Connection[]>;
  disconnect(id: string): Promise<void>;

  todo(): Promise<Decision[]>;
  history(cursor?: string): Promise<HistoryPage>;
  /** Risponde, modifica entro il minuto, o decide al posto di chi non ha risposto. */
  answer(id: string, option: number, reason?: string): Promise<Decision>;
  /** Risponde con un testo al posto di una scelta. Si annulla come una risposta. */
  reply(id: string, text: string): Promise<Decision>;
  pass(id: string, to: string): Promise<Decision>;
  withdraw(id: string, reason?: string): Promise<Decision>;
  /** Cambia la domanda finché aspetta risposta. Quella restituita ha un altro id. */
  edit(id: string, question: Question): Promise<Decision>;
  undo(d: Pick<Decision, 'id'>, what: 'answer' | 'pass' | 'withdrawal'): Promise<Decision>;

  registerDevice(token: string, platform: 'ios' | 'android'): Promise<void>;
}

export class ApiError extends Error {
  constructor(
    /** I codici del contratto, più "offline" quando il server non risponde. */
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}
