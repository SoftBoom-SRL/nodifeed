import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import type { Session } from '@/api/types';

const KEY = 'session';
const PENDING = 'signup';

// Leggibile anche a telefono bloccato: serve per rispondere dalla notifica.
const options: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

async function load<T>(key: string): Promise<T | null> {
  const raw = Platform.OS === 'web' ? localStorage.getItem(key) : await SecureStore.getItemAsync(key, options);
  return raw ? (JSON.parse(raw) as T) : null;
}

async function save(key: string, value: unknown): Promise<void> {
  if (Platform.OS === 'web') {
    if (value) localStorage.setItem(key, JSON.stringify(value));
    else localStorage.removeItem(key);
  } else if (value) {
    await SecureStore.setItemAsync(key, JSON.stringify(value), options);
  } else {
    await SecureStore.deleteItemAsync(key, options);
  }
}

export const loadSession = () => load<Session>(KEY);
export const saveSession = (session: Session | null) => save(KEY, session);

/** Un ingresso di cui non è ancora arrivata la risposta: riprovando non nasce una seconda persona. */
export type PendingSignUp = { id: string; where: string };
export const loadPending = () => load<PendingSignUp>(PENDING);
export const savePending = (pending: PendingSignUp | null) => save(PENDING, pending);
