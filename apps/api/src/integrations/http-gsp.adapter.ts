import { createHash } from 'crypto';
import { gspAddressRefusal, gspAddressOf, GspSettings } from '@erp/shared';
import type { CancelResult, EinvoicePayload, GspAdapter, GspCredentials, IrnResult } from './gsp.adapter';
import { GspError } from './gsp.adapter';

/**
 * The production GSP adapter (6c): one HTTPS client for a GST Suvidha Provider, in four replaceable parts, so a chosen
 * GSP is a small profile and not a new adapter:
 *
 * - **sign in** and a **token cache** (per company, provider and username, until shortly before it expires; one sign-in at a
 *   time; dropped when the GSP says the token is no longer good, and the call repeated once);
 * - **signing hooks**: `sign` may add headers or change the body of every request (an HMAC, a checksum, encryption);
 * - **error mapping**: HTTP status and the GSP's own error codes become a GspError that says whether a retry can help;
 * - a retried call whose invoice already has an IRN (the first answer was lost) reads that IRN instead of failing.
 *
 * Retries and the dead letter are the job queue's (JobQueue, EinvoiceService); every attempt is in int_einvoice_log. The
 * adapter never puts a credential or a token in what it returns or throws. No GSP is shipped: the addresses, the
 * credentials and, where the GSP differs, its profile come with the contract (docs/04 "What the owner must supply").
 */
export interface GspRequest { method: 'GET' | 'POST'; url: string; headers: Record<string, string>; body?: string }
export interface GspResponse { status: number; body: unknown }
/** The network call, replaceable in tests: no test reaches a real address. */
export type GspTransport = (r: GspRequest, timeoutMs: number) => Promise<GspResponse>;
export interface GspToken { value: string; expiresAt: number; extra?: Record<string, string> }

export interface GspProfile {
  name: string;
  signIn(s: GspSettings, c: GspCredentials, gstin: string): GspRequest;
  readToken(body: unknown, now: number): GspToken;
  /** The headers of a signed-in call. */
  headers(s: GspSettings, c: GspCredentials, gstin: string, token: GspToken): Record<string, string>;
  /** Signs or encrypts a request just before it leaves. The default profile adds nothing. */
  sign?(r: GspRequest, c: GspCredentials, token: GspToken | null): GspRequest | Promise<GspRequest>;
  readIrn(body: unknown): IrnResult;
  readCancel(body: unknown): CancelResult;
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));
/** The answer's data: some GSPs send it as an object, some as JSON text. */
const dataOf = (body: unknown): Json => { const d = obj(body).Data ?? obj(body).data ?? obj(body).result ?? body; if (typeof d !== 'string') return obj(d); try { return obj(JSON.parse(d)); } catch { return {}; } };
/** The e-invoice system answers times as "2026-08-05 10:20:30", in India. */
export function portalTime(v: unknown): string | undefined {
  const t = str(v).trim();
  if (!t) return undefined;
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)$/.exec(t) ?? null;
  const dmy = /^(\d{2})\/(\d{2})\/(\d{4})(?: (\d{2}:\d{2}(?::\d{2})?))?/.exec(t);
  const iso = m ? `${m[1]}T${m[2]}+05:30` : dmy ? `${dmy[3]}-${dmy[2]}-${dmy[1]}T${dmy[4] ?? '00:00'}+05:30` : t;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

/** The default profile: plain JSON over HTTPS in the shape of the government e-invoice API, which most GSPs pass through. */
export const STANDARD_PROFILE: GspProfile = {
  name: 'standard',
  signIn: (s, c, gstin) => ({ method: 'POST', url: gspAddressOf(s, 'auth'), headers: { client_id: c.clientId, client_secret: c.clientSecret, gstin }, body: JSON.stringify({ UserName: c.username, Password: c.password, ForceRefreshAccessToken: false }) }),
  readToken: (body, now) => {
    const d = dataOf(body);
    const value = str(d.AuthToken ?? d.access_token ?? d.token);
    if (!value) throw new GspError('The GSP did not answer the sign-in with a token', false);
    const seconds = Number(d.expires_in);
    const until = portalTime(d.TokenExpiry);
    return { value, expiresAt: until ? new Date(until).getTime() : now + (Number.isFinite(seconds) && seconds > 0 ? seconds : 3600) * 1000 };
  },
  headers: (_s, c, gstin, t) => ({ client_id: c.clientId, client_secret: c.clientSecret, gstin, user_name: c.username, AuthToken: t.value }),
  readIrn: (body) => {
    const d = dataOf(body);
    const irn = str(d.Irn ?? d.irn);
    if (!/^[0-9a-f]{64}$/i.test(irn)) throw new GspError('The GSP answered without an IRN', true);
    return {
      irn, ackNo: str(d.AckNo), ackDate: portalTime(d.AckDt) ?? new Date().toISOString(), signedQr: str(d.SignedQRCode), ...(d.EwbNo ? { ewayNo: str(d.EwbNo), ewayDate: portalTime(d.EwbDt), ewayValidUntil: portalTime(d.EwbValidTill) } : {}),
      raw: { Irn: irn, AckNo: str(d.AckNo), AckDt: str(d.AckDt), Status: str(d.Status), ...(d.EwbNo ? { EwbNo: str(d.EwbNo) } : {}) },
    };
  },
  readCancel: (body) => { const d = dataOf(body); return { cancelDate: portalTime(d.CancelDate) ?? new Date().toISOString(), raw: { Irn: str(d.Irn), CancelDate: str(d.CancelDate) } }; },
};
/** A GSP that differs from the standard gets its profile here, chosen by gsp.profile in Settings. */
export const GSP_HTTP_PROFILES: Readonly<Record<string, GspProfile>> = { standard: STANDARD_PROFILE };

// ---------------------------------------------------------------- errors

/** Codes of the e-invoice system that say the token is no longer good. */
const TOKEN_CODES = new Set(['1005', '1004', 'GSP102']);
const DUPLICATE_IRN = '2150';
/** Codes a later attempt may pass: the portal is busy or down. */
const BUSY_CODES = new Set(['1007', '9999', '5002', '2148']);

export interface GspFailure { codes: string[]; message: string }
/** The GSP's own refusal in an answer, or null when it accepted. Errors come with HTTP 200 and Status "0". */
export function failureOf(r: GspResponse): GspFailure | null {
  const b = obj(r.body);
  const list = [b.ErrorDetails, b.errorDetails, b.errors].find(Array.isArray) as unknown[] | undefined;
  const details = (list ?? []).map(obj).map((e) => ({ code: str(e.ErrorCode ?? e.errorCode ?? e.code), text: str(e.ErrorMessage ?? e.errorMessage ?? e.message) }));
  const refused = str(b.Status ?? b.status) === '0' || b.success === false;
  if (!details.length && !refused && r.status < 400) return null;
  const single = obj(b.error).message ?? b.message ?? b.Message;
  return { codes: details.map((d) => d.code).filter(Boolean), message: details.map((d) => [d.code, d.text].filter(Boolean).join(': ')).join('; ') || str(single) || `The GSP answered ${r.status}` };
}

/** A failure as the job sees it: retryable when the GSP or the portal is down, busy or slow; final when it refused the data or the account. */
export function mapFailure(status: number, f: GspFailure): GspError {
  const down = status === 408 || status === 425 || status === 429 || status >= 500 || f.codes.some((c) => BUSY_CODES.has(c));
  const account = status === 401 || status === 403;
  return new GspError(account ? `The GSP refused the account: ${f.message}` : f.message, down && !account, { status, codes: f.codes });
}

// ---------------------------------------------------------------- transport and token cache

const MAX_ANSWER = 2 * 1024 * 1024;
/** HTTPS through Node's fetch: no redirect is followed (a redirect could send the credentials elsewhere). */
export const fetchTransport: GspTransport = async (r, timeoutMs) => {
  let res: Response;
  try {
    res = await fetch(r.url, { method: r.method, headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...r.headers }, body: r.body, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    throw new GspError((e as Error).name === 'TimeoutError' ? `The GSP did not answer in ${Math.round(timeoutMs / 1000)} seconds` : 'The GSP could not be reached', true);
  }
  const text = (await res.text()).slice(0, MAX_ANSWER);
  try { return { status: res.status, body: text ? JSON.parse(text) : {} }; } catch { return { status: res.status, body: { message: `The GSP answered ${res.status} with something that is not JSON` } }; }
};

/** Sign-in tokens in memory, never in the database or a log. One sign-in runs at a time for each account. */
export class TokenCache {
  private readonly tokens = new Map<string, GspToken>();
  private readonly running = new Map<string, Promise<GspToken>>();
  constructor(private readonly skewMs = 120_000, private readonly now = () => Date.now()) {}
  /** The key never holds a secret in clear: a changed password gives another key, so an old token is not used with it. */
  static key(company: string, s: GspSettings, c: GspCredentials, gstin: string) { return createHash('sha256').update([company, s.provider, s.baseUrl, c.username, c.password, c.clientId, c.clientSecret, gstin].join('\u0000')).digest('hex'); }
  async get(key: string, signIn: () => Promise<GspToken>): Promise<GspToken> {
    const have = this.tokens.get(key);
    if (have && have.expiresAt - this.skewMs > this.now()) return have;
    const busy = this.running.get(key);
    if (busy) return busy;
    const p = signIn().then((t) => { this.tokens.set(key, t); return t; }).finally(() => this.running.delete(key));
    this.running.set(key, p);
    return p;
  }
  drop(key: string) { this.tokens.delete(key); }
}
const sharedTokens = new TokenCache();

// ---------------------------------------------------------------- the adapter

export class HttpGspAdapter implements GspAdapter {
  private readonly profile: GspProfile;
  constructor(private readonly company: string, private readonly s: GspSettings, private readonly transport: GspTransport = fetchTransport, private readonly tokens = sharedTokens, profile?: GspProfile, private readonly now = () => Date.now()) {
    const why = gspAddressRefusal(s);
    if (why) throw new GspError(why, false);
    const p = profile ?? GSP_HTTP_PROFILES[s.profile || 'standard'];
    if (!p) throw new GspError(`GSP profile "${s.profile}" is not available`, false);
    this.profile = p;
  }

  private checkCreds(c: GspCredentials) {
    const missing = ([['username', 'username'], ['password', 'password'], ['clientId', 'client ID'], ['clientSecret', 'client secret']] as const).filter(([k]) => !c[k]).map(([, l]) => l);
    if (missing.length) throw new GspError(`The GSP account is not complete: enter the ${missing.join(', ')} in Settings`, false);
  }

  private async send(r: GspRequest, c: GspCredentials, token: GspToken | null) {
    return this.transport(this.profile.sign ? await this.profile.sign(r, c, token) : r, this.s.timeoutSeconds * 1000);
  }

  private token(c: GspCredentials, gstin: string) {
    return this.tokens.get(TokenCache.key(this.company, this.s, c, gstin), async () => {
      const r = await this.send(this.profile.signIn(this.s, c, gstin), c, null);
      const f = failureOf(r);
      if (f) throw mapFailure(r.status, f);
      return this.profile.readToken(r.body, this.now());
    });
  }

  /** A signed-in call; when the GSP says the token is no longer good, it signs in again and repeats the call once. */
  private async call(c: GspCredentials, gstin: string, build: () => Omit<GspRequest, 'headers'>): Promise<GspResponse> {
    this.checkCreds(c);
    for (let again = true; ; again = false) {
      const t = await this.token(c, gstin);
      const r = await this.send({ ...build(), headers: this.profile.headers(this.s, c, gstin, t) }, c, t);
      const f = failureOf(r);
      if (again && (r.status === 401 || f?.codes.some((x) => TOKEN_CODES.has(x)))) { this.tokens.drop(TokenCache.key(this.company, this.s, c, gstin)); continue; }
      return r;
    }
  }

  async generateIrn(p: EinvoicePayload, c: GspCredentials): Promise<IrnResult> {
    const gstin = p.SellerDtls.Gstin;
    const r = await this.call(c, gstin, () => ({ method: 'POST', url: gspAddressOf(this.s, 'generate'), body: JSON.stringify(p) }));
    const f = failureOf(r);
    if (!f) return this.profile.readIrn(r.body);
    // The IRN exists already: an earlier attempt reached the portal and its answer was lost. Read it back.
    const known = f.codes.includes(DUPLICATE_IRN) ? this.duplicateIrn(r.body) : null;
    if (!known) throw mapFailure(r.status, f);
    const found = await this.call(c, gstin, () => ({ method: 'GET', url: `${gspAddressOf(this.s, 'generate')}/irn/${encodeURIComponent(known)}` }));
    const missing = failureOf(found);
    if (missing) throw mapFailure(found.status, missing);
    return this.profile.readIrn(found.body);
  }

  /** The IRN the portal names beside "Duplicate IRN". */
  private duplicateIrn(body: unknown): string | null {
    return /[0-9a-f]{64}/i.exec(JSON.stringify(obj(body).InfoDtls ?? obj(body).infoDtls ?? ''))?.[0] ?? null;
  }

  async cancelIrn(irn: string, reason: string, c: GspCredentials, gstin = ''): Promise<CancelResult> {
    const r = await this.call(c, gstin, () => ({ method: 'POST', url: gspAddressOf(this.s, 'cancel'), body: JSON.stringify({ Irn: irn, CnlRsn: '4', CnlRem: reason.slice(0, 100) }) }));
    const f = failureOf(r);
    if (f) throw mapFailure(r.status, f);
    return this.profile.readCancel(r.body);
  }

  /** Signs in afresh and nothing else: the Test connection button. */
  async testConnection(c: GspCredentials, gstin: string): Promise<void> {
    this.checkCreds(c);
    this.tokens.drop(TokenCache.key(this.company, this.s, c, gstin));
    await this.token(c, gstin);
  }
}
