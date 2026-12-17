/**
 * After-sales documents of Phase 5 (12 Sales 5.1, 12 Stores "Repairing Job Card", 10 "Sales Return"): the rules the API
 * enforces and the web forms show.
 */
import type { Refusal } from './accounts';
import { WARRANTY_STATUSES, WarrantyStatus } from './service';
import { ORDER_STATUSES, OrderStatus } from './statuses';

// ---------------------------------------------------------------- free replacement (5b)

export const FREE_REPLACEMENT_DOC = { docType: 'ser.free_replacement', series: 'FR', label: 'Free replacement request' } as const;

/** FR Type (12 Sales 5.1): a fault under warranty, or an additional supply free of cost. */
export const FR_TYPES = { WARRANTY: 'Under warranty fault', ADDITIONAL: 'Additional supply free of cost' } as const;
export type FrType = keyof typeof FR_TYPES;
export const FR_TYPE_CODES = Object.keys(FR_TYPES) as FrType[];

/** Draft, submitted, authorised (its free-replacement order is made), rejected, cancelled. */
export const FR_STATUSES = ['DR', 'SB', 'AU', 'RJ', 'CN'] as const;
export type FrStatus = (typeof FR_STATUSES)[number];
export const FR_STATUS_LABEL: Record<FrStatus, string> = { DR: 'Draft', SB: 'Pending authorisation', AU: 'Authorised', RJ: 'Rejected', CN: 'Cancelled' };

/**
 * Why a line is refused, or null. A warranty fault needs the goods in warranty on the request date (the serial's
 * warranty, or the invoice date plus the item's months for goods without a serial); additional supply needs none.
 */
export function frWarrantyRefusal(type: FrType, what: string, warranty: WarrantyStatus): string | null {
  if (type !== 'WARRANTY' || warranty === 'IN_WARRANTY') return null;
  const is = warranty === 'UNKNOWN' ? 'has no known warranty' : `is ${WARRANTY_STATUSES[warranty].toLowerCase()}`;
  return `${what} ${is} on the request date: only goods in warranty are replaced free (choose Additional supply free of cost, or a chargeable repair)`;
}

/** Quantity of an invoiced item still free to take back or replace: invoiced less what other live documents hold. */
export function frQtyRefusal(qty: number, invoiced: number, held: number, what: string): string | null {
  if (!(qty > 0)) return 'Enter a positive quantity';
  const left = Math.max(0, Math.round((invoiced - held) * 10_000) / 10_000);
  return qty > left ? `Only ${left} of ${what} on the invoice is left` : null;
}

/** An authorised request is cancelled only once its order is cancelled (the goods are not going out). */
export function frCancelRefusal(status: FrStatus, order: { docNo: string; status: string } | null): string | null {
  if (status !== 'AU' || !order || order.status === 'X') return null;
  return `Order ${order.docNo} is ${ORDER_STATUSES[order.status as OrderStatus] ?? order.status}: cancel the order first`;
}

// ---------------------------------------------------------------- repair job card (5c)

export const REPAIR_DOC = { docType: 'ser.repair_jobcard', series: 'RJC', label: 'Repair job card' } as const;

/** Type (12 Stores): chargeable (billed on the service series) or warranty (closed without an invoice). */
export const REPAIR_TYPES = { CHARGEABLE: 'Chargeable', WARRANTY: 'Warranty' } as const;
export type RepairType = keyof typeof REPAIR_TYPES;
export const REPAIR_TYPE_CODES = Object.keys(REPAIR_TYPES) as RepairType[];

export const REPAIR_RESULTS = { REPAIRED: 'Repaired', NOT_REPAIRABLE: 'Not repairable' } as const;
export type RepairResult = keyof typeof REPAIR_RESULTS;
export const REPAIR_RESULT_CODES = Object.keys(REPAIR_RESULTS) as RepairResult[];

/** Draft, submitted, in repair (authorised), done (tested, ready to go back), closed, rejected, cancelled. */
export const REPAIR_STATUSES = ['DR', 'SB', 'AU', 'RD', 'CL', 'RJ', 'CN'] as const;
export type RepairStatus = (typeof REPAIR_STATUSES)[number];
export const REPAIR_STATUS_LABEL: Record<RepairStatus, string> = { DR: 'Draft', SB: 'Pending authorisation', AU: 'In repair', RD: 'Done', CL: 'Closed', RJ: 'Rejected', CN: 'Cancelled' };
/** done: record the work and issue the parts; bill: the order of a chargeable repair; return: the repair-return challan; close. */
export const REPAIR_ACTIONS = ['edit', 'submit', 'approve', 'reject', 'cancel', 'done', 'bill', 'return', 'close'] as const;
export type RepairAction = (typeof REPAIR_ACTIONS)[number];

/** Why a job card action is refused in this status, or null. A card in repair may be changed: it goes back for approval. */
export function repairActionRefusal(status: RepairStatus, action: RepairAction): string | null {
  const only = (ok: RepairStatus[], what: string) => (ok.includes(status) ? null : `Repair job card is ${REPAIR_STATUS_LABEL[status]}: ${what}`);
  switch (action) {
    case 'edit': return only(['DR', 'RJ', 'AU'], 'only a draft, rejected or running job card can be changed');
    case 'submit': return only(['DR', 'RJ'], 'only a draft or a rejected job card can be submitted');
    case 'approve': case 'reject': return only(['SB'], 'only a submitted job card can be approved or rejected');
    case 'done': return only(['AU'], 'the work is recorded while the machine is in repair');
    case 'bill': case 'return': case 'close': return only(['RD'], 'the work must be done first');
    case 'cancel': return only(['DR', 'SB', 'AU', 'RJ'], 'its parts are issued, so it is closed instead of cancelled');
  }
}

/** A warranty repair needs the machine in warranty on the job card's date; a chargeable one needs none. */
export function repairWarrantyRefusal(type: RepairType, warranty: WarrantyStatus): string | null {
  return type === 'WARRANTY' && warranty !== 'IN_WARRANTY' ? `The machine is not in warranty on the date (${WARRANTY_STATUSES[warranty].toLowerCase()}): make a chargeable job card` : null;
}

/** A line is a service (labour) when its item carries a SAC code (99...); any other item is a part issued from stock. */
export const isServiceHsn = (code: string) => /^99\d{4}$/.test(code);

/** Whether a done job card is billed: a chargeable repair that worked and has charges. */
export const repairBillable = (j: { repairType: string; result: string | null; totalCharges: number }) => j.repairType === 'CHARGEABLE' && j.result === 'REPAIRED' && j.totalCharges > 0;

/** Why closing is refused, or null: the machine is back with the customer; a billable repair is invoiced; remarks and a date. */
export function repairCloseRefusal(j: { billable: boolean; invoiced: boolean; returned: boolean; closingRemarks?: string | null; closedOn: string; docDate: string; today: string }): string | null {
  if (!j.closingRemarks?.trim()) return 'Give the closing remarks';
  if (j.closedOn.slice(0, 10) < j.docDate.slice(0, 10)) return 'The closing date cannot be before the job card date';
  if (j.closedOn.slice(0, 10) > j.today) return 'The closing date cannot be in the future';
  if (!j.returned) return 'The machine is still here: issue its repair-return challan first';
  return j.billable && !j.invoiced ? 'A chargeable repair is closed once its service invoice is issued' : null;
}

/** Whether an order is fully invoiced (executed or finished). */
export const orderInvoiced = (status: string | null | undefined) => status === 'E' || status === 'F';

/** Why the charges of a service visit cannot be billed, or null (5a's request; its order bills them on the service series). */
export function serviceBillRefusal(r: { status: string; serviceType: string; charges: number; order: { docNo: string; status: string } | null }): string | null {
  if (r.status !== 'CL') return 'Close the service request first: the visits made decide the charges';
  if (r.serviceType === 'NON_CHARGEABLE' || !(r.charges > 0)) return 'This service request carries no charges to bill';
  return r.order && r.order.status !== 'X' ? `Order ${r.order.docNo} already bills this service request` : null;
}

// ---------------------------------------------------------------- sales return (5d)

export const SALES_RETURN_DOC = { docType: 'ser.sales_return', series: 'SRT', label: 'Sales return' } as const;
/** Reason (10 "Sales Return"). */
export const RETURN_REASONS = { DAMAGED: 'Damaged', WRONG_ITEM: 'Wrong item', QUALITY: 'Quality', EXCESS: 'Excess supply', OTHER: 'Other' } as const;
export type ReturnReason = keyof typeof RETURN_REASONS;
export const RETURN_REASON_CODES = Object.keys(RETURN_REASONS) as ReturnReason[];
/** Decision: a free replacement order, a repair job card, or a credit note. */
export const RETURN_DECISIONS = { REPLACE: 'Replace', REPAIR: 'Repair', CREDIT: 'Credit note' } as const;
export type ReturnDecision = keyof typeof RETURN_DECISIONS;
export const RETURN_DECISION_CODES = Object.keys(RETURN_DECISIONS) as ReturnDecision[];
/** Draft, submitted, authorised (waits for the goods and QC), settled (its outcome is made), rejected, cancelled. */
export const RETURN_STATUSES = ['DR', 'SB', 'AU', 'CL', 'RJ', 'CN'] as const;
export type ReturnStatus = (typeof RETURN_STATUSES)[number];
export const RETURN_STATUS_LABEL: Record<ReturnStatus, string> = { DR: 'Draft', SB: 'Pending authorisation', AU: 'Authorised', CL: 'Settled', RJ: 'Rejected', CN: 'Cancelled' };

/** The voucher type the goods come in on: to be repaired they stay the customer's (REP), else they are ours again (SRN). */
export const returnVoucher = (decision: string): 'REP' | 'SRN' => (decision === 'REPAIR' ? 'REP' : 'SRN');

export interface ReturnLineState { authorised: number; received: number; accepted: number; rejected: number }
const r4 = (n: number) => Math.round((n + Number.EPSILON) * 10_000) / 10_000;
/**
 * What of a returned line is settled: for a repair all that came in; for a credit note what QC accepted (goods QC
 * rejected earn no credit unless Accounts adds them with a reason, creditNoteQcRefusal); for a replacement all that
 * QC has inspected.
 */
export const settledQty = (decision: string, l: ReturnLineState) => (decision === 'REPAIR' ? l.received : decision === 'CREDIT' ? r4(l.accepted) : r4(l.accepted + l.rejected));

/**
 * Why a return cannot be settled, or null: authorised (or settled, when its outcome was cancelled), the goods in on
 * an authorised GRN with no other GRN of it open, and all of them through QC. The decision may still move between
 * replace and credit after QC; a repair is chosen before the goods come in, because they stay the customer's.
 */
export function returnSettleRefusal(r: { status: string; decision: string; newDecision?: string | null; lines: readonly ReturnLineState[]; openGrn: boolean; outcome: string | null }): string | null {
  if (r.status !== 'AU' && r.status !== 'CL') return `Sales return is ${RETURN_STATUS_LABEL[r.status as ReturnStatus] ?? r.status}: only an authorised one is settled`;
  if (r.outcome) return `${r.outcome} already settles this return`;
  if (r.newDecision && r.newDecision !== r.decision && (r.newDecision === 'REPAIR' || r.decision === 'REPAIR')) return 'A repair is decided before the goods come in: make a new return to change it';
  if (r.openGrn) return 'A GRN of this return is not authorised yet';
  if (!r.lines.some((l) => l.received > 0)) return 'The goods are not received yet: Stores makes the return GRN';
  if (r.decision !== 'REPAIR' && r.lines.some((l) => l.received - l.accepted - l.rejected > 1e-9)) return 'QC has not inspected all the goods yet';
  if ((r.newDecision ?? r.decision) === 'CREDIT' && !r.lines.some((l) => l.accepted > 0)) {
    return 'QC accepted none of the goods, and a credit note covers what QC accepted: replace them, or ask Accounts for a credit note on the invoice with the reason';
  }
  return null;
}

/** One line of a credit note made from a sales return, with what QC found on the returned goods of that invoice line. */
export interface CreditLineQc { seq: number; qty: number; accepted: number; rejected: number }

/** The QC-rejected quantity a credit line takes in: what it credits above what QC accepted. */
export const creditRejectedQty = (l: Pick<CreditLineQc, 'qty' | 'accepted'>) => Math.max(0, r4(l.qty - l.accepted));

/**
 * Why a credit note of a sales return cannot be saved, or null. A credit note starts at what QC accepted. A line may
 * go above that, up to all that came back through QC, only when a reason says why the rejected goods are credited:
 * the reason is kept on the note and written to the audit log. No line credits more than came back.
 */
export function creditNoteQcRefusal(lines: readonly CreditLineQc[], reason: string | null | undefined): Refusal | null {
  for (const l of lines) {
    const back = r4(l.accepted + l.rejected);
    if (r4(l.qty) > back) return { code: 'NOTE_QTY_ABOVE_RETURNED', message: `Line ${l.seq}: ${l.qty} is more than the ${back} that came back through QC`, field: `lines.${l.seq - 1}.qty` };
  }
  if (lines.some((l) => creditRejectedQty(l) > 0) && !reason?.trim()) {
    return { code: 'REJECTED_REASON_REQUIRED', message: 'This credit note takes in goods QC rejected: give the reason', field: 'qcRejectedReason' };
  }
  return null;
}

/** An authorised return is cancelled only while none of its goods has a live GRN. */
export const returnCancelRefusal = (status: string, hasGrn: boolean): string | null =>
  status === 'CL' ? 'Sales return is Settled: cancel its credit note, order or job card instead' : status === 'AU' && hasGrn ? 'Goods are on a GRN of this return: cancel the GRN first' : null;

/** The discount of every line of a free order: the goods show their rate and cost the customer nothing. */
export const FREE_ORDER_DISC_PCT = 100;
