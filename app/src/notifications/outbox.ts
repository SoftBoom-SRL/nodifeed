import AsyncStorage from '@react-native-async-storage/async-storage';

import { ApiError, apiFor, type Session } from '@/api';
import type { Decision } from '@/domain/types';
import { loadSession } from '@/state/session';

/**
 * Le risposte date dalla notifica. Si scrivono sul telefono prima di mandarle, così non si perdono
 * se manca la rete o se il sistema ferma l'app a metà. Ripetere la stessa risposta è sicuro: il
 * server non crea doppioni.
 */
const KEY = 'outbox.v1';

export type Pending =
  | { type: 'answer'; decisionId: string; option: number; account: string }
  | { type: 'undo_answer'; decisionId: string; account: string };

export type Sent = { pending: Pending; decision?: Decision; error?: ApiError };

const owner = (s: Session) => `${s.server} ${s.account}`;

let queue: Promise<unknown> = Promise.resolve();
/** Una cosa per volta, perché legge e riscrive la stessa lista. */
function inOrder<T>(fn: () => Promise<T>): Promise<T> {
  const next = queue.then(fn, fn);
  queue = next.catch(() => {});
  return next;
}

async function read(): Promise<Pending[]> {
  try {
    return JSON.parse((await AsyncStorage.getItem(KEY)) ?? '[]');
  } catch {
    return [];
  }
}
const write = (list: Pending[]) => AsyncStorage.setItem(KEY, JSON.stringify(list));

const send = (session: Session, p: Pending) => {
  const api = apiFor(session);
  return p.type === 'answer'
    ? api.answer(p.decisionId, p.option)
    : api.undo({ id: p.decisionId }, 'answer');
};

/** Aggiunge una risposta. L'ultima scelta su una decisione sostituisce quelle non ancora partite. */
export const enqueue = (p: Omit<Extract<Pending, { type: 'answer' }>, 'account'> | Omit<Extract<Pending, { type: 'undo_answer' }>, 'account'>) =>
  inOrder(async () => {
    const session = await loadSession();
    if (!session) return false;
    const rest = (await read()).filter((x) => x.decisionId !== p.decisionId);
    await write([...rest, { ...p, account: owner(session) } as Pending]);
    return true;
  });

/** Manda quello che è in attesa. Senza rete lo tiene per la volta dopo. */
export const flush = () =>
  inOrder(async (): Promise<Sent[]> => {
    const session = await loadSession();
    if (!session) return [];
    const done: Sent[] = [];
    for (const p of await read()) {
      // Una risposta data con un altro accesso non deve partire a nome di chi è entrato dopo
      if (p.account === owner(session)) {
        try {
          done.push({ pending: p, decision: await send(session, p) });
        } catch (e) {
          const error = e instanceof ApiError ? e : new ApiError('unknown', 'Qualcosa non ha funzionato.');
          done.push({ pending: p, error });
          if (error.code === 'offline') continue;
        }
      }
      await write((await read()).filter((x) => x.decisionId !== p.decisionId));
    }
    return done;
  });
