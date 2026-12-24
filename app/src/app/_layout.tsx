import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold } from '@expo-google-fonts/inter';
import { SpaceGrotesk_700Bold } from '@expo-google-fonts/space-grotesk';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { APP_NAME } from '@/domain/brand';
import { config } from '@/domain/config';
import { registerDevice, setBadge } from '@/notifications';
import { useStore } from '@/state/hooks';
import { store } from '@/state/store';
import { useTheme } from '@/ui/theme';

void SplashScreen.preventAutoHideAsync();

export default function Layout() {
  const t = useTheme();
  const [fonts, fontError] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold, SpaceGrotesk_700Bold });
  const status = useStore((s) => s.status);
  const account = useStore((s) => (s.consent && s.me?.organization ? s.session?.token : undefined));
  const waiting = useStore((s) => (s.loaded ? s.todo.length : s.status === 'out' ? 0 : null));
  const ready = (fonts || !!fontError) && status !== 'loading';

  useEffect(() => {
    if (store.get().status === 'loading') void store.start();
    const refresh = () => {
      if (AppState.currentState === 'active' && store.get().status === 'in') void store.refresh();
    };
    const timer = setInterval(refresh, config.refreshEvery);
    const sub = AppState.addEventListener('change', refresh);
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, []);

  useEffect(() => {
    if (account) void registerDevice().catch(console.warn);
  }, [account]);
  useEffect(() => {
    if (waiting !== null) setBadge(waiting);
  }, [waiting]);
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: t.bg }}>
      <StatusBar style="auto" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.bg } }}>
        <Stack.Screen name="index" options={{ title: APP_NAME }} />
        <Stack.Screen name="profile" options={{ presentation: 'modal', title: 'Profilo' }} />
      </Stack>
    </GestureHandlerRootView>
  );
}
