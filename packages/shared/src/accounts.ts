/**
 * Accounts (Phase 4a, 11_ACCOUNTS_PROCESS "Payment matching"): the voucher engine's rules (double entry, debit equals
 * credit), the sales posting of an issued invoice, open items and receipt allocation (oldest first, part payments,
 * advances), ageing and the advance an order needs before Invoice Clearance. Pure functions, shared by the API and the
 * web app and unit-tested in apps/api/src/accounts/accounts.spec.ts.
 */

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

// ---------------------------------------------------------------- voucher types and documents

/**
 * Accounting voucher types (sys_voucher_type rows with no stock effect): prefix and restart rule come from the number
 * series named by the type, as for stock vouchers. A sales voucher takes the invoice's number, so it has no series.
 */
export const ACC_VOUCHER = { SALES: 'SV', RECEIPT: 'RCT', JOURNAL: 'JV', PURCHASE: 'PB', PAYMENT: 'PMT', DEBIT_NOTE: 'DN', CREDIT_NOTE: 'CRN', OPENING: 'OPB', CHEQUE_RETURN: 'CQR' } as const;
export type AccVoucherCode = (typeof ACC_VOUCHER)[keyof typeof ACC_VOUCHER];

export const RECEIPT_DOC = { docType: 'acc.receipt', label: 'Receipt', voucher: ACC_VOUCHER.RECEIPT } as const;
/** A bounced receipt, reversed in the working year (Phase 6 follow-up). */
export const CHEQUE_RETURN_DOC = { docType: 'acc.cheque_return', label: 'Cheque return', voucher: ACC_VOUCHER.CHEQUE_RETURN } as const;
export const JOURNAL_DOC = { docType: 'acc.journal', label: 'Journal', voucher: ACC_VOUCHER.JOURNAL } as const;
/** The sales posting of an issued invoice: its source document type. */
export const SALES_POSTING = { docType: 'dis.invoice', voucher: ACC_VOUCHER.SALES } as const;

/** Raised by AccountsModule after a receipt's allocations change and commit (posting, later allocation, cancel). */
export const RECEIPT_ALLOCATED = 'receipt.allocated';
/** Raised by DispatchModule after the last approval numbers an invoice and commits. */
export const INVOICE_ISSUED = 'invoice.issued';

/** Receipts and journals: draft, submitted, posted (AU), rejected, cancelled (a posted one is reversed). */
export const ACC_DOC_STATUSES = ['DR', 'SB', 'AU', 'RJ', 'CN'] as const;
export type AccDocStatus = (typeof ACC_DOC_STATUSES)[number];
export const ACC_DOC_STATUS_LABEL: Record<AccDocStatus, string> = { DR: 'Draft', SB: 'Submitted', AU: 'Posted', RJ: 'Rejected', CN: 'Cancelled' };
/** A receipt has one more: Returned (RT), when a cheque return was posted for it. It is then no money received any more. */
export const RECEIPT_STATUSES = [...ACC_DOC_STATUSES, 'RT'] as const;
export type ReceiptStatus = (typeof RECEIPT_STATUSES)[number];
export const RECEIPT_STATUS_LABEL: Record<ReceiptStatus, string> = { ...ACC_DOC_STATUS_LABEL, RT: 'Returned' };
export const ACC_DOC_ACTIONS = ['edit', 'submit', 'approve', 'reject', 'cancel', 'allocate'] as const;
export type AccDocAction = (typeof ACC_DOC_ACTIONS)[number];

/** Why an action is not allowed on a receipt or journal in this status, or null. Allocating an advance needs a posted receipt. */
export function accDocActionRefusal(label: string, status: AccDocStatus | ReceiptStatus, action: AccDocAction): string | null {
  const is = `${label} is ${RECEIPT_STATUS_LABEL[status] ?? status}`;
  switch (action) {
    case 'edit': case 'submit': return status === 'DR' || status === 'RJ' ? null : `${is}: only a draft or rejected one is changed or submitted`;
    case 'approve': case 'reject': return status === 'SB' ? null : `${is}: only a submitted one is approved or rejected`;
    case 'cancel': return status === 'CN' ? `${is} already` : status === 'RT' ? `${is}: cancel its cheque return instead` : null;
    case 'allocate': return status === 'AU' ? null : `${is}: only a posted receipt's advance is allocated`;
  }
}

export const RECEIPT_MODES = { CASH: 'Cash', CHEQUE: 'Cheque', NEFT: 'NEFT', RTGS: 'RTGS', UPI: 'UPI', CARD: 'Card', OTHER: 'Other' } as const;
export type ReceiptMode = keyof typeof RECEIPT_MODES;

/**
 * Why a receipt cannot be returned by the bank, or null: only a posted receipt that came through a bank, and the return is
 * not dated before it. The receipt may be of any year, a closed one too: the return is posted in the working year.
 */
export function chequeReturnRefusal(r: { status: string; mode: string; docNo: string | null; docDate: string }, returnDate: string): Refusal | null {
  if (r.status !== 'AU') return { code: 'RECEIPT_NOT_POSTED', message: `Receipt ${r.docNo ?? ''} is ${(RECEIPT_STATUS_LABEL[r.status as ReceiptStatus] ?? r.status).toLowerCase()}: only a posted receipt is returned`, field: 'receiptId' };
  if (r.mode === 'CASH') return { code: 'CASH_RECEIPT', message: 'A cash receipt does not come back from the bank: cancel the receipt instead', field: 'receiptId' };
  if (returnDate.slice(0, 10) < r.docDate.slice(0, 10)) return { code: 'RETURN_BEFORE_RECEIPT', message: `The return cannot be dated before the receipt (${r.docDate.slice(0, 10)})`, field: 'docDate' };
  return null;
}

export const OPEN_ITEM_STATUSES = { OPEN: 'Open', SETTLED: 'Settled', CANCELLED: 'Cancelled' } as const;
export type OpenItemStatus = keyof typeof OPEN_ITEM_STATUSES;
/** PLANNED on a receipt not posted yet; ACTIVE settles the open item; RELEASED was undone (receipt or invoice cancelled). */
export const ALLOCATION_STATUSES = { PLANNED: 'Planned', ACTIVE: 'Allocated', RELEASED: 'Released' } as const;
export type AllocationStatus = keyof typeof ALLOCATION_STATUSES;

/**
 * Posting ledgers every company starts with (migration phase4a_receipts_openitems for companies that existed before,
 * provisionStandardData for new ones). A company's own ledger with the same code is kept and used.
 */
export const STANDARD_LEDGERS: readonly { code: string; name: string; group: 'ASSET' | 'LIABILITY' | 'INCOME' | 'EXPENSE' }[] = [
  { code: 'SALES', name: 'Sales', group: 'INCOME' },
  { code: 'CGST-OUT', name: 'CGST output', group: 'LIABILITY' },
  { code: 'SGST-OUT', name: 'SGST output', group: 'LIABILITY' },
  { code: 'IGST-OUT', name: 'IGST output', group: 'LIABILITY' },
  { code: 'ROUND-OFF', name: 'Round off', group: 'EXPENSE' },
  { code: 'DEBTORS', name: 'Sundry debtors (control)', group: 'ASSET' },
  { code: 'CASH', name: 'Cash in hand', group: 'ASSET' },
  { code: 'BANK', name: 'Bank account', group: 'ASSET' },
  // 4b: purchases, input GST, the payable control, TDS payable and the opening balance suspense.
  { code: 'PURCHASE', name: 'Purchases', group: 'EXPENSE' },
  { code: 'CGST-IN', name: 'CGST input', group: 'ASSET' },
  { code: 'SGST-IN', name: 'SGST input', group: 'ASSET' },
  { code: 'IGST-IN', name: 'IGST input', group: 'ASSET' },
  { code: 'CREDITORS', name: 'Sundry creditors (control)', group: 'LIABILITY' },
  { code: 'TDS-PAYABLE', name: 'TDS payable', group: 'LIABILITY' },
  { code: 'OPENING-SUSPENSE', name: 'Opening balance suspense', group: 'LIABILITY' },
  // 6a: the year's profit or loss goes here at the year-end close.
  { code: 'RESERVES', name: 'Profit and loss account (reserves)', group: 'LIABILITY' },
  // 6 follow-up: the closing-stock journal of the year-end close, Dr the asset, Cr the profit and loss side.
  { code: 'CLOSING-STOCK', name: 'Closing stock', group: 'ASSET' },
  { code: 'STOCK-CHANGE', name: 'Opening and closing stock (profit and loss)', group: 'INCOME' },
];
/** Which standard ledger each mapping entry starts with. */
export const STANDARD_LEDGER_MAPPING = {
  sales: 'SALES', cgst: 'CGST-OUT', sgst: 'SGST-OUT', igst: 'IGST-OUT', roundOff: 'ROUND-OFF', receivable: 'DEBTORS', bank: 'BANK', cash: 'CASH',
  purchase: 'PURCHASE', cgstIn: 'CGST-IN', sgstIn: 'SGST-IN', igstIn: 'IGST-IN', payable: 'CREDITORS', tdsPayable: 'TDS-PAYABLE', openingSuspense: 'OPENING-SUSPENSE', reserves: 'RESERVES', closingStock: 'CLOSING-STOCK', stockChange: 'STOCK-CHANGE',
} as const;

// ---------------------------------------------------------------- double entry

export interface VoucherLineInput { ledgerId: string; debit: number; credit: number }
export interface Refusal { code: string; message: string; field?: string }

export function voucherTotals(lines: readonly { debit: number; credit: number }[]) {
  return { debit: r2(lines.reduce((s, l) => s + (l.debit || 0), 0)), credit: r2(lines.reduce((s, l) => s + (l.credit || 0), 0)) };
}

/**
 * Why a voucher cannot be posted, or null: at least two lines, each a debit or a credit (one side above zero, never
 * both, never negative, paise at most), and the debits equal the credits. The database checks the same per voucher.
 */
export function voucherRefusal(lines: readonly VoucherLineInput[]): Refusal | null {
  if (lines.length < 2) return { code: 'VOUCHER_LINES', message: 'A voucher needs at least one debit line and one credit line', field: 'lines' };
  for (const [i, l] of lines.entries()) {
    const d = l.debit || 0;
    const c = l.credit || 0;
    if (d < 0 || c < 0 || (d > 0) === (c > 0)) return { code: 'LINE_ONE_SIDE', message: `Line ${i + 1}: give a debit or a credit amount above zero, not both`, field: `lines.${i}` };
    if (r2(d) !== d || r2(c) !== c) return { code: 'LINE_ONE_SIDE', message: `Line ${i + 1}: amounts are in rupees and paise (two decimals)`, field: `lines.${i}` };
  }
  const t = voucherTotals(lines);
  if (!lines.some((l) => l.debit > 0) || !lines.some((l) => l.credit > 0)) return { code: 'VOUCHER_LINES', message: 'A voucher needs at least one debit line and one credit line', field: 'lines' };
  if (t.debit !== t.credit) return { code: 'VOUCHER_NOT_BALANCED', message: `Debits ${t.debit.toFixed(2)} and credits ${t.credit.toFixed(2)} must be equal`, field: 'lines' };
  return null;
}

// ---------------------------------------------------------------- sales posting

export interface SalesPostingInput { invoiceTotal: number; cgst: number; sgst: number; igst: number; roundOff: number }
/** The ledgers a sales posting needs: the party's, then the company's mapping (null when not set). */
export interface SalesLedgers { party: string; sales: string | null; cgst: string | null; sgst: string | null; igst: string | null; roundOff: string | null }

/**
 * The sales voucher of an issued invoice: the party is debited the invoice total; sales is credited the value before
 * tax (taxable and non-taxable), each GST ledger its tax, and round-off the rounding (a credit when the total was
 * rounded up, a debit when down). Returns the lines, or the mapping entries missing for this invoice.
 */
export function salesVoucherLines(i: SalesPostingInput, l: SalesLedgers): { lines: VoucherLineInput[]; missing: string[] } {
  const sales = r2(i.invoiceTotal - i.cgst - i.sgst - i.igst - i.roundOff);
  const want: [keyof SalesLedgers, number][] = [['sales', sales], ['cgst', i.cgst], ['sgst', i.sgst], ['igst', i.igst], ['roundOff', i.roundOff]];
  const missing = want.filter(([k, amt]) => r2(amt) !== 0 && !l[k]).map(([k]) => k);
  if (missing.length) return { lines: [], missing };
  const lines: VoucherLineInput[] = [{ ledgerId: l.party, debit: r2(i.invoiceTotal), credit: 0 }];
  for (const [k, amt] of want) {
    const a = r2(amt);
    if (a > 0) lines.push({ ledgerId: l[k] as string, debit: 0, credit: a });
    else if (a < 0) lines.push({ ledgerId: l[k] as string, debit: -a, credit: 0 });
  }
  return { lines, missing: [] };
}

/** The due date of an invoice: its date plus the payment term's days (0: due on the invoice date). YYYY-MM-DD. */
export function dueDateFor(docDate: string, days: number): string {
  const d = new Date(`${docDate.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + Math.max(0, Math.trunc(days || 0)));
  return d.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------- allocation

export interface OpenItemRef { id: string; docNo?: string | null; docDate: string; dueDate: string; outstanding: number }
export interface AllocationInput { openItemId: string; amount: number }

/** Open items oldest first: by due date, then date, then number. */
export const oldestFirst = <T extends OpenItemRef>(items: readonly T[]): T[] =>
  [...items].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.docDate.localeCompare(b.docDate) || (a.docNo ?? '').localeCompare(b.docNo ?? ''));

/**
 * The default allocation of a receipt (11 "Payment matching"): oldest open item first, each up to what it still owes,
 * until the amount runs out. What matches nothing stays on the party as an advance.
 */
export function allocateOldestFirst(amount: number, items: readonly OpenItemRef[]): { allocations: AllocationInput[]; advance: number } {
  let left = r2(amount);
  const allocations: AllocationInput[] = [];
  for (const it of oldestFirst(items)) {
    if (left <= 0) break;
    const take = r2(Math.min(left, it.outstanding));
    if (take <= 0) continue;
    allocations.push({ openItemId: it.id, amount: take });
    left = r2(left - take);
  }
  return { allocations, advance: left };
}

/**
 * Why allocations cannot be made from an amount, or null: each above zero, one per open item, an open item of this
 * party (`outstanding` holds what each still owes), never above what it owes, and together never above the amount
 * (over-allocation). Part payments are fine; what is left is an advance.
 */
export function allocationRefusal(amount: number, allocations: readonly AllocationInput[], outstanding: Readonly<Record<string, number>>): Refusal | null {
  const seen = new Set<string>();
  for (const [i, a] of allocations.entries()) {
    const field = `allocations.${i}.amount`;
    if (!(a.amount > 0) || r2(a.amount) !== a.amount) return { code: 'ALLOCATION_AMOUNT', message: `Allocation ${i + 1}: give an amount above zero in rupees and paise`, field };
    if (seen.has(a.openItemId)) return { code: 'ALLOCATION_DUPLICATE', message: `Allocation ${i + 1}: the same bill is allocated twice`, field: `allocations.${i}.openItemId` };
    seen.add(a.openItemId);
    if (!(a.openItemId in outstanding)) return { code: 'OPEN_ITEM_NOT_FOUND', message: `Allocation ${i + 1}: the bill is not an open item of this party in this branch`, field: `allocations.${i}.openItemId` };
    if (a.amount > r2(outstanding[a.openItemId])) return { code: 'ABOVE_OUTSTANDING', message: `Allocation ${i + 1}: ${a.amount.toFixed(2)} is more than the ${r2(outstanding[a.openItemId]).toFixed(2)} still owed on the bill`, field };
  }
  const total = r2(allocations.reduce((s, a) => s + a.amount, 0));
  if (total > r2(amount)) return { code: 'OVER_ALLOCATED', message: `Allocations of ${total.toFixed(2)} are more than the ${r2(amount).toFixed(2)} available`, field: 'allocations' };
  return null;
}

/** What a receipt allocates and what stays as an advance. */
export function receiptSplit(amount: number, allocations: readonly { amount: number }[]) {
  const allocated = r2(allocations.reduce((s, a) => s + a.amount, 0));
  return { allocated, advance: r2(amount - allocated) };
}

// ---------------------------------------------------------------- ageing

/** Default ageing bucket edges in days past due (a report parameter: ?buckets=30,60,90). */
export const DEFAULT_AGEING_BUCKETS = [30, 60, 90] as const;
export interface AgeingBucket { key: string; label: string; from: number | null; to: number | null }

/** Edges [30, 60, 90] give: not due, 1-30, 31-60, 61-90, over 90 days past due. Edges are sorted, positive, distinct. */
export function ageingBuckets(edges: readonly number[] = DEFAULT_AGEING_BUCKETS): AgeingBucket[] {
  const e = [...new Set(edges.map((x) => Math.trunc(x)).filter((x) => x > 0))].sort((a, b) => a - b);
  const out: AgeingBucket[] = [{ key: 'NOT_DUE', label: 'Not due', from: null, to: 0 }];
  let from = 1;
  for (const to of e) { out.push({ key: `D${from}_${to}`, label: `${from}-${to} days`, from, to }); from = to + 1; }
  out.push({ key: `D${from}_PLUS`, label: `Over ${from - 1} days`, from, to: null });
  return out;
}

/** Days from the due date to the as-on date (0 or less: not due yet). Dates are YYYY-MM-DD. */
export function daysPastDue(dueDate: string, asOf: string): number {
  return Math.round((Date.parse(`${asOf.slice(0, 10)}T00:00:00Z`) - Date.parse(`${dueDate.slice(0, 10)}T00:00:00Z`)) / 86_400_000);
}

export function ageingBucket(dueDate: string, asOf: string, edges: readonly number[] = DEFAULT_AGEING_BUCKETS): string {
  const days = daysPastDue(dueDate, asOf);
  const b = ageingBuckets(edges);
  if (days <= 0) return b[0].key;
  return b.find((x) => x.from !== null && days >= x.from && (x.to === null || days <= x.to))!.key;
}

/** Outstanding amounts by bucket (every bucket present) and the total. */
export function ageingTotals(items: readonly { dueDate: string; outstanding: number }[], asOf: string, edges: readonly number[] = DEFAULT_AGEING_BUCKETS) {
  const buckets: Record<string, number> = Object.fromEntries(ageingBuckets(edges).map((b) => [b.key, 0]));
  for (const it of items) { const k = ageingBucket(it.dueDate, asOf, edges); buckets[k] = r2(buckets[k] + it.outstanding); }
  return { buckets, total: r2(items.reduce((s, i) => s + i.outstanding, 0)) };
}

/** Parses ?buckets=30,60,90; null when not valid (1 to 6 whole numbers of days, rising, 1 to 3650). */
export function parseAgeingBuckets(text: string | undefined): number[] | null {
  if (!text?.trim()) return [...DEFAULT_AGEING_BUCKETS];
  const e = text.split(',').map((x) => Number(x.trim()));
  if (e.length > 6 || e.some((x) => !Number.isInteger(x) || x < 1 || x > 3650)) return null;
  return e.every((x, i) => i === 0 || x > e[i - 1]) ? e : null;
}

// ---------------------------------------------------------------- Invoice Clearance from receipts

/**
 * The money an advance client's order needs before Invoice Clearance releases it: the advance amount asked on the
 * order, else its advance percentage of the confirmed amount (or the order total), else the whole of it.
 */
export function advanceRequired(o: { advanceAmount: number; advancePct: number; confirmedAmount: number; grandTotal: number }): number {
  if (o.advanceAmount > 0) return r2(o.advanceAmount);
  const base = o.confirmedAmount > 0 ? o.confirmedAmount : o.grandTotal;
  return o.advancePct > 0 ? r2((base * o.advancePct) / 100) : r2(base);
}

/** Balance shown Dr or Cr: positive is a debit balance. */
export const drCr = (balance: number) => `${Math.abs(r2(balance)).toFixed(2)} ${balance < 0 ? 'Cr' : 'Dr'}`;
