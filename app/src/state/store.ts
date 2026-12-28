import AsyncStorage from '@react-native-async-storage/async-storage';

import { ApiError, apiFor, type Api, type Session } from '@/api';
import type { EntryLink } from '@/domain/server';
import type { Decision, Me, Person } from '@/domain/types';

import { loadSession, saveSession } from './session';

/** Una decisione con la scadenza del minuto misurata sull'orologio di questo telefono. */
export type Item = Decision & { undoAt: number };

export type State = {
  status: 'loading' | 'out' | 'in';
  session: Session | null;
  me: Me | null;
  /** Il consenso al trattamento da parte degli assistenti AI, chiesto una volta per account. */
  consent: boolean;
  people: Person[];
  todo: Item[];
  history: Item[];
  cursor: string | null;
  /** true dopo il primo caricamento riuscito delle decisioni. */
  loaded: boolean;
  tab: 'todo' | 'history';
  /** La decisione aperta da una notifica: si mostra per prima. */
  firstId: string | null;
  /** La decisione da passare, se si è toccato Passa nella notifica. */
  passId: string | null;
  notice: string | null;
  /** Il link di invito o di rientro aperto e non ancora usato. */
  link: EntryLink | null;
};

const empty: Omit<State, 'status' | 'link'> = {
  session: null,
  me: null,
  consent: false,
  people: [],
  todo: [],
  history: [],
  cursor: null,
  loaded: false,
  tab: 'todo',
  firstId: null,
  passId: null,
  notice: null,
};

const consentKey = (session: Session, me: Me) => `consent.v2.${session.server}.${me.id}`;
const item = (d: Decision): Item => ({ ...d, undoAt: d.undo ? Date.now() + d.undo.remaining_ms : 0 });

export class Store {
  private state: State = { status: 'loading', link: null, ...empty };
  private listeners = new Set<() => void>();
  private api: Api | null = null;
  /** Cresce a ogni azione: scarta le letture partite prima, che riporterebbero dati vecchi. */
  private version = 0;
  private running: Promise<void> | null = null;
  private noticeTimer?: ReturnType<typeof setTimeout>;

  get = () => this.state;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  set(patch: Partial<State>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((fn) => fn());
  }

  say(notice: string | null) {
    clearTimeout(this.noticeTimer);
    this.set({ notice });
    if (notice) this.noticeTimer = setTimeout(() => this.set({ notice: null }), 5000);
  }

  // Ingresso e uscita

  async start() {
    const session = await loadSession().catch(() => null);
    if (session) await this.enter(session);
    else this.set({ status: 'out' });
  }

  async signIn(session: Session, me?: Me) {
    await saveSession(session);
    await this.enter(session, me);
  }

  private async enter(session: Session, me?: Me) {
    this.api = apiFor(session);
    this.set({ ...empty, status: 'in', session, me: me ?? null });
    if (me) await this.setMe(me);
    await this.refresh();
  }

  private async setMe(me: Me) {
    const { session } = this.state;
    if (!session) return;
    const consent = session.server === 'demo' || !!(await AsyncStorage.getItem(consentKey(session, me)));
    if (this.state.session === session) this.set({ me, consent });
  }

  async acceptConsent() {
    const { session, me } = this.state;
    if (!session || !me) return;
    await AsyncStorage.setItem(consentKey(session, me), new Date().toISOString());
    this.set({ consent: true });
    await this.refresh();
  }

  async clearSession(notice: string | null = null) {
    this.version++;
    this.api = null;
    await saveSession(null);
    this.set({ status: 'out', ...empty });
    if (notice) this.say(notice);
  }

  async logout() {
    // Senza rete si esce lo stesso da questo telefono
    await this.api?.logout().catch(() => {});
    await this.clearSession();
  }

  async deleteAccount() {
    await this.client.deleteMe();
    await this.clearSession('Account eliminato.');
  }

  async leaveOrganization(id: string) {
    await this.client.leaveOrganization(id);
    if (this.state.session?.server === 'demo') return this.clearSession();
    this.version++;
    this.set({ people: [], todo: [], history: [], cursor: null, loaded: false, tab: 'todo' });
    await this.refresh();
  }

  /** Le chiamate che cambiano il profilo o l'organizzazione restituiscono sempre Me. */
  async updateMe(change: (api: Api) => Promise<Me>) {
    await this.setMe(await change(this.client));
    await this.refresh();
  }

  /** Blocca o sblocca una persona e rilegge le decisioni, perché le sue tornano indietro. */
  async setBlocked(personId: string, blocked: boolean) {
    await (blocked ? this.client.block(personId) : this.client.unblock(personId));
    this.version++;
    await this.refreshAgain();
  }

  get client(): Api {
    if (!this.api) throw new ApiError('unauthorized', 'Bisogna entrare di nuovo.');
    return this.api;
  }

  async removePerson(personId: string, organizationId: string) {
    await this.client.removePerson(personId, organizationId);
    this.version++;
    await this.refreshAgain();
  }

  // Decisioni

  refresh(): Promise<void> {
    return (this.running ??= this.load().finally(() => (this.running = null)));
  }

  private async load() {
    const { api, version } = this;
    if (!api) return;
    const stale = () => this.api !== api || this.version !== version;
    try {
      const me = await api.me();
      if (stale()) return;
      await this.setMe(me);
      if (!me.organizations.length || !this.state.consent) return;
      const [people, todo, page] = await Promise.all([api.people(), api.todo(), api.history()]);
      if (stale()) return;
      // Le pagine più vecchie già aperte restano, senza doppioni
      const seen = new Set([...todo, ...page.decisions].map((d) => d.id));
      const last = page.decisions.at(-1)?.updated_at ?? '';
      const older = page.next_cursor
        ? this.state.history.filter((d) => !seen.has(d.id) && d.updated_at < last)
        : [];
      this.set({
        people,
        todo: todo.map(item),
        history: [...page.decisions.map(item), ...older],
        cursor: older.length ? this.state.cursor : page.next_cursor,
        loaded: true,
      });
    } catch (e) {
      if (!stale()) await this.failed(e, !this.state.loaded);
    }
  }

  async more() {
    const { cursor, history } = this.state;
    const { version } = this;
    if (!cursor) return;
    try {
      const page = await this.client.history(cursor);
      if (this.version !== version || this.state.cursor !== cursor) return;
      const seen = new Set(history.map((d) => d.id));
      this.set({
        history: [...history, ...page.decisions.filter((d) => !seen.has(d.id)).map(item)],
        cursor: page.next_cursor,
      });
    } catch (e) {
      await this.failed(e);
    }
  }

  /** Esegue un'azione e mette la decisione aggiornata al suo posto. false se non è riuscita.
   *  `replaces` è l'id della versione di prima, quando si modifica la domanda. */
  async act(change: (api: Api) => Promise<Decision>, replaces?: string): Promise<boolean> {
    try {
      const next = await change(this.client);
      this.version++;
      this.place(next, replaces);
      return true;
    } catch (e) {
      await this.failed(e);
      if (e instanceof ApiError && e.code !== 'offline') void this.refreshAgain();
      return false;
    }
  }

  private async refreshAgain() {
    await this.running;
    await this.refresh();
  }

  private place(d: Decision, replaces = d.id) {
    const { me, todo, history, firstId, passId } = this.state;
    const rest = (list: Item[]) => list.filter((x) => x.id !== d.id && x.id !== replaces);
    const mine = d.state === 'waiting' && d.assignee.id === me?.id;
    this.set({
      todo: mine ? [item(d), ...rest(todo)] : rest(todo),
      history: mine ? rest(history) : [item(d), ...rest(history)],
      // Una risposta annullata torna davanti
      firstId: mine ? d.id : firstId === d.id ? null : firstId,
      passId: passId === d.id ? null : passId,
      ...(mine && { tab: 'todo' as const }),
    });
  }

  /** Apre una decisione arrivata da una notifica. */
  async open(id: string | undefined, to: { tab: State['tab']; pass?: boolean }) {
    this.set({ tab: to.tab, firstId: id ?? null, passId: (to.pass && id) || null });
    await this.refreshAgain();
  }

  private async failed(e: unknown, quiet = false) {
    if (e instanceof ApiError && e.code === 'unauthorized') {
      return this.clearSession('L’accesso è scaduto. Entra di nuovo.');
    }
    if (!(e instanceof ApiError)) console.error(e);
    if (!quiet || !(e instanceof ApiError && e.code === 'offline')) {
      this.say(e instanceof ApiError ? e.message : 'Qualcosa non ha funzionato. Riprova.');
    } else {
      this.set({ notice: e.message });
    }
  }
}

export const store = new Store();

/** Le decisioni da prendere, con davanti quella aperta da una notifica. */
export function ordered(s: Pick<State, 'todo' | 'firstId'>): Item[] {
  const first = s.todo.find((d) => d.id === s.firstId);
  return first ? [first, ...s.todo.filter((d) => d !== first)] : s.todo;
}

/** L'azione più recente tra quelle annullabili. Se il suo minuto è finito lo è anche per le altre. */
export function lastUndo(s: Pick<State, 'history'>): Item | undefined {
  return s.history.filter((d) => d.undo).sort((a, b) => b.undoAt - a.undoAt)[0];
}
