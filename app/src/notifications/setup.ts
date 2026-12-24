import * as Notifications from 'expo-notifications';
import { AndroidImportance as I, AndroidNotificationVisibility as V } from 'expo-notifications';
import { Platform } from 'react-native';

import { config } from '@/domain/config';

/** I nomi delle categorie e dei canali stanno nel contratto con il server. */
export const Action = { yes: 'yes', no: 'no', pass: 'pass', undo: 'undo' } as const;

/** I pulsanti sotto la notifica. Si può chiamare a ogni avvio. */
export async function setupNotifications() {
  const quick = { opensAppToForeground: false, isAuthenticationRequired: config.unlockToAnswer };
  // Con l'anteprima nascosta dal telefono si legge questo al posto della domanda
  const hidden = { previewPlaceholder: 'Una scelta aspetta te', showTitle: false };
  await Promise.all([
    Notifications.setNotificationCategoryAsync(
      'yes_no',
      config.answerFromNotification
        ? [
            { identifier: Action.no, buttonTitle: 'No', options: quick },
            { identifier: Action.pass, buttonTitle: 'Passa', options: { opensAppToForeground: true } },
            { identifier: Action.yes, buttonTitle: 'Sì', options: quick },
          ]
        : [],
      hidden,
    ),
    Notifications.setNotificationCategoryAsync('choice', [], hidden),
    // La conferma dopo aver risposto dalla notifica
    Notifications.setNotificationCategoryAsync('undo', [
      { identifier: Action.undo, buttonTitle: 'Annulla', options: { opensAppToForeground: false } },
    ]),
  ]);
}

export async function setupChannels() {
  if (Platform.OS !== 'android') return;
  await Promise.all([
    Notifications.setNotificationChannelAsync('decisions', {
      name: 'Decisioni',
      description: 'Quando qualcuno ti chiede di decidere, e quando arriva una risposta',
      importance: I.HIGH,
      // Il contenuto segue la scelta fatta nelle impostazioni del telefono
      lockscreenVisibility: V.PRIVATE,
    }),
    Notifications.setNotificationChannelAsync('reminders', {
      name: 'Promemoria',
      description: 'Una volta al giorno, le scelte che aspettano ancora',
      importance: I.DEFAULT,
      lockscreenVisibility: V.PRIVATE,
    }),
    Notifications.setNotificationChannelAsync('confirmations', {
      name: 'Conferme',
      description: 'Il minuto per annullare una risposta data dalla notifica',
      importance: I.LOW,
      lockscreenVisibility: V.PRIVATE,
    }),
  ]);
}
