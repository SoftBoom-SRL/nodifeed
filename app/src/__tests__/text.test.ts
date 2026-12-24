import { parseLink, parseServer } from '@/domain/server';
import type { Decision } from '@/domain/types';
import { clock, dayLabel, fromLine, initials, pathLine } from '@/ui/strings';

const [m, f, s] = ['Matteo', 'Fausto', 'Sara'].map((name) => ({ id: name[0], name }));
const d = (path: [typeof m, typeof m][], assignee = f) =>
  ({ requester: m, assignee, path: path.map(([from, to]) => ({ from, to, at: '' })) }) as unknown as Decision;

test('chi porta la richiesta', () => {
  expect(fromLine(d([]), 'F')).toBe('Matteo ti chiede di decidere');
  expect(fromLine(d([[s, f]]), 'F')).toBe('Sara ti passa una richiesta di Matteo');
  expect(fromLine(d([[f, m]], m), 'M')).toBe('Fausto ti ripassa una tua richiesta');
});

test('percorso', () => {
  expect(pathLine(d([]), 'M')).toBe('');
  expect(pathLine(d([[f, s]], s), 'M')).toBe('Tu → Fausto → Sara');
});

test('orologio, giorni e iniziali', () => {
  expect([clock(60_000), clock(8_200), clock(-5)]).toEqual(['1:00', '0:09', '0:00']);
  const now = new Date(2026, 11, 24, 0, 30).getTime();
  const at = (...a: [number, number, number, number]) => dayLabel(new Date(...a).toISOString(), now);
  expect([at(2026, 11, 24, 0), at(2026, 11, 23, 23), at(2026, 11, 21, 9), at(2025, 0, 3, 9)]).toEqual([
    'Oggi', 'Ieri', 'Lunedì', '3 gen 2025',
  ]);
  expect([initials('Fausto'), initials('Anna De Luca')]).toEqual(['FA', 'AL']);
});

test('indirizzo del server: in chiaro solo sulla rete locale', () => {
  expect(parseServer(' DList.azienda.it/ ')).toBe('https://dlist.azienda.it');
  expect(parseServer('http://dlist.azienda.it')).toBe('https://dlist.azienda.it');
  expect(parseServer('localhost:3000')).toBe('http://localhost:3000');
  expect(parseServer('http://10.evil.com')).toBe('https://10.evil.com');
  expect(parseServer('ciao')).toBeNull();
});

test('link di invito e di rientro', () => {
  expect(parseLink('https://dlist.azienda.it/i/ab_C-1')).toEqual({ kind: 'invite', token: 'ab_C-1', server: 'https://dlist.azienda.it' });
  expect(parseLink(' https://dlist.azienda.it/a/xy ')).toEqual({ kind: 'access', token: 'xy', server: 'https://dlist.azienda.it' });
  expect(parseLink('dlist://invite/abc')).toEqual({ kind: 'invite', token: 'abc', server: undefined });
  expect(parseLink('dlist://access/abc?server=https%3A%2F%2Fx.it')).toEqual({ kind: 'access', token: 'abc', server: 'https://x.it' });
  expect(parseLink('https://example.com')).toBeNull();
});
