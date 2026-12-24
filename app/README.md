# App di Nodifeed

L'app per iPhone e Android. È fatta con [Expo](https://docs.expo.dev) e parla con il server secondo il contratto in `docs/api.md`.

## Provarla

```sh
npm install
npx expo start
```

Dall'ingresso si può scegliere **Prova con dati di esempio**: funziona senza server. Dal profilo si può anche far partire una notifica di prova.

| Comando | Cosa fa |
| --- | --- |
| `npm test` | I test |
| `npm run typecheck` | Controlla i tipi |
| `npm run lint` | Controlla lo stile |
| `npx expo run:android` / `run:ios` | Compila l'app completa, con le notifiche push |

## Dove sono le cose

- `src/domain/config.ts`: gesti, risposta dalla notifica e altre scelte di prodotto da cambiare in un punto solo.
- `src/notifications/`: permessi, pulsanti della notifica e coda delle risposte. Una risposta data dalla notifica si salva sul telefono prima di partire, quindi non si perde se manca la rete.
- `src/api/`: le chiamate al server (`http.ts`) e la versione con dati di esempio (`demo.ts`).
- `src/state/store.ts`: lo stato dell'app.
- `modules/answer-time/`: su iPhone tiene sveglia l'app il tempo di mandare la risposta.
- `brand.json`: il nome dell'app. L'identificativo sta in `app.config.ts`.

## Variabili

| Variabile | A cosa serve |
| --- | --- |
| `EXPO_PUBLIC_SERVER_URL` | Il server ufficiale, usato quando il link non ne indica un altro. Se manca, è quello di Nodifeed |
| `GOOGLE_SERVICES_JSON` | Percorso del file di Firebase, per le notifiche su Android |

## Mandarla su TestFlight

Non serve un Mac: la compilazione avviene su Expo. Servono un account Expo e l'accesso ad App Store Connect.

```sh
npm ci
npm run testflight
```

L'id del progetto Expo sta in `app.json` e quello di App Store Connect in `eas.json`: chi pubblica una propria versione li sostituisce con i suoi, insieme all'identificativo in `app.config.ts`. `npx testflight` su Windows non parte.

Usa `npm run testflight` e non `eas build`: questo repository ha gli hash SHA-256 e Expo li rifiuta (`"gitCommitHash" length must be 40 characters long`). Lo script lancia eas-cli senza git. Per gli altri comandi: `npm run eas -- credentials -p ios`.

## Licenza

[Mozilla Public License 2.0](LICENSE)
