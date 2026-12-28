/** I tipi del contratto tra server e app: docs/api.md. */

export type Ref = { id: string; name: string };

export type Me = {
  id: string;
  name: string;
  bio: string;
  timezone: string;
  reminders: boolean;
  reminder_hour: number;
  /** Se ha messo da parte un link per rientrare senza l'aiuto di nessuno. */
  has_permanent_link: boolean;
  /** Dalla prima in cui è entrata. */
  organizations: Organization[];
};

export type Organization = { id: string; name: string; is_owner: boolean };

export type Person = {
  id: string;
  name: string;
  bio: string;
  is_me: boolean;
  blocked: boolean;
  /** Gli id delle aziende in comune con chi guarda. */
  organizations: string[];
};

export type ReportCategory = 'offensive' | 'harassment' | 'spam' | 'other';
export type Report = { person: string; decision: string | null; category: ReportCategory; note: string };

/** Un programma, come Claude, che può mandare richieste a nome di questa persona. */
export type Connection = { id: string; name: string; connected_at: string };

export type Action =
  | 'answer'
  | 'reply'
  | 'pass'
  | 'withdraw'
  | 'edit'
  | 'undo_answer'
  | 'undo_pass'
  | 'undo_withdrawal';

export type Option = { label: string; detail: string; recommended: boolean };

/** Il testo di una richiesta, come lo cambia chi l'ha mandata. `options` solo se si sceglie tra più opzioni. */
export type Question = { question: string; context: string; options?: Pick<Option, 'label' | 'detail'>[] };

export type Outcome = {
  /** replied: ha risposto con un testo, che sta in reason, senza scegliere. */
  type: 'answered' | 'replied' | 'withdrawn';
  /** Indice in options, null se non c'è una scelta. */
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
  organization: Ref;
  requester: Ref;
  assignee: Ref;
  path: { from: Ref; to: Ref; at: string }[];
  state: 'waiting' | 'closing' | 'answered' | 'replied' | 'withdrawn';
  outcome: Outcome | null;
  /** Cosa può fare adesso chi guarda. Le regole le decide il server. */
  can: Action[];
  undo: Undo | null;
  /** Se la domanda è stata modificata dopo l'invio. `reply` è la risposta scritta che ha ricevuto prima. */
  edited: { at: string; first_id: string; reply?: { by: Ref; text: string } | null } | null;
  created_at: string;
  updated_at: string;
};

export const YES = 0;
export const NO = 1;
