import { billLineKindRefusal, creditNoteQcRefusal, einvoiceRetryRefusal, EinvoiceStatus, NoteKind, NoteReason, roundOffRefusal, tdsAmount, voucherTotals } from '@erp/shared';
import { can, PermissionHolder } from '@/lib/permissions';
import type { BillableLine, Note, NoteSourceLine, OpeningBalance, Payment, TdsChallan, TdsSection, VendorBill } from '@/lib/types';
import { AllocationDraft, allocationLines, allocationProblem, amountOf } from './accountsForm';
import type { OpenBill } from '@/lib/types';

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const today = () => new Date().toISOString().slice(0, 10);
const day = (v: string | null | undefined) => (v ? v.slice(0, 10) : '');
/** A stored amount for a form box: blank when zero or missing. */
const box = (v: string | number | null | undefined) => (v === null || v === undefined || amountOf(v) === 0 ? '' : String(amountOf(v)));
const trimmed = (v: string) => (v.trim() ? v.trim() : undefined);

// ---------------------------------------------------------------- vendor bills

/** The TDS choice on a bill: the vendor's own section (sent as nothing), none (null) or a section's id. */
export const TDS_VENDOR = 'VENDOR';
export const TDS_NONE = 'NONE';

export interface BillFormLine {
  grnLineId: string; grnNo: string; poNo: string; itemCode: string; itemName: string; uom: string;
  acceptedQty: number; billedQty: number; toBill: number;
  /** The PO rate (else the GRN's) shown beside the rate typed; absent when purchase_rate is hidden. */
  refRate: string;
  qty: string; rate: string; discPct: string; remarks: string;
}
/**
 * 4c-1: an expense or service line (freight, repairs, rent, power, services): an expense head (ledger), what it is,
 * the SAC/HSN code (its slab gives the GST; blank with a category other than Taxable), quantity, rate and discount.
 */
export interface ExpenseFormLine {
  ledgerId: string; ledgerName: string; description: string; hsnId: string; hsnCode: string; taxCategory: string; qty: string; rate: string; discPct: string; remarks: string;
}
export interface VendorBillForm {
  docDate: string; vendorId: string; poId: string; grnId: string; billNo: string; billDate: string; dueDate: string; roundOff: string;
  tdsChoice: string; remarks: string; lines: BillFormLine[]; expenses: ExpenseFormLine[];
}

export const emptyVendorBillForm = (date = today()): VendorBillForm => ({
  docDate: date, vendorId: '', poId: '', grnId: '', billNo: '', billDate: date, dueDate: '', roundOff: '', tdsChoice: TDS_VENDOR, remarks: '', lines: [], expenses: [],
});
export const emptyExpenseLine = (): ExpenseFormLine => ({ ledgerId: '', ledgerName: '', description: '', hsnId: '', hsnCode: '', taxCategory: '', qty: '1', rate: '', discPct: '', remarks: '' });

/**
 * "Pull lines": each GRN line still to bill as a bill line, its quantity what is left to bill and its rate the PO's
 * (else the GRN's). Lines already on the form keep what was typed. With rates hidden the rate is left blank (not sent).
 */
export function billLinesFromBillable(items: readonly BillableLine[], existing: readonly BillFormLine[] = [], ratesHidden = false): BillFormLine[] {
  const kept = new Map(existing.map((l) => [l.grnLineId, l]));
  return items.filter((i) => i.toBill > 0 || kept.has(i.grnLineId)).map((i) => {
    const ref = ratesHidden ? '' : i.poRate !== null && i.poRate !== undefined ? String(i.poRate) : i.grnRate !== undefined ? String(i.grnRate) : '';
    const base: BillFormLine = {
      grnLineId: i.grnLineId, grnNo: i.grnNo ?? '', poNo: i.poNo ?? '', itemCode: i.itemCode, itemName: i.itemName, uom: i.uom,
      acceptedQty: amountOf(i.acceptedQty), billedQty: amountOf(i.billedQty), toBill: amountOf(i.toBill), refRate: ref,
      qty: String(amountOf(i.toBill)), rate: ref, discPct: '', remarks: '',
    };
    const k = kept.get(i.grnLineId);
    return k ? { ...base, qty: k.qty, rate: k.rate, discPct: k.discPct, remarks: k.remarks } : base;
  });
}

/** A saved bill back into the form (what is left to bill on a line: accepted less billed on other bills). */
export const formFromVendorBill = (d: VendorBill): VendorBillForm => ({
  docDate: day(d.docDate), vendorId: d.vendorId, poId: d.poId ?? '', grnId: d.grnId ?? '', billNo: d.billNo, billDate: day(d.billDate), dueDate: day(d.dueDate),
  roundOff: box(d.roundOff), tdsChoice: d.tdsSectionId ?? TDS_NONE, remarks: d.remarks ?? '',
  expenses: d.lines.filter((l) => l.kind === 'EXPENSE').map((l) => ({
    ledgerId: l.ledgerId ?? '', ledgerName: l.ledger ? `${l.ledger.code} · ${l.ledger.name}` : '', description: l.description ?? '', hsnId: l.hsnId ?? '', hsnCode: l.hsn?.code ?? '',
    taxCategory: l.taxCategory ?? '', qty: String(amountOf(l.qty)), rate: l.rate !== undefined ? String(amountOf(l.rate)) : '', discPct: box(l.discPct), remarks: l.remarks ?? '',
  })),
  lines: d.lines.filter((l) => l.kind !== 'EXPENSE').map((l) => ({
    grnLineId: l.grnLineId ?? '', grnNo: l.grnNo ?? '', poNo: l.poNo ?? '', itemCode: l.item?.code ?? '', itemName: l.item?.name ?? '', uom: l.uom?.code ?? '',
    acceptedQty: amountOf(l.acceptedQty), billedQty: amountOf(l.billedElsewhere), toBill: r2(amountOf(l.acceptedQty) - amountOf(l.billedElsewhere)),
    refRate: l.poRate !== null && l.poRate !== undefined ? String(amountOf(l.poRate)) : '',
    qty: String(amountOf(l.qty)), rate: l.rate !== undefined ? String(amountOf(l.rate)) : '', discPct: box(l.discPct), remarks: l.remarks ?? '',
  })),
});

export function vendorBillProblem(f: VendorBillForm, ratesHidden = false): string | null {
  if (!f.docDate) return 'Give the date';
  if (!f.vendorId) return 'Choose the vendor';
  if (!f.billNo.trim()) return "Give the vendor's invoice number";
  if (!f.billDate) return "Give the vendor's invoice date";
  if (f.dueDate && f.dueDate < f.billDate) return 'The due date cannot be before the bill date';
  if (f.roundOff.trim()) {
    const why = roundOffRefusal(amountOf(f.roundOff));
    if (why) return why.message;
  }
  if (!f.lines.length && !f.expenses.length) return 'Pull the GRN lines to bill, or add an expense line';
  for (const [i, l] of f.lines.entries()) {
    if (!(amountOf(l.qty) > 0)) return `Line ${i + 1}: give a quantity above zero`;
    if (!ratesHidden && l.rate.trim() !== '' && amountOf(l.rate) < 0) return `Line ${i + 1}: the rate cannot be below zero`;
    const disc = amountOf(l.discPct);
    if (disc < 0 || disc > 100) return `Line ${i + 1}: the discount is 0 to 100%`;
  }
  return expenseProblem(f.expenses, ratesHidden);
}

/** Why the expense lines cannot be saved yet, or null (the shared line-kind rule, then the amounts and the SAC code). */
export function expenseProblem(lines: readonly ExpenseFormLine[], ratesHidden = false): string | null {
  if (lines.length && ratesHidden) return 'Expense lines need their rates, which your role does not see';
  for (const [i, l] of lines.entries()) {
    const n = `Expense line ${i + 1}`;
    const why = billLineKindRefusal({ kind: 'EXPENSE', ledgerId: l.ledgerId || null, description: l.description }, i);
    if (why) return why.code === 'EXPENSE_LEDGER_REQUIRED' ? `${n}: choose the expense ledger` : `${n}: describe the expense or service`;
    if (!(amountOf(l.qty) > 0)) return `${n}: give a quantity above zero`;
    if (l.rate.trim() === '' || amountOf(l.rate) < 0) return `${n}: give the rate`;
    const disc = amountOf(l.discPct);
    if (disc < 0 || disc > 100) return `${n}: the discount is 0 to 100%`;
    if (!l.hsnId && (!l.taxCategory || l.taxCategory === 'TAXABLE')) return `${n}: choose the SAC code, or a tax category other than Taxable`;
  }
  return null;
}

/** The expense line's taxable value before GST (quantity x rate less discount), for the running total on the page. */
export const expenseValue = (l: ExpenseFormLine) => r2(amountOf(l.qty) * amountOf(l.rate) * (1 - amountOf(l.discPct) / 100));

/** The bill body: the TDS section left out for the vendor's own, null for none. Rates are not sent when hidden or blank. */
export function vendorBillBody(f: VendorBillForm, opts: { rowVersion?: number; ratesHidden?: boolean } = {}) {
  return {
    docDate: f.docDate, vendorId: f.vendorId, poId: f.poId || null, grnId: f.grnId || null, billNo: f.billNo.trim(), billDate: f.billDate,
    ...(f.dueDate ? { dueDate: f.dueDate } : {}),
    ...(f.roundOff.trim() ? { roundOff: amountOf(f.roundOff) } : {}),
    ...(f.tdsChoice === TDS_VENDOR ? {} : { tdsSectionId: f.tdsChoice === TDS_NONE || !f.tdsChoice ? null : f.tdsChoice }),
    ...(trimmed(f.remarks) ? { remarks: trimmed(f.remarks) } : {}),
    lines: [
      ...f.lines.map((l) => ({
        grnLineId: l.grnLineId, qty: amountOf(l.qty),
        ...(!opts.ratesHidden && l.rate.trim() !== '' ? { rate: amountOf(l.rate) } : {}),
        ...(l.discPct.trim() !== '' && amountOf(l.discPct) ? { discPct: amountOf(l.discPct) } : {}),
        ...(trimmed(l.remarks) ? { remarks: trimmed(l.remarks) } : {}),
      })),
      ...f.expenses.map((l) => ({
        kind: 'EXPENSE', ledgerId: l.ledgerId, description: l.description.trim(), qty: amountOf(l.qty), rate: amountOf(l.rate),
        ...(l.hsnId ? { hsnId: l.hsnId } : {}), ...(l.taxCategory ? { taxCategory: l.taxCategory } : {}),
        ...(l.discPct.trim() !== '' && amountOf(l.discPct) ? { discPct: amountOf(l.discPct) } : {}),
        ...(trimmed(l.remarks) ? { remarks: trimmed(l.remarks) } : {}),
      })),
    ],
    ...(opts.rowVersion !== undefined ? { rowVersion: opts.rowVersion } : {}),
  };
}

// ---------------------------------------------------------------- vendor payments

export interface PaymentForm {
  docDate: string; partyId: string; ledgerId: string; amount: string; tdsSectionId: string; mode: string;
  instrumentNo: string; instrumentDate: string; bankName: string; printName: string; remarks: string;
}

export const emptyPaymentForm = (date = today()): PaymentForm => ({
  docDate: date, partyId: '', ledgerId: '', amount: '', tdsSectionId: '', mode: 'NEFT', instrumentNo: '', instrumentDate: '', bankName: '', printName: '', remarks: '',
});

export const formFromPayment = (d: Payment): PaymentForm => ({
  docDate: day(d.docDate), partyId: d.partyId, ledgerId: d.ledgerId, amount: String(amountOf(d.amount)), tdsSectionId: d.tdsSectionId ?? '', mode: d.mode ?? '',
  instrumentNo: d.bankDetails?.instrumentNo ?? '', instrumentDate: day(d.bankDetails?.instrumentDate), bankName: d.bankDetails?.bankName ?? '',
  printName: d.bankDetails?.printName ?? '', remarks: d.remarks ?? '',
});

/** A saved payment's planned allocations as the form's draft. */
export const draftFromPayment = (d: Pick<Payment, 'allocations'>): AllocationDraft =>
  Object.fromEntries(d.allocations.filter((a) => a.status !== 'RELEASED').map((a) => [a.openItemId, String(amountOf(a.amount))]));

/** Gross, the TDS a rate takes (the shared rule: whole rupees) and what the bank pays. */
export function paymentNet(amount: number, tdsRatePct = 0) {
  const tds = tdsAmount(amount, tdsRatePct);
  return { tds, net: r2(amount - tds) };
}

export function paymentProblem(f: PaymentForm, draft: AllocationDraft, bills: readonly OpenBill[]): string | null {
  if (!f.docDate) return 'Give the date';
  if (!f.partyId) return 'Choose the vendor';
  if (!f.ledgerId) return 'Choose the bank or cash ledger the money is paid from';
  const amount = amountOf(f.amount);
  if (!(amount > 0) || r2(amount) !== amount) return 'Give an amount above zero in rupees and paise';
  return allocationProblem(amount, draft, bills);
}

/** The payment body: allocations always sent (an empty list keeps it all as an advance). Bank details only when shown. */
export function paymentBody(f: PaymentForm, draft: AllocationDraft, opts: { rowVersion?: number; bankHidden?: boolean } = {}) {
  const bank = { instrumentNo: trimmed(f.instrumentNo), instrumentDate: f.instrumentDate || undefined, bankName: trimmed(f.bankName) };
  const hasBank = !opts.bankHidden && Object.values(bank).some(Boolean);
  return {
    docDate: f.docDate, partyId: f.partyId, ledgerId: f.ledgerId, amount: amountOf(f.amount), tdsSectionId: f.tdsSectionId || null,
    ...(f.mode ? { mode: f.mode } : {}),
    ...(hasBank ? { bankDetails: bank } : {}),
    ...(!opts.bankHidden && trimmed(f.printName) ? { printName: trimmed(f.printName) } : {}),
    ...(trimmed(f.remarks) ? { remarks: trimmed(f.remarks) } : {}),
    allocations: allocationLines(draft),
    ...(opts.rowVersion !== undefined ? { rowVersion: opts.rowVersion } : {}),
  };
}

// ---------------------------------------------------------------- debit and credit notes

export interface NoteFormLine { sourceLineId: string; qty: string; rate: string; rejectionMemoId: string; remarks: string }
export interface NoteForm {
  kind: NoteKind; docDate: string; partyId: string; sourceId: string; noteReason: NoteReason; refNo: string; refDate: string; remarks: string; lines: NoteFormLine[];
  /** Why the note credits goods QC rejected (a credit note of a sales return, a line above the QC accepted quantity). */
  qcRejectedReason: string;
}
/** What QC accepted and rejected per source line, for a credit note of a sales return. */
export type NoteQc = ReadonlyMap<string, { accepted: number; rejected: number }>;
export const noteQcOf = (d: Pick<Note, 'salesReturn'> | null | undefined): NoteQc | undefined =>
  d?.salesReturn ? new Map(d.salesReturn.lines.map((l) => [l.sourceLineId, { accepted: l.accepted, rejected: l.rejected }])) : undefined;

export const emptyNoteForm = (kind: NoteKind = 'DEBIT', date = today()): NoteForm => ({
  kind, docDate: date, partyId: '', sourceId: '', noteReason: kind === 'DEBIT' ? 'REJECTION' : 'SALES_RETURN', refNo: '', refDate: '', remarks: '', lines: [], qcRejectedReason: '',
});

export const formFromNote = (d: Note): NoteForm => ({
  kind: d.kind, docDate: day(d.docDate), partyId: d.partyId, sourceId: d.sourceId, noteReason: d.noteReason as NoteReason, refNo: d.refNo ?? '', refDate: day(d.refDate),
  remarks: d.remarks ?? '', qcRejectedReason: d.qcRejectedReason ?? '',
  lines: d.lines.map((l) => ({ sourceLineId: l.sourceLineId, qty: String(amountOf(l.qty)), rate: String(amountOf(l.rate)), rejectionMemoId: l.rejectionMemoId ?? '', remarks: l.remarks ?? '' })),
});

/** Source lines as note lines with nothing typed yet (lines already on the form keep what was typed). */
export function noteLinesFromSource(lines: readonly NoteSourceLine[], existing: readonly NoteFormLine[] = []): NoteFormLine[] {
  const kept = new Map(existing.map((l) => [l.sourceLineId, l]));
  return lines.map((l) => kept.get(l.id) ?? { sourceLineId: l.id, qty: '', rate: String(l.rate), rejectionMemoId: '', remarks: '' });
}

/** Lines with a quantity typed are the note's lines. */
const noteLinesTaken = (f: NoteForm) => f.lines.filter((l) => l.qty.trim() !== '' && amountOf(l.qty) !== 0);

/** Basic value of the lines typed (quantity × rate), before GST (the server adds the source line's GST). */
export const noteBasic = (f: NoteForm) => r2(noteLinesTaken(f).reduce((s, l) => s + amountOf(l.qty) * amountOf(l.rate), 0));

/** The QC-rejected quantity the lines typed take in, above what QC accepted (a credit note of a sales return). */
export const noteRejectedIncluded = (f: NoteForm, qc?: NoteQc) =>
  qc ? r2(noteLinesTaken(f).reduce((s, l) => s + Math.max(0, amountOf(l.qty) - (qc.get(l.sourceLineId)?.accepted ?? 0)), 0)) : 0;

export function noteProblem(f: NoteForm, source: readonly NoteSourceLine[] = [], qc?: NoteQc): string | null {
  if (!f.docDate) return 'Give the date';
  if (!f.sourceId) return f.kind === 'DEBIT' ? 'Choose the posted vendor bill' : 'Choose the issued sales invoice';
  const taken = noteLinesTaken(f);
  if (!taken.length) return 'Give a quantity on at least one line';
  for (const l of taken) {
    const i = f.lines.indexOf(l);
    const s = source.find((x) => x.id === l.sourceLineId);
    if (!(amountOf(l.qty) > 0)) return `Line ${i + 1}: give a quantity above zero`;
    if (s && amountOf(l.qty) > s.room) return `Line ${i + 1}: more than the ${s.room} left on the line after earlier notes`;
    if (l.rate.trim() !== '' && amountOf(l.rate) < 0) return `Line ${i + 1}: the rate cannot be below zero`;
  }
  if (qc) {
    // The same rule as the server (shared creditNoteQcRefusal): nothing above what came back; rejected goods need a reason.
    const why = creditNoteQcRefusal(taken.map((l) => ({ seq: f.lines.indexOf(l) + 1, qty: amountOf(l.qty), ...(qc.get(l.sourceLineId) ?? { accepted: 0, rejected: 0 }) })), f.qcRejectedReason);
    if (why) return why.message;
  }
  return null;
}

export function noteBody(f: NoteForm, rowVersion?: number) {
  return {
    kind: f.kind, docDate: f.docDate, sourceId: f.sourceId, noteReason: f.noteReason,
    ...(trimmed(f.refNo) ? { refNo: trimmed(f.refNo) } : {}), ...(f.refDate ? { refDate: f.refDate } : {}), ...(trimmed(f.remarks) ? { remarks: trimmed(f.remarks) } : {}),
    ...(trimmed(f.qcRejectedReason) ? { qcRejectedReason: trimmed(f.qcRejectedReason) } : {}),
    lines: noteLinesTaken(f).map((l) => ({
      sourceLineId: l.sourceLineId, qty: amountOf(l.qty),
      ...(l.rate.trim() !== '' ? { rate: amountOf(l.rate) } : {}),
      ...(l.rejectionMemoId ? { rejectionMemoId: l.rejectionMemoId } : {}),
      ...(trimmed(l.remarks) ? { remarks: trimmed(l.remarks) } : {}),
    })),
    ...(rowVersion !== undefined ? { rowVersion } : {}),
  };
}

// ---------------------------------------------------------------- opening balances

/** A ledger balance, or a party's open bill (partyId set: refNo needed; customer debit, vendor credit). */
export interface OpeningFormLine {
  ledgerId: string; partyId: string; partyType: string; refNo: string; refDate: string; dueDate: string; debit: string; credit: string; remarks: string;
}
export interface OpeningForm { remarks: string; lines: OpeningFormLine[] }

export const emptyOpeningLine = (): OpeningFormLine => ({ ledgerId: '', partyId: '', partyType: '', refNo: '', refDate: '', dueDate: '', debit: '', credit: '', remarks: '' });
export const emptyOpeningForm = (): OpeningForm => ({ remarks: '', lines: [emptyOpeningLine()] });

export const formFromOpening = (d: OpeningBalance): OpeningForm => ({
  remarks: d.remarks ?? '',
  lines: d.lines.map((l) => ({
    ledgerId: l.ledgerId, partyId: l.partyId ?? '', partyType: l.party?.type ?? '', refNo: l.refNo ?? '', refDate: day(l.refDate), dueDate: day(l.dueDate),
    debit: box(l.debit), credit: box(l.credit), remarks: l.remarks ?? '',
  })),
});

/** Running totals: debit, credit and the suspense difference (debit − credit) the suspense ledger takes. */
export function openingTotals(f: OpeningForm) {
  const t = voucherTotals(f.lines.map((l) => ({ debit: amountOf(l.debit), credit: amountOf(l.credit) })));
  return { debit: r2(t.debit), credit: r2(t.credit), suspense: r2(t.debit - t.credit) };
}

export function openingProblem(f: OpeningForm): string | null {
  if (!f.lines.length) return 'Add at least one ledger balance';
  const seen = new Set<string>();
  for (const [i, l] of f.lines.entries()) {
    const n = i + 1;
    if (!l.partyId && !l.ledgerId) return `Line ${n}: choose the ledger or the party`;
    const d = amountOf(l.debit), c = amountOf(l.credit);
    if (d < 0 || c < 0 || (d > 0) === (c > 0) || r2(d) !== d || r2(c) !== c) return `Line ${n}: give a debit or a credit above zero in rupees and paise, not both`;
    if (l.partyId) {
      if (!l.refNo.trim()) return `Line ${n}: give the open bill's number`;
      if (l.partyType === 'CUSTOMER' && !(d > 0)) return `Line ${n}: a customer's open bill is a debit (it owes us)`;
      if (l.partyType === 'VENDOR' && !(c > 0)) return `Line ${n}: a vendor's open bill is a credit (we owe it)`;
      if (l.refDate && l.dueDate && l.dueDate < l.refDate) return `Line ${n}: the due date cannot be before the bill date`;
    } else {
      if (seen.has(l.ledgerId)) return `Line ${n}: the ledger already has an opening balance in this entry`;
      seen.add(l.ledgerId);
    }
  }
  return null;
}

/**
 * The opening entry body. A party line's ledger is the party's own (the server puts it in), so it sends the party's
 * ledger when known, else the party id as a stand-in; its bill number and dates go with it.
 */
export function openingBody(f: OpeningForm, rowVersion?: number) {
  return {
    ...(trimmed(f.remarks) ? { remarks: trimmed(f.remarks) } : {}),
    lines: f.lines.map((l) => ({
      ledgerId: l.ledgerId || l.partyId, debit: amountOf(l.debit), credit: amountOf(l.credit),
      ...(l.partyId ? { partyId: l.partyId, refNo: l.refNo.trim(), ...(l.refDate ? { refDate: l.refDate } : {}), ...(l.dueDate ? { dueDate: l.dueDate } : {}) } : {}),
      ...(trimmed(l.remarks) ? { remarks: trimmed(l.remarks) } : {}),
    })),
    ...(rowVersion !== undefined ? { rowVersion } : {}),
  };
}

// ---------------------------------------------------------------- TDS sections

export interface TdsSectionForm { code: string; name: string; ratePct: string; onBasic: boolean; effectiveFrom: string; effectiveTo: string }

export const emptyTdsSectionForm = (date = today()): TdsSectionForm => ({ code: '', name: '', ratePct: '', onBasic: true, effectiveFrom: date, effectiveTo: '' });
export const formFromTdsSection = (d: TdsSection): TdsSectionForm => ({
  code: d.code, name: d.name, ratePct: String(amountOf(d.ratePct)), onBasic: d.onBasic, effectiveFrom: day(d.effectiveFrom), effectiveTo: day(d.effectiveTo),
});

export function tdsSectionProblem(f: TdsSectionForm): string | null {
  if (!f.code.trim()) return 'Give the section code, e.g. 194C';
  if (!f.name.trim()) return 'Give the name';
  const rate = amountOf(f.ratePct);
  if (f.ratePct.trim() === '' || rate < 0 || rate > 100 || r2(rate) !== rate) return 'Give the rate, 0 to 100% with up to two decimals';
  if (!f.effectiveFrom) return 'Give the date the rate starts';
  if (f.effectiveTo && f.effectiveTo < f.effectiveFrom) return 'The end date cannot be before the start date';
  return null;
}

export function tdsSectionBody(f: TdsSectionForm, opts: { draft?: boolean; rowVersion?: number } = {}) {
  return {
    code: f.code.trim().toUpperCase(), name: f.name.trim(), ratePct: amountOf(f.ratePct), onBasic: f.onBasic, effectiveFrom: f.effectiveFrom,
    effectiveTo: f.effectiveTo || null, ...(opts.draft ? { draft: true } : {}),
    ...(opts.rowVersion !== undefined ? { rowVersion: opts.rowVersion } : {}),
  };
}

// ---------------------------------------------------------------- a note's leftover (4c-1)

/** Why the leftover cannot be applied as typed, or null: the shared allocation rule over the unadjusted amount. */
export const noteApplyProblem = (unadjusted: number, draft: AllocationDraft, bills: readonly OpenBill[]): string | null =>
  !allocationLines(draft).length ? 'Give an amount against at least one bill' : allocationProblem(unadjusted, draft, bills);

/** A credit note's failed IRN job may be retried by a user with acc.note_einvoice.create. */
export const canRetryNoteEinvoice = (user: PermissionHolder | null | undefined, noteStatus: string, status: EinvoiceStatus) =>
  can(user, 'acc.note_einvoice.create') && !einvoiceRetryRefusal(noteStatus, status);

// ---------------------------------------------------------------- TDS challans (4c-1)

export interface TdsChallanForm {
  sectionCode: string; periodFrom: string; periodTo: string; challanNo: string; challanDate: string; bsrCode: string; paidOn: string;
  tdsAmount: string; interest: string; fee: string; remarks: string;
}
export const emptyTdsChallanForm = (date = today()): TdsChallanForm => ({
  sectionCode: '', periodFrom: '', periodTo: '', challanNo: '', challanDate: date, bsrCode: '', paidOn: date, tdsAmount: '', interest: '', fee: '', remarks: '',
});
export const formFromTdsChallan = (d: TdsChallan): TdsChallanForm => ({
  sectionCode: d.sectionCode, periodFrom: day(d.periodFrom), periodTo: day(d.periodTo), challanNo: d.challanNo, challanDate: day(d.challanDate), bsrCode: d.bsrCode,
  paidOn: day(d.paidOn), tdsAmount: String(amountOf(d.tdsAmount)), interest: box(d.interest), fee: box(d.fee), remarks: d.remarks ?? '',
});

/** The challan's total: TDS, interest and fee. */
export const challanFormTotal = (f: TdsChallanForm) => r2(amountOf(f.tdsAmount) + amountOf(f.interest) + amountOf(f.fee));

export function tdsChallanProblem(f: TdsChallanForm): string | null {
  if (!f.sectionCode.trim()) return 'Choose the TDS section the challan pays';
  if (!f.periodFrom || !f.periodTo) return 'Give the period the challan pays';
  if (f.periodTo < f.periodFrom) return 'The period ends on or after it starts';
  if (!f.challanNo.trim()) return 'Give the challan serial number';
  if (!f.challanDate) return 'Give the challan date';
  if (!/^\d{7}$/.test(f.bsrCode.trim())) return 'The BSR code is the 7 digits of the bank branch';
  if (!f.paidOn) return 'Give the date the tax was paid';
  if (f.paidOn < f.periodFrom) return 'The tax is paid after the period starts';
  const tds = amountOf(f.tdsAmount);
  if (!(tds > 0) || r2(tds) !== tds) return 'Give the TDS paid in rupees and paise';
  for (const [k, label] of [['interest', 'interest'], ['fee', 'fee']] as const) {
    const v = amountOf(f[k]);
    if (v < 0 || r2(v) !== v) return `The ${label} is zero or more, in rupees and paise`;
  }
  return null;
}

export function tdsChallanBody(f: TdsChallanForm, rowVersion?: number) {
  return {
    sectionCode: f.sectionCode.trim().toUpperCase(), periodFrom: f.periodFrom, periodTo: f.periodTo, challanNo: f.challanNo.trim(), challanDate: f.challanDate,
    bsrCode: f.bsrCode.trim(), paidOn: f.paidOn, tdsAmount: amountOf(f.tdsAmount),
    ...(f.interest.trim() ? { interest: amountOf(f.interest) } : {}), ...(f.fee.trim() ? { fee: amountOf(f.fee) } : {}),
    ...(trimmed(f.remarks) ? { remarks: trimmed(f.remarks) } : {}),
    ...(rowVersion !== undefined ? { rowVersion } : {}),
  };
}
