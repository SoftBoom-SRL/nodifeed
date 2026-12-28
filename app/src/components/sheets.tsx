import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { useNow, useStore } from '@/state/hooks';
import { store, type Item } from '@/state/store';
import { clock } from '@/ui/strings';
import { useTheme } from '@/ui/theme';

import { Button, Field, Sheet, Spot, T } from './base';

const REASON_MAX = 200;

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

/** Cambia una risposta entro il minuto, oppure decide al posto di chi non ha risposto. */
export function ChooseSheet({ d, onClose }: { d: Item; onClose: () => void }) {
  return (
    <Sheet title={chooseTitle(d)} onClose={onClose}>
      <T>{d.question}</T>
      <Choose d={d} onDone={onClose} />
    </Sheet>
  );
}

export const chooseTitle = (d: Item) => (d.undo?.what === 'answer' ? 'Modifica' : 'Decido io');

/** Le opzioni e il motivo, dentro un foglio. */
export function Choose({ d, onDone }: { d: Item; onDone: () => void }) {
  const t = useTheme();
  const editing = d.undo?.what === 'answer';
  const now = useNow(d.undoAt);
  const [option, setOption] = useState<number | null>(d.outcome?.option ?? null);
  const [reason, setReason] = useState(d.outcome?.reason ?? '');
  const [busy, setBusy] = useState(false);
  const late = editing && now >= d.undoAt;

  const save = async () => {
    if (option === null) return;
    setBusy(true);
    const ok = await store.act((api) => api.answer(d.id, option, reason.trim()));
    setBusy(false);
    if (ok) onDone();
  };

  return (
    <>
      {editing && (
        <T v="small" soft>{late ? 'Il minuto è passato: la decisione è chiusa.' : `Ancora ${clock(d.undoAt - now)}`}</T>
      )}
      <View accessibilityRole="radiogroup" style={{ gap: 8 }}>
        {d.options.map((o, i) => {
          const on = option === i;
          return (
            <Pressable
              key={i}
              accessibilityRole="radio"
              accessibilityState={{ checked: on, disabled: late }}
              disabled={late}
              onPress={() => setOption(i)}
              style={[s.option, { backgroundColor: on ? t.ink : t.fill }]}
            >
              <T v="bold" color={on ? t.card : t.ink}>{o.label}</T>
              {o.detail ? <T v="small" color={on ? t.card : t.soft}>{o.detail}</T> : null}
            </Pressable>
          );
        })}
      </View>
      <Field
        label="Perché, se vuoi spiegarlo"
        value={reason}
        onChangeText={setReason}
        editable={!late}
        maxLength={REASON_MAX}
        multiline
      />
      {late ? (
        <Button title="Chiudi" kind="soft" onPress={onDone} />
      ) : (
        <Button title={editing ? 'Salva' : 'Conferma'} busy={busy} disabled={option === null} onPress={() => void save()} />
      )}
    </>
  );
}

const s = StyleSheet.create({
  person: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 68, paddingVertical: 6 },
  option: { borderRadius: 22, paddingHorizontal: 18, paddingVertical: 14, minHeight: 56, justifyContent: 'center' },
});
