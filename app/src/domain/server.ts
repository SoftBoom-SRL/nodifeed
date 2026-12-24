/** Il server ufficiale. Chi installa il proprio lo cambia qui o dall'ingresso. */
export const DEFAULT_SERVER = (process.env.EXPO_PUBLIC_SERVER_URL ?? '').replace(/\/+$/, '');

/** "dlist.azienda.it/" diventa "https://dlist.azienda.it". null se non è un indirizzo. */
export function parseServer(text: string): string | null {
  const t = text.trim();
  if (!t) return null;
  const m = /^(?:(https?):\/\/)?([a-z0-9.-]+(?::\d+)?)(?:\/.*)?$/i.exec(t);
  if (!m) return null;
  const host = m[2].toLowerCase();
  const local = /^(localhost|127\.0\.0\.1|10(\.\d+){3}|192\.168(\.\d+){2})(:|$)/.test(host);
  if (!local && !host.includes('.')) return null;
  // Il codice di accesso non deve mai viaggiare in chiaro fuori dalla rete locale
  return `${local ? (m[1]?.toLowerCase() ?? 'http') : 'https'}://${host}`;
}

export type InviteLink = { token: string; server?: string };

/** Legge un invito incollato: il link https del server o quello che apre l'app. */
export function parseInvite(text: string): InviteLink | null {
  const t = text.trim();
  const web = /^(https?:\/\/[^/\s]+)\/i\/([\w-]+)/i.exec(t);
  if (web) {
    const server = parseServer(web[1]);
    return server ? { token: web[2], server } : null;
  }
  const app = /^dlist:\/\/\/?invite\/([\w-]+)(?:\?(.*))?$/i.exec(t);
  if (app) {
    const raw = /(?:^|&)server=([^&]+)/.exec(app[2] ?? '')?.[1];
    return { token: app[1], server: (raw && parseServer(decodeURIComponent(raw))) || undefined };
  }
  return null;
}
