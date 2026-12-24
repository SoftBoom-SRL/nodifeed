import { APP_NAME } from './brand.js'
import { html } from 'hono/html'

const page = (title: string, body: unknown) => html`<!doctype html>
<html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><style>
:root{color-scheme:light dark}
body{font:17px/1.5 system-ui,sans-serif;margin:0;min-height:100dvh;display:grid;place-items:center}
main{width:min(360px,100% - 48px);padding:32px 0}
h1{font-size:26px;line-height:1.2;margin:0 0 12px;text-wrap:balance}
p{margin:0 0 20px}small{display:block;margin-top:20px;opacity:.75}
label{display:block;font-weight:600;margin-bottom:6px}
input{box-sizing:border-box;width:100%;font:inherit;padding:13px 14px;border:1px solid #8a8a8a;border-radius:12px;margin-bottom:14px}
.code{font-size:26px;letter-spacing:.3em}
button,.button{display:block;box-sizing:border-box;width:100%;font:inherit;font-weight:600;text-align:center;text-decoration:none;padding:14px;border:0;border-radius:999px;background:CanvasText;color:Canvas;cursor:pointer}
.quiet{background:none;color:inherit;font-weight:400;margin-top:6px;text-decoration:underline}
.error{color:light-dark(#b3261e,#ffb4ab);font-weight:600}
:focus-visible{outline:3px solid #2f6bff;outline-offset:2px}
</style></head><body><main>${body}</main></body></html>`

const cancel = (request: string) => html`<form method="post" action="/oauth/cancel"><input type="hidden" name="request" value="${request}"><button class="quiet">Annulla</button></form>`

type Who = { request: string; client: string; host: string; error?: string }
const consent = (w: Who) => html`<h1>Collega ${w.client} a ${APP_NAME}</h1>
<p>${w.client} potrà mandare richieste a nome tuo e leggere le risposte. Non potrà mai decidere al posto tuo.</p>
${w.error ? html`<p class="error" role="alert">${w.error}</p>` : ''}`
const where = (w: Who) => html`<small>Dopo il collegamento torni su <strong>${w.host}</strong>. Se non hai chiesto tu questo collegamento, chiudi la pagina.</small>`

export const emailPage = (w: Who) => page(`Collega ${APP_NAME}`, html`${consent(w)}
<form method="post" action="/oauth/email"><input type="hidden" name="request" value="${w.request}">
<label for="email">La tua email in ${APP_NAME}</label><input id="email" name="email" type="email" autocomplete="email" required autofocus>
<button>Mandami il codice</button></form>${cancel(w.request)}${where(w)}`)

export const codePage = (w: Who & { login: string; email: string }) => page(`Collega ${APP_NAME}`, html`${consent(w)}
<p>Abbiamo mandato un codice a <strong>${w.email}</strong>.</p>
<form method="post" action="/oauth/approve"><input type="hidden" name="request" value="${w.request}">
<input type="hidden" name="login" value="${w.login}"><input type="hidden" name="email" value="${w.email}">
<label for="code">Codice di 6 cifre</label><input id="code" class="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required autofocus>
<button>Collega</button></form>${cancel(w.request)}${where(w)}`)

export const messagePage = (title: string, text: string) => page(title, html`<h1>${title}</h1><p>${text}</p>`)

export const invitePage = (i: { organization: string; invited_by: string; token: string; server: string; ios?: string; android?: string }) =>
  page(`Entra in ${i.organization}`, html`<h1>${i.invited_by} ti invita in ${i.organization}</h1>
<p>${APP_NAME} ti fa arrivare le decisioni che aspettano te.</p>
<a class="button" href="dlist://invite/${i.token}?server=${encodeURIComponent(i.server)}">Apri in ${APP_NAME}</a>
${i.ios || i.android ? html`<small>Non hai ancora l’app? Scaricala, poi riapri questo link.
${i.ios ? html`<br><a href="${i.ios}">App Store</a>` : ''}${i.android ? html`<br><a href="${i.android}">Google Play</a>` : ''}</small>` : ''}`)
