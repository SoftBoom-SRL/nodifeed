import { Redirect, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';

import { parseServer, type EntryLink } from '@/domain/server';
import { store } from '@/state/store';

/** Tiene da parte il link con cui si è aperta l'app e continua dall'ingresso. */
export function OpenLink({ kind }: { kind: EntryLink['kind'] }) {
  const { token, server } = useLocalSearchParams<{ token: string; server?: string }>();
  useEffect(() => {
    const { me } = store.get();
    if (me && kind === 'access') {
      store.say(`Su questo telefono c’è già ${me.name}. Per usare il link esci prima, dal tuo profilo.`);
    } else if (me?.organization) {
      store.say(`Sei già in ${me.organization.name}. Per usare l’invito esci prima dall’azienda, dal tuo profilo.`);
    } else {
      store.set({ link: { kind, token, server: (server && parseServer(server)) || undefined } });
    }
  }, [kind, token, server]);
  return <Redirect href="/" />;
}
