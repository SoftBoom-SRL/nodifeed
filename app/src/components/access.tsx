import * as Clipboard from 'expo-clipboard';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Share, StyleSheet, View } from 'react-native';

import { ApiError } from '@/api';
import { parseLink } from '@/domain/server';
import type { Connection, Organization, Person } from '@/domain/types';
import { useNow, useStore } from '@/state/hooks';
import { store } from '@/state/store';
import { clock, dayLabel } from '@/ui/strings';
import { useTheme } from '@/ui/theme';

import { Button, Field, Sheet, Spot, T } from './base';
import { SafetySheet } from './safety';
import { Small } from './undo';

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Qualcosa non ha funzionato. Riprova.');

function Copy({ label, value, big }: { label: string; value: string; big?: boolean }) {
  const t = useTheme();
  const [copied, setCopied] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}. Copia`}
      onPress={() => void Clipboard.setStringAsync(value).then(() => setCopied(true))}
      style={[s.copy, { backgroundColor: t.fill }]}
    >
      <T v={big ? 'title' : 'medium'} accessibilityRole="none" numberOfLines={1} adjustsFontSizeToFit style={[s.value, !big && { fontSize: 15 }]}>{value}</T>
      <T v="bold" accessibilityLiveRegion="polite" style={s.underline}>{copied ? 'Copiato' : 'Copia'}</T>
    </Pressable>
  );
}

/** I due passi per aggiungere Nodifeed a Claude o ChatGPT, e i collegamenti già fatti. */
export function ConnectSheet({ onClose }: { onClose: () => void }) {
  const t = useTheme();
  const server = useStore((st) => st.session?.server);
  const [code, setCode] = useState<{ value: string; until: number } | null>(null);
  const [list, setList] = useState<Connection[]>([]);
  const [error, setError] = useState<string | null>(null);
  const now = useNow(code?.until ?? 0);
  const over = !!code && now >= code.until;

  const ask = useCallback(async () => {
    try {
      const c = await store.client.connectCode();
      setCode({ value: c.code, until: Date.now() + c.expires_in * 1000 });
      setError(null);
    } catch (e) {
      setError(messageOf(e));
    }
  }, []);
  const read = useCallback(() => store.client.connections().then(setList, (e) => setError(messageOf(e))), []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- parte una richiesta, lo stato cambia alla risposta
    void ask();
    void read();
  }, [ask, read]);

  return (
    <Sheet title="Collega Claude o ChatGPT" onClose={onClose}>
      <T v="bold">1. Aggiungi un connettore con questo indirizzo</T>
      <Copy label="Indirizzo" value={`${server}/mcp`} />
      <T v="bold">2. Quando te lo chiede, scrivi questo codice</T>
      {code && !over ? (
        <>
          <Copy key={code.value} label="Codice" value={code.value} big />
          <T v="small" soft>{`Vale ancora ${clock(code.until - now)}. Non darlo a nessuno: chi lo usa può mandare richieste a tuo nome.`}</T>
        </>
      ) : over || error ? (
        <Button title="Crea un nuovo codice" kind="soft" onPress={() => void ask()} />
      ) : (
        <ActivityIndicator color={t.ink} />
      )}
      {error && <T v="bold" accessibilityLiveRegion="assertive" color={t.danger}>{error}</T>}
      {list.length > 0 && <T v="bold" style={{ marginTop: 10 }}>Già collegati</T>}
      {list.map((c) => (
        <View key={c.id} style={s.row}>
          <View style={{ flex: 1 }}>
            <T>{c.name}</T>
            <T v="small" soft>{dayLabel(c.connected_at, now)}</T>
          </View>
          <Small
            title="Scollega"
            color={t.ink}
            onPress={() => void store.client.disconnect(c.id).then(read, (e) => setError(messageOf(e)))}
          />
        </View>
      ))}
    </Sheet>
  );
}

/** I colleghi. Chi ha creato l'organizzazione può anche far rientrare o togliere qualcuno. */
export function PeopleSheet({ onClose }: { onClose: () => void }) {
  const t = useTheme();
  const people = useStore((st) => st.people).filter((p) => !p.is_me);
  const organizations = useStore((st) => st.me)?.organizations ?? [];
  const [safety, setSafety] = useState<Person | null>(null);
  const [ask, setAsk] = useState<{ what: 'return' | 'remove'; who: Person; from: Organization } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const go = async () => {
    if (!ask) return;
    setBusy(true);
    setError(null);
    try {
      if (ask.what === 'return') {
        const { url } = await store.client.accessLinkFor(ask.who.id);
        await Share.share({ message: url });
      } else {
        await store.removePerson(ask.who.id, ask.from.id);
      }
      setAsk(null);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  if (safety) return <SafetySheet who={safety} onClose={() => setSafety(null)} />;
  if (ask) {
    const { name } = ask.who;
    return (
      <Sheet title={ask.what === 'return' ? `Far rientrare ${name}?` : `Togliere ${name} da ${ask.from.name}?`} onClose={() => setAsk(null)}>
        <T>
          {ask.what === 'return'
            ? `Crei un link da mandare solo a ${name}. Vale 24 ore e una volta sola. Quando lo usa, il vecchio telefono si scollega.`
            : `Le richieste che ha mandato vengono ritirate. Quelle che aspettano ${name} tornano a chi le ha mandate.`}
        </T>
        {error && <T v="bold" accessibilityLiveRegion="assertive" color={t.danger}>{error}</T>}
        <Button title={ask.what === 'return' ? 'Crea il link' : 'Togli'} kind={ask.what === 'return' ? 'main' : 'danger'} busy={busy} onPress={() => void go()} />
        <Button title="Annulla" kind="soft" disabled={busy} onPress={() => setAsk(null)} />
      </Sheet>
    );
  }
  return (
    <Sheet title="Persone" onClose={onClose}>
      {!people.length && organizations.length < 2 && <T soft>Non c’è ancora nessun altro. Invita un collega dal tuo profilo.</T>}
      {organizations.map((o) => (
        <View key={o.id} style={{ gap: 10 }}>
          {organizations.length > 1 && <T v="bold" soft accessibilityRole="header" style={{ marginTop: 10 }}>{o.name}</T>}
          {organizations.length > 1 && !people.some((p) => p.organizations.includes(o.id)) && <T v="small" soft>Non c’è ancora nessun altro.</T>}
          {people.filter((p) => p.organizations.includes(o.id)).map((p) => (
            <View key={p.id} style={s.row}>
              <Spot who={p} size={46} />
              <View style={{ flex: 1 }}>
                <T v="bold" style={{ paddingHorizontal: 9 }}>{p.name}</T>
                {o.is_owner && (
                  <View style={{ flexDirection: 'row' }}>
                    <Small title="Fai rientrare" color={t.ink} onPress={() => setAsk({ what: 'return', who: p, from: o })} />
                    <Small title="Togli" color={t.danger} onPress={() => setAsk({ what: 'remove', who: p, from: o })} />
                  </View>
                )}
              </View>
              <Small title={p.blocked ? 'Bloccato' : 'Segnala'} color={t.ink} onPress={() => setSafety(p)} />
            </View>
          ))}
        </View>
      ))}
    </Sheet>
  );
}

/** Entra in un'altra azienda, con un invito o creandola. In quelle di prima si resta. */
export function JoinSheet({ onLink, onClose }: { onLink: () => void; onClose: () => void }) {
  const t = useTheme();
  const [creating, setCreating] = useState(false);
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const open = () => {
    const link = parseLink(text);
    if (link?.kind !== 'invite') return setError('Questo non sembra un link di invito.');
    store.set({ link });
    onLink();
  };
  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      await store.updateMe((api) => api.createOrganization(name.trim()));
      onClose();
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  };
  return (
    <Sheet title={creating ? 'Crea un’altra azienda' : 'Entra in un’altra azienda'} onClose={onClose}>
      {creating ? (
        <Field label="Nome dell’azienda" value={name} onChangeText={setName} maxLength={60} autoFocus />
      ) : (
        <Field
          label="Link di invito"
          hint="Apri il link che ti ha mandato un collega, oppure incollalo qui."
          value={text}
          onChangeText={setText}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
        />
      )}
      <T v="small" soft>Nome e scheda sono gli stessi in tutte le aziende. Le decisioni restano separate.</T>
      {error && <T v="bold" accessibilityLiveRegion="assertive" color={t.danger}>{error}</T>}
      {creating ? (
        <Button title="Crea" busy={busy} disabled={!name.trim()} onPress={() => void create()} />
      ) : (
        <>
          <Button title="Continua" disabled={!text.trim()} onPress={open} />
          <Button title="Crea un’altra azienda" kind="soft" onPress={() => { setError(null); setCreating(true); }} />
        </>
      )}
    </Sheet>
  );
}

const s = StyleSheet.create({
  copy: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, borderRadius: 20, paddingHorizontal: 18, paddingVertical: 10 },
  value: { flex: 1, minWidth: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  underline: { textDecorationLine: 'underline' },
});
