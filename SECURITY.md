# Sicurezza

## Segnalare un problema

Non aprire una segnalazione pubblica. Nella scheda **Security** del repository usa **Report a vulnerability**: la leggono solo i responsabili del progetto.

Scrivi cosa può fare chi sfrutta il problema, i passaggi per riprodurlo e la versione o il commit. Ti teniamo aggiornato lì e, se vuoi, ti citiamo quando pubblichiamo la correzione.

Si correggono il ramo `main` e l'ultima versione dell'app.

## Fare prove

Prova su un server installato da te, con dati finti: bastano pochi minuti con `docker compose`. Sul server gestito da Softboom ci sono persone vere, quindi niente prove di carico, tentativi sugli account altrui o invii a persone che non hanno accettato.

## Come è protetto

- Token, inviti, link di rientro e codici sono casuali. Nel database resta solo l'hash.
- Claude e ChatGPT si collegano con OAuth, PKCE e un codice preso dall'app. Il collegamento si toglie dall'app.
- L'assistente può mandare e ritirare richieste e leggere le risposte. Non può rispondere.

## Limiti noti

Sono scelte del progetto, descritte qui perché chi lo usa le conosca:

- Un link di invito vale 7 giorni e per più persone: chi lo riceve può entrare finché non viene revocato.
- Chi ha creato l'organizzazione può creare un link di rientro per chiunque ne faccia parte, quindi potrebbe entrare al suo posto. Quando il link viene usato gli altri telefoni della persona escono. Non può farlo per chi sta anche in organizzazioni create da altri, e quando una persona rientrata così entra in un'altra organizzazione si chiudono tutti i suoi altri accessi e collegamenti.
- Un assistente collegato vede tutte le organizzazioni della persona che lo ha collegato.
- Chi gestisce il server può leggere le decisioni nel database: non sono cifrate da telefono a telefono.
- Le notifiche passano da Expo e da Apple o Google. Con `PUSH_SHOW_CONTENT=no` non contengono domanda, scelta e motivo.
- I limiti di tentativi stanno in memoria e valgono per una sola istanza del server.
