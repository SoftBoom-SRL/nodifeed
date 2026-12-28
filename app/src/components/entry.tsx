import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ApiError } from '@/api';
import { demoSession } from '@/api/demo';
import { auth } from '@/api/http';
import { APP_NAME } from '@/domain/brand';
import { DEFAULT_SERVER, parseLink, parseServer, type EntryLink } from '@/domain/server';
import { useStore } from '@/state/hooks';
import { enterAgain, signUp } from '@/state/signup';
import { store } from '@/state/store';
import { ON_TINT, tint, useTheme } from '@/ui/theme';

import { Button, Field, Spot, T } from './base';
import { LegalLinks } from './legal';

const HEAD = tint('');

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Qualcosa non ha funzionato. Riprova.');

/** Esegue un passo dell'ingresso: attesa ed errore si gestiscono allo stesso modo ovunque. */
function useStep() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, setError, run };
}

/** Dal primo avvio all'organizzazione: una domanda per volta, come nel resto dell'app. */
export function Entry() {
  const { status, me, consent, notice, link } = useStore((s) => s);
  if (status === 'loading') return <Page>{null}</Page>;
  if (status === 'in' && !me) {
    return (
      <Page>
        {notice ? (
          <>
            <T soft>{notice}</T>
            <Button title="Riprova" onPress={() => void store.refresh()} />
            <Button title="Esci" kind="text" onPress={() => void store.logout()} />
          </>
        ) : (
          <ActivityIndicator />
        )}
      </Page>
    );
  }
  if (me && !consent) return <Consent />;
  return link ? <WithLink key={link.token} link={link} /> : <Welcome />;
}

function Page({ title, text, error, children }: { title?: string; text?: string; error?: string | null; children: ReactNode }) {
  const t = useTheme();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.page}>
          <View style={[s.card, { backgroundColor: t.card }]}>
            {title && (
              <View style={[s.head, { backgroundColor: HEAD.bg }]}>
                <View style={s.spot}>
                  <Spot size={190} color={HEAD.spot} turn={40} />
                </View>
                <T v="title" color={ON_TINT}>{title}</T>
              </View>
            )}
            <View style={s.body}>
              {text && <T soft>{text}</T>}
              {children}
              {error && <T v="bold" accessibilityLiveRegion="assertive" color={t.danger}>{error}</T>}
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const dropLink = () => store.set({ link: null });

/** Senza un link: si incolla, oppure si crea l'azienda. */
function Welcome() {
  const me = useStore((s) => s.me);
  const notice = useStore((s) => s.notice);
  const [text, setText] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (creating) return <Create onBack={() => setCreating(false)} />;
  return (
    <Page
      title="Ogni decisione a chi deve prenderla"
      text="Per entrare apri il link che ti ha mandato un collega, oppure incollalo qui."
      error={error ?? notice}
    >
      <Field label="Link di invito" value={text} onChangeText={setText} autoCapitalize="none" autoCorrect={false} keyboardType="url" />
      <Button
        title="Continua"
        disabled={!text.trim()}
        onPress={() => {
          const link = parseLink(text);
          setError(link ? null : 'Questo non sembra un link di invito.');
          if (link) store.set({ link });
        }}
      />
      <Button title="Crea la tua azienda" kind="soft" onPress={() => setCreating(true)} />
      {me ? (
        <Button title="Esci" kind="text" onPress={() => void store.logout()} />
      ) : (
        <Button title="Prova con dati di esempio" kind="text" onPress={() => void store.signIn(demoSession)} />
      )}
      <LegalLinks />
    </Page>
  );
}

function NameField(props: { value: string; onChangeText: (x: string) => void; autoFocus?: boolean }) {
  return <Field label="Il tuo nome" hint="I colleghi lo usano per mandarti una decisione." maxLength={60} autoComplete="name" textContentType="name" {...props} />;
}

function Create({ onBack }: { onBack: () => void }) {
  const me = useStore((s) => s.me);
  const [organization, setOrganization] = useState('');
  const [name, setName] = useState('');
  const [server, setServer] = useState<string | null>(DEFAULT_SERVER ? null : '');
  const { busy, error, setError, run } = useStep();
  const create = () =>
    run(async () => {
      if (me) return store.updateMe((api) => api.createOrganization(organization.trim()));
      const target = server === null ? DEFAULT_SERVER : parseServer(server);
      if (!target) return setError('Controlla l’indirizzo del server.');
      await signUp(target, { name: name.trim(), organization: organization.trim() });
    });
  return (
    <Page title="Crea la tua azienda" error={error}>
      <Field label="Nome dell’azienda" value={organization} onChangeText={setOrganization} maxLength={60} autoFocus />
      {!me && <NameField value={name} onChangeText={setName} />}
      {!me && server !== null && (
        <Field label="Server" hint="Per chi installa Nodifeed su un server proprio." value={server} onChangeText={setServer} keyboardType="url" autoCapitalize="none" autoCorrect={false} />
      )}
      <Button title="Crea" busy={busy} disabled={!organization.trim() || (!me && !name.trim())} onPress={() => void create()} />
      <Button title="Indietro" kind="soft" disabled={busy} onPress={onBack} />
      {!me && server === null && <Button title="Uso un server mio" kind="text" onPress={() => setServer('')} />}
    </Page>
  );
}

function WithLink({ link }: { link: EntryLink }) {
  const session = useStore((s) => s.session);
  const [trusted, setTrusted] = useState(false);
  const server = link.server ?? session?.server ?? DEFAULT_SERVER;
  if (session && server !== session.server) {
    return (
      <Page
        title={session.server === 'demo' ? 'Stai provando i dati di esempio' : 'Questo invito è di un altro server'}
        text={session.server === 'demo' ? 'Esci dalla prova per usare l’invito.' : 'Per usarlo esci da questo telefono. Per rientrare ti servirà il tuo link di rientro.'}
      >
        <Button title={session.server === 'demo' ? 'Esci dalla prova' : 'Esci'} onPress={() => void store.logout()} />
        <Button title="Non usare questo invito" kind="soft" onPress={dropLink} />
      </Page>
    );
  }
  // Chiunque può creare un link: prima di scrivere il nome si deve vedere a chi lo si manda
  if (!session && !trusted && server !== DEFAULT_SERVER) {
    return (
      <Page
        title="Conosci questo indirizzo?"
        text="Il link non passa dal server ufficiale. Chi lo gestisce vedrà il tuo nome e le tue decisioni: continua solo se è della tua azienda."
      >
        <T v="heading" accessibilityRole="none" selectable>{server}</T>
        <Button title="Lo conosco, continua" onPress={() => setTrusted(true)} />
        <Button title="Non usare questo link" kind="soft" onPress={dropLink} />
      </Page>
    );
  }
  return link.kind === 'access' ? <Return server={server} token={link.token} /> : <Join server={server} token={link.token} />;
}

function Return({ server, token }: { server: string; token: string }) {
  const { busy, error, run } = useStep();
  return (
    <Page title="Bentornato" text="Con questo link rientri con il tuo nome e il tuo storico. Si usa una volta sola." error={error}>
      <Button title="Rientra" busy={busy} onPress={() => void run(() => enterAgain(server, token))} />
      <Button title="Non usare questo link" kind="text" disabled={busy} onPress={dropLink} />
    </Page>
  );
}

function Join({ server, token }: { server: string; token: string }) {
  const me = useStore((s) => s.me);
  const [name, setName] = useState('');
  const [info, setInfo] = useState<{ organization: string; invited_by: string } | null>(null);
  const { busy, error, setError, run } = useStep();

  useEffect(() => {
    let on = true;
    auth.invite(server, token).then((x) => on && setInfo(x), (e) => on && setError(messageOf(e)));
    return () => {
      on = false;
    };
  }, [server, token, setError]);

  const join = () =>
    run(async () => {
      if (!me) return signUp(server, { name: name.trim(), invite: token });
      await store.updateMe((api) => api.acceptInvite(token));
      dropLink();
    });
  return (
    <Page title={info ? `${info.invited_by} ti invita in ${info.organization}` : 'Hai un invito'} error={error}>
      {!me && <NameField value={name} onChangeText={setName} />}
      {me && me.organizations.length > 0 && (
        <T soft>{`Resti anche in ${me.organizations.map((o) => o.name).join(', ')}. I colleghi di un’azienda non vedono le altre.`}</T>
      )}
      <Button title="Entra" busy={busy} disabled={!me && !name.trim()} onPress={() => void join()} />
      <Button title="Non usare questo invito" kind="text" disabled={busy} onPress={dropLink} />
    </Page>
  );
}

function Consent() {
  const server = useStore((x) => x.session?.server);
  const { busy, error, run } = useStep();
  return (
    <Page title="Cosa leggono gli assistenti AI" error={error}>
      <T>{APP_NAME} collega le persone a Claude e ChatGPT. Per farlo, gli assistenti collegati dai tuoi colleghi possono leggere:</T>
      <T>• la tua scheda personale, cioè nome e di cosa ti occupi;</T>
      <T>• le tue risposte alle loro richieste e i motivi che scrivi.</T>
      <T>Gli assistenti sono servizi di altre aziende, come Anthropic e OpenAI. Non decidono mai al posto tuo.</T>
      <T v="bold" style={s.gap}>Regole per tutti</T>
      <T>Niente insulti, molestie o contenuti illegali. Puoi segnalare una richiesta e bloccare chi l’ha mandata. Continuando accetti le condizioni d’uso e confermi di aver letto la privacy.</T>
      <LegalLinks server={server} />
      <Button title="Accetto e continuo" busy={busy} onPress={() => void run(() => store.acceptConsent())} />
      <Button title="Non accetto, esci" kind="text" onPress={() => void store.logout()} />
    </Page>
  );
}

const s = StyleSheet.create({
  page: { flexGrow: 1, justifyContent: 'center', padding: 14, width: '100%', maxWidth: 560, alignSelf: 'center' },
  card: { borderRadius: 32, overflow: 'hidden' },
  head: { minHeight: 210, justifyContent: 'flex-end', padding: 22, overflow: 'hidden' },
  spot: { position: 'absolute', right: -40, top: -60 },
  body: { padding: 22, gap: 14 },
  gap: { marginTop: 8 },
});
