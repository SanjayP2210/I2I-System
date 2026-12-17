/**
 * Payables and the rest of Phase 4b (11_ACCOUNTS_PROCESS "Pay a supplier", 12 Accounts 5 to 8): the vendor bill's
 * three-way match (PO, GRN accepted quantity, bill) with tolerances, its tax and TDS, the postings of bills, payments,
 * debit and credit notes and opening balances, how a note settles the bill it is against, and the credit check of a
 * credit client at Invoice Clearance. Pure functions, shared by the API and the web app and unit-tested in
 * apps/api/src/accounts/payables.spec.ts.
 */
import { ACC_VOUCHER, allocationRefusal, Refusal, VoucherLineInput } from './accounts';
import { einvoiceRequired, GspSettings } from './dispatch';
import { lineTax, lineTaxTotals } from './line-tax';
import { categoryGstRate, DEFAULT_TAX_CATEGORY, isTaxCategory, TaxCategory } from './tax-category';

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const r4 = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000;

// ---------------------------------------------------------------- documents

export const VENDOR_BILL_DOC = { docType: 'acc.vendor_bill', label: 'Vendor bill', voucher: ACC_VOUCHER.PURCHASE } as const;
export const PAYMENT_DOC = { docType: 'acc.payment', label: 'Vendor payment', voucher: ACC_VOUCHER.PAYMENT } as const;
export const NOTE_DOC = { docType: 'acc.note', label: 'Note' } as const;
export const OPENING_DOC = { docType: 'acc.opening_balance', label: 'Opening balance', voucher: ACC_VOUCHER.OPENING } as const;
export const TDS_SECTION_DOC = { docType: 'acc.tds_section', label: 'TDS section' } as const;
/** The rule written to sys_override_log when an Admin passes a three-way match mismatch. */
export const MATCH_OVERRIDE_RULE = 'three_way_match';

/** Open items: what a customer owes us (R, from invoices) or what we owe a vendor (P, from vendor bills). */
export const OPEN_ITEM_SIDES = { R: 'Receivable', P: 'Payable' } as const;
export type OpenItemSide = keyof typeof OPEN_ITEM_SIDES;

/** Party types that are vendors: their ledger carries what we owe them. */
export const VENDOR_PARTY_TYPES = ['VENDOR', 'BOTH'] as const;
export const CUSTOMER_PARTY_TYPES = ['CUSTOMER', 'BOTH'] as const;

/** Debit note: against a vendor bill (rejection, short supply, rate difference): reduces what we owe. Credit note: against a sales invoice: reduces what the customer owes. */
export const NOTE_KINDS = { DEBIT: 'Debit note', CREDIT: 'Credit note' } as const;
export type NoteKind = keyof typeof NOTE_KINDS;
export const NOTE_REASONS = { REJECTION: 'QC rejection', SHORT_SUPPLY: 'Short supply', RATE_DIFFERENCE: 'Rate difference', SALES_RETURN: 'Sales return', DISCOUNT: 'Discount', OTHER: 'Other' } as const;
export type NoteReason = keyof typeof NOTE_REASONS;

/** Three-way match result of a bill. NO_LINES: nothing to match yet. OVERRIDDEN: an Admin passed a mismatch with a reason. */
export const MATCH_STATUSES = { MATCHED: 'Matched', MISMATCH: 'Mismatch', OVERRIDDEN: 'Overridden' } as const;
export type MatchStatus = keyof typeof MATCH_STATUSES;
export const MATCH_LINE_STATUSES = { OK: 'Matched', QTY: 'Quantity above accepted', RATE: 'Rate above PO', QTY_RATE: 'Quantity and rate' } as const;
export type MatchLineStatus = keyof typeof MATCH_LINE_STATUSES;

// ---------------------------------------------------------------- three-way match

export interface MatchTolerance {
  /** % above the QC accepted quantity a bill may charge for (Settings billQtyTolerancePct). */
  qtyPct: number;
  /** % above the PO's net rate (in INR) a bill's rate may be (Settings billRateTolerancePct). */
  ratePct: number;
}

export interface MatchLineInput {
  /** QC accepted quantity of the GRN line: the only quantity a bill may charge for. */
  acceptedQty: number;
  /** Already on other live bills of the same GRN line. */
  billedElsewhere: number;
  /** The PO line's net rate in INR; null for goods received without a PO (the GRN's rate is used then). */
  poRate: number | null;
  /** The GRN line's rate in INR (used when there is no PO). */
  grnRate: number;
  qty: number;
  /** The bill line's rate after discount, in INR. */
  rate: number;
}

export interface MatchLineResult { status: MatchLineStatus; maxQty: number; maxRate: number; reasons: string[] }

/**
 * One bill line against its PO and GRN line: the quantity may not pass what QC accepted (plus the quantity
 * tolerance) less what other bills already charge; the rate may not pass the PO's net rate (or the GRN's rate when
 * there is no PO) plus the rate tolerance. A lower rate or quantity is always fine.
 */
export function matchLine(l: MatchLineInput, tol: MatchTolerance): MatchLineResult {
  const qtyPct = Math.max(0, tol.qtyPct || 0);
  const ratePct = Math.max(0, tol.ratePct || 0);
  const maxQty = Math.max(0, r4(l.acceptedQty * (1 + qtyPct / 100) - l.billedElsewhere));
  const base = l.poRate ?? l.grnRate;
  const maxRate = r4(base * (1 + ratePct / 100));
  const reasons: string[] = [];
  const qtyBad = r4(l.qty) > maxQty;
  const rateBad = r4(l.rate) > maxRate;
  if (qtyBad) reasons.push(`quantity ${r4(l.qty)} is above the ${maxQty} QC accepted and not yet billed${qtyPct ? ` (with the ${qtyPct}% tolerance)` : ''}`);
  if (rateBad) reasons.push(`rate ${r4(l.rate)} is above the ${l.poRate === null ? 'GRN' : 'PO'} rate ${r4(base)}${ratePct ? ` plus the ${ratePct}% tolerance (${maxRate})` : ''}`);
  return { status: qtyBad && rateBad ? 'QTY_RATE' : qtyBad ? 'QTY' : rateBad ? 'RATE' : 'OK', maxQty, maxRate, reasons };
}

/** The whole bill: MATCHED when every line matches, else MISMATCH with each line's result. */
export function threeWayMatch(lines: readonly MatchLineInput[], tol: MatchTolerance): { status: 'MATCHED' | 'MISMATCH'; lines: MatchLineResult[] } {
  const out = lines.map((l) => matchLine(l, tol));
  return { status: out.every((l) => l.status === 'OK') ? 'MATCHED' : 'MISMATCH', lines: out };
}

/** The match status a bill keeps after a save: an Admin's override stands only while nothing that is matched changed. */
export function billMatchStatus(computed: 'MATCHED' | 'MISMATCH', overridden: boolean): MatchStatus {
  if (computed === 'MATCHED') return 'MATCHED';
  return overridden ? 'OVERRIDDEN' : 'MISMATCH';
}

/** Why a bill cannot be submitted or approved for its match, or null: a mismatch is a hard stop unless overridden. */
export function matchRefusal(status: MatchStatus): Refusal | null {
  return status === 'MISMATCH'
    ? { code: 'MATCH_FAILED', message: 'The bill does not match the PO and the QC accepted quantity: correct it, or an Admin overrides the match with a reason' }
    : null;
}

/** The vendor's invoice number as compared for duplicates: trimmed, upper case, spaces removed. */
export const normalBillNo = (billNo: string) => billNo.trim().toUpperCase().replace(/\s+/g, '');

// ---------------------------------------------------------------- tax and totals

export interface BillLineInput { qty: number; rate: number; discPct?: number; gstRate: number; taxCategory?: TaxCategory | string | null }

/**
 * Why a bill line's tax cannot be used, or null: a Taxable line needs an HSN/SAC code (its slab decides the rate); a
 * line of any other category carries no GST (categoryGstRate).
 */
export function billLineTaxRefusal(l: { taxCategory?: string | null; hsnId?: string | null }, i: number): Refusal | null {
  const cat = isTaxCategory(l.taxCategory) ? l.taxCategory : DEFAULT_TAX_CATEGORY;
  if (cat === 'TAXABLE' && !l.hsnId) return { code: 'HSN_REQUIRED', message: `Line ${i + 1}: a taxable line needs an HSN/SAC code: add it to the item in Item Master`, field: `lines.${i}.itemId` };
  return null;
}

/** One bill line's money through the shared line-tax rule (01_DECISIONS #41). */
export function billLineTax(l: BillLineInput, intraState: boolean) {
  return lineTax({ qty: l.qty, listRate: l.rate, discPct: l.discPct ?? 0, gstRate: l.gstRate, taxCategory: l.taxCategory }, intraState);
}

export interface BillTotals {
  /** Value before tax (taxable and non-taxable): what the purchase ledger is debited, and TDS's base "on basic". */
  basic: number; taxableTotal: number; nonTaxableTotal: number;
  cgstTotal: number; sgstTotal: number; igstTotal: number; taxTotal: number;
  roundOff: number; billTotal: number;
  tdsBase: number; tdsAmount: number;
  /** What we owe the vendor: the bill total less TDS (the open item). */
  netPayable: number;
}

/**
 * A whole number of rupees, the way tax deducted at source is rounded (Income-tax Act s. 288B): 50 paise or more goes
 * up to the next rupee, less is dropped. The product is first cleaned to six decimals (a rate has two, an amount two,
 * so nothing real is lost) so a float such as 1234.4999999999998 is read as the 1234.50 it stands for.
 */
export const roundRupee = (n: number) => Math.floor(Math.round(n * 1e6) / 1e6 + 0.5);

/** TDS deducted: rate % of the base, to the whole rupee (roundRupee). Every deduction, on a bill or a payment, comes from here. */
export const tdsAmount = (base: number, ratePct: number) => (ratePct > 0 && base > 0 ? roundRupee((base * ratePct) / 100) : 0);

/**
 * A vendor bill's totals: lines through the shared line-tax rule, the vendor's round-off (within one rupee), and TDS
 * (whole rupees) on the basic amount (the default) or on the bill total.
 */
export function vendorBillTotals(lines: readonly BillLineInput[], intraState: boolean, opts: { roundOff?: number; tdsRatePct?: number; tdsOnBasic?: boolean } = {}): BillTotals {
  const t = lineTaxTotals(lines.map((l) => ({ qty: l.qty, listRate: l.rate, discPct: l.discPct ?? 0, gstRate: l.gstRate, taxCategory: l.taxCategory })), intraState);
  const basic = r2(t.taxableTotal + t.nonTaxableTotal);
  const roundOff = r2(opts.roundOff ?? 0);
  const billTotal = r2(t.grandTotal + roundOff);
  const tdsBase = opts.tdsRatePct ? (opts.tdsOnBasic === false ? billTotal : basic) : 0;
  const tds = tdsAmount(tdsBase, opts.tdsRatePct ?? 0);
  return {
    basic, taxableTotal: t.taxableTotal, nonTaxableTotal: t.nonTaxableTotal, cgstTotal: t.cgstTotal, sgstTotal: t.sgstTotal, igstTotal: t.igstTotal, taxTotal: t.taxTotal,
    roundOff, billTotal, tdsBase, tdsAmount: tds, netPayable: r2(billTotal - tds),
  };
}

/** The round-off a bill may carry: within one rupee either way (the vendor's own rounding). */
export const roundOffRefusal = (roundOff: number): Refusal | null =>
  Math.abs(roundOff) >= 1 ? { code: 'ROUND_OFF_TOO_LARGE', message: 'Round-off is the vendor\'s rounding: less than one rupee either way', field: 'roundOff' } : null;

/** GST rate a line carries for its category (the slab when Taxable, else 0). */
export const billGstRate = (taxCategory: string | null | undefined, slabRate: number) => categoryGstRate(isTaxCategory(taxCategory) ? taxCategory : DEFAULT_TAX_CATEGORY, slabRate);

// ---------------------------------------------------------------- TDS sections

export interface TdsSectionRow { id: string; code: string; ratePct: number; effectiveFrom: string; effectiveTo: string | null }

/** The section row of a code in force on a date (YYYY-MM-DD): from on or before it, to (if any) on or after it; the latest start wins. */
export function tdsSectionOn<T extends TdsSectionRow>(rows: readonly T[], code: string, on: string): T | null {
  const d = on.slice(0, 10);
  return rows
    .filter((r) => r.code === code && r.effectiveFrom.slice(0, 10) <= d && (!r.effectiveTo || r.effectiveTo.slice(0, 10) >= d))
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0] ?? null;
}

/** Why a TDS section row cannot be saved, or null: a rate from 0 to 100, an end on or after the start, no overlap with another row of the code. */
export function tdsSectionRefusal(row: Omit<TdsSectionRow, 'id'> & { id?: string }, others: readonly TdsSectionRow[]): Refusal | null {
  if (!(row.ratePct >= 0 && row.ratePct <= 100)) return { code: 'TDS_RATE', message: 'The TDS rate is a % from 0 to 100', field: 'ratePct' };
  if (row.effectiveTo && row.effectiveTo.slice(0, 10) < row.effectiveFrom.slice(0, 10)) return { code: 'INVALID_DATES', message: 'The end date must be on or after the start date', field: 'effectiveTo' };
  const end = (r: { effectiveTo: string | null }) => (r.effectiveTo ?? '9999-12-31').slice(0, 10);
  const clash = others.find((o) => o.code === row.code && o.id !== row.id && o.effectiveFrom.slice(0, 10) <= end(row) && row.effectiveFrom.slice(0, 10) <= end(o));
  return clash ? { code: 'TDS_PERIOD_OVERLAP', message: `Section ${row.code} already has a rate in force from ${clash.effectiveFrom.slice(0, 10)}${clash.effectiveTo ? ` to ${clash.effectiveTo.slice(0, 10)}` : ''}: end it first`, field: 'effectiveFrom' } : null;
}

// ---------------------------------------------------------------- postings

export interface PurchaseLedgers { party: string; purchase: string | null; cgst: string | null; sgst: string | null; igst: string | null; roundOff: string | null; tds: string | null }

/**
 * The purchase voucher of a vendor bill: purchase is debited the basic amount, each input GST ledger its tax, round-off
 * its rounding (a debit when rounded up); the vendor is credited what we owe (bill total less TDS) and TDS payable the
 * TDS. Returns the lines, or the mapping entries missing for this bill.
 */
export function purchaseVoucherLines(t: Pick<BillTotals, 'basic' | 'cgstTotal' | 'sgstTotal' | 'igstTotal' | 'roundOff' | 'billTotal' | 'tdsAmount'>, l: PurchaseLedgers): { lines: VoucherLineInput[]; missing: string[] } {
  const debits: [keyof PurchaseLedgers, number][] = [['purchase', t.basic], ['cgst', t.cgstTotal], ['sgst', t.sgstTotal], ['igst', t.igstTotal], ['roundOff', t.roundOff]];
  const missing = [...debits, ['tds', t.tdsAmount] as [keyof PurchaseLedgers, number]].filter(([k, a]) => r2(a) !== 0 && !l[k]).map(([k]) => k);
  if (missing.length) return { lines: [], missing };
  const lines: VoucherLineInput[] = [];
  for (const [k, a] of debits) {
    const v = r2(a);
    if (v > 0) lines.push({ ledgerId: l[k] as string, debit: v, credit: 0 });
    else if (v < 0) lines.push({ ledgerId: l[k] as string, debit: 0, credit: -v });
  }
  lines.push({ ledgerId: l.party, debit: 0, credit: r2(t.billTotal - t.tdsAmount) });
  if (r2(t.tdsAmount) > 0) lines.push({ ledgerId: l.tds as string, debit: 0, credit: r2(t.tdsAmount) });
  return { lines, missing: [] };
}

/**
 * A vendor payment: the vendor is debited the gross amount settled; the bank or cash ledger is credited what is paid
 * and TDS payable the TDS deducted on the payment.
 */
export function paymentVoucherLines(p: { amount: number; tdsAmount: number }, l: { party: string; bank: string; tds: string | null }): { lines: VoucherLineInput[]; missing: string[] } {
  const tds = r2(p.tdsAmount);
  if (tds > 0 && !l.tds) return { lines: [], missing: ['tds'] };
  const lines: VoucherLineInput[] = [{ ledgerId: l.party, debit: r2(p.amount), credit: 0 }, { ledgerId: l.bank, debit: 0, credit: r2(p.amount - tds) }];
  if (tds > 0) lines.push({ ledgerId: l.tds as string, debit: 0, credit: tds });
  return { lines, missing: [] };
}

/** Gross, TDS and net of a payment: TDS is the section's rate of the gross amount settled, in whole rupees. */
export function paymentSplit(amount: number, tdsRatePct = 0) {
  const tds = tdsAmount(amount, tdsRatePct);
  return { amount: r2(amount), tdsAmount: tds, netAmount: r2(amount - tds) };
}

export interface NoteTotals { basic: number; cgstTotal: number; sgstTotal: number; igstTotal: number; total: number }

/**
 * A note's voucher. Debit note (vendor): the vendor is debited the total; purchase and the input GST ledgers are
 * credited (the purchase and its tax credit come back). Credit note (customer): sales and the output GST ledgers are
 * debited; the customer is credited the total.
 */
export function noteVoucherLines(kind: NoteKind, t: NoteTotals, l: { party: string; value: string | null; cgst: string | null; sgst: string | null; igst: string | null }): { lines: VoucherLineInput[]; missing: string[] } {
  const parts: [keyof typeof l, number][] = [['value', t.basic], ['cgst', t.cgstTotal], ['sgst', t.sgstTotal], ['igst', t.igstTotal]];
  const missing = parts.filter(([k, a]) => r2(a) !== 0 && !l[k]).map(([k]) => (k === 'value' ? (kind === 'DEBIT' ? 'purchase' : 'sales') : k));
  if (missing.length) return { lines: [], missing };
  const debitParty = kind === 'DEBIT';
  const lines: VoucherLineInput[] = [{ ledgerId: l.party, debit: debitParty ? r2(t.total) : 0, credit: debitParty ? 0 : r2(t.total) }];
  for (const [k, a] of parts) {
    const v = r2(a);
    if (v > 0) lines.push({ ledgerId: l[k] as string, debit: debitParty ? 0 : v, credit: debitParty ? v : 0 });
  }
  return { lines, missing: [] };
}

/**
 * How a note settles the bill or invoice it is against: up to what the open item still owes. What is left over (the
 * bill was already paid) stays on the note as unadjusted: a balance in our favour (debit note) or the customer's.
 */
export function noteAdjustment(total: number, outstanding: number) {
  const adjusted = r2(Math.max(0, Math.min(total, outstanding)));
  return { adjusted, unadjusted: r2(total - adjusted) };
}

/** Why a note cannot be saved for its source, or null: a debit note is against a vendor bill, a credit note against a sales invoice, and not above the source's value less earlier notes. */
export function noteRefusal(n: { kind: NoteKind; sourceType: string; total: number; sourceTotal: number; notedBefore: number }): Refusal | null {
  if (n.kind === 'DEBIT' && n.sourceType !== VENDOR_BILL_DOC.docType) return { code: 'NOTE_SOURCE', message: 'A debit note is made against a vendor bill', field: 'sourceId' };
  if (n.kind === 'CREDIT' && n.sourceType !== 'dis.invoice') return { code: 'NOTE_SOURCE', message: 'A credit note is made against a sales invoice', field: 'sourceId' };
  if (!(n.total > 0)) return { code: 'NOTE_AMOUNT', message: 'The note has no value: give a quantity and rate', field: 'lines' };
  const room = r2(n.sourceTotal - n.notedBefore);
  if (r2(n.total) > room) return { code: 'NOTE_ABOVE_SOURCE', message: `The note's ${r2(n.total).toFixed(2)} is more than the ${room.toFixed(2)} left on the document after earlier notes`, field: 'lines' };
  return null;
}

// ---------------------------------------------------------------- opening balances

export interface OpeningLineInput { ledgerId: string; debit: number; credit: number; partySide?: OpenItemSide | null }

/**
 * Why an opening balance entry cannot be saved, or null: each line a debit or a credit above zero; a customer's line
 * (an open bill it owes) a debit and a vendor's (a bill we owe) a credit; a ledger without a party once per entry.
 */
export function openingRefusal(lines: readonly OpeningLineInput[]): Refusal | null {
  if (!lines.length) return { code: 'OPENING_LINES', message: 'Add at least one ledger balance', field: 'lines' };
  const seen = new Set<string>();
  for (const [i, l] of lines.entries()) {
    const d = l.debit || 0, c = l.credit || 0;
    if (d < 0 || c < 0 || (d > 0) === (c > 0) || r2(d) !== d || r2(c) !== c) return { code: 'LINE_ONE_SIDE', message: `Line ${i + 1}: give a debit or a credit above zero in rupees and paise, not both`, field: `lines.${i}` };
    if (l.partySide === 'R' && !(d > 0)) return { code: 'OPENING_PARTY_SIDE', message: `Line ${i + 1}: a customer's open bill is a debit (it owes us)`, field: `lines.${i}.credit` };
    if (l.partySide === 'P' && !(c > 0)) return { code: 'OPENING_PARTY_SIDE', message: `Line ${i + 1}: a vendor's open bill is a credit (we owe it)`, field: `lines.${i}.debit` };
    if (!l.partySide) {
      if (seen.has(l.ledgerId)) return { code: 'OPENING_DUPLICATE', message: `Line ${i + 1}: the ledger already has an opening balance in this entry`, field: `lines.${i}.ledgerId` };
      seen.add(l.ledgerId);
    }
  }
  return null;
}

/** The opening voucher: the lines as entered, balanced against the suspense ledger (the difference, debit or credit). */
export function openingVoucherLines(lines: readonly OpeningLineInput[], suspenseLedgerId: string | null): { lines: VoucherLineInput[]; suspense: number; missing: string[] } {
  const out: VoucherLineInput[] = lines.map((l) => ({ ledgerId: l.ledgerId, debit: r2(l.debit || 0), credit: r2(l.credit || 0) }));
  const diff = r2(out.reduce((s, l) => s + l.debit - l.credit, 0));
  if (diff !== 0 && !suspenseLedgerId) return { lines: [], suspense: diff, missing: ['openingSuspense'] };
  if (diff > 0) out.push({ ledgerId: suspenseLedgerId as string, debit: 0, credit: diff });
  else if (diff < 0) out.push({ ledgerId: suspenseLedgerId as string, debit: -diff, credit: 0 });
  return { lines: out, suspense: diff, missing: [] };
}

// ---------------------------------------------------------------- credit clients at Invoice Clearance

export interface CreditPosition {
  /** Open receivable items of the party past their due date: how many and what they still owe. */
  overdueBills: number; overdue: number;
  /** What the party owes on all its open bills. */
  outstanding: number;
  /** The party's credit limit; null: no limit. */
  creditLimit: number | null;
  /** The order's value not invoiced yet (what this release would add). */
  orderPending: number;
}

/**
 * A credit client's hard stop (4b): any overdue open bill, or what it owes plus this order's uninvoiced value above
 * its credit limit. Only the override (ord.invoice_clearance.override, Admin, with a reason) passes it.
 */
export function creditRefusal(c: CreditPosition): Refusal | null {
  if (c.overdueBills > 0) return { code: 'CREDIT_OVERDUE', message: `Credit client: ${c.overdueBills} bill${c.overdueBills === 1 ? '' : 's'} overdue for ${r2(c.overdue).toFixed(2)}: collect first, or an Admin overrides with a reason` };
  if (c.creditLimit !== null && r2(c.outstanding + c.orderPending) > r2(c.creditLimit)) {
    return { code: 'CREDIT_LIMIT_EXCEEDED', message: `Credit client: owes ${r2(c.outstanding).toFixed(2)}, and this order adds ${r2(c.orderPending).toFixed(2)}, above the credit limit of ${r2(c.creditLimit).toFixed(2)}` };
  }
  return null;
}

// ---------------------------------------------------------------- 4c-1: expense and service bills

/**
 * A vendor bill line is either a GRN line (stock goods: three-way matched against what QC accepted and the PO rate) or
 * an expense line (freight, repairs, rent, power, services): booked to an expense head (a ledger), with no item and
 * no GRN. A bill with any GRN line is a goods bill; one with expense lines only is an expense bill.
 */
export const VENDOR_BILL_LINE_KINDS = { GRN: 'Goods (GRN line)', EXPENSE: 'Expense or service' } as const;
export type VendorBillLineKind = keyof typeof VENDOR_BILL_LINE_KINDS;
export const VENDOR_BILL_KINDS = { GOODS: 'Goods (against GRN)', EXPENSE: 'Expense or service' } as const;
export type VendorBillKind = keyof typeof VENDOR_BILL_KINDS;
/** Ledger groups an expense line may be booked to: an expense, or an asset (a capital service such as an installation). */
export const EXPENSE_LEDGER_GROUPS = ['EXPENSE', 'ASSET'] as const;

/** The bill's kind from its lines: GOODS when any line is a GRN line. */
export const vendorBillKind = (lines: readonly { kind?: string | null }[]): VendorBillKind =>
  lines.some((l) => (l.kind ?? 'GRN') === 'GRN') ? 'GOODS' : 'EXPENSE';

export interface BillLineShape { kind?: string | null; grnLineId?: string | null; itemId?: string | null; ledgerId?: string | null; description?: string | null }

/**
 * Why a bill line's shape is refused, or null. A GRN line names the GRN line (the item comes from it) and no ledger; an
 * expense line names its expense ledger and a description, and never an item or a GRN line: stock items are billed
 * only from an accepted GRN line (the three-way match stays for them).
 */
export function billLineKindRefusal(l: BillLineShape, i: number): Refusal | null {
  const kind = l.kind ?? 'GRN';
  if (kind !== 'GRN' && kind !== 'EXPENSE') return { code: 'BILL_LINE_KIND', message: `Line ${i + 1}: a line is a GRN line or an expense line`, field: `lines.${i}.kind` };
  if (kind === 'GRN') {
    if (!l.grnLineId) return { code: 'GRN_LINE_REQUIRED', message: `Line ${i + 1}: a goods line is billed from an accepted GRN line`, field: `lines.${i}.grnLineId` };
    if (l.ledgerId) return { code: 'BILL_LINE_KIND', message: `Line ${i + 1}: a GRN line posts to purchases: leave the expense ledger out`, field: `lines.${i}.ledgerId` };
    return null;
  }
  if (l.grnLineId || l.itemId) return { code: 'EXPENSE_LINE_NO_ITEM', message: `Line ${i + 1}: an expense line has no item or GRN line: a stock item is billed from its accepted GRN line`, field: `lines.${i}.itemId` };
  if (!l.ledgerId) return { code: 'EXPENSE_LEDGER_REQUIRED', message: `Line ${i + 1}: choose the expense ledger the line is booked to`, field: `lines.${i}.ledgerId` };
  if (!l.description?.trim()) return { code: 'EXPENSE_DESCRIPTION_REQUIRED', message: `Line ${i + 1}: describe the expense or service`, field: `lines.${i}.description` };
  return null;
}

/**
 * Why a ledger cannot be an expense line's head, or null: an expense or asset ledger, not a party's ledger and not one
 * of the posting control ledgers (bank, cash, GST, TDS, creditors and the like, given as `reserved`).
 */
export function expenseLedgerRefusal(l: { id: string; group: string; partyId?: string | null }, reserved: readonly string[], i: number): Refusal | null {
  const field = `lines.${i}.ledgerId`;
  if (l.partyId) return { code: 'EXPENSE_LEDGER', message: `Line ${i + 1}: a party's ledger is not an expense head`, field };
  if (reserved.includes(l.id)) return { code: 'EXPENSE_LEDGER', message: `Line ${i + 1}: a posting control ledger (bank, cash, GST, TDS, creditors) is not an expense head`, field };
  if (!(EXPENSE_LEDGER_GROUPS as readonly string[]).includes(l.group)) return { code: 'EXPENSE_LEDGER', message: `Line ${i + 1}: the expense head must be an expense or asset ledger`, field };
  return null;
}

/**
 * The purchase voucher of a bill with expense lines: each expense ledger is debited its lines' value before tax and
 * purchases the rest of the basic amount (the GRN lines); GST, round-off, the vendor and TDS as purchaseVoucherLines.
 */
export function billVoucherLines(
  t: Pick<BillTotals, 'basic' | 'cgstTotal' | 'sgstTotal' | 'igstTotal' | 'roundOff' | 'billTotal' | 'tdsAmount'>, l: PurchaseLedgers, expense: readonly { ledgerId: string; amount: number }[],
): { lines: VoucherLineInput[]; missing: string[] } {
  const byLedger = new Map<string, number>();
  for (const e of expense) byLedger.set(e.ledgerId, r2((byLedger.get(e.ledgerId) ?? 0) + e.amount));
  const expenseTotal = r2([...byLedger.values()].reduce((s, a) => s + a, 0));
  const base = purchaseVoucherLines({ ...t, basic: r2(t.basic - expenseTotal) }, l);
  if (base.missing.length) return base;
  const out: VoucherLineInput[] = [];
  for (const [ledgerId, a] of byLedger) if (a > 0) out.push({ ledgerId, debit: a, credit: 0 });
  return { lines: [...out, ...base.lines], missing: [] };
}

// ---------------------------------------------------------------- 4c-1: a note's leftover applied to other bills

/** The open-item side a note's leftover settles: a debit note our vendor's bills (P), a credit note our customer's invoices (R). */
export const noteApplySide = (kind: NoteKind): OpenItemSide => (kind === 'DEBIT' ? 'P' : 'R');

/**
 * Why a note's unadjusted amount cannot be applied, or null: only a posted note, with something left unadjusted, and
 * each allocation within what the bill still owes (the allocation rules of receipts and payments).
 */
export function noteApplyRefusal(
  n: { status: string; total: number; adjusted: number }, allocations: readonly { openItemId: string; amount: number }[], outstanding: Readonly<Record<string, number>>,
): Refusal | null {
  if (n.status !== 'AU') return { code: 'INVALID_STATUS', message: 'Only a posted note\'s unadjusted amount is applied to another bill' };
  const left = r2(n.total - n.adjusted);
  if (!(left > 0)) return { code: 'NOTHING_TO_ALLOCATE', message: 'The whole note is adjusted: nothing is left to apply' };
  if (!allocations.length) return { code: 'NOTHING_TO_ALLOCATE', message: 'Choose the bill and amount to apply the note to', field: 'allocations' };
  return allocationRefusal(left, allocations, outstanding);
}

// ---------------------------------------------------------------- 4c-1: TDS challans and the TDS return

export const TDS_CHALLAN_DOC = { docType: 'acc.tds_challan', label: 'TDS challan' } as const;
/** A BSR code: the 7-digit code of the bank branch that took the tax. */
export const BSR_CODE_PATTERN = /^\d{7}$/;

export interface TdsChallanInput {
  sectionCode: string; periodFrom: string; periodTo: string; challanNo: string; challanDate: string; bsrCode: string; paidOn: string;
  tdsAmount: number; interest: number; fee: number;
}

/** Why a challan cannot be saved, or null: the number, the BSR code, a period, a paid date on or after the challan date, amounts in paise. */
export function tdsChallanRefusal(c: TdsChallanInput): Refusal | null {
  if (!c.sectionCode.trim()) return { code: 'TDS_SECTION_REQUIRED', message: 'Give the TDS section the challan pays', field: 'sectionCode' };
  if (!c.challanNo.trim()) return { code: 'CHALLAN_NO_REQUIRED', message: 'Give the challan serial number', field: 'challanNo' };
  if (!BSR_CODE_PATTERN.test(c.bsrCode.trim())) return { code: 'BSR_CODE', message: 'The BSR code is the 7 digits of the bank branch', field: 'bsrCode' };
  if (c.periodTo.slice(0, 10) < c.periodFrom.slice(0, 10)) return { code: 'INVALID_DATES', message: 'The period ends on or after it starts', field: 'periodTo' };
  if (c.paidOn.slice(0, 10) < c.periodFrom.slice(0, 10)) return { code: 'INVALID_DATES', message: 'The tax is paid after the period starts', field: 'paidOn' };
  for (const f of ['tdsAmount', 'interest', 'fee'] as const) {
    if (!(c[f] >= 0) || r2(c[f]) !== c[f]) return { code: 'CHALLAN_AMOUNT', message: 'Amounts are zero or more, in rupees and paise', field: f };
  }
  if (!(c.tdsAmount > 0)) return { code: 'CHALLAN_AMOUNT', message: 'Give the TDS paid by the challan', field: 'tdsAmount' };
  return null;
}
export const challanTotal = (c: Pick<TdsChallanInput, 'tdsAmount' | 'interest' | 'fee'>) => r2(c.tdsAmount + c.interest + c.fee);

export interface TdsDeduction { docType: string; docId: string; docNo: string | null; docDate: string; partyCode: string; partyName: string; pan: string | null; sectionCode: string; ratePct: number; base: number; tds: number }
export interface TdsChallanRef {
  id: string; sectionCode: string; periodFrom: string; periodTo: string; challanNo: string; challanDate: string; bsrCode: string; paidOn: string; tdsAmount: number;
  /** Interest and fee paid on the challan beside the tax (the 26Q file has a field for each). */
  interest?: number; fee?: number;
}
export interface TdsReturnRow extends TdsDeduction { challanId: string | null; challanNo: string | null; challanDate: string | null; bsrCode: string | null; paidOn: string | null }
export interface TdsReturnSection { sectionCode: string; deductions: number; base: number; deducted: number; deposited: number; difference: number; challans: number }

/**
 * The TDS return (section-wise deductions with the challan that paid them): each deduction takes the challan of its
 * section whose period holds the deduction date (the latest such challan when two cover it). Per section: what was
 * deducted, what the challans of that section deposited, and the difference still to deposit (negative: paid more).
 */
export function tdsReturn(deductions: readonly TdsDeduction[], challans: readonly TdsChallanRef[]): { rows: TdsReturnRow[]; sections: TdsReturnSection[] } {
  const d10 = (s: string) => s.slice(0, 10);
  const rows = deductions.map((d): TdsReturnRow => {
    const c = challans
      .filter((x) => x.sectionCode === d.sectionCode && d10(x.periodFrom) <= d10(d.docDate) && d10(d.docDate) <= d10(x.periodTo))
      .sort((a, b) => d10(b.challanDate).localeCompare(d10(a.challanDate)))[0];
    return { ...d, challanId: c?.id ?? null, challanNo: c?.challanNo ?? null, challanDate: c ? d10(c.challanDate) : null, bsrCode: c?.bsrCode ?? null, paidOn: c ? d10(c.paidOn) : null };
  });
  const codes = [...new Set([...deductions.map((d) => d.sectionCode), ...challans.map((c) => c.sectionCode)])].sort();
  const sections = codes.map((code): TdsReturnSection => {
    const ds = deductions.filter((d) => d.sectionCode === code);
    const cs = challans.filter((c) => c.sectionCode === code);
    const deducted = r2(ds.reduce((s, d) => s + d.tds, 0));
    const deposited = r2(cs.reduce((s, c) => s + c.tdsAmount, 0));
    return { sectionCode: code, deductions: ds.length, base: r2(ds.reduce((s, d) => s + d.base, 0)), deducted, deposited, difference: r2(deducted - deposited), challans: cs.length };
  });
  return { rows, sections };
}

// ---------------------------------------------------------------- 4c-1: e-invoice of a credit note

/** The audit entity of a note's e-invoice jobs. */
export const NOTE_EINVOICE_DOC = { docType: 'acc.note_einvoice', label: 'Credit note e-invoice' } as const;

/**
 * A posted credit note needs an IRN when the company uses a GSP and the customer is GST registered (B2B), as its
 * invoice did. A debit note we raise on a vendor is not ours to report: the vendor's credit note is.
 */
export const noteEinvoiceRequired = (gsp: Pick<GspSettings, 'enabled' | 'provider'>, kind: NoteKind, partyGstin: string | null | undefined): boolean =>
  kind === 'CREDIT' && einvoiceRequired(gsp, partyGstin);
