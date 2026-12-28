# Server e MCP di Nodifeed

Un solo programma: le API per l'app (`/v1`), l'MCP per Claude e ChatGPT (`/mcp`), l'accesso OAuth, le notifiche e i promemoria. I dati stanno in PostgreSQL. Il contratto è in [docs/api.md](../docs/api.md).

## Provarlo in locale

```sh
cd server
docker compose up --build
```

Risponde su `http://localhost:3000`, solo da questo computer. Le notifiche compaiono nei log, con il testo delle domande.

Per lavorare sul codice servono Node 22 e un PostgreSQL:

```sh
npm install
DATABASE_URL=postgres://postgres:postgres@localhost:5432/dlist PUBLIC_URL=http://localhost:3000 npm run dev
npm test   # crea ed elimina database temporanei; altro server con TEST_DATABASE_URL
```

## Installare il proprio server

Servono un computer sempre acceso con Docker e un dominio che punta lì. L'app accetta solo indirizzi HTTPS, tranne nella rete locale.

1. In `server/` crea un file `.env`:

   ```sh
   PUBLIC_URL=https://decisioni.example.com
   DB_PASSWORD=<lettere e cifre a caso, per esempio da: openssl rand -hex 24>
   PUSH=expo
   IP_HEADER=x-real-ip
   ```

   Scegli bene l'indirizzo e la password prima del primo avvio: cambiare il primo scollega Claude e ChatGPT, e la seconda resta quella con cui è nato il database.

2. Avvia con `docker compose up -d --build`.

3. Metti davanti un proxy con HTTPS. Con [Caddy](https://caddyserver.com) basta questo `Caddyfile`:

   ```
   decisioni.example.com {
     reverse_proxy 127.0.0.1:3000 {
       header_up X-Real-IP {remote_host}
     }
   }
   ```

   `IP_HEADER` deve indicare un header che il proxy scrive sempre da sé: serve a limitare i tentativi per indirizzo. Senza proxy lascialo vuoto, altrimenti chiunque può falsificarlo.

4. Apri `https://decisioni.example.com/health`: deve rispondere `{"ok":true}`.

5. Nell'app scegli **Crea la tua azienda**, poi **Uso un server mio**, e scrivi l'indirizzo. I colleghi entrano con il link di invito, che lo contiene già.

Chiunque conosca l'indirizzo può creare una sua organizzazione sul tuo server. Non vede le altre.

**Notifiche.** Partono dal servizio di Expo, quindi passano da lì e da Apple o Google. `PUSH_SHOW_CONTENT=no` ne toglie il contenuto. `EXPO_ACCESS_TOKEN` serve solo a chi compila una propria app e ha attivato la protezione degli invii su Expo.

**Copie di sicurezza.** `docker compose exec -T db pg_dump -U postgres dlist > copia.sql`

**Aggiornare.** Fai una copia, poi `git pull` e `docker compose up -d --build`.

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
| `OPERATOR_NAME`, `OPERATOR_ADDRESS`, `SUPPORT_EMAIL` | per aprirlo ad altri | Chi gestisce il server e come contattarlo. Compaiono in `/privacy`, `/terms`, `/support` e `/delete-account`: rileggi i testi in `src/legal.ts` e controlla che valgano anche per te |
| `REPORTS_WEBHOOK` | | Avviso a ogni segnalazione, senza nomi né contenuti. Formato di Discord e Slack |
| `REVIEW_TOKEN` | per gli store | Almeno 32 caratteri a caso. `https://<server>/a/<token>` fa entrare chi controlla l'app in un'azienda di prova nuova, quante volte serve. Si cancella dopo 30 giorni |
| `APP_STORE_URL`, `PLAY_STORE_URL` | | Link mostrati nella pagina di invito |

Le migrazioni partono da sole all'avvio.

Il nome mostrato alle persone sta in `src/brand.ts`.

## Segnalazioni

Ogni segnalazione scrive una riga nei log e, se c'è, avvisa `REPORTS_WEBHOOK`. Si legge nella tabella `reports`, che contiene una copia del testo segnalato, e si chiude così:

```sql
select id, created_at, category, note, content from reports where handled_at is null order by created_at;
update reports set handled_at = now() where id = '<id>';
```

Per far uscire una persona da tutti i telefoni e da Claude o ChatGPT: `delete from sessions where user_id = '<id>'` e `delete from oauth_tokens where user_id = '<id>'`. Le segnalazioni si cancellano dopo 12 mesi.

## Railway

Questa parte riguarda il server gestito da Softboom. `.railway/railway.ts` descrive il server e il database.

1. `npm install --no-save railway` nella cartella principale del repo, `railway login`, poi `railway link`. Il progetto è `nodifeed`.
2. `railway config plan` per vedere cosa cambia, `railway config apply` per applicarlo.
3. Nel pannello: assegnare il dominio al servizio `server` (porta 3000) e scrivere `PUBLIC_URL`.

**Se il server cade.** Il workflow `Server online` controlla `/health` ogni 10 minuti circa. Se non risponde apre una issue assegnata a chi gestisce il server, e la chiude quando torna. GitHub può ritardare i controlli e li sospende dopo 60 giorni senza modifiche al repository: si riattivano dalla scheda Actions.

**Ripristinare un backup.** Nel servizio `postgres`, scheda Backups: “Restore into new service” crea una copia separata e non tocca i dati attuali. “Restore” invece li sostituisce, e ciò che è stato scritto dopo il backup resta solo nel vecchio volume.

## Collegare Claude o ChatGPT

Aggiungere un connettore personalizzato con l'indirizzo `https://<server>/mcp`. Si apre una pagina che chiede un codice: lo dà l'app, in “Collega Claude o ChatGPT”.

## Accesso

Non ci sono email né password: si entra con un link di invito e si rientra con un link di rientro, come descritto in [docs/api.md](../docs/api.md). Chi ha creato l'organizzazione può creare un link di rientro per chi ne fa parte e non sta in organizzazioni di altri, quindi potrebbe entrare al suo posto. Quando quel link viene usato gli altri telefoni della persona escono, così se ne accorge.

## Dati

Le decisioni le vedono solo le persone coinvolte. La tabella `events` conserva anche passaggi e risposte annullati: servirà al decision routing, per ora spento, e nessuna API la espone. Eliminare un account cancella nome e scheda; le decisioni restano nello storico delle altre persone.
