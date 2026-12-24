import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { AppState, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { askPermission, getPermission, openSettings, registerDevice } from '@/notifications';
import type { Permission } from '@/notifications/types';
import { ON_TINT, tint, useTheme } from '@/ui/theme';

import { Button, Spot, T } from './base';

const LATER = 'notifications.later';

export function usePermission() {
  const [value, setValue] = useState<Permission | null>(null);
  const [later, setLater] = useState(true);
  useEffect(() => {
    const check = () => void getPermission().then(setValue);
    void AsyncStorage.getItem(LATER).then((x) => setLater(!!x));
    check();
    // Si può cambiare idea nelle impostazioni del telefono e tornare qui
    const sub = AppState.addEventListener('change', (s) => s === 'active' && check());
    return () => sub.remove();
  }, []);
  return {
    value,
    later,
    ask: async () => {
      const p = await askPermission();
      setValue(p);
      setLater(true);
      if (p === 'granted') await registerDevice().catch(console.warn);
    },
    skip: () => {
      setLater(true);
      void AsyncStorage.setItem(LATER, '1');
    },
    settings: () => void openSettings(),
  };
}

/** Spiega a cosa servono le notifiche prima che il telefono chieda il permesso, una volta sola. */
export function NotificationsPrimer({ onAsk, onLater }: { onAsk: () => Promise<void>; onLater: () => void }) {
  const t = useTheme();
  const [busy, setBusy] = useState(false);
  return (
      <SafeAreaView style={{ flex: 1, backgroundColor: t.bg, padding: 24 }}>
        <View style={{ flex: 1, justifyContent: 'center', gap: 28 }}>
          <View accessible accessibilityLabel="Esempio di notifica" style={s.stage}>
            <View style={s.note}>
              <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                <Spot who={{ id: 'matteo', name: 'Matteo' }} size={44} />
                <T v="bold" color={ON_TINT}>
                  Matteo ti chiede di decidere
                </T>
              </View>
              <T v="heading" accessibilityRole="none" color={ON_TINT}>
                Rinnoviamo il dominio per tre anni?
              </T>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {['No', 'Passa', 'Sì'].map((x) => (
                  <View key={x} style={[s.pill, x === 'Sì' && { backgroundColor: ON_TINT }]}>
                    <T v="bold" color={x === 'Sì' ? '#fff' : ON_TINT}>
                      {x}
                    </T>
                  </View>
                ))}
              </View>
            </View>
          </View>
          <View style={{ gap: 10 }}>
            <T v="title">Le decisioni arrivano con una notifica</T>
            <T v="medium" style={{ fontSize: 18, lineHeight: 25 }}>
              Una quando qualcuno ti chiede di scegliere, una quando ti rispondono, e al massimo un promemoria al giorno.
            </T>
          </View>
        </View>
        <Button
          title="Attiva le notifiche"
          busy={busy}
          onPress={() => {
            setBusy(true);
            void onAsk().finally(() => setBusy(false));
          }}
        />
        <Button title="Più tardi" kind="text" onPress={onLater} />
      </SafeAreaView>
  );
}

export function NotificationsOff({ onPress }: { onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={[s.off, { backgroundColor: t.card }]}>
      <T v="small" style={{ flex: 1 }}>
        Le notifiche sono spente: non saprai quando serve una tua scelta.
      </T>
      <T v="small" style={{ textDecorationLine: 'underline' }}>
        Attiva
      </T>
    </Pressable>
  );
}

const s = StyleSheet.create({
  stage: { backgroundColor: tint('').bg, borderRadius: 32, padding: 16 },
  note: { backgroundColor: '#fff', borderRadius: 24, padding: 16, gap: 14 },
  pill: { flex: 1, minHeight: 42, borderRadius: 21, backgroundColor: '#ecebf2', alignItems: 'center', justifyContent: 'center' },
  off: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 12,
    marginBottom: 6,
    paddingHorizontal: 20,
    minHeight: 56,
    paddingVertical: 10,
    borderRadius: 22,
  },
});
