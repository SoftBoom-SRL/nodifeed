import { useEffect, useState, useSyncExternalStore } from 'react';

import { store, type State } from './store';

export function useStore<T>(pick: (s: State) => T): T {
  return useSyncExternalStore(
    store.subscribe,
    () => pick(store.get()),
    () => pick(store.get()),
  );
}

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
