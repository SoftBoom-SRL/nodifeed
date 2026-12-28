import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { DetailSheet } from '@/components/detail';
import { ChooseSheet } from '@/components/sheets';
import type { Decision } from '@/domain/types';
import { store, type Item } from '@/state/store';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
const mockEdit = jest.fn();
jest.mock('@/api', () => ({ ...jest.requireActual('@/api/types'), apiFor: jest.fn() }));

const at = '2026-12-24T10:00:00.000Z';
const andrea = { id: 'a', name: 'Andrea' };
const sent: Item = {
  id: 'x', question: 'Quale modello usiamo?', context: 'Per il supporto.', kind: 'choice', source: 'Claude',
  organization: { id: 'o', name: 'Prova' }, requester: { id: 'm', name: 'Matteo' }, assignee: andrea, path: [],
  options: [{ label: 'Claude', detail: 'Lo usiamo già', recommended: true }, { label: 'GPT', detail: '', recommended: false }],
  state: 'waiting', outcome: null, can: ['answer', 'withdraw', 'edit'], undo: null, edited: null,
  created_at: at, updated_at: at, undoAt: 0,
};

beforeEach(() => {
  mockEdit.mockReset();
  jest.spyOn(store, 'act').mockImplementation(async (change) => {
    await change({ edit: mockEdit } as never);
    return true;
  });
});
afterEach(() => store.say(null));

test('una decisione mandata mostra contesto, opzioni e cosa si può fare', async () => {
  await render(<DetailSheet d={sent} me="m" onClose={() => {}} />);
  for (const text of ['Quale modello usiamo?', 'Per il supporto.', 'Claude', 'GPT', 'In attesa di Andrea', 'Modifica la domanda', 'Decido io', 'Ritira']) {
    expect(screen.getByText(text)).toBeTruthy();
  }
});

test('“Decido io” mostra anche il dettaglio delle opzioni', async () => {
  await render(<DetailSheet d={sent} me="m" onClose={() => {}} />);
  await fireEvent.press(screen.getByText('Decido io'));
  expect(screen.getByText('Conferma')).toBeTruthy();
  expect(screen.getByText('Lo usiamo già')).toBeTruthy();
});

test('una decisione chiusa si può solo leggere', async () => {
  const closed: Decision = { ...sent, state: 'answered', can: [], outcome: { type: 'answered', option: 1, by: andrea, reason: 'Costa meno', at } };
  await render(<DetailSheet d={{ ...closed, undoAt: 0 }} me="m" onClose={() => {}} />);
  expect(screen.getByText('Andrea ha scelto: GPT')).toBeTruthy();
  expect(screen.getByLabelText('GPT. Scelta')).toBeTruthy();
  for (const text of ['Modifica la domanda', 'Decido io', 'Ritira']) expect(screen.queryByText(text)).toBeNull();
});

test('la modifica manda il testo nuovo e tutte le opzioni', async () => {
  const onClose = jest.fn();
  await render(<DetailSheet d={sent} me="m" onClose={onClose} />);
  await fireEvent.press(screen.getByText('Modifica la domanda'));
  await fireEvent.changeText(screen.getByLabelText('Domanda'), 'Quale modello usiamo nel 2027? ');
  await fireEvent.press(screen.getByText('Aggiungi un’opzione'));
  // Un'opzione vuota non parte
  await fireEvent.press(screen.getByText('Salva e avvisa'));
  expect(mockEdit).not.toHaveBeenCalled();
  await fireEvent.changeText(screen.getAllByLabelText('Testo')[2], 'Gemini');
  await fireEvent.press(screen.getByText('Salva e avvisa'));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(mockEdit).toHaveBeenCalledWith('x', {
    question: 'Quale modello usiamo nel 2027?',
    context: 'Per il supporto.',
    options: [{ label: 'Claude', detail: 'Lo usiamo già' }, { label: 'GPT', detail: '' }, { label: 'Gemini', detail: '' }],
  });
});

test('se intanto l’altro risponde, si torna a leggere', async () => {
  const view = await render(<DetailSheet d={sent} me="m" onClose={() => {}} />);
  await fireEvent.press(screen.getByText('Modifica la domanda'));
  await view.rerender(<DetailSheet d={{ ...sent, state: 'closing', can: [] }} me="m" onClose={() => {}} />);
  expect(screen.queryByText('Salva e avvisa')).toBeNull();
  expect(screen.getByText('La risposta sta arrivando')).toBeTruthy();
});

test('una risposta scritta si legge e la domanda si può chiarire', async () => {
  const replied: Item = { ...sent, state: 'replied', can: ['edit'], outcome: { type: 'replied', option: null, by: andrea, reason: 'Per quanti utenti?', at } };
  await render(<DetailSheet d={replied} me="m" onClose={() => {}} />);
  expect(screen.getByText('Andrea ha risposto a parole')).toBeTruthy();
  expect(screen.getByText('“Per quanti utenti?”')).toBeTruthy();
  for (const text of ['Decido io', 'Ritira']) expect(screen.queryByText(text)).toBeNull();
  await fireEvent.press(screen.getByText('Modifica la domanda'));
  expect(screen.getByText('Andrea ha risposto: “Per quanti utenti?”')).toBeTruthy();
});

test('si risponde a parole, con o senza una scelta', async () => {
  const answer = jest.fn();
  const reply = jest.fn();
  jest.spyOn(store, 'act').mockImplementation(async (change) => {
    await change({ answer, reply } as never);
    return true;
  });
  const mine: Item = { ...sent, can: ['answer', 'reply', 'pass'] };
  await render(<ChooseSheet d={mine} words onClose={() => {}} />);
  await fireEvent.press(screen.getByText('Invia'));
  await fireEvent.changeText(screen.getByLabelText('La tua risposta'), ' Per quanti utenti? ');
  await fireEvent.press(screen.getByText('Invia'));
  expect(reply.mock.calls).toEqual([['x', 'Per quanti utenti?']]);
  await fireEvent.press(screen.getByText('GPT'));
  await fireEvent.press(screen.getByText('Invia'));
  expect(answer.mock.calls).toEqual([['x', 1, 'Per quanti utenti?']]);
  // Un secondo tocco toglie la scelta
  await fireEvent.press(screen.getByText('GPT'));
  await fireEvent.press(screen.getByText('Invia'));
  expect(reply).toHaveBeenCalledTimes(2);
});

test('chi decide al posto dell’altro deve scegliere', async () => {
  await render(<ChooseSheet d={sent} onClose={() => {}} />);
  await fireEvent.changeText(screen.getByLabelText('Perché, se vuoi spiegarlo'), 'Solo testo');
  expect(screen.getByRole('button', { name: 'Conferma' })).toBeDisabled();
});
