import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { AppState, Linking, Platform } from 'react-native';

import { store } from '@/state/store';

import { deliver, handleResponse } from './respond';
import { setupChannels, setupNotifications } from './setup';
import type { Permission } from './types';

const TASK = 'notification-response';
const inExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

// Va definita quando si carica il modulo: Android la esegue anche ad app chiusa, senza schermate.
TaskManager.defineTask<Notifications.NotificationTaskPayload>(TASK, async ({ data }) => {
  if (data && 'actionIdentifier' in data) await handleResponse(data);
});

/** Parte prima delle schermate, così nessun tocco su una notifica va perso. */
export function startNotifications() {
  Notifications.setNotificationHandler({
    handleNotification: async (n) => {
      // Con l'app aperta la richiesta compare da sola: il banner servirebbe solo a coprirla
      const type = n.request.content.data?.type;
      void store.refresh();
      const show = type !== 'reminder' && type !== 'confirm';
      return { shouldShowBanner: show, shouldShowList: type !== 'confirm', shouldPlaySound: show, shouldSetBadge: true };
    },
  });
  Notifications.addNotificationResponseReceivedListener((r) => {
    Notifications.clearLastNotificationResponse();
    void handleResponse(r);
  });
  // Il tocco che ha aperto l'app può essere arrivato prima del listener
  const last = Notifications.getLastNotificationResponse();
  if (last) {
    Notifications.clearLastNotificationResponse();
    void handleResponse(last);
  }
  AppState.addEventListener('change', (s) => {
    if (s === 'active') void deliver();
  });
  void setupChannels().catch(console.warn);
  void setupNotifications().catch(console.warn);
  if (Platform.OS === 'android' && !inExpoGo) {
    void Notifications.registerTaskAsync(TASK).catch(console.warn);
  }
  void deliver();
}

export async function getPermission(): Promise<Permission> {
  const p = await Notifications.getPermissionsAsync();
  return p.granted ? 'granted' : p.canAskAgain ? 'ask' : 'denied';
}

export async function askPermission(): Promise<Permission> {
  // Su Android la domanda compare solo se esiste già un canale
  await setupChannels();
  await Notifications.requestPermissionsAsync();
  return getPermission();
}

export const openSettings = () => Linking.openSettings();

/** Collega questo telefono all'accesso corrente. Va richiamata a ogni avvio. */
export async function registerDevice() {
  const { session } = store.get();
  if (!session || session.server === 'demo' || inExpoGo || !Device.isDevice) return;
  if ((await getPermission()) !== 'granted') return;
  const projectId = Constants.expoConfig?.extra?.eas?.projectId;
  if (!projectId) {
    console.warn('Manca il progetto Expo in app.json: questo telefono non riceverà notifiche.');
    return;
  }
  const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
  if (store.get().session === session) {
    await store.client.registerDevice(data, Platform.OS as 'ios' | 'android');
  }
}

export const setBadge = (n: number) => void Notifications.setBadgeCountAsync(n).catch(() => {});

/** Solo con i dati di esempio: una notifica vera, creata dal telefono, per provare la risposta. */
export async function sendDemoNotification() {
  const d = store.get().todo.find((x) => x.kind === 'yes_no');
  if (!d) return false;
  await Notifications.scheduleNotificationAsync({
    content: {
      title: `${(d.path.at(-1)?.from ?? d.requester).name} ti chiede di decidere`,
      body: d.question,
      categoryIdentifier: 'yes_no',
      sound: true,
      data: { type: 'request', decision_id: d.id },
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 5, channelId: 'decisions' },
  });
  return true;
}
