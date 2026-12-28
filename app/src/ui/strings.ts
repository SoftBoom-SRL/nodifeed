import type { Decision, Ref } from '@/domain/types';

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  const two = parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : name.trim().slice(0, 2);
  return two.toUpperCase();
}

/** Chi porta la richiesta: chi l'ha chiesta, o l'ultimo che l'ha passata. */
export function sender(d: Decision): Ref {
  return d.path.at(-1)?.from ?? d.requester;
}

/** "Matteo ti chiede di decidere", oppure chi l'ha passata e di chi era. */
export function fromLine(d: Decision, me: string): string {
  const last = d.path.at(-1);
  if (!last) return `${d.requester.name} ti chiede di decidere`;
  if (last.from.id === d.requester.id) return `${last.from.name} ti passa una richiesta`;
  if (d.requester.id === me) return `${last.from.name} ti ripassa una tua richiesta`;
  return `${last.from.name} ti passa una richiesta di ${d.requester.name}`;
}

export function statusLine(d: Decision, me: string): string {
  const o = d.outcome;
  if (!o) {
    return d.state === 'closing' ? 'La risposta sta arrivando' : `In attesa di ${d.assignee.name}`;
  }
  const mine = o.by.id === me;
  if (o.type === 'withdrawn') {
    return mine ? 'Hai ritirato la richiesta' : `${o.by.name} ha ritirato la richiesta`;
  }
  if (o.type === 'replied') return mine ? 'Hai risposto a parole' : `${o.by.name} ha risposto a parole`;
  return `${mine ? 'Hai scelto' : `${o.by.name} ha scelto`}: ${d.options[o.option!]?.label ?? ''}`;
}

/** "Avevi risposto: “…”", sopra una domanda modificata dopo una risposta scritta. */
export function replyLine(d: Decision, me: string): string {
  const r = d.edited?.reply;
  return r ? `${r.by.id === me ? 'Avevi' : `${r.by.name} aveva`} risposto: “${r.text}”` : '';
}

/** "Tu → Fausto → Sara". Vuoto se la richiesta non è mai stata passata. */
export function pathLine(d: Decision, me: string): string {
  if (!d.path.length) return '';
  return [d.requester, ...d.path.map((p) => p.from), d.assignee]
    .filter((r, i, all) => r.id !== all[i - 1]?.id)
    .map((r) => (r.id === me ? 'Tu' : r.name))
    .join(' → ');
}

/** "Mandata a Fausto con Claude · Ieri alle 15:04" */
export function sentLine(d: Decision, me: string, now: number): string {
  const first = d.path[0]?.from ?? d.assignee;
  const who = d.requester.id === me ? `Mandata a ${first.id === me ? 'te' : first.name}` : `Chiesta da ${d.requester.name}`;
  return `${who} con ${d.source} · ${dayTime(d.created_at, now)}`;
}

/** Cosa si può ancora annullare, detto in poche parole. */
export function undoLine(d: Decision): string {
  if (d.undo?.what === 'pass') return `Passata a ${d.assignee.name}`;
  if (d.undo?.what === 'withdrawal') return 'Ritirata';
  if (d.outcome?.type === 'replied') return 'Risposta scritta';
  return d.options[d.outcome?.option ?? -1]?.label ?? '';
}

export function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const DAYS = ['Domenica', 'Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato'];
const MONTHS = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];

export function dayLabel(iso: string, now: number): string {
  const d = new Date(iso);
  const today = new Date(now);
  const start = (x: Date) => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate());
  const days = Math.round((start(today) - start(d)) / 86_400_000);
  if (days <= 0) return 'Oggi';
  if (days === 1) return 'Ieri';
  if (days < 7) return DAYS[d.getDay()];
  const year = d.getFullYear() === today.getFullYear() ? '' : ` ${d.getFullYear()}`;
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${year}`;
}

/** "Ieri alle 15:04" */
export function dayTime(iso: string, now: number): string {
  const d = new Date(iso);
  return `${dayLabel(iso, now)} alle ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
}
