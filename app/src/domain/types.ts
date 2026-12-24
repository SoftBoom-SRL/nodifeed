/** I tipi del contratto tra server e app: docs/api.md. */

export type Ref = { id: string; name: string };

export type Me = {
  id: string;
  email: string;
  name: string | null;
  bio: string;
  timezone: string;
  reminders: boolean;
  reminder_hour: number;
  organization: null | { id: string; name: string; is_owner: boolean };
};

export type Person = { id: string; name: string; bio: string; email: string; is_me: boolean };

export type Action =
  | 'answer'
  | 'pass'
  | 'withdraw'
  | 'undo_answer'
  | 'undo_pass'
  | 'undo_withdrawal';

export type Option = { label: string; detail: string; recommended: boolean };

export type Outcome = {
  type: 'answered' | 'withdrawn';
  /** Indice in options, null se la richiesta è stata ritirata. */
  option: number | null;
  by: Ref;
  reason: string;
  at: string;
};

export type Undo = {
  what: 'answer' | 'pass' | 'withdrawal';
  until: string;
  remaining_ms: number;
};

export type Decision = {
  id: string;
  question: string;
  context: string;
  /** yes_no: sempre 0 = "Sì", 1 = "No". */
  kind: 'yes_no' | 'choice';
  options: Option[];
  source: string;
  requester: Ref;
  assignee: Ref;
  path: { from: Ref; to: Ref; at: string }[];
  state: 'waiting' | 'closing' | 'answered' | 'withdrawn';
  outcome: Outcome | null;
  /** Cosa può fare adesso chi guarda. Le regole le decide il server. */
  can: Action[];
  undo: Undo | null;
  created_at: string;
  updated_at: string;
};

export const YES = 0;
export const NO = 1;
