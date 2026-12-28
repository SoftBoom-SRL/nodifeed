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
| `APP_STORE_URL`, `PLAY_STORE_URL` | | Link mostrati nella pagina di invito |

Le migrazioni partono da sole all'avvio.

Il nome mostrato alle persone sta in `src/brand.ts`.

## Railway

Questa parte riguarda il server gestito da Softboom. `.railway/railway.ts` descrive il server e il database.

1. `npm install --no-save railway` nella cartella principale del repo, `railway login`, poi `railway link`. Il progetto è `nodifeed`.
2. `railway config plan` per vedere cosa cambia, `railway config apply` per applicarlo.
3. Nel pannello: assegnare il dominio al servizio `server` (porta 3000) e scrivere `PUBLIC_URL`.

## Collegare Claude o ChatGPT

Aggiungere un connettore personalizzato con l'indirizzo `https://<server>/mcp`. Si apre una pagina che chiede un codice: lo dà l'app, in “Collega Claude o ChatGPT”.

## Accesso

Non ci sono email né password: si entra con un link di invito e si rientra con un link di rientro, come descritto in [docs/api.md](../docs/api.md). Chi ha creato l'organizzazione può creare un link di rientro per chiunque ne faccia parte, quindi potrebbe entrare al suo posto. Quando quel link viene usato gli altri telefoni della persona escono, così se ne accorge.

## Dati

Le decisioni le vedono solo le persone coinvolte. La tabella `events` conserva anche passaggi e risposte annullati: servirà al decision routing, per ora spento, e nessuna API la espone. Eliminare un account cancella nome e scheda; le decisioni restano nello storico delle altre persone.
