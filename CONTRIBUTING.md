# Contribuire a Nodifeed

Grazie per l'aiuto. Segnalazioni e modifiche si possono scrivere in italiano o in inglese; il codice, i commenti e i testi dell'app sono in italiano.

## Prima di iniziare

Per una correzione piccola apri direttamente una pull request. Per una funzione nuova apri prima una segnalazione, così ne parliamo prima che tu ci lavori.

Alcune scelte sono volute:

- nell'app non ci sono chat, solo decisioni e il loro storico;
- nessuno strumento dell'MCP risponde a una decisione: decidono le persone;
- dopo un minuto una decisione è chiusa e non si riapre;
- una decisione la vede solo chi è coinvolto.

## Preparare il computer

Servono git 2.42 o successivo, perché il repository usa hash SHA-256, e Node 22. Per i test del server serve anche PostgreSQL:

```sh
docker run -d --name nodifeed-test -e POSTGRES_PASSWORD=postgres -p 127.0.0.1:5432:5432 postgres:17
```

| Parte | Controlli da far passare |
| --- | --- |
| `server/` | `npm ci && npm run typecheck && npm test && npm run build` |
| `app/` | `npm ci && npm run typecheck && npm run lint && npm test` |

I test del server creano ed eliminano database temporanei. Per usare un altro PostgreSQL imposta `TEST_DATABASE_URL`.

## Regole per il codice

- Se cambi le API, aggiorna `docs/api.md` nella stessa pull request. L'app già installata deve continuare a funzionare.
- Le migrazioni in `server/src/migrations.ts` non si modificano: se ne aggiunge una in fondo.
- Una correzione arriva con un test che senza di essa fallisce.
- Non aggiungere chiavi, password o dati di persone vere, nemmeno negli esempi.

## Pull request

Descrivi cosa cambia per chi usa Nodifeed e come l'hai provato. I controlli partono da soli; per chi contribuisce la prima volta li avvia un responsabile del progetto. Ogni modifica a `server/` unita in `main` va subito sul server gestito da Softboom, quindi la rilegge sempre un responsabile.

## Licenza dei contributi

Resti titolare di ciò che scrivi. Inviando una modifica dichiari di poterlo fare e la rilasci con la licenza della cartella in cui si trova: MPL-2.0 per `app/`, AGPL-3.0-only per il resto.
