import AsyncStorage from '@react-native-async-storage/async-storage';

import type { Action, Decision, Me, Option, Person, Question, Ref } from '@/domain/types';

import { ApiError, type Api, type MePatch, type Session } from './types';

/**
 * L'app con dati di esempio, senza server. Applica le stesse regole del contratto e tiene tutto
 * sul telefono. Chi prova è Fausto.
 */

const KEY = 'demo.v5';
const MINUTE = 60_000;
export const demoSession: Session = { server: 'demo', token: 'demo', account: 'fausto' };

type Stored = Omit<Decision, 'state' | 'can' | 'undo'> & {
  /** Quando finisce il minuto dell'ultima azione, e chi l'ha fatta. */
  minute: { what: 'answer' | 'pass' | 'withdrawal'; by: string; until: number } | null;
};
type State = { me: Me; people: Person[]; decisions: Stored[] };

const fausto: Ref = { id: 'fausto', name: 'Fausto' };
const matteo: Ref = { id: 'matteo', name: 'Matteo' };
const sara: Ref = { id: 'sara', name: 'Sara' };
const azienda: Ref = { id: 'demo', name: 'Azienda di esempio' };

const opt = (label: string, detail = '', recommended = false): Option => ({ label, detail, recommended });
const yesNo = () => [opt('Sì'), opt('No')];

function seed(now: number): State {
  const ago = (min: number) => new Date(now - min * MINUTE).toISOString();
  const d = (x: Partial<Stored> & Pick<Stored, 'id' | 'question' | 'requester' | 'assignee'>, min: number): Stored => ({
    context: '',
    kind: 'yes_no',
    options: yesNo(),
    source: 'Claude',
    organization: azienda,
    path: [],
    outcome: null,
    edited: null,
    minute: null,
    created_at: ago(min),
    updated_at: x.outcome?.at ?? x.path?.at(-1)?.at ?? ago(min),
    ...x,
  });
  const person = (r: Ref, bio: string): Person => ({
    ...r,
    bio,
    is_me: r.id === fausto.id,
    blocked: false,
    organizations: [azienda.id],
  });
  return {
    me: {
      id: fausto.id,
      name: fausto.name,
      bio: '',
      timezone: 'Europe/Rome',
      reminders: true,
      reminder_hour: 10,
      has_permanent_link: false,
      organizations: [{ ...azienda, is_owner: false }],
    },
    people: [person(fausto, ''), person(matteo, 'Prodotto e clienti.'), person(sara, 'Amministrazione e fornitori.')],
    decisions: [
      d({ id: 'hosting', question: 'Paghiamo subito la fattura dell’hosting?', context: '1.805 € invece di 1.900 €.', source: 'ChatGPT', requester: matteo, assignee: fausto, path: [{ from: sara, to: fausto, at: ago(5) }] }, 6),
      d({ id: 'aurora', question: 'Diamo il 10% di sconto a Studio Aurora per altri due anni?', context: 'Da 1.200 a 1.080 € al mese.', requester: matteo, assignee: fausto }, 9),
      d({ id: 'area', question: 'Come rilasciamo l’area clienti?', context: 'I documenti oltre i 20 MB non si caricano.', kind: 'choice', requester: matteo, assignee: fausto,
        options: [opt('Subito, con un avviso', 'Il limite è scritto nella pagina', true), opt('Subito, così com’è', 'Il difetto si corregge dopo'), opt('Dopo la correzione', 'La data slitta')] }, 7),
      d({ id: 'data', question: 'Che data diamo al cliente per il collegamento al gestionale?', kind: 'choice', source: 'ChatGPT', requester: fausto, assignee: matteo,
        options: [opt('Fine gennaio'), opt('Fine febbraio'), opt('Nessuna data', 'Prima un’analisi', true)] }, 180),
      d({ id: 'termini', question: 'Pubblichiamo i nuovi termini di servizio?', requester: fausto, assignee: sara,
        outcome: { type: 'replied', option: null, by: sara, reason: 'Li sto già riscrivendo io, te li mando giovedì.', at: ago(300) } }, 420),
      d({ id: 'foto', question: 'Accettiamo il preventivo per le foto?', requester: matteo, assignee: sara, path: [{ from: fausto, to: sara, at: ago(4300) }],
        outcome: { type: 'answered', option: 1, by: sara, reason: 'Costa il doppio dell’ultima volta', at: ago(2900) } }, 5700),
      d({ id: 'oggetto', question: 'Quale oggetto usiamo per l’email di gennaio?', kind: 'choice', requester: matteo, assignee: fausto,
        options: [opt('Cosa cambia da gennaio'), opt('Le novità del nuovo anno')],
        outcome: { type: 'answered', option: 0, by: fausto, reason: '', at: ago(1440) } }, 1500),
    ],
  };
}

/** Quello che questa persona vede di una decisione. */
function view(d: Stored, me: string, now: number): Decision {
  const { minute, ...rest } = d;
  const left = minute ? minute.until - now : 0;
  const live = minute && left > 0 ? minute : null;
  const mineToUndo = live?.by === me ? live : null;
  const hidden = d.outcome && live && !mineToUndo;
  const can: Action[] = [];
  if (!d.outcome) {
    if (d.assignee.id === me) can.push('answer', ...(d.requester.id === me ? [] : ['reply' as const]), 'pass');
    else if (d.requester.id === me) can.push('answer');
    if (d.requester.id === me) can.push('withdraw', 'edit');
  } else if (mineToUndo?.what === 'answer') can.push('answer', ...(d.assignee.id === me && d.requester.id !== me ? ['reply' as const] : []));
  else if (d.outcome.type === 'replied' && !live && d.requester.id === me) can.push('edit');
  if (mineToUndo) can.push(`undo_${mineToUndo.what}`);
  return {
    ...rest,
    outcome: hidden ? null : d.outcome,
    state: !d.outcome ? 'waiting' : live ? 'closing' : d.outcome.type,
    can,
    undo: mineToUndo && {
      what: mineToUndo.what,
      until: new Date(mineToUndo.until).toISOString(),
      remaining_ms: left,
    },
  };
}

const notHere = async (): Promise<never> => {
  throw new ApiError('not_allowed', 'Con i dati di esempio non si può fare.');
};
const closed = () => new ApiError('closed', 'Il minuto è passato: la decisione è chiusa.');

export class DemoApi implements Api {
  constructor(private readonly now: () => number = Date.now) {}

  private async read(): Promise<State> {
    const saved = await AsyncStorage.getItem(KEY);
    if (saved) return JSON.parse(saved);
    const fresh = seed(this.now());
    await this.write(fresh);
    return fresh;
  }

  private write = (s: State) => AsyncStorage.setItem(KEY, JSON.stringify(s));

  private async change(id: string, action: Action, fn: (d: Stored, now: number) => Partial<Stored>) {
    const s = await this.read();
    const now = this.now();
    const i = s.decisions.findIndex((d) => d.id === id);
    if (i < 0) throw new ApiError('not_found', 'Questa richiesta non c’è più.');
    if (!view(s.decisions[i], fausto.id, now).can.includes(action)) throw closed();
    s.decisions[i] = { ...s.decisions[i], ...fn(s.decisions[i], now), updated_at: new Date(now).toISOString() };
    await this.write(s);
    return view(s.decisions[i], fausto.id, now);
  }

  private async views() {
    const s = await this.read();
    return s.decisions.map((d) => view(d, fausto.id, this.now()));
  }

  me = async () => (await this.read()).me;
  updateMe = async (patch: MePatch) => {
    const s = await this.read();
    s.me = { ...s.me, ...patch };
    await this.write(s);
    return s.me;
  };
  logout = () => AsyncStorage.removeItem(KEY);
  deleteMe = this.logout;
  leaveOrganization = this.logout;
  createOrganization = notHere;
  acceptInvite = notHere;
  createInvite = async () => ({ id: 'demo', url: 'https://example.com/i/esempio', expires_at: '' });
  people = async () => (await this.read()).people;
  removePerson = notHere;
  private setBlocked = async (id: string, blocked: boolean) => {
    const s = await this.read();
    s.people = s.people.map((p) => (p.id === id ? { ...p, blocked } : p));
    if (blocked) {
      // Le sue richieste aperte tornano a lui
      const at = new Date(this.now()).toISOString();
      s.decisions = s.decisions.map((d) =>
        !d.outcome && d.assignee.id === fausto.id && d.requester.id === id
          ? { ...d, assignee: d.requester, path: [...d.path, { from: fausto, to: d.requester, at }], minute: null, updated_at: at }
          : d,
      );
    }
    await this.write(s);
  };
  block = (id: string) => this.setBlocked(id, true);
  unblock = (id: string) => this.setBlocked(id, false);
  report = async () => {};
  accessLink = notHere;
  accessLinkFor = notHere;
  connectCode = notHere;
  connections = async () => [];
  disconnect = notHere;

  todo = async () =>
    (await this.views())
      .filter((d) => d.state === 'waiting' && d.assignee.id === fausto.id)
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
  history = async () => ({
    decisions: (await this.views())
      .filter((d) => d.state !== 'waiting' || d.assignee.id !== fausto.id)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at)),
    next_cursor: null,
  });

  answer = (id: string, option: number, reason = '') =>
    this.change(id, 'answer', (d, now) => ({
      outcome: { type: 'answered', option, by: fausto, reason: reason.trim(), at: new Date(now).toISOString() },
      // Modificare la risposta non fa ripartire il minuto
      minute: d.outcome ? d.minute : { what: 'answer', by: fausto.id, until: now + MINUTE },
    }));

  reply = (id: string, text: string) =>
    this.change(id, 'reply', (d, now) => ({
      outcome: { type: 'replied', option: null, by: fausto, reason: text.trim(), at: new Date(now).toISOString() },
      minute: d.outcome ? d.minute : { what: 'answer', by: fausto.id, until: now + MINUTE },
    }));

  pass = async (id: string, to: string) => {
    const person = (await this.people()).find((p) => p.id === to)!;
    const ref = { id: person.id, name: person.name };
    return this.change(id, 'pass', (d, now) => ({
      assignee: ref,
      path: [...d.path, { from: fausto, to: ref, at: new Date(now).toISOString() }],
      minute: { what: 'pass', by: fausto.id, until: now + MINUTE },
    }));
  };

  withdraw = (id: string, reason = '') =>
    this.change(id, 'withdraw', (_, now) => ({
      outcome: { type: 'withdrawn', option: null, by: fausto, reason, at: new Date(now).toISOString() },
      minute: { what: 'withdrawal', by: fausto.id, until: now + MINUTE },
    }));

  edit = (id: string, q: Question) =>
    this.change(id, 'edit', (d, now) => ({
      id: `${id}+`,
      question: q.question,
      context: q.context,
      options:
        q.options?.map((o) => ({
          ...o,
          recommended: d.options.some((x) => x.recommended && x.label === o.label && x.detail === o.detail),
        })) ?? d.options,
      outcome: null,
      minute: d.outcome ? null : d.minute,
      edited: {
        at: new Date(now).toISOString(),
        first_id: d.edited?.first_id ?? id,
        reply: d.outcome?.type === 'replied' ? { by: d.outcome.by, text: d.outcome.reason } : (d.edited?.reply ?? null),
      },
    }));

  undo = ({ id }: { id: string }, what: 'answer' | 'pass' | 'withdrawal') =>
    this.change(id, `undo_${what}`, (d) =>
      what === 'pass'
        ? { assignee: d.path.at(-1)!.from, path: d.path.slice(0, -1), minute: null }
        : { outcome: null, minute: null },
    );

  registerDevice = async () => {};
}
