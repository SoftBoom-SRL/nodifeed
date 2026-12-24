# API di Nodifeed (D-List), versione 1

Contratto tra il server e l'app mobile. L'MCP usa le stesse regole ma ha i suoi strumenti, descritti in fondo.

## Convenzioni

- Base: `https://<server>/v1`. JSON in entrata e in uscita, UTF-8.
- Autenticazione: `Authorization: Bearer <token>`, tranne dove è scritto "pubblico".
- Date: ISO 8601 in UTC, per esempio `2026-12-24T12:30:00.000Z`. Gli id sono UUID.
- Una risposta senza contenuto è `204`.
- Gli errori hanno sempre questa forma, con un messaggio in italiano da mostrare così com'è:

```json
{ "error": { "code": "closed", "message": "Il minuto è passato: la decisione è chiusa." } }
```

| HTTP | `code` | Quando |
| --- | --- | --- |
| 400 | `invalid` | Dati mancanti o non validi |
| 400 | `wrong_code` | Codice email sbagliato, scaduto o già usato |
| 401 | `unauthorized` | Token mancante, scaduto o revocato: tornare all'ingresso |
| 403 | `not_allowed` | Chi chiama vede la decisione ma non può fare questa azione |
| 403 | `no_organization` | Serve prima entrare in un'organizzazione |
| 404 | `not_found` | Non esiste, oppure chi chiama non è coinvolto |
| 409 | `closed` | Il minuto è passato, oppure la decisione è già stata chiusa |
| 409 | `already_in_organization` | Bisogna prima uscire dall'organizzazione attuale |
| 410 | `invite_expired` | Invito scaduto o revocato |
| 429 | `too_many_requests` | Troppi tentativi; c'è anche l'header `Retry-After` in secondi |

## Ingresso

Si entra con l'email e un codice di 6 cifre. Non ci sono password. Lo stesso indirizzo serve per collegare Claude e ChatGPT.

### `POST /auth/code` (pubblico)

`{ "email": "fausto@example.com" }` → `200 { "login_id": "…", "expires_in": 600 }`

Risponde allo stesso modo anche se l'email è nuova.

### `POST /auth/verify` (pubblico)

`{ "login_id": "…", "code": "123456" }` → `200 { "token": "…", "me": Me }`

Se l'email è nuova crea la persona, con `name` a `null`. Dopo 5 tentativi sbagliati serve un codice nuovo.

### `POST /auth/logout`

→ `204`. Revoca il token e smette di mandare notifiche a questo telefono.

## Io

```ts
type Me = {
  id: string
  email: string
  name: string | null          // null: chiedere il nome prima di tutto il resto
  bio: string                  // scheda personale, "" se vuota
  timezone: string             // IANA, "Europe/Rome" all'inizio
  reminders: boolean           // promemoria giornaliero, true all'inizio
  reminder_hour: number        // ora locale, da 9 a 17; 10 all'inizio
  organization: null | { id: string; name: string; is_owner: boolean }
}
```

- `GET /me` → `Me`
- `PATCH /me` → `Me`. Si mandano solo i campi da cambiare: `name` (1-60), `bio` (0-1000), `timezone`, `reminders`, `reminder_hour`.
- `DELETE /me` → `204`. Elimina l'account, richiesto da App Store e Google Play. Il nome sparisce anche dallo storico degli altri. Le richieste in sospeso si comportano come in "Uscire dall'organizzazione".

## Organizzazione e inviti

Ogni persona sta in una sola organizzazione. Serve `name` prima di crearla o entrarci.

- `POST /organization` `{ "name": "Softboom" }` → `201 Me`
- `GET /people` → `{ "people": Person[] }`, in ordine alfabetico, compreso chi chiama
- `DELETE /people/{id}` → `204`. Solo chi ha creato l'organizzazione può togliere una persona.
- `DELETE /organization/membership` → `204`. Uscire dall'organizzazione. Le richieste mandate da chi esce vengono ritirate; quelle che aspettavano lui tornano a chi le ha mandate. Se esce chi l'ha creata, passa alla persona presente da più tempo.
- `POST /invites` → `201 { "id": "…", "url": "https://<server>/i/<token>", "expires_at": "…" }`. Può farlo chiunque. Il link vale 7 giorni e per più persone.
- `DELETE /invites/{id}` → `204`. Revoca il link.
- `GET /invites/{token}` (pubblico) → `{ "organization": "Softboom", "invited_by": "Matteo" }`
- `POST /invites/{token}/accept` → `200 Me`

La pagina `https://<server>/i/<token>` apre l'app con `dlist://invite/<token>?server=<indirizzo del server, codificato>`. `server` serve a chi installa un server proprio.

```ts
type Person = { id: string; name: string; bio: string; email: string; is_me: boolean }
```

## Decisioni

```ts
type Ref = { id: string; name: string }   // "Utente eliminato" se l'account non c'è più

type Decision = {
  id: string
  question: string                        // fino a 200 caratteri
  context: string                         // fino a 1000, "" se vuoto; i link nel testo si possono toccare
  kind: 'yes_no' | 'choice'               // yes_no: sempre 0 = "Sì", 1 = "No"
  options: { label: string; detail: string; recommended: boolean }[]   // da 2 a 6
  source: string                          // "Claude", "ChatGPT" o il nome del programma
  requester: Ref                          // chi ha chiesto
  assignee: Ref                           // chi deve decidere adesso
  path: { from: Ref; to: Ref; at: string }[]   // passaggi, dal più vecchio
  state: 'waiting' | 'closing' | 'answered' | 'withdrawn'
  outcome: null | {
    type: 'answered' | 'withdrawn'
    option: number | null                 // indice in options, null se ritirata
    by: Ref                               // se by.id === requester.id: "Matteo ha scelto … perché …"
    reason: string                        // "" se non scritto
    at: string
  }
  can: Action[]                           // cosa può fare adesso chi chiama
  undo: null | {                          // presente solo se chi chiama può ancora annullare
    what: 'answer' | 'pass' | 'withdrawal'
    until: string                         // ora esatta in cui scade il minuto, decisa dal server
    remaining_ms: number                  // usare questo per il conto alla rovescia: l'orologio del telefono può essere sbagliato
  }
  created_at: string
  updated_at: string
}

type Action = 'answer' | 'pass' | 'withdraw' | 'undo_answer' | 'undo_pass' | 'undo_withdrawal'
```

Stati:

- `waiting`: aspetta `assignee`.
- `closing`: qualcuno ha risposto o ritirato e il suo minuto non è finito. Chi l'ha fatto vede `outcome` e `undo`. Tutti gli altri coinvolti vedono `outcome: null`.
- `answered`, `withdrawn`: chiusa per sempre, `outcome` visibile a chi è coinvolto.

Il minuto parte dalla prima risposta. Modificarla non lo fa ripartire; annullarla sì, perché la risposta dopo è nuova.

### Leggere

- `GET /decisions/todo` → `{ "decisions": Decision[] }`. Quelle che aspettano chi chiama, dalla più vecchia. La prima è quella da mostrare.
- `GET /decisions/history?cursor=…&limit=30` → `{ "decisions": Decision[], "next_cursor": string | null }`. Tutte le altre in cui è coinvolto, dalla più recente: decise, ritirate, mandate e passate, comprese quelle ancora in attesa di altri. `limit` va da 1 a 100.
- `GET /decisions/{id}` → `Decision`

Una decisione la vedono solo chi l'ha chiesta, chi l'ha passata e chi la riceve. Se un passaggio viene annullato, chi l'aveva ricevuta non la vede più (`404`).

### Agire

Ogni chiamata restituisce la `Decision` aggiornata.

| Chiamata | Corpo | Chi |
| --- | --- | --- |
| `PUT /decisions/{id}/answer` | `{ "option": 0, "reason": "…" }` | Chi deve decidere, oppure chi ha chiesto ("decido io") |
| `DELETE /decisions/{id}/answer` | | Chi ha risposto, entro il minuto |
| `POST /decisions/{id}/pass` | `{ "to": "<id persona>" }` | Chi deve decidere |
| `DELETE /decisions/{id}/pass` | | Chi ha passato, entro il minuto e se il nuovo destinatario non ha ancora agito |
| `PUT /decisions/{id}/withdrawal` | `{ "reason": "…" }` | Chi ha chiesto |
| `DELETE /decisions/{id}/withdrawal` | | Chi ha ritirato, entro il minuto |

- `reason` è facoltativo, fino a 200 caratteri.
- `PUT …/answer` serve sia per rispondere sia per modificare entro il minuto. Ripetere la stessa chiamata non crea doppioni e non manda altre notifiche: si può riprovare senza rischi, anche dalla notifica e anche a minuto scaduto se la risposta è identica. Se è diversa e il minuto è passato, risponde `409 closed`.
- Anche ripetere lo stesso passaggio o lo stesso ritiro è sicuro.

L'app non può creare richieste: partono solo dall'MCP.

## Notifiche

- `PUT /devices` `{ "token": "ExponentPushToken[…]", "platform": "ios" | "android" }` → `204`. Da chiamare a ogni avvio: il token si lega alla sessione corrente.
- `DELETE /devices` → `204`. Toglie il token della sessione corrente.

Le manda il servizio push di Expo. Ogni notifica ha in `data`: `{ "type": Tipo, "decision_id": "…" }`; nel promemoria `decision_id` manca.

| `type` | A chi | Quando | Titolo | Testo |
| --- | --- | --- | --- | --- |
| `request` | chi deve decidere | subito | Matteo ti chiede di decidere | la domanda |
| `passed` | nuovo destinatario | subito | Fausto ti passa una richiesta di Matteo | la domanda |
| `returned` | chi ha chiesto | subito, se il destinatario lascia l'organizzazione | La richiesta è tornata a te | la domanda |
| `answered` | chi ha chiesto | a minuto finito | Fausto ha scelto: Sì | la domanda, poi il motivo |
| `answered` | chi doveva decidere, se decide chi ha chiesto | a minuto finito | Matteo ha scelto: Claude | la domanda, poi il motivo |
| `withdrawn` | chi doveva decidere | a minuto finito | Matteo ha ritirato la richiesta | la domanda, poi il motivo |
| `reminder` | chi ha richieste in sospeso | una volta al giorno, dal lunedì al venerdì, all'ora scelta | Nodifeed | Ci sono ancora 5 scelte che aspettano te |

- `categoryId`: `yes_no` o `choice` per `request`, `passed` e `returned`. Manca nelle altre. L'app registra la categoria `yes_no` con i pulsanti No, Passa, Sì.
- Chi gestisce il server può nascondere il contenuto con `PUSH_SHOW_CONTENT=no`. Allora domanda, scelta e motivo non compaiono, e `categoryId` manca sempre: per rispondere bisogna aprire l'app.
- `channelId` (Android): `decisions`, oppure `reminders` per il promemoria. L'app crea i due canali.
- `badge` (iOS): quante decisioni aspettano la persona.
- Una notifica può arrivare tardi. Prima di agire vale sempre lo stato del server.

## Strumenti dell'MCP

Indirizzo `https://<server>/mcp`, accesso OAuth con la stessa email dell'app.

| Strumento | Cosa fa |
| --- | --- |
| `list_people` | Persone dell'organizzazione con la loro scheda |
| `send_decision` | Manda una richiesta a una persona. Se il nome non c'è o è ambiguo non invia nulla |
| `list_sent_decisions` | Richieste mandate, con stato e percorso |
| `withdraw_decision` | Ritira una richiesta |
| `check_inbox` | Risposte arrivate e non ancora lette |
| `mark_inbox_read` | Segna come lette le risposte già usate |

Nessuno strumento risponde a una decisione: decidono solo le persone, dall'app.
