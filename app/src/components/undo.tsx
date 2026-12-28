import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { useNow } from '@/state/hooks';
import { store, type Item } from '@/state/store';
import { clock, undoLine } from '@/ui/strings';
import { useTheme } from '@/ui/theme';

import { T } from './base';

/** Il minuto per ripensarci: conto alla rovescia, Modifica e Annulla. */
export function UndoControls({ d, color, onEdit, line }: { d: Item; color: string; onEdit: (d: Item) => void; line?: boolean }) {
  const now = useNow(d.undoAt);
  const [busy, setBusy] = useState(false);
  if (!d.undo || now >= d.undoAt) return null;
  const { what } = d.undo;
  const undo = async () => {
    setBusy(true);
    await store.act((api) => api.undo(d, what));
    setBusy(false);
  };
  return (
    <View style={s.row}>
      <View style={line ? { flex: 1 } : { paddingRight: 6 }}>
        {line && <T v="bold" color={color} numberOfLines={1}>{undoLine(d)}</T>}
        <T v="small" color={color} accessibilityLabel="Tempo rimasto" style={s.time}>{`${line ? 'Ancora ' : ''}${clock(d.undoAt - now)}`}</T>
      </View>
      {what === 'answer' && <Small title="Modifica" color={color} onPress={() => onEdit(d)} disabled={busy} />}
      <Small title="Annulla" color={color} onPress={() => void undo()} disabled={busy} />
    </View>
  );
}

/** L'ultima scelta, finché si può annullare, mentre si guarda già la prossima. */
export function UndoBar({ d, onEdit }: { d: Item; onEdit: (d: Item) => void }) {
  const t = useTheme();
  const now = useNow(d.undoAt);
  if (now >= d.undoAt) return null;
  return (
    <View accessibilityLiveRegion="polite" style={[s.bar, { backgroundColor: t.ink }]}>
      <UndoControls d={d} color={t.card} onEdit={onEdit} line />
    </View>
  );
}

export function Small({ title, color, onPress, disabled, link }: { title: string; color: string; onPress: () => void; disabled?: boolean; link?: boolean }) {
  return (
    <Pressable accessibilityRole={link ? 'link' : 'button'} onPress={onPress} disabled={disabled} style={({ pressed }) => [s.small, { opacity: pressed || disabled ? 0.5 : 1 }]}>
      <T v="bold" color={color} style={s.underline}>{title}</T>
    </Pressable>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  bar: { marginHorizontal: 14, marginBottom: 10, paddingLeft: 20, paddingRight: 10, paddingVertical: 6, borderRadius: 24 },
  time: { fontVariant: ['tabular-nums'] },
  small: { minHeight: 48, paddingHorizontal: 9, justifyContent: 'center' },
  underline: { textDecorationLine: 'underline', fontSize: 15 },
});
