import { APP_NAME } from './brand.js'
import { html } from 'hono/html'

export const page = (title: string, body: unknown, wide = false) => html`<!doctype html>
<html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><style>
:root{color-scheme:light dark}
body{font:17px/1.5 system-ui,sans-serif;margin:0;min-height:100dvh;display:grid;place-items:center}
main{width:min(360px,100% - 48px);padding:32px 0}
h1{font-size:26px;line-height:1.2;margin:0 0 12px;text-wrap:balance}
p{margin:0 0 20px}small{display:block;margin-top:20px;opacity:.75}
label{display:block;font-weight:600;margin-bottom:6px}
input{box-sizing:border-box;width:100%;font:inherit;padding:13px 14px;border:1px solid #8a8a8a;border-radius:12px;margin-bottom:14px}
.code{font-size:26px;letter-spacing:.12em}
button,.button{display:block;box-sizing:border-box;width:100%;font:inherit;font-weight:600;text-align:center;text-decoration:none;padding:14px;border:0;border-radius:999px;background:CanvasText;color:Canvas;cursor:pointer}
.quiet{background:none;color:inherit;font-weight:400;margin-top:6px;text-decoration:underline}
.error{color:light-dark(#b3261e,#ffb4ab);font-weight:600}
.wide{width:min(640px,100% - 48px)}.wide h2{font-size:19px;margin:28px 0 6px}.wide ul{margin:0 0 20px;padding-left:20px}.wide li{margin-bottom:6px}.wide a{color:inherit}
.check{display:flex;gap:10px;font-weight:400;margin-bottom:18px}.check input{width:auto;margin:5px 0 0}
:focus-visible{outline:3px solid #2f6bff;outline-offset:2px}
</style></head><body><main class="${wide ? 'wide' : ''}">${body}</main></body></html>`

const cancel = (request: string) => html`<form method="post" action="/oauth/cancel"><input type="hidden" name="request" value="${request}"><button class="quiet">Annulla</button></form>`

type Who = { request: string; client: string; host: string; error?: string }
const consent = (w: Who) => html`<h1>Collega ${w.client} a ${APP_NAME}</h1>
<p>${w.client} potrà mandare richieste a nome tuo e leggere le risposte. Non potrà mai decidere al posto tuo.</p>
${w.error ? html`<p class="error" role="alert">${w.error}</p>` : ''}`
/** Il nome lo sceglie il programma, l'indirizzo no: chiunque può presentarsi come Claude. */
const KNOWN = new Set(['claude.ai', 'claude.com', 'chatgpt.com', 'platform.openai.com', 'questo computer'])
const unknown = (w: Who) => KNOWN.has(w.host) ? '' : html`<p class="error" role="note">Questo programma sta su ${w.host}, che non è un indirizzo di Claude o ChatGPT. Scrivi il codice solo se lo conosci: chi lo gestisce leggerà le tue decisioni.</p>`
const where = (w: Who) => html`<small>Dopo il collegamento torni su <strong>${w.host}</strong>. Se non hai chiesto tu questo collegamento, chiudi la pagina.</small>`

export const connectPage = (w: Who) => page(`Collega ${APP_NAME}`, html`${consent(w)}${unknown(w)}
<form method="post" action="/oauth/approve"><input type="hidden" name="request" value="${w.request}">
<label for="code">Codice dall’app</label><input id="code" class="code" name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="12" aria-describedby="how" required autofocus>
<p id="how">Apri ${APP_NAME} sul telefono e tocca “Collega Claude o ChatGPT”.</p>
<button>Collega</button></form>${cancel(w.request)}${where(w)}`)

export const messagePage = (title: string, text: string) => page(title, html`<h1>${title}</h1><p>${text}</p>`)

/** Pagina di un link che si apre nell'app: un invito o un rientro. */
const appLinkPage = (o: { title: string; text: string; path: string; server: string; ios?: string; android?: string }) =>
  page(o.title, html`<h1>${o.title}</h1><p>${o.text}</p>
<a class="button" href="dlist://${o.path}?server=${encodeURIComponent(o.server)}">Apri in ${APP_NAME}</a>
${o.ios || o.android ? html`<small>Non hai ancora l’app? Scaricala, poi riapri questo link.
${o.ios ? html`<br><a href="${o.ios}">App Store</a>` : ''}${o.android ? html`<br><a href="${o.android}">Google Play</a>` : ''}</small>` : ''}`)

type Link = { token: string; server: string; ios?: string; android?: string }
export const invitePage = (i: Link & { organization: string; invited_by: string }) => appLinkPage({
  ...i, title: `${i.invited_by} ti invita in ${i.organization}`, text: `${APP_NAME} ti fa arrivare le decisioni che aspettano te.`, path: `invite/${i.token}`,
})
export const accessPage = (i: Link & { name: string }) => appLinkPage({
  ...i, title: `Rientra come ${i.name}`, text: 'Aprilo dal telefono che vuoi usare. Il link funziona una volta sola: non mandarlo ad altri.', path: `access/${i.token}`,
})
