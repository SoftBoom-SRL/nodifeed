import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { useNow, useStore } from '@/state/hooks';
import { store, type Item } from '@/state/store';
import { clock } from '@/ui/strings';
import { useTheme } from '@/ui/theme';

import { Button, Field, Sheet, Spot, T } from './base';

const TEXT_MAX = 500;

/** A chi passare la richiesta. */
export function PassSheet({ d, onClose }: { d: Item; onClose: () => void }) {
  const people = useStore((s) => s.people);
  const [query, setQuery] = useState('');
  const [sending, setSending] = useState<string | null>(null);
  const others = people.filter((p) => !p.is_me && p.organizations.includes(d.organization.id));
  const q = query.trim().toLowerCase();
  const found = others.filter((p) => p.name.toLowerCase().includes(q) || p.bio.toLowerCase().includes(q));

  const pass = async (to: string) => {
    setSending(to);
    await store.act((api) => api.pass(d.id, to));
    onClose();
  };

  return (
    <Sheet title="Passa a" onClose={onClose}>
      {others.length > 7 && <Field label="Cerca una persona" value={query} onChangeText={setQuery} autoCorrect={false} />}
      {!others.length && <T soft>Non c’è ancora nessun altro. Invita un collega dal tuo profilo.</T>}
      {others.length > 0 && !found.length && <T soft>Nessuna persona trovata.</T>}
      <View style={{ gap: 4 }}>
        {found.map((p) => (
          <Pressable
            key={p.id}
            accessibilityRole="button"
            disabled={!!sending}
            onPress={() => void pass(p.id)}
            style={({ pressed }) => [s.person, { opacity: pressed || (sending && sending !== p.id) ? 0.5 : 1 }]}
          >
            <Spot who={p} size={52} />
            <View style={{ flex: 1 }}>
              <T v="bold">{p.name}</T>
              {p.bio ? <T v="small" soft numberOfLines={2}>{p.bio}</T> : null}
            </View>
          </Pressable>
        ))}
      </View>
    </Sheet>
  );
}

/** Cambia una risposta entro il minuto, decide al posto di chi non ha risposto, oppure risponde a parole (`words`). */
export function ChooseSheet({ d, words, onClose }: { d: Item; words?: boolean; onClose: () => void }) {
  // Il foglio copre gli avvisi della schermata: quelli nati da qui si ripetono dentro
  const [before] = useState(() => store.get().notice);
  const notice = useStore((s) => (s.notice === before ? null : s.notice));
  return (
    <Sheet title={words ? 'Rispondi a parole' : chooseTitle(d)} onClose={onClose}>
      {notice && <T v="bold" accessibilityLiveRegion="assertive">{notice}</T>}
      <T>{d.question}</T>
      <Choose d={d} words={words} onDone={onClose} />
    </Sheet>
  );
}

export const chooseTitle = (d: Item) => (d.undo?.what === 'answer' ? 'Modifica' : 'Decido io');

/** Le opzioni e un testo, dentro un foglio. Chi deve decidere può mandare anche solo il testo. */
export function Choose({ d, words = d.outcome?.type === 'replied', onDone }: { d: Item; words?: boolean; onDone: () => void }) {
  const t = useTheme();
  const editing = d.undo?.what === 'answer';
  const now = useNow(d.undoAt);
  const [option, setOption] = useState<number | null>(d.outcome?.option ?? null);
  const [reason, setReason] = useState(d.outcome?.reason ?? '');
  const [busy, setBusy] = useState(false);
  const late = editing && now >= d.undoAt;
  const canReply = d.can.includes('reply');
  const text = reason.trim();
  const onlyText = option === null && canReply && !!text;

  const save = async () => {
    if (option === null && !onlyText) return;
    setBusy(true);
    const ok = await store.act((api) => (option === null ? api.reply(d.id, text) : api.answer(d.id, option, text)));
    setBusy(false);
    if (ok) onDone();
  };

  const field = (
    <Field
      label={words ? 'La tua risposta' : 'Perché, se vuoi spiegarlo'}
      hint={words ? 'Chiedi un chiarimento, oppure spiega perché non serve o chi se ne occupa già.' : undefined}
      value={reason}
      onChangeText={setReason}
      editable={!late}
      maxLength={TEXT_MAX}
      autoFocus={words && !editing}
      multiline
    />
  );

  return (
    <>
      {editing && (
        <T v="small" soft>{late ? 'Il minuto è passato: la decisione è chiusa.' : `Ancora ${clock(d.undoAt - now)}`}</T>
      )}
      {words && field}
      {words && <T v="medium">Se vuoi, scegli anche</T>}
      <View accessibilityRole="radiogroup" style={{ gap: 8 }}>
        {d.options.map((o, i) => {
          const on = option === i;
          return (
            <Pressable
              key={i}
              accessibilityRole="radio"
              accessibilityState={{ checked: on, disabled: late }}
              disabled={late}
              // Chi può rispondere a parole può anche togliere la scelta
              onPress={() => setOption(on && canReply ? null : i)}
              style={[s.option, { backgroundColor: on ? t.ink : t.fill }]}
            >
              <T v="bold" color={on ? t.card : t.ink}>{o.label}</T>
              {o.detail ? <T v="small" color={on ? t.card : t.soft}>{o.detail}</T> : null}
            </Pressable>
          );
        })}
      </View>
      {!words && field}
      {onlyText && !late && <T v="small" soft>{`Senza una scelta, ${d.requester.name} riceve solo le tue parole.`}</T>}
      {late ? (
        <Button title="Chiudi" kind="soft" onPress={onDone} />
      ) : (
        <Button title={editing ? 'Salva' : words ? 'Invia' : 'Conferma'} busy={busy} disabled={option === null && !onlyText} onPress={() => void save()} />
      )}
    </>
  );
}

const s = StyleSheet.create({
  person: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 68, paddingVertical: 6 },
  option: { borderRadius: 22, paddingHorizontal: 18, paddingVertical: 14, minHeight: 56, justifyContent: 'center' },
});
