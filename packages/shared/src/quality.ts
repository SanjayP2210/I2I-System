/**
 * QC Inward (goods acceptance memo, GAM), rejection reasons, rejection memos, the return of rejected goods and the
 * buyer's reopen decision (Phase 3e). The rules every screen and the API share (06 Purchase to pay step 5,
 * "QC rejection handling"; 12 Stores "QC Inward form: GAM Header"). Stock moves stay data: a GAM posts through its
 * voucher type (QC, adjusts: out of QC hold, into fresh or rejected stock), a return gate pass through its own (RTV, -1).
 */
import { round } from './sales';
import type { StockType } from './stock';

const r4 = (n: number) => round(n, 4);

// ---------------------------------------------------------------- QC inward (GAM)

/** Approval document type, permission resource and number series of a GAM ({T}/{B}/QC/nnnnn/{FY}). */
export const QC_INWARD_DOC = { docType: 'qc.inward', series: 'QC', label: 'QC inward (GAM)', voucher: 'QC' } as const;
/** Raised after a GAM's approval commits (04 Events): one for the accepted lines, one for the rejected lines. */
export const QC_ACCEPTED = 'qc.accepted';
export const QC_REJECTED = 'qc.rejected';

/** Draft, submitted, authorised (stock moved), rejected, cancelled. */
export const QC_INWARD_STATUSES = ['DR', 'SB', 'AU', 'RJ', 'CN'] as const;
export type QcInwardStatus = (typeof QC_INWARD_STATUSES)[number];
export const QC_INWARD_STATUS_LABEL: Record<QcInwardStatus, string> = { DR: 'Draft', SB: 'Pending authorisation', AU: 'Authorised', RJ: 'Rejected', CN: 'Cancelled' };
/** GAMs whose lines hold GRN quantity under inspection (two GAMs cannot inspect the same goods): every one not cancelled. */
export const LIVE_QC_INWARD_STATUSES: readonly QcInwardStatus[] = ['DR', 'SB', 'AU', 'RJ'];
export const QC_INWARD_ACTIONS = ['edit', 'submit', 'approve', 'reject', 'cancel'] as const;
export type QcInwardAction = (typeof QC_INWARD_ACTIONS)[number];

/** Where inspected goods go: accepted to fresh (usable) stock, rejected to rejected stock in a rejected-stock location. */
export const QC_SOURCE_STOCK_TYPE: StockType = 'QC_HOLD';
export const QC_ACCEPTED_STOCK_TYPE: StockType = 'FRESH';
export const QC_REJECTED_STOCK_TYPE: StockType = 'REJECTED';

/**
 * Why a GAM action is refused, or null. Draft or rejected: edit and submit. Submitted: approve or reject. Cancel:
 * anything not cancelled, but an authorised GAM only while its rejected goods are neither on a return gate pass nor
 * reopened on the PO (the stock reversal also refuses when accepted goods are used).
 */
export function qcInwardActionRefusal(status: QcInwardStatus, action: QcInwardAction, o: { returned?: boolean; reopened?: boolean } = {}): string | null {
  const is = `GAM is ${QC_INWARD_STATUS_LABEL[status]}`;
  const only = (ok: QcInwardStatus[], what: string) => (ok.includes(status) ? null : `${is}: ${what}`);
  switch (action) {
    case 'edit': return only(['DR', 'RJ'], 'only a draft or a rejected GAM can be changed');
    case 'submit': return only(['DR', 'RJ'], 'only a draft or a rejected GAM can be submitted');
    case 'approve': case 'reject': return only(['SB'], 'only a submitted GAM can be approved or rejected');
    case 'cancel':
      if (status === 'AU' && o.returned) return `${is}: its rejected goods are on a return gate pass, so it can no longer be cancelled`;
      if (status === 'AU' && o.reopened) return `${is}: its rejected quantity was reopened on the purchase order, so it can no longer be cancelled`;
      return only(['DR', 'SB', 'AU', 'RJ'], 'it can no longer be cancelled');
  }
}

/** A GAM line's quantities: what is inspected now (accepted + rejected) and what still waits on QC hold after it. */
export const qcInspected = (acceptedQty: number, rejectedQty: number) => r4(acceptedQty + rejectedQty);

/**
 * The accepted and rejected quantity rule of one GAM line. Accepted plus rejected is the quantity inspected (more than
 * zero); neither below zero; a rejection needs a reason from the reason master; and the quantity inspected may not
 * pass what of the GRN line still waits for QC (partial inspection is allowed: the rest stays on QC hold).
 * Returns why the line is refused, or null.
 */
export function qcLineRefusal(l: { acceptedQty: number; rejectedQty: number; reasonId?: string | null; waiting: number }): string | null {
  if (l.acceptedQty < 0 || l.rejectedQty < 0) return 'Accepted and rejected quantities cannot be below zero';
  const inspected = qcInspected(l.acceptedQty, l.rejectedQty);
  if (!(inspected > 0)) return 'Accept or reject some quantity: accepted plus rejected is the quantity inspected';
  if (l.rejectedQty > 0 && !l.reasonId) return 'A rejected quantity needs a reason from the rejection reason list';
  if (inspected > r4(l.waiting)) return `Only ${r4(l.waiting)} of this GRN line waits for QC; ${inspected} cannot be inspected`;
  return null;
}

/** What of a GRN line waits for QC: taken in less what other live GAMs already inspect (drafts too). */
export const qcWaiting = (grnQty: number, onOtherGams: number) => Math.max(0, r4(grnQty - onOtherGams));

/** Totals of a GAM: quantity inspected, accepted and rejected. */
export function qcTotals(lines: readonly { acceptedQty: number; rejectedQty: number }[]) {
  const totalAccepted = r4(lines.reduce((s, l) => s + l.acceptedQty, 0));
  const totalRejected = r4(lines.reduce((s, l) => s + l.rejectedQty, 0));
  return { totalQty: r4(totalAccepted + totalRejected), totalAccepted, totalRejected };
}

/** One stock move of a GAM line: out of QC hold, into fresh (accepted) or rejected stock. */
export interface QcStockMove { stockType: StockType; direction: 1 | -1; qty: number; rejectedLocation: boolean }

/**
 * The stock moves of an authorised GAM line: the quantity inspected leaves QC hold; the accepted quantity becomes fresh
 * (usable) stock in the line's location; the rejected quantity becomes rejected stock in the rejected-stock location.
 * Rejected quantity never becomes usable stock. Moves of zero are left out.
 */
export function qcStockMoves(acceptedQty: number, rejectedQty: number): QcStockMove[] {
  const out: QcStockMove[] = [{ stockType: QC_SOURCE_STOCK_TYPE, direction: -1, qty: qcInspected(acceptedQty, rejectedQty), rejectedLocation: false }];
  if (acceptedQty > 0) out.push({ stockType: QC_ACCEPTED_STOCK_TYPE, direction: 1, qty: r4(acceptedQty), rejectedLocation: false });
  if (rejectedQty > 0) out.push({ stockType: QC_REJECTED_STOCK_TYPE, direction: 1, qty: r4(rejectedQty), rejectedLocation: true });
  return out.filter((m) => m.qty > 0);
}

/**
 * The GRN line's QC quantities from its authorised GAM lines: what was accepted and rejected (for the vendor bill and
 * the debit note of Phase 4) and what still waits for QC.
 */
export function grnQcQuantities(grnQty: number, gamLines: readonly { acceptedQty: number; rejectedQty: number }[]) {
  const accepted = r4(gamLines.reduce((s, l) => s + l.acceptedQty, 0));
  const rejected = r4(gamLines.reduce((s, l) => s + l.rejectedQty, 0));
  return { qcAcceptedQty: accepted, qcRejectedQty: rejected, qcPending: Math.max(0, r4(grnQty - accepted - rejected)) };
}

/** What of a GRN line a vendor bill may still cover (06: the bill covers accepted quantity only). */
export const billableQty = (qcAcceptedQty: number, billedQty = 0) => Math.max(0, r4(qcAcceptedQty - billedQty));

// ---------------------------------------------------------------- rejection reason master

export const REJECTION_REASON_DOC = { docType: 'qc.rejection_reason', label: 'Rejection reason' } as const;

/** Reasons every company starts with (generic; each company adds its own on the Rejection Reasons page). */
export const STANDARD_REJECTION_REASONS: readonly { code: string; name: string }[] = [
  { code: 'DIM', name: 'Dimension out of tolerance' },
  { code: 'DMG', name: 'Damaged in transit' },
  { code: 'MAT', name: 'Wrong material or grade' },
  { code: 'FIN', name: 'Poor surface finish' },
  { code: 'DOC', name: 'Test certificate missing' },
];

/** A reason's own rule: a code (letters, digits, - and _, up to 20) and a name. */
export function rejectionReasonRefusal(r: { code: string; name: string }): string | null {
  if (!/^[A-Za-z0-9_-]{1,20}$/.test(r.code.trim())) return 'The code takes 1 to 20 letters, digits, - or _';
  if (!r.name.trim()) return 'Give the reason a name';
  return null;
}

// ---------------------------------------------------------------- rejection memo

/** Approval document type, permission resource and number series of a rejection memo ({T}/{B}/RJM/nnnnn/{FY}). */
export const REJECTION_MEMO_DOC = { docType: 'qc.rejection_memo', series: 'RJM', label: 'Rejection memo' } as const;

/** Draft (made by the GAM's approval), submitted, authorised (on record until returned), rejected, cancelled, closed (all returned). */
export const REJECTION_MEMO_STATUSES = ['DR', 'SB', 'AU', 'RJ', 'CN', 'CL'] as const;
export type RejectionMemoStatus = (typeof REJECTION_MEMO_STATUSES)[number];
export const REJECTION_MEMO_STATUS_LABEL: Record<RejectionMemoStatus, string> = {
  DR: 'Draft', SB: 'Pending authorisation', AU: 'Authorised (awaiting return)', RJ: 'Rejected', CN: 'Cancelled', CL: 'Closed (returned)',
};
export const REJECTION_MEMO_ACTIONS = ['edit', 'submit', 'approve', 'reject', 'return', 'reopen'] as const;
export type RejectionMemoAction = (typeof REJECTION_MEMO_ACTIONS)[number];

/**
 * Why a rejection memo action is refused, or null. A memo is made by the GAM's approval and cancelled only with its
 * GAM. Draft or rejected: edit (reason and remarks) and submit. Submitted: approve or reject. Authorised: return the
 * goods on a return gate pass (while some is still to go) and the buyer's reopen on the PO (also once closed).
 */
export function rejectionMemoActionRefusal(status: RejectionMemoStatus, action: RejectionMemoAction, o: { pendingReturn?: number; hasPo?: boolean; reopened?: boolean } = {}): string | null {
  const is = `Rejection memo is ${REJECTION_MEMO_STATUS_LABEL[status]}`;
  const only = (ok: RejectionMemoStatus[], what: string) => (ok.includes(status) ? null : `${is}: ${what}`);
  switch (action) {
    case 'edit': return only(['DR', 'RJ'], 'only a draft or a rejected memo can be changed');
    case 'submit': return only(['DR', 'RJ'], 'only a draft or a rejected memo can be submitted');
    case 'approve': case 'reject': return only(['SB'], 'only a submitted memo can be approved or rejected');
    case 'return':
      if (status === 'AU' && !(r4(o.pendingReturn ?? 0) > 0)) return `${is}: all its goods are already on return gate passes`;
      return only(['AU'], 'only an authorised memo sends goods back to the vendor');
    case 'reopen':
      if (!['AU', 'CL'].includes(status)) return `${is}: only an authorised memo can be reopened on the purchase order`;
      if (!o.hasPo) return 'These goods were not received against a purchase order: there is nothing to reopen';
      if (o.reopened) return 'The buyer already decided on this rejection: it was reopened on the purchase order';
      return null;
  }
}

/** What of a memo is still to go back to the vendor: rejected less what is on live return gate passes. */
export const memoReturnPending = (qty: number, onReturnPasses: number) => Math.max(0, r4(qty - onReturnPasses));

/** A memo closes when all its goods went back on authorised return gate passes; it opens again when one is cancelled. */
export function memoStatusAfterReturn(status: string, qty: number, returnedQty: number): 'CL' | 'AU' | null {
  const all = r4(returnedQty) >= r4(qty);
  if (status === 'AU' && all) return 'CL';
  if (status === 'CL' && !all) return 'AU';
  return null;
}

/**
 * The buyer's reopen decision (06: never automatic): a quantity above zero, at most what the memo rejected, with a
 * reason. Returns why it is refused, or null.
 */
export function reopenRefusal(i: { qty: number; rejectedQty: number; reason?: string | null }): string | null {
  if (!i.reason?.trim()) return 'Give the reason for reopening the quantity on the purchase order';
  if (!(i.qty > 0)) return 'The quantity to reopen must be more than zero';
  if (r4(i.qty) > r4(i.rejectedQty)) return `Only ${r4(i.rejectedQty)} was rejected; ${r4(i.qty)} cannot be reopened`;
  return null;
}

/**
 * A PO line's received quantity once the buyer reopens rejected goods: what authorised GRNs took in less what was
 * reopened for replacement (so the PO is open for that quantity again and the shortage list sees it on order).
 */
export const poReceivedNetOfReopen = (grnQty: number, reopenedQty: number) => Math.max(0, r4(grnQty - reopenedQty));

/** A return gate pass (non-returnable, voucher type RTV) sends a memo's rejected goods to the vendor. */
export const RETURN_GATE_PASS = { kind: 'NGP', voucher: 'RTV', stockType: 'REJECTED' as StockType } as const;

// ---------------------------------------------------------------- supplier rejection summary

export interface RejectionFact { vendorId: string; itemId: string; reasonId: string; qty: number }

/** Every rejection stored against the supplier, summed by vendor, item and reason (count of rejections and quantity). */
export function supplierRejectionSummary(rows: readonly RejectionFact[]) {
  const by = new Map<string, { vendorId: string; itemId: string; reasonId: string; count: number; qty: number }>();
  for (const r of rows) {
    const k = `${r.vendorId}|${r.itemId}|${r.reasonId}`;
    const s = by.get(k) ?? { vendorId: r.vendorId, itemId: r.itemId, reasonId: r.reasonId, count: 0, qty: 0 };
    s.count += 1;
    s.qty = r4(s.qty + r.qty);
    by.set(k, s);
  }
  return [...by.values()];
}
