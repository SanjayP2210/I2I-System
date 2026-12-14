/**
 * Invoice Clearance (gate 2) and Invoice Entry (Phase 2 slice 2d-1). The rules the API and the screens share:
 * invoice types and their series, totals with the round-off, the clearance hard stop, invoice statuses, and how an
 * order moves from Part Execute to Executed (06_FLOWS steps 9 and 10, 08 Invoice Clearance and Invoice Entry).
 */
import { canMoveOrder, OrderStatus } from './statuses';
import { round } from './sales';
import { lineTaxTotals, TaxedDocTotals, TaxedLineInput } from './line-tax';
import { CreditPosition, creditRefusal } from './payables';

/**
 * Invoice types (12 Sales reference 6B "Invoice types seen"). GST_TAX is a goods invoice within the state (CGST and
 * SGST), GST_OGS a goods invoice to another state (IGST); both use the goods series INV. Service invoices use SINV,
 * free-replacement invoices FOC. The number series are company settings (01_DECISIONS #31), one per GSTIN (#36).
 */
export const INVOICE_TYPES = {
  GST_TAX: { name: 'GST Tax Invoice', series: 'INV' },
  GST_OGS: { name: 'GST OGS Invoice (other state)', series: 'INV' },
  GST_SERVICE: { name: 'GST Service Invoice', series: 'SINV' },
  FREE_REPLACEMENT: { name: 'Free Replacement Invoice', series: 'FOC' },
} as const;
export type InvoiceType = keyof typeof INVOICE_TYPES;
export const INVOICE_TYPE_CODES = Object.keys(INVOICE_TYPES) as InvoiceType[];

/** Permission resource and approval document type of an invoice. */
export const INVOICE_DOC = { docType: 'dis.invoice', label: 'Invoice' } as const;
export const INVOICE_CLEARANCE_DOC = { docType: 'ord.invoice_clearance', label: 'Invoice clearance' } as const;

/** Order types whose invoice is a free replacement: no payment step (06_FLOWS, Free replacement). */
export const FREE_REPLACEMENT_ORDER_TYPES: readonly string[] = ['PR_FR', 'PR_WEB_FR'];
export const isFreeReplacementOrder = (orderType: string) => FREE_REPLACEMENT_ORDER_TYPES.includes(orderType);

/** Why this invoice type does not fit the order and the place of supply, or null. */
export function invoiceTypeRefusal(type: InvoiceType, o: { orderType: string; intraState: boolean }): string | null {
  const fr = isFreeReplacementOrder(o.orderType);
  if (fr && type !== 'FREE_REPLACEMENT') return 'A free-replacement order is invoiced on a Free Replacement Invoice';
  if (!fr && type === 'FREE_REPLACEMENT') return 'A Free Replacement Invoice is raised only for a free-replacement order';
  if (type === 'GST_TAX' && !o.intraState) return 'The customer is in another state: use a GST OGS Invoice (IGST)';
  if (type === 'GST_OGS' && o.intraState) return 'The customer is in the branch\'s state: use a GST Tax Invoice (CGST and SGST)';
  return null;
}

// ---------------------------------------------------------------- money

export interface InvoiceTotals extends TaxedDocTotals {
  /** Added to the total to reach the rounded invoice total (between -0.50 and +0.50); 0 when rounding is off. */
  roundOff: number;
  /** Grand total plus round-off: what the customer pays. */
  invoiceTotal: number;
}

/** An invoice line: its tax category (01 #41) decides whether the GST rate applies. Absent means Taxable. */
export type InvoiceLineInput = TaxedLineInput;

/**
 * Invoice totals: the shared line tax of every sales document (lineTaxTotals: CGST and SGST at half the rate each,
 * SGST takes the odd paisa; IGST at the full rate across states), then the round-off to the nearest rupee when the company rounds
 * invoice totals (setting invoiceRoundOff). Half a rupee rounds up. A line whose tax category is not Taxable is
 * taxed at 0% and its value goes to nonTaxableTotal, not taxableTotal; the grand total includes both.
 */
export function invoiceTotals(lines: InvoiceLineInput[], intraState: boolean, roundToRupee: boolean): InvoiceTotals {
  const t = lineTaxTotals(lines, intraState);
  const invoiceTotal = roundToRupee ? Math.floor(t.grandTotal + 0.5 + 1e-9) : t.grandTotal;
  return { ...t, roundOff: round(invoiceTotal - t.grandTotal, 2), invoiceTotal: round(invoiceTotal, 2) };
}

// ---------------------------------------------------------------- Invoice Clearance (gate 2)

/**
 * Payment status of an order, set by an authorised user (ord.payment_status.edit) until Phase 4 brings receipts:
 * PENDING nothing confirmed; RECEIVED the payment is received; CREDIT_OK the credit terms are met (within the limit,
 * nothing overdue).
 */
export const PAYMENT_STATUSES = { PENDING: 'Pending', RECEIVED: 'Payment received', CREDIT_OK: 'Credit terms met' } as const;
export type PaymentStatus = keyof typeof PAYMENT_STATUSES;
export const PAYMENT_STATUS_CODES = Object.keys(PAYMENT_STATUSES) as PaymentStatus[];

/** Clearance request statuses: waiting for release, released, or released by an override. */
export const INVOICE_CLEARANCE_STATUSES = { PENDING: 'Pending', RELEASED: 'Released', OVERRIDDEN: 'Released by override' } as const;
export type InvoiceClearanceStatus = keyof typeof INVOICE_CLEARANCE_STATUSES;

/** A credit client buys on credit days; any other is an advance client (pays before invoicing). */
export const isCreditClient = (creditDays: number) => creditDays > 0;

export interface InvoiceClearanceInput {
  orderStatus: OrderStatus;
  orderType: string;
  /** Order Clearance (gate 1) done. */
  orderCleared: boolean;
  creditDays: number;
  /** The manual marker: a labelled fallback since Phase 4a (receipts are the source). */
  paymentStatus: PaymentStatus;
  /** Phase 4a: what an advance client's order needs (advanceRequired) and what posted receipts cover (allocations and advances). */
  advanceRequired?: number;
  advanceCovered?: number;
  /** Phase 4b: a credit client's overdue bills, what it owes and its limit. Given, it decides a credit client (the CREDIT_OK marker is no longer needed). */
  credit?: CreditPosition;
}

/** What let an order through the payment stop: receipts, the manual marker (fallback), credit terms, or no payment step. */
export type ClearancePaymentBasis = 'RECEIPTS' | 'MANUAL_MARKER' | 'CREDIT_TERMS' | 'NO_PAYMENT_STEP';

/** Receipts cover an advance client's order when what they cover reaches what the order needs. */
export const receiptsCover = (c: Pick<InvoiceClearanceInput, 'advanceRequired' | 'advanceCovered'>) =>
  c.advanceRequired !== undefined && c.advanceCovered !== undefined && Math.round(c.advanceCovered * 100) >= Math.round(c.advanceRequired * 100);

/** The basis a release would use (null while the payment stop holds). */
export function clearancePaymentBasis(c: InvoiceClearanceInput): ClearancePaymentBasis | null {
  if (isFreeReplacementOrder(c.orderType)) return 'NO_PAYMENT_STEP';
  if (isCreditClient(c.creditDays)) {
    if (c.credit) return creditRefusal(c.credit) ? null : 'CREDIT_TERMS';
    return c.paymentStatus === 'PENDING' ? null : 'CREDIT_TERMS';
  }
  if (receiptsCover(c)) return 'RECEIPTS';
  return c.paymentStatus === 'RECEIVED' ? 'MANUAL_MARKER' : null;
}

/**
 * Why Invoice Clearance refuses to release an order (the hard stop), or null. The order must be live (authorised or
 * part executed) and cleared at gate 1. An advance client must have paid (RECEIVED); a credit client must meet its
 * credit terms (CREDIT_OK, or RECEIVED). A free-replacement order has no payment step. Only an override
 * (ord.invoice_clearance.override, with a reason) passes the payment stop; the other checks always apply.
 */
export function invoiceClearanceRefusal(c: InvoiceClearanceInput, opts: { override?: boolean } = {}): { code: string; message: string } | null {
  if (c.orderStatus !== 'A' && c.orderStatus !== 'PE') return { code: 'ORDER_NOT_LIVE', message: 'Only an authorised or part-executed order is cleared for invoicing (not held, cancelled or executed)' };
  if (!c.orderCleared) return { code: 'ORDER_NOT_CLEARED', message: 'The order has not passed Order Clearance (gate 1)' };
  if (opts.override || isFreeReplacementOrder(c.orderType)) return null;
  if (isCreditClient(c.creditDays)) {
    // 4b: overdue open bills or the credit limit decide (a hard stop only the override passes).
    if (c.credit) return creditRefusal(c.credit);
    return c.paymentStatus === 'PENDING'
      ? { code: 'CREDIT_TERMS_NOT_MET', message: `Credit client (${c.creditDays} days): the credit terms are not confirmed as met` }
      : null;
  }
  // Phase 4a: posted receipts (allocated to the order's bills or held as its advance) are the source; the manual marker
  // stays as a labelled fallback, audited when set.
  if (receiptsCover(c) || c.paymentStatus === 'RECEIVED') return null;
  const covered = c.advanceRequired !== undefined ? `: receipts cover ${(c.advanceCovered ?? 0).toFixed(2)} of the ${c.advanceRequired.toFixed(2)} needed` : '';
  return { code: 'PAYMENT_NOT_RECEIVED', message: `Advance client: the payment is not received${covered}` };
}

// ---------------------------------------------------------------- Invoice Entry

export const INVOICE_STATUSES = ['DR', 'SB', 'AU', 'RJ', 'CN'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];
export const INVOICE_STATUS_LABEL: Record<InvoiceStatus, string> = { DR: 'Draft', SB: 'Submitted', AU: 'Issued', RJ: 'Rejected', CN: 'Cancelled' };
export const INVOICE_ACTIONS = ['edit', 'submit', 'approve', 'reject', 'cancel'] as const;
export type InvoiceAction = (typeof INVOICE_ACTIONS)[number];
export const INVOICE_REASON_ACTIONS: readonly InvoiceAction[] = ['reject', 'cancel'];

/**
 * Why an action is not allowed on an invoice in this status, or null. Draft and rejected invoices are changed and
 * submitted; a submitted one is approved (numbered and issued) or rejected; any invoice not cancelled may be
 * cancelled with a reason (an issued one only while its order is not executed: see invoiceCancelRefusal).
 */
export function invoiceActionRefusal(status: InvoiceStatus, action: InvoiceAction): string | null {
  const is = `Invoice is ${INVOICE_STATUS_LABEL[status]}`;
  switch (action) {
    case 'edit': case 'submit': return status === 'DR' || status === 'RJ' ? null : `${is}: only a draft or rejected invoice is changed or submitted`;
    case 'approve': case 'reject': return status === 'SB' ? null : `${is}: only a submitted invoice is approved or rejected`;
    case 'cancel': return status === 'CN' ? `${is} already` : null;
  }
}

/** An issued invoice is cancelled only while its order is not yet executed (E cannot move back; Phase 4 brings credit notes). */
export function invoiceCancelRefusal(invoiceStatus: InvoiceStatus, orderStatus: OrderStatus): string | null {
  return invoiceStatus === 'AU' && orderStatus !== 'A' && orderStatus !== 'PE' ? 'The order is executed or closed: an issued invoice is reversed by a credit note (Phase 4)' : null;
}

/** Quantity of an order line still free to invoice: ordered less what other live invoices hold. */
export const invoiceablePending = (ordered: number, invoiced: number) => Math.max(0, round(ordered - invoiced, 4));

/** Why an invoice line quantity is refused, or null. */
export function invoiceQtyRefusal(qty: number, pending: number): string | null {
  if (!(qty > 0)) return 'Invoice a positive quantity';
  return qty > pending ? `Only ${pending} is left to invoice on this line` : null;
}

/**
 * The order statuses an issued invoice moves the order through, using only allowed transitions: the first invoice
 * moves A to PE; when every line is fully invoiced the order moves PE to E (A, PE, E in one step when one invoice
 * covers the whole order). Empty when the order stays where it is.
 */
export function orderStatusAfterInvoice(status: OrderStatus, fullyInvoiced: boolean): OrderStatus[] {
  const path: OrderStatus[] = [];
  let s = status;
  if (s === 'A' && canMoveOrder('A', 'PE')) { path.push('PE'); s = 'PE'; }
  if (fullyInvoiced && s === 'PE' && canMoveOrder('PE', 'E')) path.push('E');
  return path;
}
