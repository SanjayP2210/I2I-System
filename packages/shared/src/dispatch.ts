/**
 * Dispatch Challan, dispatch serial numbers and the e-invoice / e-way bill jobs (Phase 2 slice 2d-2). The rules the
 * API and the screens share (06_FLOWS steps 10 and 11, 08 Dispatch Challan and Dispatch Sr. No., 10 Dispatch Challan,
 * 01_DECISIONS #8 and #10).
 */
import { round } from './sales';

// ---------------------------------------------------------------- Dispatch Challan

/** Permission resource and approval document type of a challan; its number series. */
export const CHALLAN_DOC = { docType: 'dis.challan', label: 'Dispatch challan', series: 'DC' } as const;

/**
 * Challan types (10 Dispatch Challan). AGAINST_ORDER takes order lines from an order released by Invoice Clearance and
 * can become its invoice; SAMPLE, RETURNABLE and REPAIR_RETURN send goods out without a sale.
 */
export const CHALLAN_TYPES = {
  AGAINST_ORDER: 'Against order',
  SAMPLE: 'Sample',
  RETURNABLE: 'Returnable',
  REPAIR_RETURN: 'Repair return',
} as const;
export type ChallanType = keyof typeof CHALLAN_TYPES;
export const CHALLAN_TYPE_CODES = Object.keys(CHALLAN_TYPES) as ChallanType[];

export const CHALLAN_STATUSES = ['DR', 'SB', 'AU', 'RJ', 'CN'] as const;
export type ChallanStatus = (typeof CHALLAN_STATUSES)[number];
export const CHALLAN_STATUS_LABEL: Record<ChallanStatus, string> = { DR: 'Draft', SB: 'Submitted', AU: 'Issued', RJ: 'Rejected', CN: 'Cancelled' };
export const CHALLAN_ACTIONS = ['edit', 'submit', 'approve', 'reject', 'cancel'] as const;
export type ChallanAction = (typeof CHALLAN_ACTIONS)[number];
export const CHALLAN_REASON_ACTIONS: readonly ChallanAction[] = ['reject', 'cancel'];

/**
 * Why an action is not allowed on a challan, or null. Draft and rejected challans are changed and submitted; a
 * submitted one is approved (numbered and issued) or rejected; any challan not cancelled may be cancelled with a reason,
 * but not while a live invoice is made from it (cancel the invoice first).
 */
export function challanActionRefusal(status: ChallanStatus, action: ChallanAction, hasLiveInvoice = false): string | null {
  const is = `Challan is ${CHALLAN_STATUS_LABEL[status]}`;
  switch (action) {
    case 'edit': case 'submit': return status === 'DR' || status === 'RJ' ? null : `${is}: only a draft or rejected challan is changed or submitted`;
    case 'approve': case 'reject': return status === 'SB' ? null : `${is}: only a submitted challan is approved or rejected`;
    case 'cancel':
      if (status === 'CN') return `${is} already`;
      return hasLiveInvoice ? 'An invoice is made from this challan: cancel the invoice first' : null;
  }
}

/** Why an issued challan cannot become an invoice, or null: only an issued challan against an order, once. */
export function challanToInvoiceRefusal(c: { status: ChallanStatus; challanType: ChallanType; hasLiveInvoice: boolean }): string | null {
  if (c.challanType !== 'AGAINST_ORDER') return 'Only a challan against an order is invoiced';
  if (c.status !== 'AU') return `Challan is ${CHALLAN_STATUS_LABEL[c.status]}: only an issued challan is invoiced`;
  return c.hasLiveInvoice ? 'This challan already has an invoice' : null;
}

/**
 * Why an invoice is refused for its challan link, or null (01 #8: the tenant setting challanRequiredBeforeInvoice).
 * With the setting on, every goods invoice comes from an issued challan.
 */
export function invoiceChallanRefusal(challanRequired: boolean, hasChallan: boolean): string | null {
  return challanRequired && !hasChallan ? 'This company dispatches on a challan first: make the invoice from an issued challan' : null;
}

// ---------------------------------------------------------------- challan returns (5e)

/** Challans whose goods are expected back: returnable ones, and samples lent to a customer. */
export const RETURNABLE_CHALLAN_TYPES: readonly ChallanType[] = ['RETURNABLE', 'SAMPLE'];
export const isReturnableChallan = (type: string): boolean => (RETURNABLE_CHALLAN_TYPES as readonly string[]).includes(type);

/** A returnable challan names the date its goods are expected back; a sample may; no other challan does. */
export function challanReturnDateRefusal(type: string, docDate: string, expected?: string | null): string | null {
  if (!isReturnableChallan(type)) return expected ? 'Only a returnable or sample challan has an expected return date' : null;
  if (!expected) return type === 'RETURNABLE' ? 'A returnable challan needs the date the goods are expected back' : null;
  return expected.slice(0, 10) < docDate.slice(0, 10) ? 'The expected return date must be on or after the challan date' : null;
}

export const CHALLAN_RETURN_STATES = { PENDING: 'Out', OVERDUE: 'Overdue', RETURNED: 'Returned' } as const;
export type ChallanReturnState = keyof typeof CHALLAN_RETURN_STATES;
/** Where the goods of an issued challan line stand on a date. */
export function challanReturnState(l: { qty: number; returned: number; expected: string | null }, today: string): ChallanReturnState {
  if (Math.round((l.qty - l.returned) * 10_000) <= 0) return 'RETURNED';
  return l.expected && l.expected.slice(0, 10) < today ? 'OVERDUE' : 'PENDING';
}

/** Why goods cannot come back on a challan line, or null: within what is out, and its serial numbers named. */
export function challanReturnRefusal(i: { qty: number; out: number; serialsOut: number; serialsNamed: number }): string | null {
  if (!(i.qty > 0)) return 'Enter a positive quantity';
  if (i.qty > i.out) return `Only ${i.out} is still out`;
  if (i.serialsNamed > i.qty) return 'More serial numbers are named than the quantity that comes back';
  // Units without a serial number may come back unnamed; the rest must be named.
  const plain = Math.max(0, i.out - i.serialsOut);
  return i.qty - i.serialsNamed > plain ? 'Name the serial numbers that come back' : null;
}

// ---------------------------------------------------------------- dispatch serial numbers

/** Longest serial number kept. */
export const SERIAL_NO_MAX = 60;

/**
 * Serial numbers typed or scanned for one line: one per line or separated by commas, trimmed, in capitals. Returns
 * the clean list and the problems (too long, repeated in the same entry).
 */
export function parseSerials(input: string | readonly string[]): { serials: string[]; problems: string[] } {
  const raw = (typeof input === 'string' ? input.split(/[\n,]/) : [...input]).map((s) => s.trim().toUpperCase()).filter(Boolean);
  const serials: string[] = [];
  const problems: string[] = [];
  for (const s of raw) {
    if (s.length > SERIAL_NO_MAX) problems.push(`${s.slice(0, 20)}… is longer than ${SERIAL_NO_MAX} characters`);
    else if (serials.includes(s)) problems.push(`${s} is entered twice`);
    else serials.push(s);
  }
  return { serials, problems };
}

/** Why a line cannot take this many serial numbers, or null: never more serials than the quantity dispatched. */
export function serialCountRefusal(count: number, qty: number): string | null {
  return count > Math.floor(round(qty, 4) + 1e-9) ? `${count} serial numbers for a quantity of ${qty}: at most one per unit` : null;
}

// ---------------------------------------------------------------- e-invoice and e-way bill (GSP)

/** Permission resource of the e-invoice jobs: view the status, create = queue or retry, cancel = cancel the IRN. */
export const EINVOICE_DOC = { docType: 'dis.einvoice', label: 'E-invoice' } as const;

/**
 * GSP providers a company may pick in Settings. The FAKE ones answer without a network call, for development and the
 * tests; the API refuses them in production. Real providers plug in behind the same adapter interface.
 */
export const GSP_PROVIDERS = {
  FAKE: { name: 'Test provider: always succeeds', test: true },
  FAKE_FAIL: { name: 'Test provider: always fails (retry test)', test: true },
  /** 6c: a real GSP over HTTPS, with the addresses and account of the company's contract. */
  HTTP: { name: 'GSP over HTTPS (address and account from your GSP)', test: false },
} as const;
export type GspProvider = keyof typeof GSP_PROVIDERS;
export const GSP_PROVIDER_CODES = Object.keys(GSP_PROVIDERS) as GspProvider[];
export const isGspProvider = (v: string): v is GspProvider => Object.prototype.hasOwnProperty.call(GSP_PROVIDERS, v);

/** E-invoice state on an invoice. NOT_REQUIRED: the GSP is off or the bill-to party has no GSTIN (B2C). */
export const EINVOICE_STATUSES = {
  NOT_REQUIRED: 'Not required',
  PENDING: 'IRN pending',
  GENERATED: 'IRN generated',
  FAILED: 'IRN failed',
  CANCEL_PENDING: 'IRN cancel pending',
  CANCELLED: 'IRN cancelled',
  CANCEL_FAILED: 'IRN cancel failed',
} as const;
export type EinvoiceStatus = keyof typeof EINVOICE_STATUSES;
export const EINVOICE_STATUS_CODES = Object.keys(EINVOICE_STATUSES) as EinvoiceStatus[];
/** The pending-IRN list: issued invoices still waiting for, or failed to get, their IRN or its cancellation. */
export const EINVOICE_OPEN: readonly EinvoiceStatus[] = ['PENDING', 'FAILED', 'CANCEL_PENDING', 'CANCEL_FAILED'];

/** One job in int_einvoice_log. */
export const EINVOICE_OPERATIONS = { GENERATE: 'Generate IRN and e-way bill', CANCEL: 'Cancel IRN' } as const;
export type EinvoiceOperation = keyof typeof EINVOICE_OPERATIONS;
export const EINVOICE_JOB_STATUSES = { QUEUED: 'Queued', RUNNING: 'Running', SUCCESS: 'Done', FAILED: 'Failed', SKIPPED: 'Skipped' } as const;
export type EinvoiceJobStatus = keyof typeof EINVOICE_JOB_STATUSES;

/** The GSP part of the company settings (non-secret; credentials are stored encrypted apart, never in settings). */
export interface GspSettings {
  provider: string;
  username: string;
  enabled: boolean;
  /** Attempts per job before it is marked failed (a user may then retry). */
  maxAttempts: number;
  /** Hours after generation within which the GST portal allows an IRN to be cancelled. */
  irnCancelHours: number;
  /** 6c, for provider HTTP: the GSP's web address, its paths (blank: the government API's), its profile and the time to wait for an answer. */
  baseUrl: string; authPath: string; generatePath: string; cancelPath: string; profile: string; timeoutSeconds: number;
}
export const DEFAULT_GSP: GspSettings = { provider: '', username: '', enabled: false, maxAttempts: 3, irnCancelHours: 24, baseUrl: '', authPath: '', generatePath: '', cancelPath: '', profile: 'standard', timeoutSeconds: 30 };
/** The company's GSP settings over the defaults (older companies saved fewer fields). */
export const gspSettingsOf = (s: Partial<GspSettings> | null | undefined): GspSettings => ({ ...DEFAULT_GSP, ...(s ?? {}) });

/** An issued invoice needs an IRN when the company uses a GSP and the bill-to party is GST registered (B2B). */
export const einvoiceRequired = (gsp: Pick<GspSettings, 'enabled' | 'provider'>, partyGstin: string | null | undefined): boolean =>
  gsp.enabled && !!gsp.provider && !!partyGstin?.trim();

/**
 * What a job does after a failed attempt: RETRY while attempts remain and the error may pass (network, timeout,
 * provider down); FAILED on the last attempt or when the GSP rejected the data (retrying cannot help).
 */
export function jobAfterFailure(attempt: number, maxAttempts: number, retryable: boolean): 'RETRY' | 'FAILED' {
  return retryable && attempt < maxAttempts ? 'RETRY' : 'FAILED';
}

/** The job a retry queues for this e-invoice state, or null when there is nothing to retry. */
export function einvoiceRetryOperation(invoiceStatus: string, status: EinvoiceStatus): EinvoiceOperation | null {
  if (status === 'FAILED' && invoiceStatus === 'AU') return 'GENERATE';
  if (status === 'CANCEL_FAILED') return 'CANCEL';
  return null;
}

/** Why a retry is refused, or null. */
export function einvoiceRetryRefusal(invoiceStatus: string, status: EinvoiceStatus): string | null {
  return einvoiceRetryOperation(invoiceStatus, status) ? null : `E-invoice is ${EINVOICE_STATUSES[status]}: only a failed job is retried`;
}

/** Why an IRN can no longer be cancelled on the GST portal, or null: only within the window after it was generated. */
export function irnCancelRefusal(generatedAt: Date | string, now: Date, windowHours: number): string | null {
  const age = (now.getTime() - new Date(generatedAt).getTime()) / 3_600_000;
  return age > windowHours ? `The IRN was generated more than ${windowHours} hours ago: the GST portal no longer cancels it; issue a credit note (Phase 4)` : null;
}
