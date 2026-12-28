# Nodifeed

Ogni decisione arriva a chi deve prenderla.

Mentre lavori con Claude o ChatGPT capita una scelta che non spetta a te. Dici a chi va chiesta, e quella persona riceve una notifica sul telefono: legge la domanda, sceglie, e la risposta torna nella tua chat.

![Una domanda sì o no, il gesto per rispondere, una scelta tra più opzioni e lo storico](docs/app.png)

- **Una decisione per volta.** Si risponde con un tocco, con un gesto o dalla notifica.
- **Un minuto per ripensarci.** Poi la decisione è chiusa e chi l'ha chiesta la riceve.
- **Si può passare a un collega.** Chi ha chiesto vede tutto il percorso.
- **Decidono solo le persone.** Nessuno strumento dato all'assistente può rispondere al posto loro.
- **Niente chat.** Solo decisioni e il loro storico, visibile a chi è coinvolto.

L'app non è ancora sugli store.

## Come è fatto

| Cartella | Cosa contiene |
| --- | --- |
| [`server/`](server/README.md) | Un solo programma con API, MCP, accesso OAuth e notifiche. Usa PostgreSQL |
| [`app/`](app/README.md) | L'app per iPhone e Android, fatta con Expo |
| [`docs/api.md`](docs/api.md) | Il contratto tra server e app |

## Provarlo sul computer

Il repository usa hash SHA-256: per clonarlo serve git 2.42 o successivo.

L'app con dati di esempio funziona senza server. Serve Node 22:

```sh
cd app
npm install
npx expo start --web
```

Nella prima schermata scegli **Prova con dati di esempio**.

Il server con il suo database parte con Docker e risponde su `http://localhost:3000`:

```sh
cd server
docker compose up --build
```

## Installarlo per la tua azienda

Puoi tenere tutto su un tuo server: vedi [Installare il proprio server](server/README.md#installare-il-proprio-server).

## Contribuire

Leggi [CONTRIBUTING.md](CONTRIBUTING.md). Se trovi un problema di sicurezza non aprire una segnalazione pubblica: segui [SECURITY.md](SECURITY.md).

## Licenze

Copyright (C) 2026 Softboom

| Parte | Cartella | Licenza |
| --- | --- | --- |
| App mobile | `app/` | [Mozilla Public License 2.0](app/LICENSE) (`MPL-2.0`) |
| Server, MCP e tutto il resto | fuori da `app/` | [GNU Affero General Public License v3.0](LICENSE) (`AGPL-3.0-only`) |

In pratica: puoi usare, modificare e installare tutto, anche per lavoro. Se offri ad altri una versione modificata del server, anche solo come servizio online, devi dare loro il codice delle modifiche. Se distribuisci l'app modificata, devi rendere disponibili i file di `app/` che hai cambiato. Fanno fede i testi delle licenze.

Le licenze riguardano il codice e non danno diritti sul nome e sul logo Nodifeed: chi pubblica una propria versione deve usare un nome e un'icona diversi.
