import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, Share, StyleSheet, Switch, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ApiError } from '@/api';
import { Avatar, Button, Field, Icon, Sheet, T } from '@/components/base';
import { APP_NAME } from '@/domain/brand';
import { sendDemoNotification } from '@/notifications';
import { useStore } from '@/state/hooks';
import { store } from '@/state/store';
import { useTheme } from '@/ui/theme';

type Ask = { title: string; text: string; button: string; run: () => Promise<void> };
const HOURS = [9, 10, 11, 12, 13, 14, 15, 16, 17];
const back = () => (router.canGoBack() ? router.back() : router.replace('/'));

export default function Profile() {
  const t = useTheme();
  const me = useStore((s) => s.me);
  const demo = useStore((s) => s.session?.server === 'demo');
  const [bio, setBio] = useState(me?.bio ?? '');
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const inside = !!me?.organization;

  useEffect(() => {
    if (!inside) back();
  }, [inside]);
  if (!me?.organization) return null;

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
  const invite = () =>
    run('invite', async () => {
      const { url } = await store.client.createInvite();
      await Share.share({ message: `Entra in ${me.organization!.name} su ${APP_NAME}: ${url}` });
    });

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <View style={s.bar}>
          <Avatar who={{ id: me.id, name: me.name ?? '' }} size={52} />
          <View style={{ flex: 1 }}>
            <T v="heading">{me.name}</T>
            <T v="small" soft>{me.organization.name}</T>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Chiudi" hitSlop={8} onPress={back} style={s.close}>
            <Icon name="no" size={22} color={t.ink} />
          </Pressable>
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
                    <T v="medium" color={on ? t.bg : t.ink}>{`${h}:00`}</T>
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
            <Button title="Invita un collega" kind="soft" busy={busy === 'invite'} onPress={() => void invite()} />
          )}
          <View style={{ marginTop: 12 }}>
            <Button title={demo ? 'Esci dalla prova' : 'Esci da questo telefono'} kind="text" busy={busy === 'out'} onPress={() => void run('out', () => store.logout())} />
            {!demo && (
              <>
                <Button
                  title={`Lascia ${me.organization.name}`}
                  kind="text"
                  onPress={() => setAsk({
                    title: `Lasciare ${me.organization!.name}?`,
                    text: 'Le richieste che hai mandato vengono ritirate. Quelle che aspettano te tornano a chi le ha mandate.',
                    button: 'Lascia',
                    run: () => store.leaveOrganization(),
                  })}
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
        </ScrollView>
      </KeyboardAvoidingView>
      {ask && (
        <Sheet title={ask.title} onClose={() => setAsk(null)}>
          <T>{ask.text}</T>
          <Button title={ask.button} kind="danger" onPress={() => { setAsk(null); void run('ask', ask.run); }} />
          <Button title="No, resta" kind="soft" onPress={() => setAsk(null)} />
        </Sheet>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingLeft: 20, paddingRight: 10, paddingVertical: 14 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  page: { padding: 20, gap: 18, width: '100%', maxWidth: 560, alignSelf: 'center' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  hour: { minHeight: 44, paddingHorizontal: 14, borderRadius: 22, justifyContent: 'center' },
});
