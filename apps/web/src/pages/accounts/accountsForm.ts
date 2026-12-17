import {
  AccDocAction, accDocActionRefusal, AccDocStatus, allocateOldestFirst, allocationRefusal, AllocationInput, ReceiptStatus, voucherRefusal, voucherTotals,
} from '@erp/shared';
import { can, PermissionHolder } from '@/lib/permissions';
import type { Journal, LedgerMapping, MappingLedgerKey, OpenBill, Receipt } from '@/lib/types';
import { MAPPING_LEDGERS } from '@/lib/types';

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const today = () => new Date().toISOString().slice(0, 10);
/** A typed amount as a number (blank or not a number: 0). */
export const amountOf = (v: string | number | null | undefined) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

// ---------------------------------------------------------------- actions

export type AccAct = Exclude<AccDocAction, 'edit' | 'allocate'>;
export const ACC_ACT_LABEL: Record<AccAct, string> = { submit: 'Submit for approval', approve: 'Approve and post', reject: 'Reject', cancel: 'Cancel' };
export const ACC_REASON_ACTS: readonly AccAct[] = ['reject', 'cancel'];
const ACT_RIGHT: Record<AccAct, string> = { submit: 'edit', approve: 'approve', reject: 'approve', cancel: 'cancel' };

/** The accounts documents that share the draft, submit, approve flow (4a receipts and journals; 4b bills, payments, notes, opening balances). */
export type AccResource = 'acc.receipt' | 'acc.journal' | 'acc.vendor_bill' | 'acc.payment' | 'acc.note' | 'acc.opening_balance' | 'acc.cheque_return';
/** Per document exceptions: the right an action needs, and actions it never has (an approved opening entry is locked: no cancel). */
export interface AccActRules { rights?: Partial<Record<AccAct, string>>; never?: (status: AccDocStatus | ReceiptStatus) => readonly AccAct[] }
export const ACC_ACT_RULES: Partial<Record<AccResource, AccActRules>> = {
  'acc.opening_balance': { rights: { cancel: 'edit' }, never: (status) => (status === 'AU' ? ['cancel'] : []) },
};

/** The actions the status allows and the user holds, for a receipt (acc.receipt), a journal (acc.journal) or a 4b document. */
export const accActions = (user: PermissionHolder | null | undefined, resource: AccResource, label: string, status: AccDocStatus | ReceiptStatus) => {
  const rules = ACC_ACT_RULES[resource];
  const never = rules?.never?.(status) ?? [];
  return (Object.keys(ACC_ACT_LABEL) as AccAct[]).filter((a) => !never.includes(a) && !accDocActionRefusal(label, status, a) && can(user, `${resource}.${rules?.rights?.[a] ?? ACT_RIGHT[a]}`));
};

// ---------------------------------------------------------------- receipts

export interface ReceiptForm {
  docDate: string; partyId: string; ledgerId: string; amount: string; mode: string; orderId: string;
  instrumentNo: string; instrumentDate: string; bankName: string; remarks: string;
}
/** Allocate amounts typed per open bill, by open item id. */
export type AllocationDraft = Record<string, string>;

export const emptyReceiptForm = (date = today()): ReceiptForm => ({
  docDate: date, partyId: '', ledgerId: '', amount: '', mode: 'NEFT', orderId: '', instrumentNo: '', instrumentDate: '', bankName: '', remarks: '',
});

export const formFromReceipt = (d: Receipt): ReceiptForm => ({
  docDate: d.docDate.slice(0, 10), partyId: d.partyId, ledgerId: d.ledgerId, amount: String(amountOf(d.amount)), mode: d.mode ?? '', orderId: d.orderId ?? '',
  instrumentNo: d.bankDetails?.instrumentNo ?? '', instrumentDate: d.bankDetails?.instrumentDate?.slice(0, 10) ?? '', bankName: d.bankDetails?.bankName ?? '', remarks: d.remarks ?? '',
});

/** A saved receipt's planned allocations as the form's draft. */
export const draftFromReceipt = (d: Pick<Receipt, 'allocations'>): AllocationDraft =>
  Object.fromEntries(d.allocations.filter((a) => a.status !== 'RELEASED').map((a) => [a.openItemId, String(amountOf(a.amount))]));

/** Oldest bill first, each up to what it still owes, until the amount runs out (the server's default too). */
export function oldestFirstDraft(amount: number, bills: readonly OpenBill[]): AllocationDraft {
  const plan = allocateOldestFirst(amount, bills.map((b) => ({ id: b.id, docNo: b.docNo, docDate: b.docDate.slice(0, 10), dueDate: b.dueDate.slice(0, 10), outstanding: amountOf(b.outstanding) })));
  return Object.fromEntries(plan.allocations.map((a) => [a.openItemId, String(a.amount)]));
}

/** The allocations typed above zero, as the API takes them. */
export const allocationLines = (draft: AllocationDraft): AllocationInput[] =>
  Object.entries(draft).filter(([, v]) => v.trim() !== '' && amountOf(v) !== 0).map(([openItemId, v]) => ({ openItemId, amount: amountOf(v) }));

/** What the allocations take and what is left on the party as an advance. */
export function allocationSplit(amount: number, draft: AllocationDraft) {
  const allocated = r2(allocationLines(draft).reduce((s, a) => s + a.amount, 0));
  return { allocated, remaining: r2(amount - allocated) };
}

/** Why the allocations cannot be saved, or null (the shared rule: above zero, not above a bill's outstanding, not above the amount). */
export function allocationProblem(amount: number, draft: AllocationDraft, bills: readonly OpenBill[]): string | null {
  const why = allocationRefusal(amount, allocationLines(draft), Object.fromEntries(bills.map((b) => [b.id, amountOf(b.outstanding)])));
  return why?.message ?? null;
}

export function receiptProblem(f: ReceiptForm, draft: AllocationDraft, bills: readonly OpenBill[]): string | null {
  if (!f.docDate) return 'Give the date';
  if (!f.partyId) return 'Choose the party';
  if (!f.ledgerId) return 'Choose the bank or cash ledger the money went into';
  const amount = amountOf(f.amount);
  if (!(amount > 0) || r2(amount) !== amount) return 'Give an amount above zero in rupees and paise';
  return allocationProblem(amount, draft, bills);
}

/** The receipt body: allocations always sent (an empty list keeps it all as an advance). Bank details only when shown. */
export function receiptBody(f: ReceiptForm, draft: AllocationDraft, opts: { rowVersion?: number; bankHidden?: boolean } = {}) {
  const bank = { instrumentNo: f.instrumentNo.trim() || undefined, instrumentDate: f.instrumentDate || undefined, bankName: f.bankName.trim() || undefined };
  const hasBank = !opts.bankHidden && Object.values(bank).some(Boolean);
  return {
    docDate: f.docDate, partyId: f.partyId, ledgerId: f.ledgerId, amount: amountOf(f.amount),
    ...(f.mode ? { mode: f.mode } : {}),
    orderId: f.orderId || null,
    ...(hasBank ? { bankDetails: bank } : {}),
    ...(f.remarks.trim() ? { remarks: f.remarks.trim() } : {}),
    allocations: allocationLines(draft),
    ...(opts.rowVersion !== undefined ? { rowVersion: opts.rowVersion } : {}),
  };
}

// ---------------------------------------------------------------- journals

export interface JournalFormLine { ledgerId: string; debit: string; credit: string; remarks: string }
export interface JournalForm { docDate: string; refNo: string; narration: string; adjustReason: string; lines: JournalFormLine[] }

export const emptyJournalLine = (): JournalFormLine => ({ ledgerId: '', debit: '', credit: '', remarks: '' });
/** Starts with one debit line and one credit line. */
export const emptyJournalForm = (date = today()): JournalForm => ({ docDate: date, refNo: '', narration: '', adjustReason: '', lines: [emptyJournalLine(), emptyJournalLine()] });

export const formFromJournal = (d: Journal): JournalForm => ({
  docDate: d.docDate.slice(0, 10), refNo: d.refNo ?? '', narration: d.narration ?? '', adjustReason: d.adjustReason ?? '',
  lines: d.lines.map((l) => ({ ledgerId: l.ledgerId, debit: amountOf(l.debit) ? String(amountOf(l.debit)) : '', credit: amountOf(l.credit) ? String(amountOf(l.credit)) : '', remarks: l.remarks ?? '' })),
});

const voucherLines = (f: JournalForm) => f.lines.map((l) => ({ ledgerId: l.ledgerId, debit: amountOf(l.debit), credit: amountOf(l.credit) }));

/** Live totals: debit, credit and the difference still to balance (debit minus credit). */
export function journalTotals(f: JournalForm) {
  const t = voucherTotals(voucherLines(f));
  return { ...t, difference: r2(t.debit - t.credit) };
}

export function journalProblem(f: JournalForm): string | null {
  if (!f.docDate) return 'Give the date';
  if (!f.adjustReason.trim()) return 'Give the reason for the adjustment';
  const missing = f.lines.findIndex((l) => !l.ledgerId);
  if (missing >= 0) return `Line ${missing + 1}: choose the ledger`;
  return voucherRefusal(voucherLines(f))?.message ?? null;
}

export function journalBody(f: JournalForm, rowVersion?: number) {
  return {
    docDate: f.docDate, adjustReason: f.adjustReason.trim(),
    ...(f.refNo.trim() ? { refNo: f.refNo.trim() } : {}), ...(f.narration.trim() ? { narration: f.narration.trim() } : {}),
    lines: f.lines.map((l) => ({ ledgerId: l.ledgerId, debit: amountOf(l.debit), credit: amountOf(l.credit), ...(l.remarks.trim() ? { remarks: l.remarks.trim() } : {}) })),
    ...(rowVersion !== undefined ? { rowVersion } : {}),
  };
}

// ---------------------------------------------------------------- ledger mapping

export type MappingForm = { [K in MappingLedgerKey]: string } & { bankLedgerIds: string[]; cashLedgerIds: string[]; lockedUntil: string };

export const formFromMapping = (m: LedgerMapping): MappingForm => ({
  ...(Object.fromEntries(MAPPING_LEDGERS.map(([k]) => [k, m[k] ?? ''])) as { [K in MappingLedgerKey]: string }),
  bankLedgerIds: [...m.bankLedgerIds], cashLedgerIds: [...m.cashLedgerIds], lockedUntil: m.lockedUntil ?? '',
});

/** Blank entries go as null; the bank and cash lists drop blanks and repeats. */
export function mappingBody(f: MappingForm, rowVersion: number) {
  const list = (ids: string[]) => [...new Set(ids.filter(Boolean))];
  return {
    rowVersion, ...Object.fromEntries(MAPPING_LEDGERS.map(([k]) => [k, f[k] || null])),
    bankLedgerIds: list(f.bankLedgerIds), cashLedgerIds: list(f.cashLedgerIds), lockedUntil: f.lockedUntil || null,
  };
}
