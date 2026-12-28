import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, Share, StyleSheet, Switch, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ApiError } from '@/api';
import { Button, Field, IconButton, Sheet, Spot, T } from '@/components/base';
import { LegalLinks, LicensesSheet } from '@/components/legal';
import { ConnectSheet, JoinSheet, PeopleSheet } from '@/components/access';
import { APP_NAME } from '@/domain/brand';
import { sendDemoNotification } from '@/notifications';
import type { Organization } from '@/domain/types';
import { useStore } from '@/state/hooks';
import { store } from '@/state/store';
import { useTheme } from '@/ui/theme';

type Ask = { title: string; text: string; button: string; run: () => Promise<void> };
const HOURS = [9, 10, 11, 12, 13, 14, 15, 16, 17];
const back = () => (router.canGoBack() ? router.back() : router.replace('/'));

export default function Profile() {
  const t = useTheme();
  const me = useStore((s) => s.me);
  const server = useStore((s) => s.session?.server);
  const demo = server === 'demo';
  const [bio, setBio] = useState(me?.bio ?? '');
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [open, setOpen] = useState<'connect' | 'people' | 'licenses' | 'join' | 'invite' | 'leave' | null>(null);
  const inside = !!me?.organizations.length;

  useEffect(() => {
    if (!inside) back();
  }, [inside]);
  if (!me?.organizations.length) return null;
  const { organizations } = me;
  // Nessun altro può creare il link di rientro per chi ha creato un'azienda o sta in più di una
  const onOwn = organizations.length > 1 || organizations[0].is_owner;

  const run = async (name: string, fn: () => Promise<unknown>, done?: string) => {
    setBusy(name);
    setMessage(null);
    try {
      await fn();
      if (done) setMessage(done);
    } catch (e) {
      setMessage(e instanceof ApiError ? e.message : 'Qualcosa non ha funzionato. Riprova.');
    } finally {
      setBusy(null);
    }
  };
  const invite = (to: Organization) =>
    run('invite', async () => {
      const { url } = await store.client.createInvite(to.id);
      await Share.share({ message: `Entra in ${to.name} su ${APP_NAME}: ${url}` });
    });

  const leave = (from: Organization) =>
    setAsk({
      title: `Lasciare ${from.name}?`,
      text: 'Le richieste che hai mandato vengono ritirate. Quelle che aspettano te tornano a chi le ha mandate.',
      button: 'Lascia',
      run: () => store.leaveOrganization(from.id),
    });
  /** Con una sola azienda non c'è niente da scegliere. */
  const pick = (what: 'invite' | 'leave', run: (o: Organization) => unknown) =>
    organizations.length > 1 ? setOpen(what) : void run(organizations[0]);

  const link = (permanent: boolean) =>
    run(permanent ? 'permanent' : 'phone', async () => {
      const { url } = await store.client.accessLink(permanent);
      await Share.share({ message: url });
      if (permanent) await store.refresh();
    });

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.card }}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <View style={s.bar}>
          <Spot who={{ id: me.id, name: me.name ?? '' }} size={60} />
          <View style={{ flex: 1 }}>
            <T v="heading">{me.name}</T>
            <T v="small" soft>{organizations.map((o) => o.name).join(', ')}</T>
          </View>
          <IconButton name="no" label="Chiudi" onPress={back} />
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.page}>
          {message && <T accessibilityLiveRegion="polite">{message}</T>}
          <Field
            label="La tua scheda"
            hint="Di cosa ti occupi e cosa puoi decidere. La leggono i colleghi e i loro assistenti AI per capire a chi chiedere."
            value={bio}
            onChangeText={setBio}
            maxLength={1000}
            multiline
            placeholder="Seguo i fornitori. Decido sulle spese fino a 2.000 €."
          />
          {bio.trim() !== me.bio && (
            <Button title="Salva la scheda" busy={busy === 'bio'} onPress={() => void run('bio', () => store.updateMe((api) => api.updateMe({ bio: bio.trim() })), 'Scheda salvata.')} />
          )}
          <View style={s.line}>
            <View style={{ flex: 1 }}>
              <T v="medium">Promemoria</T>
              <T v="small" soft>Uno al giorno, dal lunedì al venerdì, se qualche scelta aspetta te.</T>
            </View>
            <Switch
              accessibilityLabel="Promemoria"
              value={me.reminders}
              disabled={busy === 'reminders'}
              onValueChange={(reminders) => void run('reminders', () => store.updateMe((api) => api.updateMe({ reminders })))}
            />
          </View>
          {me.reminders && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }} accessibilityRole="radiogroup">
              {HOURS.map((h) => {
                const on = me.reminder_hour === h;
                return (
                  <Pressable
                    key={h}
                    accessibilityRole="radio"
                    accessibilityLabel={`Alle ${h}`}
                    accessibilityState={{ checked: on }}
                    onPress={() => void run('reminders', () => store.updateMe((api) => api.updateMe({ reminder_hour: h })))}
                    style={[s.hour, { backgroundColor: on ? t.ink : t.fill }]}
                  >
                    <T v="medium" color={on ? t.card : t.ink}>{`${h}:00`}</T>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}
          {demo ? (
            <Button
              title="Prova una notifica tra 5 secondi"
              kind="soft"
              busy={busy === 'demo'}
              onPress={() =>
                void run('demo', async () => {
                  const ok = await sendDemoNotification();
                  setMessage(ok ? 'Blocca il telefono e aspetta: puoi rispondere dalla notifica.' : 'Nessuna domanda da sì o no da mandare.');
                })
              }
            />
          ) : (
            <>
              {onOwn && !me.has_permanent_link && (
                <View style={[s.tip, { backgroundColor: t.fill }]}>
                  <T v="bold">Metti da parte il tuo link di rientro</T>
                  <T v="small">Se perdi il telefono è l’unico modo per rientrare: nessun altro può farlo per te. Conservalo dove tieni le password.</T>
                  <Button title="Salva il link" busy={busy === 'permanent'} onPress={() => void link(true)} />
                </View>
              )}
              <Button title="Invita un collega" busy={busy === 'invite'} onPress={() => pick('invite', invite)} />
              <Button title="Collega Claude o ChatGPT" kind="soft" onPress={() => setOpen('connect')} />
              <Button title="Persone" kind="soft" onPress={() => setOpen('people')} />
              <Button title="Aggiungi un altro telefono" kind="soft" busy={busy === 'phone'} onPress={() => void link(false)} />
              <Button title="Entra in un’altra azienda" kind="soft" onPress={() => setOpen('join')} />
            </>
          )}
          <View style={{ marginTop: 12 }}>
            <Button title={demo ? 'Esci dalla prova' : 'Esci da questo telefono'} kind="text" busy={busy === 'out'} onPress={() =>
                demo
                  ? void run('out', () => store.logout())
                  : setAsk({
                      title: 'Uscire da questo telefono?',
                      text: onOwn
                        ? 'Per rientrare ti servirà il tuo link di rientro. Se non l’hai salvato, fallo prima di uscire.'
                        : 'Per rientrare ti servirà un link da chi ha creato l’azienda.',
                      button: 'Esci',
                      run: () => store.logout(),
                    })
              } />
            {!demo && (
              <>
                <Button
                  title={organizations.length > 1 ? 'Lascia un’azienda' : `Lascia ${organizations[0].name}`}
                  kind="text"
                  onPress={() => pick('leave', leave)}
                />
                <Button
                  title="Elimina account"
                  kind="danger"
                  onPress={() => setAsk({
                    title: 'Eliminare l’account?',
                    text: 'Il tuo nome sparisce anche dallo storico degli altri. Le richieste che hai mandato vengono ritirate e quelle che aspettano te tornano a chi le ha mandate. Non si può annullare.',
                    button: 'Elimina per sempre',
                    run: () => store.deleteAccount(),
                  })}
                />
              </>
            )}
          </View>
          <LegalLinks server={demo ? undefined : server} onLicenses={() => setOpen('licenses')} />
        </ScrollView>
      </KeyboardAvoidingView>
      {open === 'connect' && <ConnectSheet onClose={() => setOpen(null)} />}
      {open === 'people' && <PeopleSheet onClose={() => setOpen(null)} />}
      {open === 'join' && <JoinSheet onLink={back} onClose={() => setOpen(null)} />}
      {open === 'licenses' && <LicensesSheet onClose={() => setOpen(null)} />}
      {/* Un solo Sheet per la scelta e la conferma: su iPhone una finestra non si apre mentre un'altra si chiude */}
      {ask ? (
        <Sheet title={ask.title} onClose={() => setAsk(null)}>
          <T>{ask.text}</T>
          <Button title={ask.button} kind="danger" onPress={() => { setAsk(null); void run('ask', ask.run); }} />
          <Button title="No, resta" kind="soft" onPress={() => setAsk(null)} />
        </Sheet>
      ) : (open === 'invite' || open === 'leave') && (
        <Sheet title={open === 'invite' ? 'In quale azienda?' : 'Quale azienda vuoi lasciare?'} onClose={() => setOpen(null)}>
          {organizations.map((o) => (
            <Button
              key={o.id}
              title={o.name}
              kind="soft"
              disabled={busy === 'invite'}
              onPress={() => {
                if (open === 'invite') return void invite(o).then(() => setOpen(null));
                setOpen(null);
                leave(o);
              }}
            />
          ))}
        </Sheet>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingVertical: 14 },
  page: { padding: 20, gap: 18, width: '100%', maxWidth: 560, alignSelf: 'center' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  tip: { borderRadius: 24, padding: 18, gap: 10 },
  hour: { minHeight: 50, paddingHorizontal: 18, borderRadius: 25, justifyContent: 'center' },
});
