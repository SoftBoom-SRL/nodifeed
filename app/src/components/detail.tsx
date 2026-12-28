import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { Question } from '@/domain/types';
import { useNow, useOrganizationName, useStore } from '@/state/hooks';
import { store, type Item } from '@/state/store';
import { dayTime, pathLine, replyLine, sentLine, statusLine } from '@/ui/strings';
import { useTheme } from '@/ui/theme';

import { Button, Field, IconButton, LinkedText, Sheet, Spot, T } from './base';
import { Choose, chooseTitle } from './sheets';
import { UndoControls } from './undo';

/** Una decisione dello storico, per intero. Chi l'ha mandata la può anche cambiare finché aspetta risposta. */
export function DetailSheet({ d, me, onClose }: { d: Item; me: string; onClose: () => void }) {
  const [step, setStep] = useState<'read' | 'edit' | 'choose'>('read');
  // Solo gli avvisi nati da qui: quello di prima parlava d'altro
  const [before] = useState(() => store.get().notice);
  const notice = useStore((s) => (s.notice === before ? null : s.notice));
  const now = useNow(d.undoAt);
  // Se intanto l'altro ha risposto, si torna a leggere. Un foglio solo: su iPhone due uno dopo l'altro si bloccano
  const editing = step === 'edit' && d.can.includes('edit');
  const choosing = step === 'choose' && d.can.includes('answer');
  const title = editing ? 'Modifica la domanda' : choosing ? chooseTitle(d) : 'Decisione';

  return (
    <Sheet title={title} onClose={onClose}>
      {notice && <T v="bold" accessibilityLiveRegion="assertive">{notice}</T>}
      {editing ? (
        <EditQuestion d={d} onDone={onClose} />
      ) : choosing ? (
        <>
          <T>{d.question}</T>
          <Choose d={d} onDone={() => setStep('read')} />
        </>
      ) : (
        <Read d={d} me={me} now={now} onEdit={() => setStep('edit')} onChoose={() => setStep('choose')} />
      )}
    </Sheet>
  );
}

function Read({ d, me, now, onEdit, onChoose }: { d: Item; me: string; now: number; onEdit: () => void; onChoose: () => void }) {
  const t = useTheme();
  const organization = useOrganizationName(d);
  const [busy, setBusy] = useState(false);
  const path = pathLine(d, me);
  const o = d.outcome;
  const undoing = !!d.undo && now < d.undoAt;

  const withdraw = async () => {
    setBusy(true);
    await store.act((api) => api.withdraw(d.id));
    setBusy(false);
  };

  return (
    <>
      <T v="heading">{d.question}</T>
      {d.context ? <LinkedText soft>{d.context}</LinkedText> : null}
      <View style={{ gap: 8 }}>
        {d.options.map((x, i) => {
          const chosen = o?.option === i;
          const detail = [x.detail, x.recommended && `Consigliata da ${d.source}`].filter(Boolean).join('. ');
          return (
            <View
              key={i}
              accessible
              accessibilityLabel={[x.label, detail, chosen && 'Scelta'].filter(Boolean).join('. ')}
              style={[s.option, { backgroundColor: chosen ? t.ink : t.fill }]}
            >
              <T v="bold" color={chosen ? t.card : t.ink}>{x.label}</T>
              {detail ? <T v="small" color={chosen ? t.card : t.soft}>{detail}</T> : null}
            </View>
          );
        })}
      </View>
      <View style={s.status}>
        <Spot who={o?.by ?? d.assignee} size={46} />
        <View style={{ flex: 1, gap: 2 }}>
          <T v="bold">{statusLine(d, me)}</T>
          {o?.reason ? <LinkedText v={o.type === 'replied' ? 'body' : 'small'}>{`“${o.reason}”`}</LinkedText> : null}
          {o && <T v="small" soft>{dayTime(o.at, now)}</T>}
          <T v="small" soft>{sentLine(d, me, now)}</T>
          {d.edited && <T v="small" soft>{`Domanda modificata · ${dayTime(d.edited.at, now)}`}</T>}
          {d.edited?.reply && <T v="small" soft>{replyLine(d, me)}</T>}
          {path ? <T v="small" soft accessibilityLabel={`Percorso: ${path.replaceAll('→', 'poi')}`}>{path}</T> : null}
          {organization && <T v="small" soft>{organization}</T>}
        </View>
      </View>
      {undoing ? (
        <UndoControls d={d} color={t.ink} onEdit={onChoose} />
      ) : (
        <>
          {o && d.can.includes('edit') && <T soft>{`Se serve un chiarimento, modifica la domanda: torna a ${d.assignee.name}, che può rispondere di nuovo.`}</T>}
          {d.can.includes('edit') && <Button title="Modifica la domanda" disabled={busy} onPress={onEdit} />}
          {!o && d.can.includes('answer') && <Button title="Decido io" kind="soft" disabled={busy} onPress={onChoose} />}
          {d.can.includes('withdraw') && <Button title="Ritira" kind="danger" busy={busy} onPress={() => void withdraw()} />}
        </>
      )}
    </>
  );
}

const MAX_OPTIONS = 6;

function EditQuestion({ d, onDone }: { d: Item; onDone: () => void }) {
  const t = useTheme();
  const [question, setQuestion] = useState(d.question);
  const [context, setContext] = useState(d.context);
  // La chiave tiene ogni campo al suo posto quando se ne toglie uno in mezzo
  const [options, setOptions] = useState(() => d.options.map(({ label, detail }, key) => ({ key, label, detail })));
  const [busy, setBusy] = useState(false);
  const choice = d.kind === 'choice';

  const next: Question = {
    question: question.trim(),
    context: context.trim(),
    ...(choice && { options: options.map((o) => ({ label: o.label.trim(), detail: o.detail.trim() })) }),
  };
  const labels = next.options?.map((o) => o.label.toLowerCase()) ?? [];
  const twins = labels.some((l, i) => l && labels.indexOf(l) !== i);
  const changed =
    next.question !== d.question ||
    next.context !== d.context ||
    (!!next.options &&
      (next.options.length !== d.options.length ||
        next.options.some((o, i) => o.label !== d.options[i].label || o.detail !== d.options[i].detail)));
  const ready = changed && !!next.question && labels.every(Boolean) && !twins;

  const change = (key: number, patch: { label?: string; detail?: string }) =>
    setOptions((all) => all.map((o) => (o.key === key ? { ...o, ...patch } : o)));

  const save = async () => {
    setBusy(true);
    const ok = await store.act((api) => api.edit(d.id, next), d.id);
    setBusy(false);
    if (!ok) return;
    onDone();
    store.say(`Domanda modificata. ${d.assignee.name} riceve la versione nuova.`);
  };

  return (
    <>
      {d.outcome?.type === 'replied' && <T>{`${d.outcome.by.name} ha risposto: “${d.outcome.reason}”`}</T>}
      <Field label="Domanda" value={question} onChangeText={setQuestion} maxLength={200} multiline />
      <Field label="Cosa serve sapere" value={context} onChangeText={setContext} maxLength={1000} multiline />
      {choice ? (
        <>
          {options.map((o, i) => (
            <View key={o.key} style={[s.edit, { backgroundColor: t.fill }]}>
              <View style={s.editBar}>
                <T v="medium" style={{ flex: 1 }}>{`Opzione ${i + 1}`}</T>
                {options.length > 2 && (
                  <IconButton name="no" label={`Togli l’opzione ${i + 1}`} onPress={() => setOptions((all) => all.filter((x) => x.key !== o.key))} />
                )}
              </View>
              <Field label="Testo" value={o.label} onChangeText={(label) => change(o.key, { label })} maxLength={80} />
              <Field label="Dettaglio, se serve" value={o.detail} onChangeText={(detail) => change(o.key, { detail })} maxLength={120} />
            </View>
          ))}
          {options.length < MAX_OPTIONS && (
            <Button
              title="Aggiungi un’opzione"
              kind="soft"
              onPress={() => setOptions((all) => [...all, { key: Math.max(...all.map((o) => o.key)) + 1, label: '', detail: '' }])}
            />
          )}
          {twins && <T v="bold" color={t.danger}>Due opzioni hanno lo stesso testo.</T>}
        </>
      ) : (
        <T soft>Si sceglie sempre tra Sì e No.</T>
      )}
      <Button title="Salva e avvisa" busy={busy} disabled={!ready} onPress={() => void save()} />
    </>
  );
}

const s = StyleSheet.create({
  option: { borderRadius: 22, paddingHorizontal: 18, paddingVertical: 12, minHeight: 56, justifyContent: 'center' },
  status: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  edit: { borderRadius: 26, padding: 14, gap: 10 },
  editBar: { flexDirection: 'row', alignItems: 'center', minHeight: 48 },
});
