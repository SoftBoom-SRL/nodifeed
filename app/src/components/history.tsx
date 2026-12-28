import { useState } from 'react';
import { RefreshControl, SectionList, StyleSheet, View } from 'react-native';

import { NO, YES } from '@/domain/types';
import { useNow, useOrganizationName, useStore } from '@/state/hooks';
import { store, type Item } from '@/state/store';
import { dayLabel, pathLine, statusLine } from '@/ui/strings';
import { useTheme } from '@/ui/theme';

import { Icon, LinkedText, Spot, T } from './base';
import { Small, UndoControls } from './undo';

/** Le decisioni sono già in ordine di data: si raccolgono i giorni uguali vicini. */
function byDay(list: Item[], now: number) {
  const days: { title: string; data: Item[] }[] = [];
  for (const d of list) {
    const title = dayLabel(d.updated_at, now);
    if (days.at(-1)?.title === title) days.at(-1)!.data.push(d);
    else days.push({ title, data: [d] });
  }
  return days;
}

export function History({ me, onEdit }: { me: string; onEdit: (d: Item) => void }) {
  const list = useStore((s) => s.history);
  const t = useTheme();
  const now = useNow(0);
  const [pulling, setPulling] = useState(false);
  const pull = async () => {
    setPulling(true);
    await store.refresh();
    setPulling(false);
  };
  return (
    <SectionList
      sections={byDay(list, now)}
      keyExtractor={(d) => d.id}
      stickySectionHeadersEnabled={false}
      ListHeaderComponent={<T v="title" style={s.title}>Storico</T>}
      renderSectionHeader={({ section }) => <T v="bold" soft accessibilityRole="header" style={s.day}>{section.title}</T>}
      renderItem={({ item, index, section }) => (
        <Row d={item} me={me} onEdit={onEdit} first={!index} last={index === section.data.length - 1} />
      )}
      ListEmptyComponent={<T soft style={s.empty}>Le decisioni prese restano qui.</T>}
      refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void pull()} tintColor={t.soft} />}
      onEndReached={() => void store.more()}
      onEndReachedThreshold={0.6}
      contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: 24 }}
    />
  );
}

function Row({ d, me, onEdit, first, last }: { d: Item; me: string; onEdit: (d: Item) => void; first: boolean; last: boolean }) {
  const t = useTheme();
  const now = useNow(d.undoAt);
  const undoing = !!d.undo && now < d.undoAt;
  const path = pathLine(d, me);
  const organization = useOrganizationName(d);
  const o = d.outcome;
  const mark = d.kind === 'yes_no' && o ? (o.option === YES ? 'yes' : o.option === NO ? 'no' : null) : null;
  return (
    <View style={[s.row, { backgroundColor: t.card, borderColor: t.line }, first ? s.first : s.divided, last && s.last]}>
      <Spot who={o?.by ?? d.assignee} size={46} />
      <View style={{ flex: 1, gap: 2 }}>
        <T v="bold">{d.question}</T>
        <T v="small">{statusLine(d, me)}</T>
        {o?.reason ? <LinkedText v="small" soft>{`“${o.reason}”`}</LinkedText> : null}
        {path ? <T v="small" soft accessibilityLabel={`Percorso: ${path.replaceAll('→', 'poi')}`}>{path}</T> : null}
        {organization && <T v="small" soft>{organization}</T>}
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
      {mark && (
        <View aria-hidden style={[s.mark, { backgroundColor: t[mark] }]}>
          <Icon name={mark} size={18} width={3} color={t.onAnswer} />
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  title: { paddingHorizontal: 8, paddingTop: 14 },
  day: { paddingHorizontal: 8, paddingTop: 18, paddingBottom: 8 },
  row: { flexDirection: 'row', gap: 12, padding: 16 },
  first: { borderTopLeftRadius: 26, borderTopRightRadius: 26 },
  divided: { borderTopWidth: 1 },
  last: { borderBottomLeftRadius: 26, borderBottomRightRadius: 26 },
  mark: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', marginLeft: -9, marginBottom: -8 },
  empty: { textAlign: 'center', paddingHorizontal: 24, paddingTop: 80 },
});
