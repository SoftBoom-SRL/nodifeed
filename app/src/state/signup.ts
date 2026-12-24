import { randomUUID } from 'expo-crypto';

import { ApiError } from '@/api';
import { auth, type SignUp } from '@/api/http';

import { loadPending, savePending } from './session';
import { store } from './store';

/** Crea la persona ed entra. Se la rete cade a metà, riprovare completa lo stesso ingresso. */
export async function signUp(server: string, who: SignUp): Promise<void> {
  const where = [server, 'invite' in who ? who.invite : who.organization].join(' ');
  const saved = await loadPending();
  const id = saved?.where === where ? saved.id : randomUUID();
  await savePending({ id, where });
  try {
    const { token, me } = await auth.signUp(server, id, who);
    await store.signIn({ server, token, account: me.id }, me);
  } catch (e) {
    if (e instanceof ApiError && e.code !== 'offline') await savePending(null);
    throw e;
  }
  await savePending(null);
  store.set({ link: null });
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (timezone && timezone !== store.get().me?.timezone) {
    await store.updateMe((api) => api.updateMe({ timezone })).catch(() => {});
  }
}

export async function enterAgain(server: string, link: string): Promise<void> {
  const { token, me } = await auth.access(server, link);
  await store.signIn({ server, token, account: me.id }, me);
  store.set({ link: null });
}
