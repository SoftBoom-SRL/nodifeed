/** Migrazioni in ordine. Una volta pubblicate non si modificano: se ne aggiunge un'altra in fondo. */
export const MIGRATIONS: string[] = [
  /* sql */ `
create table users (
  id uuid primary key default gen_random_uuid(),
  email text unique,
  name text,
  bio text not null default '',
  timezone text not null default 'Europe/Rome',
  reminders boolean not null default true,
  reminder_hour int not null default 10 check (reminder_hour between 9 and 17),
  last_reminder_on date,
  org_id uuid,
  joined_at timestamptz,
  created_at timestamptz not null,
  deleted_at timestamptz
);
create table organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_id uuid not null references users,
  created_at timestamptz not null
);
alter table users add foreign key (org_id) references organizations on delete set null;
create index on users (org_id);

create table login_codes (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  code_hash text not null,
  attempts int not null default 0,
  created_at timestamptz not null,
  expires_at timestamptz not null
);
create index on login_codes (email, created_at);

create table sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users on delete cascade,
  token_hash text not null unique,
  created_at timestamptz not null,
  expires_at timestamptz not null
);
create index on sessions (user_id);

create table devices (
  session_id uuid primary key references sessions on delete cascade,
  token text not null unique,
  platform text not null check (platform in ('ios', 'android'))
);

create table invites (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations on delete cascade,
  created_by uuid not null references users,
  token_hash text not null unique,
  created_at timestamptz not null,
  expires_at timestamptz not null
);

create table decisions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations on delete cascade,
  requester_id uuid not null references users,
  assignee_id uuid not null references users,
  assigned_at timestamptz not null,
  source text not null,
  question text not null,
  context text not null,
  kind text not null check (kind in ('yes_no', 'choice')),
  options jsonb not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  outcome_type text check (outcome_type in ('answered', 'withdrawn')),
  outcome_option int,
  outcome_by uuid references users,
  outcome_reason text not null default '',
  outcome_at timestamptz,
  final_at timestamptz,
  inbox_read_at timestamptz,
  check ((outcome_type is null) = (outcome_by is null)
     and (outcome_type is null) = (outcome_at is null)
     and (outcome_type is null) = (final_at is null)
     and (outcome_type is not distinct from 'answered') = (outcome_option is not null))
);
create index on decisions (assignee_id) where outcome_type is null;
create index on decisions (requester_id, updated_at);
create index on decisions (org_id, updated_at);

create table passes (
  id bigint generated always as identity primary key,
  decision_id uuid not null references decisions on delete cascade,
  from_id uuid not null references users,
  to_id uuid not null references users,
  at timestamptz not null,
  undo_until timestamptz not null,
  undone_at timestamptz
);
create index on passes (decision_id);

-- Tutto quello che succede a una decisione, anche ciò che viene annullato.
-- Serve in futuro al decision routing: nessuna API lo espone.
create table events (
  id bigint generated always as identity primary key,
  decision_id uuid not null references decisions on delete cascade,
  actor_id uuid not null references users,
  type text not null,
  data jsonb not null default '{}',
  at timestamptz not null
);
create index on events (decision_id);

-- Notifiche da mandare. Il testo si compone all'invio, dallo stato di quel momento.
create table notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references users on delete cascade,
  type text not null,
  decision_id uuid references decisions on delete cascade,
  send_after timestamptz not null,
  attempts int not null default 0,
  done_at timestamptz
);
create index on notifications (send_after) where done_at is null;
create index on notifications (decision_id) where done_at is null;

create table push_tickets (
  id text primary key,
  token text not null,
  created_at timestamptz not null
);

create table oauth_clients (
  id text primary key,
  name text not null,
  redirect_uris jsonb not null,
  created_at timestamptz not null,
  used_at timestamptz
);
create table oauth_requests (
  id text primary key,
  client_id text not null references oauth_clients on delete cascade,
  redirect_uri text not null,
  state text,
  challenge text not null,
  expires_at timestamptz not null
);
create table oauth_codes (
  hash text primary key,
  client_id text not null references oauth_clients on delete cascade,
  user_id uuid not null references users on delete cascade,
  redirect_uri text not null,
  challenge text not null,
  family uuid not null,
  expires_at timestamptz not null,
  used_at timestamptz
);
create table oauth_tokens (
  hash text primary key,
  kind text not null check (kind in ('access', 'refresh')),
  family uuid not null,
  client_id text not null references oauth_clients on delete cascade,
  user_id uuid not null references users on delete cascade,
  expires_at timestamptz not null,
  used_at timestamptz
);
create index on oauth_tokens (family);
create index on oauth_tokens (user_id);
`,
  // Si entra con i link, senza email
  /* sql */ `
drop table login_codes;
alter table users drop column email;
alter table users add column signup_hash text unique;

create table access_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users on delete cascade,
  created_by uuid not null references users on delete cascade,
  kind text not null check (kind in ('self', 'owner', 'permanent')),
  token_hash text not null unique,
  expires_at timestamptz,
  unique (user_id, kind)
);
create table connect_codes (
  user_id uuid primary key references users on delete cascade,
  code_hash text not null unique,
  expires_at timestamptz not null
);

delete from oauth_tokens;
alter table oauth_tokens add column connected_at timestamptz not null;
`,
  // Segnala e blocca, e l'azienda di prova per chi controlla l'app negli store
  /* sql */ `
create table blocks (
  user_id uuid not null references users on delete cascade,
  blocked_id uuid not null references users on delete cascade,
  created_at timestamptz not null,
  primary key (user_id, blocked_id)
);
-- Il contenuto segnalato si copia: deve restare leggibile anche se l'organizzazione viene eliminata.
create table reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references users,
  person_id uuid not null references users,
  decision_id uuid,
  category text not null check (category in ('offensive', 'harassment', 'spam', 'other')),
  note text not null,
  content jsonb not null,
  created_at timestamptz not null,
  handled_at timestamptz
);
create index on reports (created_at);
alter table organizations add column demo boolean not null default false;
`,
  // Una persona può stare in più organizzazioni
  /* sql */ `
create table memberships (
  user_id uuid not null references users on delete cascade,
  org_id uuid not null references organizations on delete cascade,
  joined_at timestamptz not null,
  primary key (user_id, org_id)
);
create index on memberships (org_id);
insert into memberships (user_id, org_id, joined_at)
  select id, org_id, coalesce(joined_at, created_at) from users where org_id is not null;
-- users.org_id e users.joined_at non si usano più. Restano perché, mentre il server si aggiorna,
-- la versione precedente è ancora accesa e li legge.

-- Vero se un altro ha creato il link con cui la persona è rientrata l'ultima volta
alter table users add column let_in boolean not null default false;
`,
  // Chi ha chiesto può modificare la domanda finché nessuno ha risposto. La versione nuova è un'altra riga con un
  // altro id: una risposta data alla versione vecchia non può finire sulla nuova.
  /* sql */ `
alter table decisions
  add column edited_at timestamptz,
  add column first_id uuid references decisions on delete cascade,
  add column replaced_by uuid references decisions on delete cascade;
create index on decisions (replaced_by) where replaced_by is not null;
create index on decisions (first_id) where first_id is not null;
`,
  // Chi deve decidere può rispondere con un testo, senza scegliere
  /* sql */ `
alter table decisions
  drop constraint decisions_outcome_type_check,
  add constraint decisions_outcome_type_check check (outcome_type in ('answered', 'replied', 'withdrawn'));
`,
]
