# API di Nodifeed, versione 1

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
| 400 | `wrong_code` | Link o codice sbagliato, scaduto o già usato |
| 401 | `unauthorized` | Token mancante, scaduto o revocato: tornare all'ingresso |
| 403 | `not_allowed` | Chi chiama vede la decisione ma non può fare questa azione |
| 403 | `no_organization` | Serve prima entrare in un'organizzazione |
| 404 | `not_found` | Non esiste, oppure chi chiama non è coinvolto |
| 409 | `closed` | Il minuto è passato, la decisione è già stata chiusa oppure la domanda è stata modificata: rileggere le decisioni |
| 409 | `already_in_organization` | Chi chiama fa già parte di questa organizzazione |
| 409 | `name_taken` | Nell'organizzazione c'è già una persona con questo nome |
| 410 | `invite_expired` | Invito scaduto o revocato |
| 429 | `too_many_requests` | Troppi tentativi; c'è anche l'header `Retry-After` in secondi |

## Ingresso

Non ci sono email né password. La persona nasce sul telefono, con un link di invito oppure creando un'organizzazione, e il `token` resta nel portachiavi del telefono.

### `POST /auth/signup` (pubblico)

```json
{ "request_id": "<uuid v4>", "name": "Fausto", "invite": "<token dell'invito>" }
{ "request_id": "<uuid v4>", "name": "Matteo", "organization": "Softboom" }
```

→ `201 { "token": "…", "me": Me }`

- `request_id` lo genera l'app e lo conserva finché non riceve risposta. Riprovare con lo stesso valore entro un'ora non crea una seconda persona. È segreto come un token.
- Due persone con lo stesso nome nella stessa organizzazione non sono ammesse: `409 name_taken`. Di solito è qualcuno che ha cambiato telefono.

### Rientrare da un altro telefono

Si rientra sempre allo stesso modo: aprendo un link di rientro, che si usa una volta sola.

| Caso | Chi crea il link | Vale | Gli altri telefoni |
| --- | --- | --- | --- |
| Ho ancora il vecchio telefono | la persona, `POST /me/access-link` `{}` | 10 minuti | restano collegati |
| L'ho perso | chi ha creato l'organizzazione, `POST /people/{id}/access-link` | 24 ore | escono |
| L'ha perso chi ha creato l'organizzazione, o chi sta in più di una | lui stesso, in anticipo: `POST /me/access-link` `{ "permanent": true }` | finché non si usa | escono |

- Il link apre tutto l'account. Per questo chi ha creato un'organizzazione può farlo solo per chi non sta anche in organizzazioni di altri: altrimenti `403 not_allowed`.
- Quando si entra in un'altra organizzazione, i link già creati da altri non valgono più. Se l'ultimo rientro era avvenuto con uno di quelli, si chiudono anche gli altri telefoni e i collegamenti con gli assistenti.
- Le due chiamate rispondono `201 { "url": "https://<server>/a/<token>", "expires_at": "…" | null }`. Un link nuovo annulla il precedente dello stesso tipo.
- `POST /auth/access` (pubblico) `{ "token": "…" }` → `200 { "token": "…", "me": Me }`

La pagina `https://<server>/a/<token>` apre l'app con `dlist://access/<token>?server=<indirizzo del server, codificato>`.

### `POST /auth/logout`

→ `204`. Revoca il token e smette di mandare notifiche a questo telefono. Prima di chiamarla l'app avvisa che per rientrare servirà un link.

## Io

```ts
type Me = {
  id: string
  name: string
  bio: string                  // scheda personale, "" se vuota
  timezone: string             // IANA, "Europe/Rome" all'inizio
  reminders: boolean           // promemoria giornaliero, true all'inizio
  reminder_hour: number        // ora locale, da 9 a 17; 10 all'inizio
  has_permanent_link: boolean  // se è false e la persona ha creato un'organizzazione o sta in più di una, il profilo propone di salvare un link di rientro
  organizations: Organization[] // dalla prima in cui è entrata, vuoto se è uscita da tutte
  organization: null | Organization   // la prima; serve solo all'app 1.0.0, che ne conosce una sola
}
type Organization = { id: string; name: string; is_owner: boolean }
```

- `GET /me` → `Me`
- `PATCH /me` → `Me`. Si mandano solo i campi da cambiare: `name` (1-60), `bio` (0-1000), `timezone`, `reminders`, `reminder_hour`.
- `DELETE /me` → `204`. Elimina l'account, richiesto da App Store e Google Play. Il nome sparisce anche dallo storico degli altri. Le richieste in sospeso si comportano come in "Uscire dall'organizzazione".

## Collegare Claude e ChatGPT

La persona aggiunge il connettore `https://<server>/mcp` in Claude o ChatGPT. Si apre una pagina che chiede un codice, e il codice lo dà l'app.

- `POST /me/connect-code` → `201 { "code": "ABCD-EFGH", "expires_in": 300 }`. Vale 5 minuti e una volta sola; uno nuovo annulla il precedente. Accanto, l'app scrive di non darlo a nessuno.
- `GET /connections` → `{ "connections": { "id": string, "name": string, "connected_at": string }[] }`
- `DELETE /connections/{id}` → `204`. Scollega subito.

## Organizzazione e inviti

Una persona può stare in più organizzazioni, con lo stesso nome e la stessa scheda. Le decisioni di tutte arrivano nella stessa lista. I colleghi di un'organizzazione non vedono le altre.

Le chiamate segnate con `?organization=<id>` riguardano una sola organizzazione. Senza, vale la prima. Se chi chiama non ne fa parte: `404`.

- `POST /organization` `{ "name": "Softboom" }` → `201 Me`. Per chi ha già un account. Nelle altre organizzazioni si resta.
- `GET /people` → `{ "people": Person[] }`, di tutte le organizzazioni, ognuno una volta sola, in ordine alfabetico, compreso chi chiama
- `DELETE /people/{id}?organization=<id>` → `204`. Solo chi ha creato l'organizzazione può togliere una persona.
- `DELETE /organization/membership?organization=<id>` → `204`. Uscire dall'organizzazione. Le richieste mandate da chi esce vengono ritirate; quelle che aspettavano lui tornano a chi le ha mandate. Se esce chi l'ha creata, passa alla persona presente da più tempo.
- `POST /invites?organization=<id>` → `201 { "id": "…", "url": "https://<server>/i/<token>", "expires_at": "…" }`. Può farlo chiunque. Il link vale 7 giorni e per più persone.
- `DELETE /invites/{id}` → `204`. Revoca il link.
- `GET /invites/{token}` (pubblico) → `{ "organization": "Softboom", "invited_by": "Matteo" }`
- `POST /invites/{token}/accept` → `200 Me`. Per chi ha già un account; chi è nuovo usa `/auth/signup`.

La pagina `https://<server>/i/<token>` apre l'app con `dlist://invite/<token>?server=<indirizzo del server, codificato>`. `server` serve a chi installa un server proprio.

```ts
type Person = { id: string; name: string; bio: string; is_me: boolean; blocked: boolean; organizations: string[] }
// blocked: l'ha bloccata chi chiama, e vale in tutte le organizzazioni
// organizations: gli id di quelle in comune con chi chiama
```

## Segnalare e bloccare

- `PUT /people/{id}/block` → `204`. Le richieste di quella persona non arrivano più, nemmeno passate da altri; quelle aperte tornano a lei. Chi manda o passa riceve `403 not_allowed`.
- `DELETE /people/{id}/block` → `204`
- `POST /reports` `{ "person": "<id>", "decision": "<id>" | null, "category": "offensive" | "harassment" | "spam" | "other", "note": "…" }` → `201 { "id": "…" }`. `note` è facoltativa, fino a 500 caratteri. Arriva a chi gestisce il server, non all'organizzazione.

Il server pubblica anche le pagine `/privacy`, `/terms`, `/support` e `/delete-account`, a cui l'app rimanda.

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
  organization: Ref                       // si passa solo a chi ne fa parte
  requester: Ref                          // chi ha chiesto
  assignee: Ref                           // chi deve decidere adesso
  path: { from: Ref; to: Ref; at: string }[]   // passaggi, dal più vecchio
  state: 'waiting' | 'closing' | 'answered' | 'replied' | 'withdrawn'
  outcome: null | {
    type: 'answered' | 'replied' | 'withdrawn'   // replied: ha risposto con un testo, senza scegliere
    option: number | null                 // indice in options, null se non c'è una scelta
    by: Ref                               // se by.id === requester.id: "Matteo ha scelto … perché …"
    reason: string                        // il motivo, "" se non scritto; con replied è la risposta
    at: string
  }
  can: Action[]                           // cosa può fare adesso chi chiama
  undo: null | {                          // presente solo se chi chiama può ancora annullare
    what: 'answer' | 'pass' | 'withdrawal'
    until: string                         // ora esatta in cui scade il minuto, decisa dal server
    remaining_ms: number                  // usare questo per il conto alla rovescia: l'orologio del telefono può essere sbagliato
  }
  edited: null | {                        // presente se la domanda è stata modificata
    at: string
    first_id: string                      // l'id che aveva all'invio
    reply: null | { by: Ref; text: string }   // l'ultima risposta scritta, a cui la modifica risponde
  }
  created_at: string
  updated_at: string
}

type Action = 'answer' | 'reply' | 'pass' | 'withdraw' | 'edit' | 'undo_answer' | 'undo_pass' | 'undo_withdrawal'
```

Stati:

- `waiting`: aspetta `assignee`.
- `closing`: qualcuno ha risposto o ritirato e il suo minuto non è finito. Chi l'ha fatto vede `outcome` e `undo`. Tutti gli altri coinvolti vedono `outcome: null`.
- `answered`, `withdrawn`: chiusa per sempre, `outcome` visibile a chi è coinvolto.
- `replied`: chi doveva decidere ha risposto a parole, per esempio per chiedere un chiarimento o dire che non serve più. Non si può più cambiare, ma chi ha chiesto può modificare la domanda: ne nasce una nuova, in attesa della stessa persona, che porta con sé la risposta in `edited.reply`.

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
| `PUT /decisions/{id}/reply` | `{ "text": "…" }` | Chi deve decidere, se non ha chiesto lui |
| `DELETE /decisions/{id}/answer` | | Chi ha risposto, con una scelta o a parole, entro il minuto |
| `POST /decisions/{id}/pass` | `{ "to": "<id persona>" }` | Chi deve decidere |
| `DELETE /decisions/{id}/pass` | | Chi ha passato, entro il minuto e se il nuovo destinatario non ha ancora agito |
| `PUT /decisions/{id}/withdrawal` | `{ "reason": "…" }` | Chi ha chiesto |
| `DELETE /decisions/{id}/withdrawal` | | Chi ha ritirato, entro il minuto |
| `PUT /decisions/{id}/question` | `{ "question": "…", "context": "…", "options": [{ "label": "…", "detail": "…" }] }` | Chi ha chiesto, finché è `waiting` o quando è `replied` |

- `reason` è facoltativo, fino a 500 caratteri. `text` è obbligatorio, fino a 500.
- Entro il minuto si può passare da una scelta a una risposta scritta e viceversa, con `PUT …/answer` e `PUT …/reply`. Per ripetere la stessa risposta scritta valgono le regole di `PUT …/answer`.
- `PUT …/answer` serve sia per rispondere sia per modificare entro il minuto. Ripetere la stessa chiamata non crea doppioni e non manda altre notifiche: si può riprovare senza rischi, anche dalla notifica e anche a minuto scaduto se la risposta è identica. Se è diversa e il minuto è passato, risponde `409 closed`.
- Anche ripetere lo stesso passaggio, lo stesso ritiro o la stessa modifica è sicuro.
- `PUT …/question` sostituisce la decisione con una nuova, che ha **un altro `id`**, lo stesso destinatario e gli stessi passaggi. Chi risponde alla versione vecchia, dallo schermo o dalla notifica, riceve `409 closed`: così una risposta non finisce mai su una domanda diversa da quella letta. La versione vecchia sparisce dalle liste.
- `options` va mandato per intero e solo se `kind` è `choice`: `label` fino a 80 caratteri, `detail` fino a 120, senza doppioni. `kind` non cambia. Un'opzione resta `recommended` solo se il suo testo non è cambiato.

L'app non può creare richieste: partono solo dall'MCP.

## Notifiche

- `PUT /devices` `{ "token": "ExponentPushToken[…]", "platform": "ios" | "android" }` → `204`. Da chiamare a ogni avvio: il token si lega alla sessione corrente.
- `DELETE /devices` → `204`. Toglie il token della sessione corrente.

Le manda il servizio push di Expo. Ogni notifica ha in `data`: `{ "type": Tipo, "decision_id": "…" }`; nel promemoria `decision_id` manca.

| `type` | A chi | Quando | Titolo | Testo |
| --- | --- | --- | --- | --- |
| `request` | chi deve decidere | subito | Matteo ti chiede di decidere | la domanda |
| `edited` | chi deve decidere | subito, al posto di `request` o `passed` | Matteo ha modificato la domanda | la domanda nuova |
| `passed` | nuovo destinatario | subito | Fausto ti passa una richiesta di Matteo | la domanda |
| `returned` | chi ha chiesto | subito, se il destinatario lascia l'organizzazione | La richiesta è tornata a te | la domanda |
| `answered` | chi ha chiesto | a minuto finito | Fausto ha scelto: Sì | la domanda, poi il motivo |
| `answered` | chi doveva decidere, se decide chi ha chiesto | a minuto finito | Matteo ha scelto: Claude | la domanda, poi il motivo |
| `answered` | chi ha chiesto, se la risposta è scritta | a minuto finito | Fausto ti ha risposto | la risposta, poi la domanda |
| `withdrawn` | chi doveva decidere | a minuto finito | Matteo ha ritirato la richiesta | la domanda, poi il motivo |
| `reminder` | chi ha richieste in sospeso | una volta al giorno, dal lunedì al venerdì, all'ora scelta | Nodifeed | Ci sono ancora 5 scelte che aspettano te |

- A chi sta in più organizzazioni il titolo dice anche quale: "Matteo ti chiede di decidere · Softboom". Il promemoria le conta tutte insieme.
- `categoryId`: `yes_no` o `choice` per `request`, `edited`, `passed` e `returned`. Manca nelle altre. L'app registra la categoria `yes_no` con i pulsanti No, Passa, Sì.
- Chi gestisce il server può nascondere il contenuto con `PUSH_SHOW_CONTENT=no`. Allora domanda, scelta e motivo non compaiono, e `categoryId` manca sempre: per rispondere bisogna aprire l'app.
- `channelId` (Android): `decisions`, oppure `reminders` per il promemoria. L'app crea i due canali.
- `badge` (iOS): quante decisioni aspettano la persona.
- Una notifica può arrivare tardi. Prima di agire vale sempre lo stato del server.

## Strumenti dell'MCP

Indirizzo `https://<server>/mcp`, accesso OAuth con un codice preso dall'app.

| Strumento | Cosa fa |
| --- | --- |
| `list_people` | Persone delle organizzazioni di chi ha fatto il collegamento, con la loro scheda |
| `send_decision` | Manda una richiesta a una persona. Se il nome non c'è o è ambiguo, o se la persona è in più organizzazioni in comune e non si indica `organization`, non invia nulla |
| `list_sent_decisions` | Richieste mandate, con stato e percorso |
| `withdraw_decision` | Ritira una richiesta. Vale anche l'id ricevuto all'invio, se poi è stata modificata |
| `check_inbox` | Risposte arrivate e non ancora lette. Una risposta scritta ha `status: "risposta_scritta"`, il testo in `reply` e nessuna scelta in `answer` |
| `mark_inbox_read` | Segna come lette le risposte già usate |

Se una richiesta è stata modificata dall'app, gli strumenti restituiscono il testo nuovo, il nuovo `id`, `edited_at` e `first_id`, l'id ricevuto all'invio.

Nessuno strumento risponde a una decisione: decidono solo le persone, dall'app.
