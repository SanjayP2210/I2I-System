import { createHash } from 'crypto';
import { GSP_PROVIDERS, GspSettings, isGspProvider } from '@erp/shared';
import { HttpGspAdapter } from './http-gsp.adapter';
import { isStaging, STAGING_PROVIDER_REFUSAL } from '../common/runtime';

/**
 * The GSP adapter (01 #10): one interface for every GST Suvidha Provider. Each company picks its provider in Settings
 * and enters its own credentials; a real provider is one more class behind this interface. The adapter gets the
 * credentials only as an argument at call time and must never put them in what it returns or throws.
 */
export interface GspCredentials { username: string; password: string; clientId: string; clientSecret: string }

/** What is sent to the GSP: the invoice in the e-invoice schema shape (no credentials). Logged as the request. */
export interface EinvoicePayload {
  Version: '1.1';
  TranDtls: { TaxSch: 'GST'; SupTyp: 'B2B' };
  /** INV: a sales invoice; CRN: a credit note (4c-1), with the invoice it reduces in RefDtls. */
  DocDtls: { Typ: 'INV' | 'CRN'; No: string; Dt: string };
  SellerDtls: { Gstin: string };
  BuyerDtls: { Gstin: string; LglNm: string; Pos: string };
  ItemList: { SlNo: string; HsnCd: string; Qty: number; UnitPrice: number; AssAmt: number; GstRt: number; IgstAmt: number; CgstAmt: number; SgstAmt: number; TotItemVal: number }[];
  ValDtls: { AssVal: number; CgstVal: number; SgstVal: number; IgstVal: number; RndOffAmt: number; TotInvVal: number };
  /** A credit note's preceding invoice (number and date). */
  RefDtls?: { PrecDocDtls: { InvNo: string; InvDt: string }[] };
  /** Present when the invoice carries transport details: the e-way bill is generated with the IRN. */
  EwbDtls?: { TransName?: string; TransId?: string; TransMode?: string; VehNo?: string; TransDocNo?: string; TransDocDt?: string };
}

export interface IrnResult { irn: string; ackNo: string; ackDate: string; signedQr: string; ewayNo?: string; ewayDate?: string; ewayValidUntil?: string; raw: unknown }
export interface CancelResult { cancelDate: string; raw: unknown }

/** A failed call. `retryable`: the network or the provider failed and a later attempt may pass; false: the GSP refused the data. */
export class GspError extends Error {
  constructor(message: string, readonly retryable: boolean, /** The GSP's own answer: HTTP status and error codes (6c, kept in int_einvoice_log). */ readonly answer?: { status: number; codes: string[] }) { super(message); }
}

export interface GspAdapter {
  generateIrn(payload: EinvoicePayload, creds: GspCredentials): Promise<IrnResult>;
  /** `gstin`: the seller's, which the GSP signs in for. */
  cancelIrn(irn: string, reason: string, creds: GspCredentials, gstin?: string): Promise<CancelResult>;
  /** Signs in and nothing else (6c: the Test connection button). */
  testConnection(creds: GspCredentials, gstin: string): Promise<void>;
}

const digits = (seed: string, n: number) => BigInt(`0x${createHash('sha256').update(seed).digest('hex').slice(0, 15)}`).toString().padStart(n, '1').slice(0, n);

/**
 * Test provider for development and the tests: answers at once without a network call. FAKE always succeeds with an
 * IRN (64 hex characters, stable for the same seller, number and date), a 15-digit acknowledgement, a signed QR text
 * and, with transport details, a 12-digit e-way bill valid for a day. FAKE_FAIL always fails as if the GSP were down.
 */
export class FakeGspAdapter implements GspAdapter {
  constructor(private readonly fail = false) {}

  async generateIrn(p: EinvoicePayload, _creds?: GspCredentials): Promise<IrnResult> {
    if (this.fail) throw new GspError('GSP not reachable (test provider FAKE_FAIL)', true);
    if (!p.BuyerDtls.Gstin) throw new GspError('Buyer GSTIN is required for an e-invoice', false);
    const seed = `${p.SellerDtls.Gstin}|${p.DocDtls.No}|${p.DocDtls.Dt}`;
    const irn = createHash('sha256').update(seed).digest('hex');
    const now = new Date();
    const ackNo = digits(`ack|${seed}`, 15);
    const signedQr = Buffer.from(JSON.stringify({ SellerGstin: p.SellerDtls.Gstin, BuyerGstin: p.BuyerDtls.Gstin, DocNo: p.DocDtls.No, DocDt: p.DocDtls.Dt, TotInvVal: p.ValDtls.TotInvVal, Irn: irn, IrnDt: now.toISOString() })).toString('base64');
    const eway = p.EwbDtls ? { ewayNo: digits(`ewb|${seed}`, 12), ewayDate: now.toISOString(), ewayValidUntil: new Date(now.getTime() + 86_400_000).toISOString() } : {};
    return { irn, ackNo, ackDate: now.toISOString(), signedQr, ...eway, raw: { Irn: irn, AckNo: ackNo, Status: 'ACT', test: true } };
  }

  async cancelIrn(irn: string, _reason?: string, _creds?: GspCredentials): Promise<CancelResult> {
    if (this.fail) throw new GspError('GSP not reachable (test provider FAKE_FAIL)', true);
    const cancelDate = new Date().toISOString();
    return { cancelDate, raw: { Irn: irn, CancelDate: cancelDate, test: true } };
  }

  async testConnection(): Promise<void> {
    if (this.fail) throw new GspError('GSP not reachable (test provider FAKE_FAIL)', true);
  }
}

/**
 * The adapter for a company's provider. Test providers are refused in production. Throws a GspError that is not
 * retryable when the provider is unknown, so the job fails at once with a clear message.
 */
export function gspAdapterFor(provider: string, real?: { company: string; settings: GspSettings }, env = process.env.NODE_ENV): GspAdapter {
  if (!isGspProvider(provider)) throw new GspError(`GSP provider "${provider || '(none)'}" is not available: choose one in Settings`, false);
  // Staging (APP_ENV=staging): only the test providers, whatever the company chose.
  if (!GSP_PROVIDERS[provider].test && isStaging()) throw new GspError(STAGING_PROVIDER_REFUSAL, false);
  if (GSP_PROVIDERS[provider].test && env === 'production' && !isStaging()) throw new GspError(`${provider} is a test provider and is not used in production`, false);
  if (provider === 'HTTP') {
    if (!real) throw new GspError('The GSP settings are missing', false);
    return new HttpGspAdapter(real.company, real.settings);
  }
  return new FakeGspAdapter(provider === 'FAKE_FAIL');
}

/** An error message safe to store and show: the credentials blanked out, at most 500 characters. */
export function safeError(e: unknown, creds?: Partial<GspCredentials>): string {
  let msg = e instanceof Error ? e.message : String(e);
  for (const v of [creds?.password, creds?.clientSecret, creds?.clientId]) if (v && v.length >= 3) msg = msg.split(v).join('***');
  return msg.slice(0, 500);
}
