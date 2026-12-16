/**
 * Gate pass and goods receipt note (Phase 3d). The rules every screen and the API share (06 Purchase to pay step 4,
 * "Confirmed business rules" 1 and 8, "QC rejection handling"; 12 Stores "Goods Receive Note form", "GatePass (RGP&NGP)").
 * Stock direction stays data: a gate pass posts through its voucher type (RGP or NGP, -1), a GRN through its own (GRN,
 * REP or GRG, +1), and receipts always come in on QC hold.
 */
import { round } from './sales';
import type { StockType } from './stock';

const r4 = (n: number) => round(n, 4);

// ---------------------------------------------------------------- gate pass

/** Approval document type and permission resource of a gate pass. Its number series is its voucher type's (RGP or NGP). */
export const GATE_PASS_DOC = { docType: 'sto.gate_pass', label: 'Gate pass' } as const;
/** Returnable (job work, repair, trial: the goods come back) or non-returnable. The kind is the voucher type code. */
export const GATE_PASS_KINDS = { RGP: 'Returnable (RGP)', NGP: 'Non-returnable (NGP)' } as const;
export type GatePassKind = keyof typeof GATE_PASS_KINDS;
export const GATE_PASS_KIND_CODES = Object.keys(GATE_PASS_KINDS) as GatePassKind[];

/** Draft, submitted, authorised (goods out), rejected, cancelled, closed (a returnable pass whose goods are all back). */
export const GATE_PASS_STATUSES = ['DR', 'SB', 'AU', 'RJ', 'CN', 'CL'] as const;
export type GatePassStatus = (typeof GATE_PASS_STATUSES)[number];
export const GATE_PASS_STATUS_LABEL: Record<GatePassStatus, string> = {
  DR: 'Draft', SB: 'Pending authorisation', AU: 'Authorised', RJ: 'Rejected', CN: 'Cancelled', CL: 'Closed (all returned)',
};
export const GATE_PASS_ACTIONS = ['edit', 'submit', 'approve', 'reject', 'cancel'] as const;
export type GatePassAction = (typeof GATE_PASS_ACTIONS)[number];
export const DOC_REASON_ACTIONS: readonly string[] = ['reject', 'cancel'];

/**
 * Why a gate pass action is refused, or null. Draft or rejected: edit and submit. Submitted: approve or reject.
 * Cancel: anything not final; an authorised pass only while none of its goods has come back.
 */
export function gatePassActionRefusal(status: GatePassStatus, action: GatePassAction, o: { returned?: boolean } = {}): string | null {
  const is = `Gate pass is ${GATE_PASS_STATUS_LABEL[status]}`;
  const only = (ok: GatePassStatus[], what: string) => (ok.includes(status) ? null : `${is}: ${what}`);
  switch (action) {
    case 'edit': return only(['DR', 'RJ'], 'only a draft or a rejected gate pass can be changed');
    case 'submit': return only(['DR', 'RJ'], 'only a draft or a rejected gate pass can be submitted');
    case 'approve': case 'reject': return only(['SB'], 'only a submitted gate pass can be approved or rejected');
    case 'cancel':
      if (status === 'AU' && o.returned) return `${is}: goods have come back against it, so it can no longer be cancelled`;
      return only(['DR', 'SB', 'AU', 'RJ'], 'it can no longer be cancelled');
  }
}

/** A returnable pass needs the date the goods are expected back, on or after the pass date; a non-returnable one has none. */
export function gatePassDatesRefusal(kind: GatePassKind, docDate: string, expectedReturnDate?: string | null): string | null {
  if (kind === 'NGP') return expectedReturnDate ? 'A non-returnable gate pass has no expected return date' : null;
  if (!expectedReturnDate) return 'A returnable gate pass needs the date the goods are expected back';
  return expectedReturnDate.slice(0, 10) < docDate.slice(0, 10) ? 'The expected return date must be on or after the gate pass date' : null;
}

/** What is still to come back on a returnable pass line. */
export const returnPending = (qty: number, returnedQty: number) => Math.max(0, r4(qty - returnedQty));

/** A returnable pass is overdue when it is authorised, something is still out and the expected return date has passed. */
export const gatePassOverdue = (p: { kind: string; status: string; expectedReturnDate: string | null; pending: number }, today: string) =>
  p.kind === 'RGP' && p.status === 'AU' && p.pending > 0 && !!p.expectedReturnDate && p.expectedReturnDate.slice(0, 10) < today;

/**
 * The status a gate pass moves to after its returned quantities change, or null: an authorised returnable pass whose
 * every line is back closes (CL); a closed one whose return GRN is cancelled opens again (AU).
 */
export function gatePassStatusAfterReturn(kind: string, status: string, lines: readonly { qty: number; returnedQty: number }[]): 'CL' | 'AU' | null {
  if (kind !== 'RGP') return null;
  const all = lines.length > 0 && lines.every((l) => r4(l.returnedQty) >= r4(l.qty));
  if (status === 'AU' && all) return 'CL';
  if (status === 'CL' && !all) return 'AU';
  return null;
}

// ---------------------------------------------------------------- goods receipt note

/** Approval document type, permission resource and number series of a GRN ({T}/{B}/GR/{FY}/nnnnn: the year before the serial). */
export const GRN_DOC = { docType: 'sto.grn', series: 'GR', label: 'Goods receipt note' } as const;
/** Raised after a GRN's last approval commits and its stock is posted on QC hold (04 Events). */
export const GRN_POSTED = 'grn.posted';

/** The voucher types a GRN may take (12 Stores: Goods Receipt Note, Repairing Mat., Return Gatepass); each adds stock (+1). */
export const GRN_VOUCHERS = { GRN: 'Goods receipt', REP: 'Repairing material', GRG: 'Return gate pass', SRN: 'Sales return', CHR: 'Challan return' } as const;
export type GrnVoucher = keyof typeof GRN_VOUCHERS;
export const GRN_VOUCHER_CODES = Object.keys(GRN_VOUCHERS) as GrnVoucher[];
export const isGrnVoucher = (v: unknown): v is GrnVoucher => typeof v === 'string' && v in GRN_VOUCHERS;

/** Received goods always come in on QC hold (06 rule 1): never usable until QC accepts them. */
export const GRN_RECEIPT_STOCK_TYPE: StockType = 'QC_HOLD';

/** Draft, submitted, authorised (stock posted on QC hold), rejected, cancelled. */
export const GRN_STATUSES = ['DR', 'SB', 'AU', 'RJ', 'CN'] as const;
export type GrnStatus = (typeof GRN_STATUSES)[number];
export const GRN_STATUS_LABEL: Record<GrnStatus, string> = { DR: 'Draft', SB: 'Pending authorisation', AU: 'Received (QC hold)', RJ: 'Rejected', CN: 'Cancelled' };
/** GRNs whose lines hold PO or gate pass quantity (so two GRNs cannot both receive it): every one not cancelled. */
export const LIVE_GRN_STATUSES: readonly GrnStatus[] = ['DR', 'SB', 'AU', 'RJ'];
export const GRN_ACTIONS = ['edit', 'submit', 'approve', 'reject', 'cancel'] as const;
export type GrnAction = (typeof GRN_ACTIONS)[number];

/**
 * Why a GRN action is refused, or null. Draft or rejected: edit and submit. Submitted: approve or reject. Cancel:
 * anything not cancelled, but a received GRN only while none of its goods has been through QC (accepted or rejected),
 * billed or otherwise used.
 */
export function grnActionRefusal(status: GrnStatus, action: GrnAction, o: { qcDone?: boolean; billed?: boolean } = {}): string | null {
  const is = `GRN is ${GRN_STATUS_LABEL[status]}`;
  const only = (ok: GrnStatus[], what: string) => (ok.includes(status) ? null : `${is}: ${what}`);
  switch (action) {
    case 'edit': return only(['DR', 'RJ'], 'only a draft or a rejected GRN can be changed');
    case 'submit': return only(['DR', 'RJ'], 'only a draft or a rejected GRN can be submitted');
    case 'approve': case 'reject': return only(['SB'], 'only a submitted GRN can be approved or rejected');
    case 'cancel':
      if (status === 'AU' && o.qcDone) return `${is}: QC has accepted or rejected goods of it, so it can no longer be cancelled`;
      if (status === 'AU' && o.billed) return `${is}: it is billed, so it can no longer be cancelled`;
      return only(['DR', 'SB', 'AU', 'RJ'], 'it can no longer be cancelled');
  }
}

/** The quantity a line takes into stock (on QC hold): received less rejected at the gate. */
export const grnNetQty = (receivedQty: number, rejectedQty = 0) => Math.max(0, r4(receivedQty - rejectedQty));

/** Why a line's quantities are refused, or null: something received, and no more rejected than received. */
export function grnLineQtyRefusal(receivedQty: number, rejectedQty = 0): string | null {
  if (!(receivedQty > 0)) return 'The received quantity must be more than zero';
  if (rejectedQty < 0) return 'The rejected quantity cannot be below zero';
  if (r4(rejectedQty) > r4(receivedQty)) return 'More cannot be rejected than was received';
  return null;
}

/** The most a PO line may receive in all: its quantity plus the company's over-receipt tolerance (Settings, % of the line). */
export const poReceiptLimit = (poQty: number, tolerancePct = 0) => r4(poQty * (1 + Math.max(0, tolerancePct) / 100));

/**
 * The over-receipt rule: what GRN lines receive against a PO line (net of gate rejections), together with what other
 * live GRNs already hold on it, may not pass the PO quantity unless the company's tolerance allows it, and then only
 * up to that tolerance. Returns why the quantity is refused, or null.
 */
export function grnOverReceiptRefusal(i: { poQty: number; onOtherGrns: number; requested: number; tolerancePct?: number }): string | null {
  const tol = Math.max(0, i.tolerancePct ?? 0);
  const left = Math.max(0, r4(poReceiptLimit(i.poQty, tol) - i.onOtherGrns));
  if (r4(i.requested) <= left) return null;
  const allowed = tol > 0 ? `ordered ${r4(i.poQty)} plus the ${tol}% tolerance` : `ordered ${r4(i.poQty)}, no over-receipt allowed`;
  return `Only ${left} more can be received against this PO line (${allowed}; ${r4(i.onOtherGrns)} already on other GRNs); ${r4(i.requested)} is too much`;
}

/** What is left to receive on a PO line. */
export const poLinePendingReceipt = (qty: number, receivedQty: number) => Math.max(0, r4(qty - receivedQty));

/**
 * The status a PO moves to after its received quantities change, or null: an authorised PO whose every line is fully
 * received closes (CL); a closed one whose GRN is cancelled opens again (AU).
 */
export function poStatusAfterReceipt(status: string, lines: readonly { qty: number; grnQty: number }[]): 'CL' | 'AU' | null {
  const full = lines.length > 0 && lines.every((l) => r4(l.grnQty) >= r4(l.qty));
  if (status === 'AU' && full) return 'CL';
  if (status === 'CL' && !full) return 'AU';
  return null;
}

/** A returned quantity on a return gate pass GRN may not pass what is still out on the gate pass line. */
export function grnReturnRefusal(i: { sent: number; onOtherGrns: number; requested: number }): string | null {
  const left = returnPending(i.sent, i.onOtherGrns);
  return r4(i.requested) > left ? `Only ${left} of this gate pass line is still out; ${r4(i.requested)} cannot come back against it` : null;
}

/**
 * Which references a GRN's lines may carry by voucher type: a goods receipt takes PO lines (a line without one needs
 * the GRN's no-PO reason); a return gate pass GRN takes every line from a returnable gate pass; repairing material
 * takes neither. Returns why the lines are refused, or null.
 */
export function grnReferenceRefusal(voucher: GrnVoucher, lines: readonly { poLineId?: string | null; gatePassLineId?: string | null; salesReturnLineId?: string | null; challanLineId?: string | null }[], noPoReason?: string | null): string | null {
  if (voucher !== 'GRN' && lines.some((l) => l.poLineId)) return `A ${GRN_VOUCHERS[voucher].toLowerCase()} GRN does not receive against a purchase order`;
  if (voucher !== 'GRG' && lines.some((l) => l.gatePassLineId)) return 'Only a return gate pass GRN takes lines from a gate pass';
  // 5d: a sales return comes in as SRN (our goods again) or, when it is to be repaired, as REP (still the customer's).
  if (voucher !== 'SRN' && voucher !== 'REP' && lines.some((l) => l.salesReturnLineId)) return 'Only a sales return or repairing-material GRN takes lines from a sales return';
  if (voucher === 'SRN' && lines.some((l) => !l.salesReturnLineId)) return 'Every line of a sales return GRN comes from an authorised sales return';
  // 5e: goods back against a returnable or sample challan.
  if (voucher !== 'CHR' && lines.some((l) => l.challanLineId)) return 'Only a challan return GRN takes lines from a challan';
  if (voucher === 'CHR' && lines.some((l) => !l.challanLineId)) return 'Every line of a challan return GRN comes from an issued returnable or sample challan';
  if (voucher === 'GRG' && lines.some((l) => !l.gatePassLineId)) return 'Every line of a return gate pass GRN comes from a returnable gate pass (Pending gate pass)';
  if (voucher === 'GRN' && lines.some((l) => !l.poLineId) && !noPoReason?.trim()) return 'Lines without a purchase order need a reason (GRN without PO)';
  return null;
}

/** Vouchers whose goods come from a customer: QC accepts or rejects them, but no rejection memo goes to a vendor. */
export const CUSTOMER_GRN_VOUCHERS: readonly string[] = ['REP', 'SRN', 'CHR'];

/** Totals of a GRN: received, rejected at the gate, taken in (QC hold) and the amount at the line rates. */
export function grnTotals(lines: readonly { receivedQty: number; rejectedQty?: number; rate: number }[], currencyRate = 1) {
  const totalReceived = r4(lines.reduce((s, l) => s + l.receivedQty, 0));
  const totalRejected = r4(lines.reduce((s, l) => s + (l.rejectedQty ?? 0), 0));
  const totalQty = r4(lines.reduce((s, l) => s + grnNetQty(l.receivedQty, l.rejectedQty), 0));
  const totalAmount = round(lines.reduce((s, l) => s + round(grnNetQty(l.receivedQty, l.rejectedQty) * l.rate, 2), 0), 2);
  return { totalReceived, totalRejected, totalQty, totalAmount, baseTotal: round(totalAmount * (currencyRate > 0 ? currencyRate : 1), 2) };
}

/** What of a received line still waits for QC: taken in less accepted and rejected by QC. */
export const qcPending = (qty: number, qcAcceptedQty = 0, qcRejectedQty = 0) => Math.max(0, r4(qty - qcAcceptedQty - qcRejectedQty));
/** What of a received line is still to be billed: the quantity not rejected by QC less what is billed (the vendor bill covers accepted goods). */
export const billPending = (qty: number, qcRejectedQty = 0, billedQty = 0) => Math.max(0, r4(qty - qcRejectedQty - billedQty));

/** The GRN and Pending Views (/stores/grn-pending). */
export const GRN_PENDING_VIEWS = { po: 'Pending PO items', qc: 'GRNs waiting for QC', bill: 'GRNs not yet billed' } as const;
export type GrnPendingView = keyof typeof GRN_PENDING_VIEWS;
export const GRN_PENDING_VIEW_CODES = Object.keys(GRN_PENDING_VIEWS) as GrnPendingView[];
