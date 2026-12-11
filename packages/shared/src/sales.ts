/**
 * Sales documents (Phase 2a): quotation and proforma invoice. The rules every screen and the API share:
 * which action each status allows, and how lines and totals are worked out (06_FLOWS, 08 Sales, 12 Sales reference).
 */
import { DocStatus } from './statuses';

/** Statuses a quotation or proforma uses (06 common set, without Checked). */
export const SALES_DOC_STATUSES = ['DR', 'SB', 'AU', 'RJ', 'CL', 'CN'] as const satisfies readonly DocStatus[];
export type SalesDocStatus = (typeof SALES_DOC_STATUSES)[number];

export type SalesDocKind = 'quotation' | 'proforma';
/** Permission resource, approval document type and number series of each kind. */
export const SALES_DOCS = {
  quotation: { docType: 'sal.quotation', series: 'QT', label: 'Quotation' },
  proforma: { docType: 'sal.proforma', series: 'PRO', label: 'Proforma invoice' },
} as const;

export const SALES_ACTIONS = ['edit', 'submit', 'approve', 'reject', 'cancel', 'close', 'accept', 'revise'] as const;
export type SalesAction = (typeof SALES_ACTIONS)[number];

/** Business terms offered on a new quotation (12 Sales reference 3.2); the wording is free text. */
export const DEFAULT_BUSINESS_TERMS = ['Price', 'Packing', 'GST', 'Delivery', 'Payment terms', 'Freight', 'Insurance', 'Installation and commissioning', 'Validity'] as const;

export interface SalesDocState {
  kind: SalesDocKind;
  status: SalesDocStatus;
  /** Quotation: the customer accepted it (event quotation.accepted). */
  acceptedAt?: Date | string | null;
}

/**
 * Why an action is not allowed in this state, or null when it is. Status moves only through these steps:
 * Draft -> Submitted -> Authorised (or Rejected, which can be edited and submitted again); Cancelled from any open
 * status with a reason; Closed from Authorised. A quotation is accepted once authorised, and revised (new revision,
 * back to Draft, same number) when authorised but not yet accepted, or rejected.
 */
export function salesActionRefusal(d: SalesDocState, action: SalesAction): string | null {
  const s = d.status;
  const label = SALES_DOCS[d.kind].label;
  const only = (ok: SalesDocStatus[], what: string) => (ok.includes(s) ? null : `${label} is ${STATUS_LABEL[s]}: ${what}`);
  switch (action) {
    case 'edit': return only(['DR', 'RJ'], 'only a draft or a rejected one can be changed');
    case 'submit': return only(['DR', 'RJ'], 'only a draft or a rejected one can be submitted');
    case 'approve': case 'reject': return only(['SB'], 'only a submitted one can be approved or rejected');
    case 'cancel': return d.acceptedAt ? `${label} was accepted by the customer: it cannot be cancelled` : only(['DR', 'SB', 'AU', 'RJ'], 'it is already closed or cancelled');
    case 'close': return only(['AU'], 'only an authorised one can be closed');
    case 'accept':
      if (d.kind !== 'quotation') return 'Only a quotation is accepted by the customer';
      if (d.acceptedAt) return 'The customer has already accepted this quotation';
      return only(['AU'], 'only an authorised quotation can be accepted');
    case 'revise':
      if (d.kind !== 'quotation') return 'Only a quotation has revisions';
      if (d.acceptedAt) return 'The customer has accepted this quotation: it cannot be revised';
      return only(['AU', 'RJ'], 'only an authorised or rejected quotation can be revised');
  }
}

export const STATUS_LABEL: Record<SalesDocStatus, string> = { DR: 'Draft', SB: 'Submitted', AU: 'Authorised', RJ: 'Rejected', CL: 'Closed', CN: 'Cancelled' };

/** Actions that need a reason. */
export const REASON_ACTIONS: readonly SalesAction[] = ['reject', 'cancel'];

/** A quotation number with its revision: QT/00001/2627 R1 (no suffix for the first). */
export const withRevision = (docNo: string, revision: number) => (revision > 0 ? `${docNo} R${revision}` : docNo);

// ---------------------------------------------------------------- totals

export interface LineInput { qty: number; listRate: number; discPct?: number; gstRate: number; costPrice?: number }
export interface LineTotals { rate: number; amount: number; cgstAmount: number; sgstAmount: number; igstAmount: number; margin: number | null }
export interface DocTotals {
  subTotal: number; discountTotal: number; taxableTotal: number;
  cgstTotal: number; sgstTotal: number; igstTotal: number; taxTotal: number; grandTotal: number;
}

/** Rounds half away from zero to the given places, without binary-float surprises (1.005 -> 1.01). */
export function round(n: number, places: number): number {
  // Shift by the decimal exponent (not by multiplying) so 1.005 rounds as written.
  const v = Number(Math.round(Number(`${Math.abs(n)}e${places}`)) + `e-${places}`);
  return Math.sign(n) * v || 0;
}

/**
 * One line: rate = list rate less the discount (4 places); amount = qty x rate (2 places); GST on the amount at the
 * line's rate: CGST and SGST half each within the state (SGST takes the odd paisa), IGST across states.
 */
export function lineTotals(l: LineInput, intraState: boolean): LineTotals {
  const rate = round(l.listRate * (1 - (l.discPct ?? 0) / 100), 4);
  const amount = round(l.qty * rate, 2);
  const gst = round(amount * l.gstRate / 100, 2);
  // CGST is the lower half to the paisa; SGST takes the odd paisa, so the two always add up to the GST.
  const cgst = intraState ? Math.floor(round(gst * 100, 0) / 2) / 100 : 0;
  return {
    rate, amount,
    cgstAmount: cgst,
    sgstAmount: intraState ? round(gst - cgst, 2) : 0,
    igstAmount: intraState ? 0 : gst,
    margin: l.costPrice === undefined ? null : round((rate - l.costPrice) * l.qty, 2),
  };
}

/** Document totals: the sum of the lines (tax per line, so the totals match the lines exactly). */
export function docTotals(lines: LineInput[], intraState: boolean): DocTotals {
  const t = { subTotal: 0, discountTotal: 0, taxableTotal: 0, cgstTotal: 0, sgstTotal: 0, igstTotal: 0, taxTotal: 0, grandTotal: 0 };
  for (const l of lines) {
    const x = lineTotals(l, intraState);
    t.subTotal += round(l.qty * l.listRate, 2);
    t.taxableTotal += x.amount;
    t.cgstTotal += x.cgstAmount; t.sgstTotal += x.sgstAmount; t.igstTotal += x.igstAmount;
  }
  for (const k of Object.keys(t) as (keyof DocTotals)[]) t[k] = round(t[k], 2);
  t.discountTotal = round(t.subTotal - t.taxableTotal, 2);
  t.taxTotal = round(t.cgstTotal + t.sgstTotal + t.igstTotal, 2);
  t.grandTotal = round(t.taxableTotal + t.taxTotal, 2);
  return t;
}

/** Days a document has waited, from when it was submitted (My work). */
export const ageInDays = (since: Date | string, now = new Date()) => Math.max(0, Math.floor((now.getTime() - new Date(since).getTime()) / 86_400_000));

/**
 * Why a proforma cannot be raised from this order, or null (01 #39). Only an order of an advance-payment customer
 * gets one: a customer with no credit days, or a payment term that asks for an advance. The order must be live:
 * booked, authorised or part executed (not held, cancelled, executed or closed).
 */
export function proformaFromOrderRefusal(o: { status: string; creditDays: number; advancePct: number }): { code: string; message: string } | null {
  if (!['B', 'A', 'PE'].includes(o.status)) return { code: 'ORDER_NOT_LIVE', message: 'A proforma is raised only from a booked, authorised or part-executed order' };
  if (o.creditDays > 0 && !(o.advancePct > 0)) return { code: 'NOT_ADVANCE_CUSTOMER', message: 'A proforma from an order is for advance-payment customers: this order is on credit with no advance' };
  return null;
}
