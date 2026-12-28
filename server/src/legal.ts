import { html } from 'hono/html'
import { APP_NAME } from './brand.js'
import type { Config } from './config.js'
import { page } from './pages.js'

/**
 * Le pagine che App Store e Google Play chiedono di pubblicare. Chi installa il proprio server scrive i suoi
 * dati nelle variabili OPERATOR_NAME, OPERATOR_ADDRESS e SUPPORT_EMAIL, e controlla che i testi valgano anche per lui.
 */
const UPDATED = '28 dicembre 2026'

const operator = (c: Config) => c.OPERATOR_NAME
  ? html`<strong>${c.OPERATOR_NAME}</strong>${c.OPERATOR_ADDRESS ? `, ${c.OPERATOR_ADDRESS}` : ''}`
  : html`la persona o l’azienda che ti ha dato l’indirizzo <strong>${new URL(c.PUBLIC_URL).host}</strong>`
const contact = (c: Config) => c.SUPPORT_EMAIL
  ? html`<a href="mailto:${c.SUPPORT_EMAIL}">${c.SUPPORT_EMAIL}</a>`
  : 'chi gestisce questo server'
const links = html`<p><small><a href="/privacy">Privacy</a> · <a href="/terms">Condizioni d’uso</a> · <a href="/support">Assistenza</a> · <a href="/delete-account">Elimina l’account</a></small></p>`

export const privacyPage = (c: Config) => page(`Privacy di ${APP_NAME}`, html`<h1>Privacy di ${APP_NAME}</h1>
<p>Aggiornata il ${UPDATED}. ${APP_NAME} porta una decisione alla persona che deve prenderla. Qui c’è scritto quali dati usa, perché e per quanto tempo.</p>
<h2>Chi gestisce i dati</h2>
<p>Il titolare è ${operator(c)}. Per qualsiasi richiesta sui tuoi dati scrivi a ${contact(c)}. Per i contenuti di lavoro può essere titolare anche l’azienda che ti ha invitato: in quel caso trattiamo i dati per suo conto.</p>
<h2>Quali dati usiamo</h2>
<ul>
<li><strong>Profilo:</strong> il nome che scrivi, la scheda su di cosa ti occupi, le aziende in cui entri, il fuso orario e l’ora del promemoria.</li>
<li><strong>Decisioni:</strong> domande, contesto, opzioni, risposte, motivi, passaggi da una persona all’altra e date, comprese le azioni annullate.</li>
<li><strong>Telefono:</strong> il codice che serve a mandarti le notifiche e se usi iPhone o Android.</li>
<li><strong>Collegamenti:</strong> quali assistenti AI hai collegato e quando.</li>
<li><strong>Segnalazioni e blocchi:</strong> chi segnala, chi è segnalato, il contenuto segnalato e la nota.</li>
<li><strong>Dati tecnici:</strong> l’indirizzo IP, usato per limitare i tentativi di accesso e per la sicurezza.</li>
</ul>
<p>Non chiediamo email, numero di telefono, posizione o contatti. Non ci sono pubblicità, statistiche di terzi né tracciamento.</p>
<h2>Perché li usiamo</h2>
<ul>
<li>Per far funzionare il servizio che hai chiesto: mandare le decisioni, le risposte e le notifiche (esecuzione del contratto).</li>
<li>Per la sicurezza e per gestire gli abusi (legittimo interesse).</li>
<li>Per rispettare la legge, quando serve.</li>
</ul>
<h2>Chi li vede</h2>
<ul>
<li><strong>I tuoi colleghi:</strong> nome e scheda li vedono le persone delle aziende in cui sei. Chi è in una non vede quali sono le altre in cui sei. Una decisione la vede solo chi è coinvolto.</li>
<li><strong>Assistenti AI:</strong> se un collega collega Claude (Anthropic), ChatGPT (OpenAI) o un altro assistente, quell’assistente può leggere nome e scheda delle persone delle aziende in comune con quel collega e le risposte, con i motivi, alle richieste mandate da lui. Te lo chiediamo prima di farti entrare. Quei dati sono trattati anche secondo le regole del suo fornitore.</li>
<li><strong>Fornitori tecnici:</strong> Railway ospita il server e il database; Expo, Apple e Google consegnano le notifiche, che possono contenere la domanda; Expo distribuisce anche gli aggiornamenti dell’app.</li>
</ul>
<p>Non vendiamo i dati. Alcuni fornitori possono trattarli fuori dall’Unione Europea, in particolare negli Stati Uniti, con le garanzie previste dal Regolamento (UE) 2016/679.</p>
<h2>Per quanto tempo</h2>
<ul>
<li>Profilo e collegamenti: finché non elimini l’account.</li>
<li>Decisioni: finché esiste l’azienda in ${APP_NAME}. Quando esce l’ultima persona si cancellano tutte.</li>
<li>Notifiche già mandate: 30 giorni.</li>
<li>Segnalazioni: 12 mesi.</li>
</ul>
<h2>Eliminare l’account</h2>
<p>Dall’app: Profilo, poi “Elimina account”. Senza l’app: <a href="/delete-account">questa pagina</a>. Si cancellano subito nome, scheda, accessi, collegamenti e codici delle notifiche. Le decisioni restano nello storico dei colleghi coinvolti, ma al posto del tuo nome c’è “Utente eliminato”. Se il testo di una decisione parla di te, puoi chiederci di toglierlo.</p>
<h2>I tuoi diritti</h2>
<p>Puoi chiedere di vedere, correggere, cancellare o ricevere i tuoi dati, limitarne l’uso o opporti, e togliere un consenso già dato. Scrivi a ${contact(c)}. Puoi anche rivolgerti al <a href="https://www.garanteprivacy.it">Garante per la protezione dei dati personali</a>.</p>
<h2>Minori</h2>
<p>${APP_NAME} è uno strumento di lavoro e non è destinato a chi ha meno di 18 anni.</p>${links}`, true)

export const termsPage = (c: Config) => page(`Condizioni d’uso di ${APP_NAME}`, html`<h1>Condizioni d’uso di ${APP_NAME}</h1>
<p>Aggiornate il ${UPDATED}. Usando ${APP_NAME} accetti queste condizioni. Il servizio è gestito da ${operator(c)}.</p>
<h2>A cosa serve</h2>
<p>${APP_NAME} manda una decisione a una persona della tua azienda e ti riporta la risposta. È uno strumento di lavoro, per persone maggiorenni. Si entra solo con un invito o creando la propria azienda.</p>
<h2>Cosa non si può fare</h2>
<p>Non tolleriamo contenuti offensivi né persone che ne maltrattano altre. In domande, motivi, nomi e schede sono vietati:</p>
<ul>
<li>insulti, minacce, molestie e discriminazioni;</li>
<li>contenuti sessuali, violenti o illegali;</li>
<li>messaggi indesiderati, truffe e tentativi di fingersi un’altra persona;</li>
<li>dati altrui che non hai il diritto di condividere.</li>
</ul>
<h2>Segnalare e bloccare</h2>
<p>Dall’app puoi segnalare una richiesta o una persona, e bloccare chi non vuoi più ricevere. Esaminiamo le segnalazioni e possiamo rimuovere contenuti, account e aziende che non rispettano queste condizioni. Puoi scriverci anche a ${contact(c)}.</p>
<h2>Decisioni e assistenti AI</h2>
<p>Le decisioni le prendono solo le persone. Le domande possono essere scritte da un assistente AI e contenere errori: controlla ciò che conta prima di rispondere. Chi collega un assistente è responsabile di ciò che manda.</p>
<h2>I tuoi contenuti</h2>
<p>Restano tuoi o della tua azienda. Li usiamo solo per far funzionare il servizio, come spiegato nella <a href="/privacy">privacy</a>.</p>
<h2>Il servizio</h2>
<p>È gratuito e fornito così com’è: può avere interruzioni, cambiare o finire. Non usarlo per emergenze o per scelte in cui un ritardo può causare danni. Restano valide le responsabilità che la legge non permette di escludere.</p>
<h2>Legge applicabile</h2>
<p>Vale la legge italiana, senza togliere le tutele che la legge del tuo Paese ti garantisce.</p>${links}`, true)

export const supportPage = (c: Config) => page(`Assistenza di ${APP_NAME}`, html`<h1>Assistenza</h1>
<p>Per domande, problemi o segnalazioni scrivi a ${contact(c)}.</p>
<h2>Come si entra?</h2>
<p>Con il link di invito di un collega. Se in azienda non lo usa ancora nessuno, tocca “Crea la tua azienda”. Per vedere com’è, tocca “Prova con dati di esempio”.</p>
<h2>Ho cambiato telefono</h2>
<p>Dal vecchio telefono: Profilo, poi “Aggiungi un altro telefono”. Se non ce l’hai più, chiedi il link di rientro a chi ha creato l’azienda.</p>
<h2>Non arrivano le notifiche</h2>
<p>Controlla che siano attive per ${APP_NAME} nelle impostazioni del telefono, poi riapri l’app.</p>
<h2>Come mando una decisione?</h2>
<p>Dall’app: Profilo, poi “Collega Claude o ChatGPT”. Dopo il collegamento chiedi all’assistente, per esempio: “Fai decidere a Laura se accettiamo il preventivo”.</p>
<h2>Una richiesta è offensiva</h2>
<p>Tocca i tre puntini sulla richiesta: puoi segnalarla e bloccare chi l’ha mandata.</p>
<h2>Voglio eliminare l’account</h2>
<p>Dall’app: Profilo, poi “Elimina account”. Senza l’app: <a href="/delete-account">elimina l’account da qui</a>.</p>${links}`, true)

export const deletePage = (c: Config, error?: string) => page(`Elimina l’account di ${APP_NAME}`, html`<h1>Elimina l’account di ${APP_NAME}</h1>
<p>Servizio gestito da ${operator(c)}.</p>
<h2>Se hai ancora l’app</h2>
<p>Apri il Profilo e tocca “Elimina account”.</p>
<h2>Se non hai più l’app</h2>
<p>Incolla qui il tuo link di rientro: dimostra che l’account è tuo. Te lo può dare chi ha creato l’azienda, dal suo Profilo, in “Persone”.</p>
${error ? html`<p class="error" role="alert">${error}</p>` : ''}
<form method="post" action="/delete-account">
<label for="link">Link di rientro</label><input id="link" name="link" autocomplete="off" autocapitalize="none" spellcheck="false" required>
<label class="check"><input type="checkbox" name="confirm" value="yes" required><span>Capisco che non si può annullare.</span></label>
<button>Elimina per sempre</button></form>
<h2>Se non hai nemmeno il link</h2>
<p>Scrivi a ${contact(c)} con il tuo nome e quello dell’azienda. Verifichiamo che l’account sia tuo e lo eliminiamo noi.</p>
<h2>Cosa si cancella</h2>
<p>Subito: nome, scheda, accessi, assistenti collegati e codici delle notifiche. Le richieste che hai mandato e sono ancora aperte vengono ritirate. Le decisioni già prese restano nello storico dei colleghi coinvolti, senza il tuo nome. Le segnalazioni si conservano per 12 mesi, per gestire gli abusi.</p>${links}`, true)
