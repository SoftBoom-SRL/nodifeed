import AsyncStorage from '@react-native-async-storage/async-storage';

import { DemoApi } from '@/api/demo';
import { NO, YES } from '@/domain/types';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const START = Date.parse('2026-12-24T10:00:00Z');
let now = START;
const api = new DemoApi(() => now);
const find = async (id: string) =>
  [...(await api.todo()), ...(await api.history()).decisions].find((d) => d.id === id)!;

beforeEach(async () => {
  now = START;
  await AsyncStorage.clear();
});

test('mostra per prima la richiesta più vecchia', async () => {
  expect((await api.todo()).map((d) => d.id)).toEqual(['aurora', 'area', 'hosting']);
});

test('una risposta si annulla entro il minuto e non dopo', async () => {
  const d = await api.answer('aurora', YES);
  expect(d).toMatchObject({ state: 'closing', undo: { what: 'answer', remaining_ms: 60_000 } });
  now += 59_000;
  expect(await api.undo(d, 'answer')).toMatchObject({ state: 'waiting', outcome: null });
  await api.answer('aurora', YES);
  now += 60_000;
  await expect(api.undo(d, 'answer')).rejects.toMatchObject({ code: 'closed' });
  await expect(api.answer('aurora', NO)).rejects.toMatchObject({ code: 'closed' });
  expect(await find('aurora')).toMatchObject({ state: 'answered', can: [], undo: null });
});

test('modificare la risposta non fa ripartire il minuto', async () => {
  await api.answer('aurora', YES);
  now += 40_000;
  const d = await api.answer('aurora', NO, ' costa troppo ');
  expect(d.outcome).toMatchObject({ option: NO, reason: 'costa troppo' });
  expect(d.undo?.remaining_ms).toBe(20_000);
});

test('una richiesta passata va all’altro, e annullando torna indietro', async () => {
  const d = await api.pass('aurora', 'sara');
  expect(d).toMatchObject({ assignee: { id: 'sara' }, can: ['undo_pass'], undo: { what: 'pass' } });
  expect(await api.undo(d, 'pass')).toMatchObject({ assignee: { id: 'fausto' }, path: [] });
});

test('chi ha chiesto può ritirare o decidere da sé, non passare', async () => {
  expect((await find('data')).can).toEqual(['answer', 'withdraw']);
  await expect(api.pass('data', 'sara')).rejects.toMatchObject({ code: 'closed' });
  expect(await api.withdraw('data')).toMatchObject({ undo: { what: 'withdrawal' } });
});
