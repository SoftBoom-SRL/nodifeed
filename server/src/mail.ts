import nodemailer from 'nodemailer'
import type { Config } from './config.js'

export type Mail = { to: string; subject: string; text: string }
export type Mailer = (m: Mail) => Promise<void>

/** Resend via HTTPS, SMTP, oppure i log quando non c'è un servizio email. */
export function createMailer(c: Config): Mailer {
  if (c.RESEND_API_KEY) {
    return async m => {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${c.RESEND_API_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from: c.MAIL_FROM, to: [m.to], subject: m.subject, text: m.text }),
        signal: AbortSignal.timeout(10_000),
      })
      if (!r.ok) throw new Error(`Resend ha risposto ${r.status}: ${await r.text()}`)
    }
  }
  if (c.SMTP_URL) {
    const t = nodemailer.createTransport(c.SMTP_URL)
    return async m => void (await t.sendMail({ from: c.MAIL_FROM, ...m }))
  }
  // I codici finiscono nei log: va bene in locale, non su un server raggiungibile da altri
  if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(c.PUBLIC_URL)) {
    throw new Error('Serve RESEND_API_KEY o SMTP_URL per mandare i codici di accesso.')
  }
  return async m => console.log(`[email a ${m.to}] ${m.subject}\n${m.text}`)
}
