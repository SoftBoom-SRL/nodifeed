import { Redirect, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';

import { parseServer } from '@/domain/server';
import { store } from '@/state/store';

/** dlist://invite/<token>?server=<indirizzo>: tiene da parte l'invito e continua dall'ingresso. */
export default function Invite() {
  const { token, server } = useLocalSearchParams<{ token: string; server?: string }>();
  useEffect(() => {
    const { me } = store.get();
    if (me?.organization) {
      store.say(`Sei già in ${me.organization.name}. Per usare l’invito esci prima dall’azienda, dal tuo profilo.`);
    } else {
      store.set({ invite: { token, server: (server && parseServer(server)) || undefined } });
    }
  }, [token, server]);
  return <Redirect href="/" />;
}
