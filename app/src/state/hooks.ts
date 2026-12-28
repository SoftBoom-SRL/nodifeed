import { useEffect, useState, useSyncExternalStore } from 'react';

import type { Decision } from '@/domain/types';

import { store, type State } from './store';

export function useStore<T>(pick: (s: State) => T): T {
  return useSyncExternalStore(
    store.subscribe,
    () => pick(store.get()),
    () => pick(store.get()),
  );
}

/** Il nome dell'azienda di una decisione, solo per chi sta in più di una: agli altri non serve. */
export const useOrganizationName = (d: Decision): string | null =>
  useStore((s) => ((s.me?.organizations.length ?? 0) > 1 ? d.organization.name : null));

/** L'ora, aggiornata finché c'è un conto alla rovescia da mostrare. */
export function useNow(until: number): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (until <= Date.now()) return;
    const t = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= until) clearInterval(t);
    }, 250);
    return () => clearInterval(t);
  }, [until]);
  return now;
}
