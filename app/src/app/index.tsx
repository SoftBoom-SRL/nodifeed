import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Icon, icons, T } from '@/components/base';
import { DecisionCard } from '@/components/decision-card';
import { DetailSheet } from '@/components/detail';
import { Entry } from '@/components/entry';
import { History } from '@/components/history';
import { NotificationsOff, NotificationsPrimer, usePermission } from '@/components/permission';
import { SafetySheet } from '@/components/safety';
import { ChooseSheet, PassSheet } from '@/components/sheets';
import { UndoBar } from '@/components/undo';
import { useStore } from '@/state/hooks';
import { lastUndo, ordered, store, type Item } from '@/state/store';
import { sender } from '@/ui/strings';
import { useTheme } from '@/ui/theme';

export default function Index() {
  const inside = useStore((s) => s.status === 'in' && !!s.me?.organizations.length && s.consent && !s.link);
  return inside ? <Home /> : <Entry />;
}

function Home() {
  const t = useTheme();
  const { me, tab, todo, history, firstId, passId, notice, loaded } = useStore((s) => s);
  const permission = usePermission();
  const [passing, setPassing] = useState<string | null>(null);
  const [choosing, setChoosing] = useState<string | null>(null);
  const [writing, setWriting] = useState<string | null>(null);

  const [opened, setOpened] = useState<string | null>(null);
  const [safety, setSafety] = useState<Item | null>(null);

  const deck = ordered({ todo, firstId });
  const current = deck[0];
  const last = lastUndo({ history });
  const passed = deck.find((d) => d.id === (passing ?? passId));
  const written = deck.find((d) => d.id === writing);
  const open = history.find((d) => d.id === opened);
  const chosen = history.find((d) => d.id === choosing);

  if (permission.value === 'ask' && !permission.later) {
    return <NotificationsPrimer onAsk={permission.ask} onLater={permission.skip} />;
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }}>
      {notice && (
        <View accessibilityLiveRegion="assertive" style={[s.notice, { backgroundColor: t.card }]}>
          <T v="small">{notice}</T>
        </View>
      )}
      {tab === 'todo' && permission.value === 'denied' && <NotificationsOff onPress={permission.settings} />}
      {tab === 'todo' && last && <UndoBar key={`undo-${last.id}`} d={last} onEdit={(d) => setChoosing(d.id)} />}
      {tab === 'history' ? (
        <History me={me!.id} onEdit={(d) => setChoosing(d.id)} onOpen={(d) => setOpened(d.id)} />
      ) : current ? (
        <View style={s.deck}>
          <DecisionCard
            key={current.id}
            d={current}
            next={deck[1]}
            me={me!.id}
            onAnswer={(option) => store.act((api) => api.answer(current.id, option))}
            onReply={() => setWriting(current.id)}
            onPass={() => setPassing(current.id)}
            onMore={() => setSafety(current)}
          />
        </View>
      ) : (
        <View style={s.empty}>
          {loaded ? (
            <>
              <T v="title" style={s.center}>Tutto deciso</T>
              <T soft style={s.center}>Ti avvisiamo quando serve una tua scelta.</T>
            </>
          ) : notice ? (
            <Button title="Riprova" kind="soft" onPress={() => void store.refresh()} />
          ) : null}
        </View>
      )}
      <View accessibilityRole="tablist" style={s.tabs}>
        <Tab icon="deck" title="Decisioni" on={tab === 'todo'} count={todo.length} onPress={() => store.set({ tab: 'todo' })} />
        <Tab icon="history" title="Storico" on={tab === 'history'} onPress={() => store.set({ tab: 'history' })} />
        <Tab icon="me" title="Profilo" on={false} onPress={() => router.push('/profile')} />
      </View>
      {passed && (
        <PassSheet
          key={`pass-${passed.id}`}
          d={passed}
          onClose={() => {
            setPassing(null);
            store.set({ passId: null });
          }}
        />
      )}
      {written && <ChooseSheet key={`write-${written.id}`} d={written} words onClose={() => setWriting(null)} />}
      {open && <DetailSheet key={`open-${open.id}`} d={open} me={me!.id} onClose={() => setOpened(null)} />}
      {safety && <SafetySheet who={sender(safety)} d={safety} onClose={() => setSafety(null)} />}
      {chosen && <ChooseSheet key={`choose-${chosen.id}`} d={chosen} onClose={() => setChoosing(null)} />}
    </SafeAreaView>
  );
}

function Tab({ icon, title, on, count, onPress }: { icon: keyof typeof icons; title: string; on: boolean; count?: number; onPress: () => void }) {
  const t = useTheme();
  const color = on ? t.ink : t.soft;
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: on }}
      accessibilityLabel={count ? `${title}, ${count} da decidere` : title}
      onPress={onPress}
      style={s.tab}
    >
      <Icon name={icon} color={color} width={on ? 2.5 : 1.8} />
      <T v={on ? 'bold' : 'medium'} color={color} maxFontSizeMultiplier={1.3} style={{ fontSize: 13, lineHeight: 17 }}>{title}</T>
    </Pressable>
  );
}

const s = StyleSheet.create({
  tabs: { flexDirection: 'row', paddingHorizontal: 20, paddingTop: 4, paddingBottom: 4 },
  tab: { flex: 1, minHeight: 52, alignItems: 'center', justifyContent: 'center', gap: 3 },
  notice: { marginHorizontal: 14, marginBottom: 8, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 22 },
  deck: { flex: 1, paddingHorizontal: 14, paddingTop: 8 },
  empty: { flex: 1, justifyContent: 'center', gap: 12, paddingHorizontal: 24 },
  center: { textAlign: 'center' },
});
