import { ApiError, type Api } from '@/api';
import type { Decision } from '@/domain/types';
import { lastUndo, ordered, Store } from '@/state/store';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
const mockSaved: { session: unknown } = { session: null };
jest.mock('@/state/session', () => ({
  loadSession: async () => mockSaved.session,
  saveSession: async (s: unknown) => void (mockSaved.session = s),
}));
let mockApi: jest.Mocked<Api>;
jest.mock('@/api', () => ({ ...jest.requireActual('@/api/types'), apiFor: () => mockApi }));

const fausto = { id: 'f', name: 'Fausto' };
const matteo = { id: 'm', name: 'Matteo' };
const me = {
  id: 'f', name: 'Fausto', bio: '', timezone: 'Europe/Rome',
  reminders: true, reminder_hour: 10, has_permanent_link: false, organizations: [{ id: 'o', name: 'Prova', is_owner: false }],
};
const waiting = (id: string, created = '1'): Decision => ({
  id, question: id, context: '', kind: 'yes_no', source: 'Claude', organization: { id: 'o', name: 'Prova' },
  options: [{ label: 'Sì', detail: '', recommended: false }, { label: 'No', detail: '', recommended: false }],
  requester: matteo, assignee: fausto, path: [], state: 'waiting', outcome: null, edited: null,
  can: ['answer', 'pass'], undo: null, created_at: created, updated_at: created,
});
const answered = (d: Decision, remaining_ms = 60_000): Decision => ({
  ...d, state: 'closing', can: ['answer', 'undo_answer'],
  outcome: { type: 'answered', option: 0, by: fausto, reason: '', at: '2' },
  undo: { what: 'answer', until: '', remaining_ms },
});

let store: Store;
beforeEach(async () => {
  mockApi = {
    me: jest.fn(async () => me),
    people: jest.fn(async () => []),
    todo: jest.fn(async () => [waiting('a'), waiting('b')]),
    history: jest.fn(async () => ({ decisions: [], next_cursor: null })),
    logout: jest.fn(async () => {}),
  } as unknown as jest.Mocked<Api>;
  store = new Store();
  await store.signIn({ server: 'https://x.it', token: 't', account: 'f' }, me);
  await store.acceptConsent();
});

afterEach(() => store.say(null));

test('senza consenso non legge le decisioni', async () => {
  const s = new Store();
  mockApi.todo.mockClear();
  await s.signIn({ server: 'https://altro.it', token: 't', account: 'f' }, me);
  expect(s.get().consent).toBe(false);
  expect(mockApi.todo).not.toHaveBeenCalled();
});

test('una risposta sposta la decisione nello storico, annullarla la rimette davanti', async () => {
  await store.act(async () => answered(waiting('b')));
  expect(store.get().todo.map((d) => d.id)).toEqual(['a']);
  expect(lastUndo(store.get())?.id).toBe('b');
  await store.act(async () => waiting('b'));
  expect(ordered(store.get()).map((d) => d.id)).toEqual(['b', 'a']);
  expect(lastUndo(store.get())).toBeUndefined();
});

test('una lettura partita prima della risposta non riporta indietro la decisione', async () => {
  let release!: (d: Decision[]) => void;
  mockApi.todo.mockImplementationOnce(() => new Promise((r) => (release = r)));
  const reading = store.refresh();
  await new Promise((r) => setTimeout(r, 0));
  await store.act(async () => answered(waiting('a')));
  release([waiting('a'), waiting('b')]);
  await reading;
  expect(store.get().todo.map((d) => d.id)).toEqual(['b']);
});

test('se un’azione non riesce la decisione resta e si legge il motivo', async () => {
  const ok = await store.act(async () => {
    throw new ApiError('offline', 'Manca la rete');
  });
  expect(ok).toBe(false);
  expect(store.get()).toMatchObject({ notice: 'Manca la rete' });
  expect(store.get().todo).toHaveLength(2);
});

test('con l’accesso scaduto si torna all’ingresso senza dati sul telefono', async () => {
  mockApi.me.mockRejectedValueOnce(new ApiError('unauthorized', ''));
  await store.refresh();
  expect(store.get()).toMatchObject({ status: 'out', me: null, todo: [], history: [] });
  expect(mockSaved.session).toBeNull();
});

test('la domanda modificata prende il posto di quella vecchia', async () => {
  const sent = (id: string): Decision => ({ ...waiting(id), requester: fausto, assignee: matteo, can: ['answer', 'withdraw', 'edit'] });
  store.set({ history: [{ ...sent('x'), undoAt: 0 }, { ...sent('y'), undoAt: 0 }] });
  expect(await store.act(async () => sent('y2'), 'y')).toBe(true);
  expect(store.get().history.map((d) => d.id)).toEqual(['y2', 'x']);
});
