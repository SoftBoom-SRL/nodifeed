import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ApiError } from '@/api';
import { demoSession } from '@/api/demo';
import { auth } from '@/api/http';
import { APP_NAME } from '@/domain/brand';
import { DEFAULT_SERVER, parseInvite, parseServer } from '@/domain/server';
import { useStore } from '@/state/hooks';
import { store } from '@/state/store';
import { ON_TINT, tint, useTheme } from '@/ui/theme';

import { Button, Field, Spot, T } from './base';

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
  const { status, me, consent, notice } = useStore((s) => s);
  if (status === 'loading') return <Page>{null}</Page>;
  if (status === 'out') return <SignIn />;
  if (!me) {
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
  if (!me.name) return <Name />;
  if (!consent) return <Consent />;
  return <Organization />;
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

function SignIn() {
  const invite = useStore((s) => s.invite);
  const notice = useStore((s) => s.notice);
  const [server, setServer] = useState(DEFAULT_SERVER);
  const [editServer, setEditServer] = useState(!DEFAULT_SERVER && !invite?.server);
  const [email, setEmail] = useState('');
  const [login, setLogin] = useState<{ id: string; server: string } | null>(null);
  const [code, setCode] = useState('');
  const [info, setInfo] = useState<{ organization: string; invited_by: string } | null>(null);
  const { busy, error, setError, run } = useStep();
  const target = invite?.server ?? parseServer(server);
  const [trusted, setTrusted] = useState<string | null>(null);
  // Chiunque può creare un link: prima di scrivere l'email si deve vedere a chi la si manda
  const unknown = !!invite?.server && invite.server !== DEFAULT_SERVER && invite.server !== trusted;

  useEffect(() => {
    if (!invite || !target || unknown) return;
    let on = true;
    // Se non si riesce a leggerlo adesso, l'errore vero arriva al momento di entrare
    auth.invite(target, invite.token).then(
      (x) => on && setInfo(x),
      () => {},
    );
    return () => {
      on = false;
    };
  }, [invite, target, unknown]);

  const send = () =>
    run(async () => {
      if (!target) return setError('Scrivi l’indirizzo del server della tua azienda.');
      if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError('Controlla l’indirizzo email.');
      const { login_id } = await auth.sendCode(target, email.trim());
      setCode('');
      setLogin({ id: login_id, server: target });
    });

  const verify = (value: string) =>
    run(async () => {
      const { token, me } = await auth.verify(login!.server, login!.id, value);
      await store.signIn({ server: login!.server, token, account: me.id }, me);
    });

  if (unknown) {
    return (
      <Page
        title="Conosci questo indirizzo?"
        text="L’invito non passa dal server ufficiale. Chi lo gestisce vedrà la tua email e le tue decisioni: continua solo se è della tua azienda."
      >
        <T v="heading" accessibilityRole="none" selectable>
          {invite!.server}
        </T>
        <Button title="Lo conosco, continua" onPress={() => setTrusted(invite!.server!)} />
        <Button title="Non usare questo invito" kind="soft" onPress={() => store.set({ invite: null })} />
      </Page>
    );
  }
  if (login) {
    return (
      <Page title="Scrivi il codice" text={`L’abbiamo mandato a ${email.trim()}. Vale dieci minuti.`} error={error}>
        <Field
          label="Codice di 6 cifre"
          value={code}
          onChangeText={(x) => {
            const digits = x.replace(/\D/g, '').slice(0, 6);
            setCode(digits);
            if (digits.length === 6) void verify(digits);
          }}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
          autoFocus
          style={s.code}
        />
        <Button title="Entra" busy={busy} disabled={code.length < 6} onPress={() => void verify(code)} />
        <Button title="Manda un altro codice" kind="soft" disabled={busy} onPress={() => void send()} />
        <Button
          title="Cambia email"
          kind="text"
          onPress={() => {
            setLogin(null);
            setError(null);
          }}
        />
      </Page>
    );
  }

  return (
    <Page
      title={info ? `${info.invited_by} ti invita in ${info.organization}` : 'Ogni decisione a chi deve prenderla'}
      text="Entra con la tua email: ti mandiamo un codice, senza password."
      error={error ?? notice}
    >
      <Field
        label="Email"
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        textContentType="emailAddress"
        autoComplete="email"
        autoCapitalize="none"
        autoCorrect={false}
        onSubmitEditing={() => void send()}
      />
      {editServer && !invite?.server && (
        <Field
          label="Server"
          hint="L’indirizzo del server della tua azienda."
          value={server}
          onChangeText={setServer}
          keyboardType="url"
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="nodifeed.azienda.it"
        />
      )}
      <Button title="Continua" busy={busy} onPress={() => void send()} />
      <Button title="Prova con dati di esempio" kind="soft" disabled={busy} onPress={() => void store.signIn(demoSession)} />
      {!editServer && !invite?.server && <Button title="La mia azienda ha un suo server" kind="text" onPress={() => setEditServer(true)} />}
    </Page>
  );
}

function Name() {
  const [name, setName] = useState('');
  const { busy, error, run } = useStep();
  const save = () =>
    run(() => store.updateMe((api) => api.updateMe({ name: name.trim(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone })));
  return (
    <Page title="Come ti chiami?" text="È il nome che i colleghi usano per mandarti una decisione." error={error}>
      <Field
        label="Nome"
        value={name}
        onChangeText={setName}
        maxLength={60}
        autoFocus
        autoComplete="name"
        textContentType="name"
        onSubmitEditing={() => name.trim() && void save()}
      />
      <Button title="Continua" busy={busy} disabled={!name.trim()} onPress={() => void save()} />
    </Page>
  );
}

function Consent() {
  const { busy, error, run } = useStep();
  return (
    <Page title="Cosa leggono gli assistenti AI" error={error}>
      <T>{APP_NAME} collega le persone a Claude e ChatGPT. Per farlo, gli assistenti collegati dai tuoi colleghi possono leggere:</T>
      <T>• la tua scheda personale, cioè nome e di cosa ti occupi;</T>
      <T>• le tue risposte alle loro richieste e i motivi che scrivi.</T>
      <T>Gli assistenti sono servizi di altre aziende, come Anthropic e OpenAI. Non decidono mai al posto tuo.</T>
      <Button title="Accetto e continuo" busy={busy} onPress={() => void run(() => store.acceptConsent())} />
      <Button title="Non accetto, esci" kind="text" onPress={() => void store.logout()} />
    </Page>
  );
}

function Organization() {
  const invite = useStore((s) => s.invite);
  const session = useStore((s) => s.session)!;
  const [link, setLink] = useState('');
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [info, setInfo] = useState<{ organization: string; invited_by: string } | null>(null);
  const { busy, error, setError, run } = useStep();
  const elsewhere = !!invite?.server && invite.server !== session.server;

  useEffect(() => {
    if (!invite || elsewhere) return;
    let on = true;
    auth.invite(session.server, invite.token).then(
      (x) => on && setInfo(x),
      (e) => on && setError(messageOf(e)),
    );
    return () => {
      on = false;
    };
  }, [invite, elsewhere, session.server, setError]);

  const accept = (token: string) =>
    run(async () => {
      await store.updateMe((api) => api.acceptInvite(token));
      store.set({ invite: null });
    });

  if (invite) {
    return (
      <Page
        title={info ? `${info.invited_by} ti invita in ${info.organization}` : 'Hai un invito'}
        text={elsewhere ? 'Questo invito è di un altro server. Esci e aprilo di nuovo per entrare lì.' : undefined}
        error={error}
      >
        {!elsewhere && <Button title="Entra" busy={busy} onPress={() => void accept(invite.token)} />}
        <Button
          title="Non usare questo invito"
          kind="text"
          onPress={() => {
            setError(null);
            store.set({ invite: null });
          }}
        />
        {elsewhere && <Button title="Esci" kind="soft" onPress={() => void store.logout()} />}
      </Page>
    );
  }
  if (creating) {
    return (
      <Page title="Come si chiama la tua azienda?" error={error}>
        <Field label="Nome dell’azienda" value={name} onChangeText={setName} maxLength={60} autoFocus />
        <Button
          title="Crea"
          busy={busy}
          disabled={!name.trim()}
          onPress={() => void run(() => store.updateMe((api) => api.createOrganization(name.trim())))}
        />
        <Button
          title="Ho un invito"
          kind="text"
          onPress={() => {
            setCreating(false);
            setError(null);
          }}
        />
      </Page>
    );
  }
  return (
    <Page
      title="Entra nella tua azienda"
      text="Apri il link di invito che ti ha mandato un collega, oppure incollalo qui."
      error={error}
    >
      <Field label="Link di invito" value={link} onChangeText={setLink} autoCapitalize="none" autoCorrect={false} keyboardType="url" />
      <Button
        title="Continua"
        disabled={!link.trim()}
        onPress={() => {
          const parsed = parseInvite(link);
          setError(parsed ? null : 'Questo non sembra un link di invito.');
          if (parsed) store.set({ invite: parsed });
        }}
      />
      <Button
        title="La mia azienda non c’è ancora"
        kind="soft"
        onPress={() => {
          setCreating(true);
          setError(null);
        }}
      />
      <Button title="Esci" kind="text" onPress={() => void store.logout()} />
    </Page>
  );
}

const s = StyleSheet.create({
  page: { flexGrow: 1, justifyContent: 'center', padding: 14, width: '100%', maxWidth: 560, alignSelf: 'center' },
  card: { borderRadius: 32, overflow: 'hidden' },
  head: { minHeight: 210, justifyContent: 'flex-end', padding: 22, overflow: 'hidden' },
  spot: { position: 'absolute', right: -40, top: -60 },
  body: { padding: 22, gap: 14 },
  code: { fontSize: 28, letterSpacing: 8, textAlign: 'center', fontVariant: ['tabular-nums'] },
});
