import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';

import { ApiError } from '@/api';
import { deliver, handleResponse } from '@/notifications/respond';
import { store } from '@/state/store';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-notifications', () => ({
  dismissNotificationAsync: jest.fn(async () => {}),
  scheduleNotificationAsync: jest.fn(async () => ''),
}));
const mockSession = { current: { server: 'https://x.it', token: 't', account: 'f' } };
jest.mock('@/state/session', () => ({ loadSession: async () => mockSession.current }));
const mockApi = { answer: jest.fn(), undo: jest.fn() };
jest.mock('@/api', () => ({ ...jest.requireActual('@/api/types'), apiFor: () => mockApi }));
jest.mock('@/state/store', () => ({ store: { open: jest.fn(async () => {}), refresh: jest.fn(async () => {}) } }));

const decision = { question: 'Rinnoviamo?', options: [{ label: 'Sì' }, { label: 'No' }], undo: { what: 'answer' } };
let n = 0;
const tap = (actionIdentifier: string, data: object = { type: 'request', decision_id: 'd1' }, identifier = `n${n++}`) =>
  ({ actionIdentifier, notification: { request: { identifier, content: { data } } } }) as unknown as Notifications.NotificationResponse;
const shown = () => jest.mocked(Notifications.scheduleNotificationAsync).mock.calls.map(([x]) => x.content);

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  mockSession.current = { server: 'https://x.it', token: 't', account: 'f' };
  mockApi.answer.mockResolvedValue(decision);
  mockApi.undo.mockResolvedValue({ ...decision, undo: null });
});

test('Sì e No rispondono e mostrano come annullare', async () => {
  await handleResponse(tap('yes'));
  await handleResponse(tap('no', { decision_id: 'd2' }));
  expect(mockApi.answer.mock.calls).toEqual([['d1', 0], ['d2', 1]]);
  expect(shown()[0]).toMatchObject({ title: 'Hai scelto: Sì', categoryIdentifier: 'undo' });
  expect(store.open).not.toHaveBeenCalled();
});

test('lo stesso tocco consegnato due volte vale una volta', async () => {
  await Promise.all([handleResponse(tap('yes', undefined, 'uguale')), handleResponse(tap('yes', undefined, 'uguale'))]);
  expect(mockApi.answer).toHaveBeenCalledTimes(1);
});

test('senza rete la risposta resta sul telefono e parte dopo', async () => {
  mockApi.answer.mockRejectedValueOnce(new ApiError('offline', ''));
  await handleResponse(tap('yes'));
  expect(shown()[0].title).toBe('Risposta non ancora inviata');
  await deliver();
  expect(mockApi.answer).toHaveBeenCalledTimes(2);
  await deliver();
  expect(mockApi.answer).toHaveBeenCalledTimes(2);
});

test('se la decisione è già chiusa lo dice e non riprova', async () => {
  mockApi.answer.mockRejectedValueOnce(new ApiError('closed', 'Il minuto è passato'));
  await handleResponse(tap('no'));
  expect(shown()[0]).toMatchObject({ title: 'Risposta non inviata', body: 'Il minuto è passato' });
  await deliver();
  expect(mockApi.answer).toHaveBeenCalledTimes(1);
});

test('una risposta in attesa non parte a nome di chi entra dopo', async () => {
  mockApi.answer.mockRejectedValueOnce(new ApiError('offline', ''));
  await handleResponse(tap('yes'));
  mockSession.current = { server: 'https://x.it', token: 't2', account: 'altro' };
  await deliver();
  expect(mockApi.answer).toHaveBeenCalledTimes(1);
});

test('la coda non contiene il codice di accesso', async () => {
  mockSession.current.token = 'segretissimo';
  mockApi.answer.mockRejectedValueOnce(new ApiError('offline', ''));
  await handleResponse(tap('yes'));
  expect(await AsyncStorage.getItem('outbox.v1')).not.toContain('segretissimo');
});

test('Annulla sulla conferma ritira la risposta', async () => {
  await handleResponse(tap('undo', { type: 'confirm', decision_id: 'd1' }));
  expect(mockApi.undo).toHaveBeenCalledWith({ id: 'd1' }, 'answer');
  expect(shown()[0].title).toBe('Risposta annullata');
});

test('un tocco apre la decisione, Passa apre anche la scelta della persona, un esito lo storico', async () => {
  await handleResponse(tap('expo.modules.notifications.actions.DEFAULT'));
  await handleResponse(tap('pass'));
  await handleResponse(tap('expo.modules.notifications.actions.DEFAULT', { type: 'answered', decision_id: 'd1' }));
  expect(jest.mocked(store.open).mock.calls.map((c) => c[1])).toEqual([
    { tab: 'todo', pass: false },
    { tab: 'todo', pass: true },
    { tab: 'history', pass: false },
  ]);
});
