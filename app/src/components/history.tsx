import { useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';

import { useNow, useStore } from '@/state/hooks';
import { store, type Item } from '@/state/store';
import { dayLabel, pathLine, statusLine } from '@/ui/strings';
import { useTheme } from '@/ui/theme';

import { Avatar, LinkedText, T } from './base';
import { Small, UndoControls } from './undo';

export function History({ me, onEdit }: { me: string; onEdit: (d: Item) => void }) {
  const list = useStore((s) => s.history);
  const t = useTheme();
  const [pulling, setPulling] = useState(false);
  const pull = async () => {
    setPulling(true);
    await store.refresh();
    setPulling(false);
  };
  return (
    <FlatList
      data={list}
      keyExtractor={(d) => d.id}
      renderItem={({ item }) => <Row d={item} me={me} onEdit={onEdit} />}
      ListEmptyComponent={<T soft style={s.empty}>Le decisioni prese restano qui.</T>}
      refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void pull()} tintColor={t.soft} />}
      onEndReached={() => void store.more()}
      onEndReachedThreshold={0.6}
      contentContainerStyle={{ paddingBottom: 24 }}
    />
  );
}

function Row({ d, me, onEdit }: { d: Item; me: string; onEdit: (d: Item) => void }) {
  const t = useTheme();
  const now = useNow(d.undoAt);
  const undoing = !!d.undo && now < d.undoAt;
  const path = pathLine(d, me);
  const o = d.outcome;
  return (
    <View style={s.row}>
      <Avatar who={o?.by ?? d.assignee} />
      <View style={{ flex: 1, gap: 2 }}>
        <T v="bold">{d.question}</T>
        <T v="small" style={{ fontWeight: '500' }}>{statusLine(d, me)}</T>
        {o?.reason ? <LinkedText v="small" soft>{`“${o.reason}”`}</LinkedText> : null}
        {path ? <T v="small" soft accessibilityLabel={`Percorso: ${path.replaceAll('→', 'poi')}`}>{path}</T> : null}
        <T v="small" soft>{dayLabel(d.updated_at, now)}</T>
        {undoing ? (
          <UndoControls d={d} color={t.ink} onEdit={onEdit} />
        ) : (
          !o && (d.can.includes('answer') || d.can.includes('withdraw')) && (
            <View style={s.actions}>
              {d.can.includes('answer') && <Small title="Decido io" color={t.ink} onPress={() => onEdit(d)} />}
              {d.can.includes('withdraw') && (
                <Small title="Ritira" color={t.ink} onPress={() => void store.act((api) => api.withdraw(d.id))} />
              )}
            </View>
          )
        )}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', gap: 14, paddingHorizontal: 20, paddingVertical: 14 },
  actions: { flexDirection: 'row', marginLeft: -10, marginBottom: -8 },
  empty: { textAlign: 'center', paddingHorizontal: 24, paddingTop: 80 },
});
