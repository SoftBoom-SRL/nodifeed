import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Avatar, Button, T } from '@/components/base';
import { DecisionCard } from '@/components/decision-card';
import { Entry } from '@/components/entry';
import { History } from '@/components/history';
import { NotificationsOff, NotificationsPrimer, usePermission } from '@/components/permission';
import { ChooseSheet, PassSheet } from '@/components/sheets';
import { UndoBar } from '@/components/undo';
import { useStore } from '@/state/hooks';
import { lastUndo, ordered, store } from '@/state/store';
import { useTheme } from '@/ui/theme';

export default function Index() {
  const inside = useStore((s) => s.status === 'in' && !!s.me?.name && !!s.me.organization && s.consent);
  return inside ? <Home /> : <Entry />;
}

function Home() {
  const t = useTheme();
  const { me, tab, todo, history, firstId, passId, notice, loaded } = useStore((s) => s);
  const permission = usePermission();
  const [passing, setPassing] = useState<string | null>(null);
  const [choosing, setChoosing] = useState<string | null>(null);

  const deck = ordered({ todo, firstId });
  const current = deck[0];
  const last = lastUndo({ history });
  const passed = deck.find((d) => d.id === (passing ?? passId));
  const chosen = history.find((d) => d.id === choosing);

  if (permission.value === 'ask' && !permission.later) {
    return <NotificationsPrimer onAsk={permission.ask} onLater={permission.skip} />;
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }}>
      <View style={s.tabs}>
        <Tab title="Decisioni" on={tab === 'todo'} count={todo.length} onPress={() => store.set({ tab: 'todo' })} />
        <Tab title="Storico" on={tab === 'history'} onPress={() => store.set({ tab: 'history' })} />
        <Pressable accessibilityRole="button" accessibilityLabel="Il tuo profilo" hitSlop={6} onPress={() => router.push('/profile')} style={{ marginLeft: 'auto' }}>
          <Avatar who={{ id: me!.id, name: me!.name! }} size={36} />
        </Pressable>
      </View>
      {notice && (
        <View accessibilityLiveRegion="assertive" style={[s.notice, { backgroundColor: t.fill }]}>
          <T v="small">{notice}</T>
        </View>
      )}
      {tab === 'todo' && permission.value === 'denied' && <NotificationsOff onPress={permission.settings} />}
      {tab === 'todo' && last && <UndoBar key={`undo-${last.id}`} d={last} onEdit={(d) => setChoosing(d.id)} />}
      {tab === 'history' ? (
        <History me={me!.id} onEdit={(d) => setChoosing(d.id)} />
      ) : current ? (
        <View style={s.deck}>
          <DecisionCard
            key={current.id}
            d={current}
            next={deck[1]}
            me={me!.id}
            onAnswer={(option) => store.act((api) => api.answer(current.id, option))}
            onPass={() => setPassing(current.id)}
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
      {chosen && <ChooseSheet key={`choose-${chosen.id}`} d={chosen} onClose={() => setChoosing(null)} />}
    </SafeAreaView>
  );
}

function Tab({ title, on, count, onPress }: { title: string; on: boolean; count?: number; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: on }}
      accessibilityLabel={count ? `${title}, ${count} da decidere` : title}
      onPress={onPress}
      style={s.tab}
    >
      <T v="heading" color={on ? t.ink : t.soft} style={{ fontSize: 23, borderBottomWidth: 3, borderColor: on ? t.ink : 'transparent' }}>{title}</T>
    </Pressable>
  );
}

const s = StyleSheet.create({
  tabs: { flexDirection: 'row', alignItems: 'center', gap: 22, paddingHorizontal: 20, minHeight: 60 },
  tab: { minHeight: 48, justifyContent: 'center' },
  notice: { marginHorizontal: 14, marginBottom: 8, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 16 },
  deck: { flex: 1, paddingHorizontal: 14, paddingBottom: 14 },
  empty: { flex: 1, justifyContent: 'center', gap: 12, paddingHorizontal: 24 },
  center: { textAlign: 'center' },
});
