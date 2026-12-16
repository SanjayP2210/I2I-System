/**
 * Order Entry, Order Clearance and Order Stock Block (Phase 2b). The rules every screen and the API share: order
 * types, business terms, which action each status allows, clearance and split checks, the tax panel
 * (06_FLOWS, 08 Order Entry, 12 Sales reference Part 1).
 */
import { canMoveOrder, ORDER_STATUSES, OrderStatus } from './statuses';
import { round } from './sales';
import { lineTax, TaxedLineInput } from './line-tax';

/** The 14 order types of the legacy form (12 Sales reference, section 4), with their group. */
export const ORDER_TYPES = {
  PR_STD: { name: 'Product Standard', group: 'Product' },
  PR_CUST: { name: 'Product Customized', group: 'Product' },
  PR_ADD: { name: 'Product Additional Items', group: 'Product' },
  PR_FR: { name: 'Product Free Replacement Items', group: 'Product' },
  PR_DEV: { name: 'Development', group: 'Product' },
  PR_SPARES: { name: 'Order for Spares', group: 'Product' },
  PR_RE: { name: 'Project Own Product', group: 'Project' },
  PR_OTH: { name: 'Project Other', group: 'Project' },
  PR_WEB: { name: 'Project Web Transport', group: 'Project' },
  PR_WEB_ADD: { name: 'Project Web Transport Additional Items', group: 'Project' },
  PR_WEB_FR: { name: 'Project Web Transport Free Replacement Items', group: 'Project' },
  PR_WEB_SS: { name: 'Project Web Transport Short Supply Item', group: 'Project' },
  PR_WEB_SPARES: { name: 'Project Web Transport Spares', group: 'Project' },
  BUS_SUP: { name: 'Business Support', group: 'Service' },
} as const;
export type OrderType = keyof typeof ORDER_TYPES;
export const ORDER_TYPE_CODES = Object.keys(ORDER_TYPES) as OrderType[];

/** The 30 business term types of the legacy dropdown (12 Sales reference, section 4). The wording is free text. */
export const BUSINESS_TERM_TYPES = [
  'Bank Details', 'Bank Details - SGL', 'Consignment Details', 'Currency Fluctuation', 'Custom Tariff Number', 'Delivery',
  'Destination', 'Discount', 'Excise', 'Freight', 'General', 'GST', 'Guarantee', 'Installation and Commissioning Charges',
  'Insurance', 'Order to be placed on our Principal', 'Packing', 'Packing and Forwarding', 'Payment Terms', 'Price',
  'Qty Discount', 'Sales Tax', 'Sales Tax - VAT', 'Sales Tax - Without Form C', 'Scope Of Supply', 'Service Section',
  'Shipping', 'Type Of Service', 'Validity', 'Warranty',
] as const;
export type BusinessTermType = (typeof BUSINESS_TERM_TYPES)[number];
/** A blank order starts with these three rows (12 Sales reference 3.3). */
export const DEFAULT_ORDER_TERMS: readonly BusinessTermType[] = ['Payment Terms', 'Delivery', 'Bank Details'];

/** Permission resource, approval document type and number series of an order. */
export const ORDER_DOC = { docType: 'ord.order', series: 'OP', label: 'Order' } as const;

export const ORDER_ACTIONS = ['edit', 'book', 'approve', 'hold', 'release', 'cancel', 'split', 'clear', 'block', 'plan', 'finish'] as const;
export type OrderAction = (typeof ORDER_ACTIONS)[number];
/** Actions that need a reason. */
export const ORDER_REASON_ACTIONS: readonly OrderAction[] = ['hold', 'cancel'];

/** The status each action moves an order to, when it moves it. Checked against ORDER_TRANSITIONS. */
export const ORDER_ACTION_TARGET: Partial<Record<OrderAction, OrderStatus>> = { approve: 'A', hold: 'H', release: 'A', cancel: 'X', finish: 'F' };

export interface OrderState {
  status: OrderStatus;
  /** Created by an automatic hand-off (quotation.accepted) and not yet booked by a user. */
  draft?: boolean;
  /** Set once it has been authorised (Auth By). */
  authBy?: string | null;
  clearedAt?: Date | string | null;
  planningReleasedAt?: Date | string | null;
}

/**
 * Why an action is not allowed in this state, or null when it is. Status changes follow ORDER_TRANSITIONS only:
 * - edit: a draft, a booked order, or a held one. An authorised order is changed by holding it first: the save keeps
 *   the earlier version as a revision, clears its authorisation and clearance, and it waits (still held) for approval
 *   again, which moves it H to A. An authorised order itself cannot be changed (B is not reachable from A).
 * - book: a draft becomes a booked order waiting for approval.
 * - approve: B to A, or H to A for an order held before it was authorised (the release is its authorisation).
 * - hold, cancel: with a reason, along the allowed transitions; release: H to A for an order already authorised.
 * - split: a booked or authorised order not yet cleared (each child gets its own clearance).
 * - clear: an authorised order, once. block: an authorised order. plan: authorised and cleared, once.
 * - finish: E to F.
 */
export function orderActionRefusal(o: OrderState, action: OrderAction): string | null {
  const s = o.status;
  const is = `Order is ${ORDER_STATUSES[s]}`;
  const to = ORDER_ACTION_TARGET[action];
  if (o.draft && !['edit', 'book', 'cancel'].includes(action)) return 'Order is a draft: book it first';
  if (to && !canMoveOrder(s, to)) return `${is}: it cannot move to ${ORDER_STATUSES[to]}`;
  switch (action) {
    case 'edit':
      return s === 'B' || s === 'H' ? null : `${is}: only a booked or held order can be changed (hold an authorised order to change it)`;
    case 'book': return o.draft && s === 'B' ? null : 'Only a draft order is booked';
    case 'approve':
      if (s === 'H' && o.authBy) return 'Order was authorised before it was held: release it instead';
      return null;
    case 'release':
      return o.authBy ? null : 'Order was held before it was authorised: approve it instead';
    case 'hold': case 'cancel': case 'finish': return null;
    case 'split':
      if (s !== 'B' && s !== 'A') return `${is}: only a booked or authorised order can be split`;
      return o.clearedAt ? 'Order is cleared: split it before clearance, so each part is cleared on its own' : null;
    case 'clear':
      if (s !== 'A') return `${is}: only an authorised order is cleared`;
      return o.clearedAt ? 'Order is already cleared' : null;
    case 'block': return s === 'A' ? null : `${is}: stock is blocked for an authorised order only`;
    case 'plan':
      if (s !== 'A') return `${is}: only an authorised order moves to planning`;
      if (!o.clearedAt) return 'Order is not cleared: Order Clearance must confirm payment terms and the advance first';
      return o.planningReleasedAt ? 'Order is already in planning' : null;
  }
}

/** Statuses in which stock stays blocked; any other status releases the order's blocks. */
export const BLOCKING_STATUSES: readonly OrderStatus[] = ['A', 'PE'];

// ---------------------------------------------------------------- money

/** The advance an order asks for: its percentage of the grand total. */
export const advanceAmount = (grandTotal: number, advancePct: number) => round(grandTotal * advancePct / 100, 2);

export interface ClearanceInput {
  grandTotal: number;
  /** The advance the order asks for. */
  advanceAmount: number;
  paymentTermsConfirmed: boolean;
  advanceReceived: number;
  confirmedAmount: number;
}

/** Why Order Clearance refuses, or null (gate 1: payment terms and the advance confirmed, amount recorded). */
export function clearanceRefusal(c: ClearanceInput): { code: string; message: string } | null {
  if (!c.paymentTermsConfirmed) return { code: 'PAYMENT_TERMS_NOT_CONFIRMED', message: 'Confirm the payment terms with the customer first' };
  // 5b: a free-replacement order is worth nothing to the customer, so there is no amount to confirm.
  if (c.grandTotal > 0 && c.confirmedAmount <= 0) return { code: 'CONFIRMED_AMOUNT_REQUIRED', message: 'Enter the confirmed amount' };
  if (c.confirmedAmount > c.grandTotal) return { code: 'CONFIRMED_ABOVE_TOTAL', message: `The confirmed amount cannot exceed the order total ${c.grandTotal.toFixed(2)}` };
  if (c.advanceReceived < c.advanceAmount) {
    return { code: 'ADVANCE_NOT_RECEIVED', message: `The order asks for an advance of ${c.advanceAmount.toFixed(2)}; ${c.advanceReceived.toFixed(2)} is recorded as received` };
  }
  return null;
}

export interface TaxRow { title: string; rate: number; amount: number }

/**
 * The tax panel: one row per tax and rate, worked out from the lines (one source of tax, 12 Sales reference 5.2 #7).
 * Within the state CGST and SGST at half the rate each; across states IGST at the full rate.
 */
export function taxPanel(lines: TaxedLineInput[], intraState: boolean): TaxRow[] {
  const rows = new Map<string, TaxRow>();
  const add = (title: string, rate: number, amount: number) => {
    if (!amount) return;
    const key = `${title}|${rate}`;
    const r = rows.get(key) ?? { title, rate, amount: 0 };
    r.amount = round(r.amount + amount, 2);
    rows.set(key, r);
  };
  for (const l of lines) {
    const t = lineTax(l, intraState);
    if (intraState) { add('CGST', t.gstRate / 2, t.cgstAmount); add('SGST', t.gstRate / 2, t.sgstAmount); } else add('IGST', t.gstRate, t.igstAmount);
  }
  const order = ['CGST', 'SGST', 'IGST'];
  return [...rows.values()].sort((a, b) => order.indexOf(a.title) - order.indexOf(b.title) || a.rate - b.rate);
}

// ---------------------------------------------------------------- split

export interface SplitLine { id: string; qty: number }
export interface SplitMove { lineId: string; qty: number }

/**
 * Checks a split and returns what stays on the parent: a quantity per line (0 removes the line). Each move names a
 * line of the order once, with a positive quantity no more than the line holds, and the parent keeps at least one line.
 */
export function splitRemainder(lines: SplitLine[], moves: SplitMove[]): { remaining: Record<string, number> } | { error: string } {
  if (!moves.length) return { error: 'Choose at least one line to move to the new order' };
  const remaining: Record<string, number> = Object.fromEntries(lines.map((l) => [l.id, l.qty]));
  const seen = new Set<string>();
  for (const m of moves) {
    if (!(m.lineId in remaining)) return { error: 'A line to move is not on this order' };
    if (seen.has(m.lineId)) return { error: 'Each line may be moved once' };
    seen.add(m.lineId);
    if (!(m.qty > 0)) return { error: 'Move a positive quantity' };
    if (m.qty > remaining[m.lineId]) return { error: `Cannot move ${m.qty}: the line holds ${remaining[m.lineId]}` };
    remaining[m.lineId] = round(remaining[m.lineId] - m.qty, 4);
  }
  if (Object.values(remaining).every((q) => q === 0)) return { error: 'The parent order must keep at least one line' };
  return { remaining };
}

/** A child order's number: the parent's number and its split number (OP/00012/2627-1). */
export const childOrderNo = (parentNo: string, splitNo: number) => `${parentNo}-${splitNo}`;

/** The quantity of a line still free to block: ordered less what is already blocked. */
export const blockablePending = (ordered: number, blocked: number) => Math.max(0, round(ordered - blocked, 4));
