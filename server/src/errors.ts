const DEFAULTS = {
  invalid: [400, 'I dati inviati non sono validi.'],
  wrong_code: [400, 'Questo link o codice non è più valido. Chiedine uno nuovo.'],
  unauthorized: [401, 'Devi entrare di nuovo.'],
  not_allowed: [403, 'Non puoi fare questa azione.'],
  no_organization: [403, 'Prima entra in un’organizzazione.'],
  not_found: [404, 'Non trovato.'],
  closed: [409, 'Il minuto è passato: la decisione è chiusa.'],
  already_in_organization: [409, 'Fai già parte di questa organizzazione.'],
  name_taken: [409, 'In questa organizzazione c’è già una persona con questo nome.'],
  invite_expired: [410, 'Questo invito non è più valido. Chiedine uno nuovo.'],
  too_many_requests: [429, 'Troppi tentativi. Riprova più tardi.'],
} as const

export type ErrorCode = keyof typeof DEFAULTS

/** Un errore previsto, con un messaggio che si può mostrare alla persona. */
export class AppError extends Error {
  readonly status: (typeof DEFAULTS)[ErrorCode][0]
  constructor(readonly code: ErrorCode, message?: string, readonly retryAfter?: number) {
    super(message ?? DEFAULTS[code][1])
    this.status = DEFAULTS[code][0]
  }
}
