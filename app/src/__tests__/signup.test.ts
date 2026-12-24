import { ApiError } from '@/api';
import { auth } from '@/api/http';
import { signUp } from '@/state/signup';
import { store } from '@/state/store';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
let mockN = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `id-${++mockN}` }));
const mockSecure: Record<string, string> = {};
jest.mock('expo-secure-store', () => ({
  getItemAsync: async (k: string) => mockSecure[k] ?? null,
  setItemAsync: async (k: string, v: string) => void (mockSecure[k] = v),
  deleteItemAsync: async (k: string) => void delete mockSecure[k],
}));

const me = { id: 'f', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone } as never;
const send = jest.spyOn(auth, 'signUp');
const ids = () => send.mock.calls.map((c) => c[1]);

beforeEach(() => {
  mockN = 0;
  send.mockReset();
  delete mockSecure.signup;
  jest.spyOn(store, 'signIn').mockResolvedValue();
  store.set({ me });
});

test('se la risposta si perde, riprovando si usa lo stesso request_id', async () => {
  send.mockRejectedValueOnce(new ApiError('offline', '')).mockResolvedValueOnce({ token: 't', me });
  await expect(signUp('https://x.it', { name: 'Fausto', invite: 'i' })).rejects.toMatchObject({ code: 'offline' });
  await signUp('https://x.it', { name: 'Fausto', invite: 'i' });
  expect(ids()).toEqual(['id-1', 'id-1']);
  expect(mockSecure.signup).toBeUndefined();
});

test('dopo un rifiuto, o con un altro invito, si ricomincia', async () => {
  send.mockRejectedValueOnce(new ApiError('name_taken', '')).mockRejectedValue(new ApiError('offline', ''));
  for (const invite of ['i', 'i', 'altro']) await signUp('https://x.it', { name: 'Fausto', invite }).catch(() => {});
  expect(ids()).toEqual(['id-1', 'id-2', 'id-3']);
});
