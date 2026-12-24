# Server e MCP di Nodifeed

Un solo programma: le API per l'app (`/v1`), l'MCP per Claude e ChatGPT (`/mcp`), l'accesso OAuth, le notifiche e i promemoria. I dati stanno in PostgreSQL. Il contratto è in [docs/api.md](../docs/api.md).

## Provarlo in locale

```sh
cd server
docker compose up --build
```

Risponde su `http://localhost:3000`. Le notifiche compaiono nei log.

Per lavorare sul codice servono Node 22 e un PostgreSQL:

```sh
npm install
DATABASE_URL=postgres://postgres:postgres@localhost:5432/dlist PUBLIC_URL=http://localhost:3000 npm run dev
npm test   # crea ed elimina database temporanei; altro server con TEST_DATABASE_URL
```

## Configurazione

| Variabile | Serve | Significato |
| --- | --- | --- |
| `DATABASE_URL` | sempre | Connessione a PostgreSQL |
| `PUBLIC_URL` | sempre | Indirizzo pubblico, senza barra finale. Cambiarlo scollega Claude e ChatGPT |
| `PORT` | | 3000 se manca |
| `IP_HEADER` | dietro un proxy | Header scritto dal proxy con l'indirizzo del client; su Railway `x-real-ip` |
| `PUSH` | | `expo` manda le notifiche vere, `log` le scrive nei log |
| `EXPO_ACCESS_TOKEN` | se richiesto da Expo | Protegge l'invio delle notifiche |
| `PUSH_SHOW_CONTENT` | | `no` toglie domanda, scelta e motivo dalle notifiche |
| `APP_STORE_URL`, `PLAY_STORE_URL` | | Link mostrati nella pagina di invito |

Le migrazioni partono da sole all'avvio.

Il nome mostrato alle persone sta in `src/brand.ts`.

## Railway

`.railway/railway.ts` descrive il server e il database.

1. `npm install --no-save railway` nella cartella principale del repo, `railway login`, poi `railway link`. Il progetto è `nodifeed`.
2. `railway config plan` per vedere cosa cambia, `railway config apply` per applicarlo.
3. Nel pannello: assegnare il dominio al servizio `server` (porta 3000) e scrivere `PUBLIC_URL`.

## Collegare Claude o ChatGPT

Aggiungere un connettore personalizzato con l'indirizzo `https://<server>/mcp`. Si apre una pagina che chiede un codice: lo dà l'app, in “Collega Claude o ChatGPT”.

## Accesso

Non ci sono email né password: si entra con un link di invito e si rientra con un link di rientro, come descritto in [docs/api.md](../docs/api.md). Chi ha creato l'organizzazione può creare un link di rientro per chiunque ne faccia parte, quindi potrebbe entrare al suo posto. Quando quel link viene usato gli altri telefoni della persona escono, così se ne accorge.

## Dati

Le decisioni le vedono solo le persone coinvolte. La tabella `events` conserva anche passaggi e risposte annullati: servirà al decision routing, per ora spento, e nessuna API la espone. Eliminare un account cancella nome e scheda; le decisioni restano nello storico delle altre persone.
