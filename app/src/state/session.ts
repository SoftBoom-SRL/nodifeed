import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import type { Session } from '@/api/types';

const KEY = 'session';

// Leggibile anche a telefono bloccato: serve per rispondere dalla notifica.
const options: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

export async function loadSession(): Promise<Session | null> {
  const raw =
    Platform.OS === 'web' ? localStorage.getItem(KEY) : await SecureStore.getItemAsync(KEY, options);
  return raw ? (JSON.parse(raw) as Session) : null;
}

export async function saveSession(session: Session | null): Promise<void> {
  if (Platform.OS === 'web') {
    if (session) localStorage.setItem(KEY, JSON.stringify(session));
    else localStorage.removeItem(KEY);
  } else if (session) {
    await SecureStore.setItemAsync(KEY, JSON.stringify(session), options);
  } else {
    await SecureStore.deleteItemAsync(KEY, options);
  }
}
