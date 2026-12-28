import * as z from 'zod'

const Env = z.object({
  DATABASE_URL: z.string().min(1),
  /** Indirizzo pubblico del server, senza barra finale. */
  PUBLIC_URL: z.url().transform(u => u.replace(/\/+$/, '')),
  PORT: z.coerce.number().int().default(3000),
  /** Header con l'indirizzo del client, scritto dal proxy davanti al server (su Railway: x-real-ip). */
  IP_HEADER: z.string().optional(),
  /** "expo" manda le notifiche vere, "log" le scrive nei log. */
  PUSH: z.enum(['expo', 'log']).default('log'),
  EXPO_ACCESS_TOKEN: z.string().optional(),
  /** "no" toglie domanda, scelta e motivo dalle notifiche: si leggono solo aprendo l'app. */
  PUSH_SHOW_CONTENT: z.enum(['yes', 'no']).default('yes'),
  APP_STORE_URL: z.url().optional(),
  PLAY_STORE_URL: z.url().optional(),
  /** Chi gestisce questo server: compare in privacy, condizioni e assistenza. */
  OPERATOR_NAME: z.string().optional(),
  OPERATOR_ADDRESS: z.string().optional(),
  SUPPORT_EMAIL: z.email().optional(),
  /** Riceve un avviso, senza contenuti, a ogni segnalazione. Il formato è quello dei webhook di Discord e Slack. */
  REPORTS_WEBHOOK: z.url().optional(),
  /** Accesso per chi controlla l'app negli store: ogni volta apre un'azienda di prova nuova, con dati finti. */
  REVIEW_TOKEN: z.string().regex(/^[\w-]{32,}$/, 'Servono almeno 32 lettere, cifre, - o _').optional(),
})

export type Config = z.infer<typeof Env>

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  // Una variabile lasciata vuota nel pannello dell'hosting vale come assente
  const r = Env.safeParse(Object.fromEntries(Object.entries(env).filter(([, v]) => v !== '')))
  if (!r.success) throw new Error(`Configurazione non valida:\n${z.prettifyError(r.error)}`)
  return r.data
}
