import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ApiError } from '@/api';
import type { Ref, ReportCategory } from '@/domain/types';
import { useStore } from '@/state/hooks';
import { store, type Item } from '@/state/store';
import { useTheme } from '@/ui/theme';

import { Button, Field, Sheet, T } from './base';

const CATEGORIES: { id: ReportCategory; label: string }[] = [
  { id: 'offensive', label: 'Contenuto offensivo' },
  { id: 'harassment', label: 'Molestie o minacce' },
  { id: 'spam', label: 'Messaggi indesiderati' },
  { id: 'other', label: 'Altro' },
];

/** Segnala una richiesta o una persona a chi gestisce il server, e blocca chi non si vuole più ricevere. */
export function SafetySheet({ who, d, onClose }: { who: Ref; d?: Item; onClose: () => void }) {
  const t = useTheme();
  const blocked = useStore((s) => !!s.people.find((p) => p.id === who.id)?.blocked);
  const [step, setStep] = useState<'menu' | 'report' | 'block' | 'sent'>('menu');
  const [category, setCategory] = useState<ReportCategory | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Qualcosa non ha funzionato. Riprova.');
    } finally {
      setBusy(false);
    }
  };
  const send = () =>
    run(async () => {
      if (!category) return;
      await store.client.report({ person: who.id, decision: d?.id ?? null, category, note: note.trim() });
      setStep('sent');
    });
  const setBlocked = (on: boolean) =>
    run(async () => {
      await store.setBlocked(who.id, on);
      onClose();
      store.say(on ? `Hai bloccato ${who.name}.` : `Hai sbloccato ${who.name}.`);
    });

  const problem = error && <T v="bold" accessibilityLiveRegion="assertive" color={t.danger}>{error}</T>;
  const blockButton = blocked ? (
    <Button title={`Sblocca ${who.name}`} kind="soft" busy={busy} onPress={() => void setBlocked(false)} />
  ) : (
    <Button title={`Blocca ${who.name}`} kind="danger" onPress={() => setStep('block')} />
  );

  if (step === 'report') {
    return (
      <Sheet title={d ? 'Segnala la richiesta' : `Segnala ${who.name}`} onClose={onClose}>
        <T soft>La segnalazione arriva a chi gestisce il servizio, con il testo segnalato. {who.name} non lo saprà.</T>
        <View accessibilityRole="radiogroup" style={{ gap: 8 }}>
          {CATEGORIES.map(({ id, label }) => {
            const on = category === id;
            return (
              <Pressable
                key={id}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                onPress={() => setCategory(id)}
                style={[s.option, { backgroundColor: on ? t.ink : t.fill }]}
              >
                <T v="bold" color={on ? t.card : t.ink}>{label}</T>
              </Pressable>
            );
          })}
        </View>
        <Field label="Cosa è successo, se vuoi spiegarlo" value={note} onChangeText={setNote} maxLength={500} multiline />
        {problem}
        <Button title="Invia la segnalazione" busy={busy} disabled={!category} onPress={() => void send()} />
      </Sheet>
    );
  }
  if (step === 'block') {
    return (
      <Sheet title={`Bloccare ${who.name}?`} onClose={onClose}>
        <T>Non riceverai più le sue richieste. Quelle che ti ha mandato e aspettano ancora tornano indietro. Puoi sbloccare quando vuoi, dal Profilo, in “Persone”.</T>
        {problem}
        <Button title="Blocca" kind="danger" busy={busy} onPress={() => void setBlocked(true)} />
        <Button title="Annulla" kind="soft" disabled={busy} onPress={onClose} />
      </Sheet>
    );
  }
  return (
    <Sheet title={step === 'sent' ? 'Segnalazione inviata' : who.name} onClose={onClose}>
      {step === 'sent' ? (
        <T>Grazie. La esaminiamo e, se serve, interveniamo.</T>
      ) : (
        <Button title={d ? 'Segnala la richiesta' : 'Segnala'} kind="soft" onPress={() => setStep('report')} />
      )}
      {problem}
      {blockButton}
    </Sheet>
  );
}

const s = StyleSheet.create({
  option: { borderRadius: 22, paddingHorizontal: 18, paddingVertical: 14, minHeight: 56, justifyContent: 'center' },
});
