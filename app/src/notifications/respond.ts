import * as Notifications from 'expo-notifications';

import { APP_NAME } from '@/domain/brand';
import { NO, YES } from '@/domain/types';
import { store } from '@/state/store';

import { enqueue, flush, type Sent } from './outbox';
import { Action } from './setup';

type Data = { type?: string; decision_id?: string };

/** Android può consegnare lo stesso tocco due volte: all'app aperta e all'attività in background. */
const seen = new Set<string>();

export async function handleResponse(r: Notifications.NotificationResponse): Promise<void> {
  const { identifier, content } = r.notification.request;
  const key = `${identifier} ${r.actionIdentifier}`;
  if (seen.has(key)) return;
  seen.add(key);

  const { type, decision_id: id } = (content.data ?? {}) as Data;
  const action = r.actionIdentifier;

  if (id && (action === Action.yes || action === Action.no)) {
    const saved = await enqueue({ type: 'answer', decisionId: id, option: action === Action.yes ? YES : NO });
    await Notifications.dismissNotificationAsync(identifier).catch(() => {});
    if (saved) await deliver();
    return;
  }
  if (id && action === Action.undo) {
    const saved = await enqueue({ type: 'undo_answer', decisionId: id });
    await Notifications.dismissNotificationAsync(identifier).catch(() => {});
    if (saved) await deliver();
    return;
  }
  // Un tocco sulla notifica, o Passa: si apre l'app
  await Notifications.dismissNotificationAsync(identifier).catch(() => {});
  const toHistory = type === 'answered' || type === 'withdrawn' || type === 'confirm';
  await store.open(id, { tab: toHistory ? 'history' : 'todo', pass: action === Action.pass });
}

/** Manda le risposte in attesa e dice com'è andata, sempre con una notifica silenziosa. */
export async function deliver(): Promise<void> {
  const sent = await flush();
  if (!sent.length) return;
  await Promise.all(sent.map(confirm));
  await store.refresh();
}

async function confirm({ pending, decision, error }: Sent) {
  const identifier = `confirm-${pending.decisionId}`;
  const data = { type: 'confirm', decision_id: pending.decisionId };
  const show = (content: Notifications.NotificationContentInput) =>
    Notifications.scheduleNotificationAsync({
      // Con lo stesso identificativo la notifica nuova prende il posto della precedente
      identifier,
      content: { ...content, interruptionLevel: 'passive' },
      trigger: { channelId: 'confirmations' },
    }).catch(() => {});

  if (error) {
    const offline = error.code === 'offline';
    await show({
      title: offline ? 'Risposta non ancora inviata' : 'Risposta non inviata',
      body: offline ? `Manca la connessione. Apri ${APP_NAME} per riprovare.` : error.message,
      data,
    });
  } else if (pending.type === 'undo_answer') {
    await show({
      title: 'Risposta annullata',
      body: decision?.question,
      data: { ...data, type: 'request' },
    });
  } else if (decision?.undo) {
    await show({
      title: `Hai scelto: ${decision.options[pending.option].label}`,
      body: `${decision.question}\nHai un minuto per annullare.`,
      data,
      categoryIdentifier: 'undo',
    });
  }
}
