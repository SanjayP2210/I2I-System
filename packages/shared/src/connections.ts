/**
 * Outside connections (Phase 6c): the state of the email, SMS and GSP adapters as Settings shows it, and the checks of their
 * non-secret settings. Pure functions, shared by the API and the web app.
 */
import { Channel, CHANNELS, isMessageProvider, MESSAGE_PROVIDERS, MessagingSettings, providerRefusal } from './communication';
import { GSP_PROVIDERS, GspSettings, isGspProvider } from './dispatch';

/** NOT_CONFIGURED: nothing can be sent, with what is missing. TEST: a test provider, which sends nothing. READY: complete. */
export interface ProviderState { state: 'NOT_CONFIGURED' | 'TEST' | 'READY'; provider: string; message: string }

export function channelState(channel: Channel, s: MessagingSettings, hasPassword: boolean, production: boolean): ProviderState {
  const provider = channel === 'EMAIL' ? s.emailProvider : s.smsProvider;
  const why = providerRefusal(channel, s, production) ?? (provider === 'SMTP' && s.smtpUsername.trim() && !hasPassword ? 'Enter the password of the mail account' : null);
  if (why) return { state: 'NOT_CONFIGURED', provider, message: why };
  const test = isMessageProvider(provider) && MESSAGE_PROVIDERS[provider].test;
  return { state: test ? 'TEST' : 'READY', provider, message: test ? `${CHANNELS[channel]} goes to a test provider: nothing is really sent` : `${CHANNELS[channel]} is set up` };
}

/** A web address an outside service may have: https, a public name, no username in it. Keeps calls away from the server's own network. */
export function publicHttpsRefusal(address: string): string | null {
  let u: URL;
  try { u = new URL(address); } catch { return 'Not a web address'; }
  if (u.protocol !== 'https:') return 'The address must start with https://';
  if (u.username || u.password) return 'The address must not hold a username or password';
  const h = u.hostname.toLowerCase();
  const name = !/^[\d.]+$/.test(h) && !h.includes(':') && !h.startsWith('[') && h.includes('.');
  return !name || /(^|\.)(localhost|local|internal|lan|home|test|invalid|example)$/.test(h) ? 'The address must be the public name of the GSP' : null;
}

export type GspPath = 'auth' | 'generate' | 'cancel';
/** The government e-invoice API's own paths, which most GSPs keep behind their address. */
export const DEFAULT_GSP_PATHS: Readonly<Record<GspPath, string>> = { auth: '/eivital/v1.04/auth', generate: '/eicore/v1.03/Invoice', cancel: '/eicore/v1.03/Invoice/Cancel' };
export const gspAddressOf = (s: Pick<GspSettings, 'baseUrl' | 'authPath' | 'generatePath' | 'cancelPath'>, p: GspPath): string =>
  `${s.baseUrl.trim().replace(/\/+$/, '')}/${({ auth: s.authPath, generate: s.generatePath, cancel: s.cancelPath }[p].trim() || DEFAULT_GSP_PATHS[p]).replace(/^\/+/, '')}`;

/** Why the GSP's addresses cannot be used, or null. Every path must stay on the GSP's own host. */
export function gspAddressRefusal(s: Pick<GspSettings, 'baseUrl' | 'authPath' | 'generatePath' | 'cancelPath'>): string | null {
  if (!s.baseUrl.trim()) return 'Enter the web address your GSP gave you';
  const bad = publicHttpsRefusal(s.baseUrl.trim());
  if (bad) return bad;
  const host = new URL(s.baseUrl.trim()).host;
  for (const p of ['auth', 'generate', 'cancel'] as const) { try { if (new URL(gspAddressOf(s, p)).host !== host) return 'A path must stay on the GSP\'s own address'; } catch { return 'A path is not valid'; } }
  return null;
}

export function gspState(s: GspSettings, creds: { hasPassword: boolean; hasClientId: boolean; hasClientSecret: boolean }, production: boolean): ProviderState {
  const no = (message: string): ProviderState => ({ state: 'NOT_CONFIGURED', provider: s.provider, message });
  if (!s.provider) return no('No GSP is chosen: invoices are issued without an IRN');
  if (!isGspProvider(s.provider)) return no(`GSP provider "${s.provider}" is not available`);
  if (GSP_PROVIDERS[s.provider].test) return production ? no(`${s.provider} is a test provider and is not used in production`) : { state: 'TEST', provider: s.provider, message: 'E-invoices go to a test provider: the IRN is not real' };
  const address = gspAddressRefusal(s);
  if (address) return no(address);
  const missing = [!s.username.trim() && 'username', !creds.hasPassword && 'password', !creds.hasClientId && 'client ID', !creds.hasClientSecret && 'client secret'].filter(Boolean);
  if (missing.length) return no(`Enter the GSP ${missing.join(', ')}`);
  return { state: 'READY', provider: s.provider, message: s.enabled ? 'The GSP is set up and on' : 'The GSP is set up but turned off: turn on e-invoices in Settings' };
}
