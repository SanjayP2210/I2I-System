/**
 * Books of account (Phase 4c-2, 11_ACCOUNTS_PROCESS reports): Trial Balance, Profit and Loss, Balance Sheet, the GST
 * summary and the books checks, built from ledger sums the API aggregates in SQL (one row per ledger). Pure functions,
 * shared by the API and the web app and unit-tested in apps/api/src/accounts/books.spec.ts.
 *
 * The sums of a ledger, in the report's branch scope:
 * - earlier: debit less credit of rows dated before the financial year's first day (earlier years: the books are never
 *   reset, so a balance sheet ledger carries its balance forward by itself);
 * - opening: debit less credit of the year's rows before the report's from date, plus the year's opening balance
 *   voucher rows (acc.opening_balance, dated the year's first day) up to the to date;
 * - debit and credit: the rows from the from date to the to date, opening balance vouchers left out.
 *
 * Income and expense ledgers start each year at zero: their earlier-year sums are the profit or loss of earlier years
 * not closed yet (docs/17_YEAR_END_CLOSING), shown on one line of the Trial Balance and the Balance Sheet.
 */

import { lineTaxTotals, TaxedLineInput } from './line-tax';

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Where a ledger goes: its group's nature. A group outside LEDGER_GROUPS goes to UNCLASSIFIED (shown, never dropped). */
export const BOOK_NATURES = ['ASSET', 'LIABILITY', 'INCOME', 'EXPENSE', 'UNCLASSIFIED'] as const;
export type BookNature = (typeof BOOK_NATURES)[number];
export const BOOK_NATURE_LABEL: Record<BookNature, string> = {
  ASSET: 'Assets', LIABILITY: 'Liabilities and capital', INCOME: 'Income', EXPENSE: 'Expenses', UNCLASSIFIED: 'Unclassified (ledger group with no nature)',
};
export const natureOf = (group: string | null | undefined): BookNature =>
  group === 'ASSET' || group === 'LIABILITY' || group === 'INCOME' || group === 'EXPENSE' ? group : 'UNCLASSIFIED';
/** Income and expense ledgers go to Profit and Loss; the rest to the Balance Sheet. */
export const isProfitAndLoss = (n: BookNature) => n === 'INCOME' || n === 'EXPENSE';

/** The voucher of opening balances: its rows are the year's opening, not the period's movement. */
export const OPENING_DOC_TYPE = 'acc.opening_balance';
/** The Trial Balance and Balance Sheet line for earlier years' profit or loss not closed into capital. */
export const EARLIER_PNL_LABEL = 'Profit and loss of earlier years (not closed)';

export interface LedgerSums {
  ledgerId: string; code: string; name: string; group: string;
  earlier: number; opening: number; debit: number; credit: number;
}

export interface TrialBalanceRow {
  ledgerId: string | null; code: string; name: string; group: string; nature: BookNature;
  opening: number; debit: number; credit: number; closing: number;
  openingDr: number; openingCr: number; closingDr: number; closingCr: number;
}
export interface TrialBalanceTotals { openingDr: number; openingCr: number; debit: number; credit: number; closingDr: number; closingCr: number }

const drPart = (n: number) => (n > 0 ? r2(n) : 0);
const crPart = (n: number) => (n < 0 ? r2(-n) : 0);

/**
 * The Trial Balance. A balance sheet ledger opens with earlier + opening; an income or expense ledger with opening only,
 * its earlier-year sums going to one EARLIER_PNL_LABEL row. With `withOpening` false (a role hiding opening_balance)
 * every ledger opens at zero and closes at its period movement. Ledgers with nothing are left out.
 */
export function trialBalance(sums: readonly LedgerSums[], withOpening = true): { rows: TrialBalanceRow[]; totals: TrialBalanceTotals } {
  const rows: TrialBalanceRow[] = [];
  let earlierPnl = 0;
  for (const s of sums) {
    const nature = natureOf(s.group);
    if (withOpening && isProfitAndLoss(nature)) earlierPnl += s.earlier;
    const opening = withOpening ? r2((isProfitAndLoss(nature) ? 0 : s.earlier) + s.opening) : 0;
    const closing = r2(opening + s.debit - s.credit);
    if (!opening && !s.debit && !s.credit && !closing) continue;
    rows.push({
      ledgerId: s.ledgerId, code: s.code, name: s.name, group: s.group, nature, opening, debit: r2(s.debit), credit: r2(s.credit), closing,
      openingDr: drPart(opening), openingCr: crPart(opening), closingDr: drPart(closing), closingCr: crPart(closing),
    });
  }
  earlierPnl = r2(earlierPnl);
  if (earlierPnl) {
    rows.push({
      ledgerId: null, code: '', name: EARLIER_PNL_LABEL, group: 'LIABILITY', nature: 'LIABILITY', opening: earlierPnl, debit: 0, credit: 0, closing: earlierPnl,
      openingDr: drPart(earlierPnl), openingCr: crPart(earlierPnl), closingDr: drPart(earlierPnl), closingCr: crPart(earlierPnl),
    });
  }
  const order = (n: BookNature) => BOOK_NATURES.indexOf(n);
  rows.sort((a, b) => order(a.nature) - order(b.nature) || (a.ledgerId ? 0 : 1) - (b.ledgerId ? 0 : 1) || a.code.localeCompare(b.code));
  return { rows, totals: trialBalanceTotals(rows) };
}

export function trialBalanceTotals(rows: readonly TrialBalanceRow[]): TrialBalanceTotals {
  const sum = (f: keyof TrialBalanceTotals) => r2(rows.reduce((t, r) => t + r[f], 0));
  return { openingDr: sum('openingDr'), openingCr: sum('openingCr'), debit: sum('debit'), credit: sum('credit'), closingDr: sum('closingDr'), closingCr: sum('closingCr') };
}

export interface PnlRow { ledgerId: string; code: string; name: string; group: string; nature: BookNature; amount: number }
/**
 * The ledger the closing-stock journals credit and what its rows hold of last year's closing stock (the journal reversed on
 * the year's first day, debit less credit): Profit and Loss shows it apart, as opening stock.
 */
export interface StockInPnl { ledgerId: string | null; opening: number }
export interface ProfitAndLoss { openingStock: number; closingStock: number; income: PnlRow[]; expense: PnlRow[]; totalIncome: number; totalExpense: number; result: number; resultLabel: string }

/**
 * Profit and Loss for the period: each income ledger at credit less debit, each expense ledger at debit less credit (the
 * period's rows only; opening balance vouchers are left out). Result = income less expense: a profit when positive. The stock
 * ledger gives two lines: last year's stock brought in (Opening stock, an expense) and this year's (Closing stock, income).
 */
export function profitAndLoss(sums: readonly LedgerSums[], stock: StockInPnl = { ledgerId: null, opening: 0 }): ProfitAndLoss {
  const openingStock = r2(stock.opening);
  let closingStock = 0;
  const income: PnlRow[] = [];
  const expense: PnlRow[] = [];
  for (const s of sums) {
    const nature = natureOf(s.group);
    if (s.ledgerId === stock.ledgerId && isProfitAndLoss(nature)) {
      const row = { ledgerId: s.ledgerId, code: s.code, group: s.group };
      closingStock = r2(s.credit - s.debit + openingStock);
      if (openingStock) expense.push({ ...row, name: 'Opening stock', nature: 'EXPENSE', amount: openingStock });
      if (closingStock) income.push({ ...row, name: 'Closing stock', nature: 'INCOME', amount: closingStock });
      continue;
    }
    if (nature === 'INCOME') { const amount = r2(s.credit - s.debit); if (amount) income.push({ ledgerId: s.ledgerId, code: s.code, name: s.name, group: s.group, nature, amount }); }
    if (nature === 'EXPENSE') { const amount = r2(s.debit - s.credit); if (amount) expense.push({ ledgerId: s.ledgerId, code: s.code, name: s.name, group: s.group, nature, amount }); }
  }
  income.sort((a, b) => a.code.localeCompare(b.code));
  expense.sort((a, b) => a.code.localeCompare(b.code));
  const totalIncome = r2(income.reduce((t, r) => t + r.amount, 0));
  const totalExpense = r2(expense.reduce((t, r) => t + r.amount, 0));
  const result = r2(totalIncome - totalExpense);
  return { openingStock, closingStock, income, expense, totalIncome, totalExpense, result, resultLabel: result < 0 ? 'Net loss' : 'Net profit' };
}

export interface BalanceSheetRow { ledgerId: string | null; code: string; name: string; group: string; nature: BookNature; amount: number }
export interface BalanceSheet {
  assets: BalanceSheetRow[]; liabilities: BalanceSheetRow[]; unclassified: BalanceSheetRow[];
  /** Profit (positive) or loss of the year up to the date, and of earlier years not closed: carried to the liabilities side. */
  currentPnl: number; earlierPnl: number;
  totalAssets: number; totalLiabilities: number; totalUnclassified: number;
  /** Liabilities + capital + both profit and loss lines + unclassified (credit balance positive). */
  totalLiabilitiesAndPnl: number;
  difference: number;
}

/**
 * The Balance Sheet as on the to date, from sums whose from date is the year's first day. Assets at debit less
 * credit; liabilities and capital at credit less debit; unclassified ledgers at credit less debit, on the liabilities
 * side, labelled. The profit or loss of the year (income and expense rows of the year, opening vouchers included) and of
 * earlier years not closed are carried in, so it balances when the books do. `withOpening` false: the year's movements only.
 */
export function balanceSheet(sums: readonly LedgerSums[], withOpening = true): BalanceSheet {
  const assets: BalanceSheetRow[] = [];
  const liabilities: BalanceSheetRow[] = [];
  const unclassified: BalanceSheetRow[] = [];
  let currentPnl = 0;
  let earlierPnl = 0;
  for (const s of sums) {
    const nature = natureOf(s.group);
    const earlier = withOpening ? s.earlier : 0;
    const year = (withOpening ? s.opening : 0) + s.debit - s.credit;
    if (isProfitAndLoss(nature)) { currentPnl -= year; earlierPnl -= earlier; continue; }
    const drBalance = r2(earlier + year);
    if (!drBalance) continue;
    const row = { ledgerId: s.ledgerId, code: s.code, name: s.name, group: s.group, nature };
    if (nature === 'ASSET') assets.push({ ...row, amount: drBalance });
    else if (nature === 'LIABILITY') liabilities.push({ ...row, amount: r2(-drBalance) });
    else unclassified.push({ ...row, amount: r2(-drBalance) });
  }
  for (const list of [assets, liabilities, unclassified]) list.sort((a, b) => a.code.localeCompare(b.code));
  const total = (l: BalanceSheetRow[]) => r2(l.reduce((t, r) => t + r.amount, 0));
  const totalAssets = total(assets);
  const totalLiabilities = total(liabilities);
  const totalUnclassified = total(unclassified);
  currentPnl = r2(currentPnl);
  earlierPnl = r2(earlierPnl);
  const totalLiabilitiesAndPnl = r2(totalLiabilities + currentPnl + earlierPnl + totalUnclassified);
  return { assets, liabilities, unclassified, currentPnl, earlierPnl, totalAssets, totalLiabilities, totalUnclassified, totalLiabilitiesAndPnl, difference: r2(totalAssets - totalLiabilitiesAndPnl) };
}

// ---------------------------------------------------------------- GST summary

/** Debit and credit of one GST ledger in one month and branch, from the ledger rows. */
export interface GstLedgerMonth { month: string; branchId: string; ledgerId: string; debit: number; credit: number }
/** Which mapped ledger is which tax: output (sales, credit notes) and input (purchases, debit notes). */
export interface GstLedgerRoles { cgstOut: string | null; sgstOut: string | null; igstOut: string | null; cgstIn: string | null; sgstIn: string | null; igstIn: string | null }
/**
 * The taxable value of documents in one month and branch, signed: output (sales invoices, less credit notes) or input
 * (vendor and expense bills, less debit notes). Worked out from the document lines by documentTaxable.
 */
export interface GstTaxableMonth { month: string; branchId: string; side: 'OUT' | 'IN'; taxable: number }
export interface GstSummaryRow {
  month: string; branchId: string; gstin: string | null;
  /** The value the output tax is charged on (taxable lines of invoices less credit notes), beside the output tax. */
  taxableOut: number;
  cgstOut: number; sgstOut: number; igstOut: number; output: number;
  /** The value the input tax was paid on (taxable lines of bills less debit notes), beside the input tax. */
  taxableIn: number;
  cgstIn: number; sgstIn: number; igstIn: number; input: number;
  /** Output less input: payable when positive, carried-forward credit when negative. */
  net: number;
}

/**
 * One document's taxable value, through the same line-tax rule every document uses (01_DECISIONS #41): what the tax is
 * charged on. Nil-rated, exempt and non-GST lines carry no tax and are not in it. Lines are the document's own
 * (quantity, rate, discount, GST rate and tax category) and `intraState` decides CGST and SGST or IGST.
 */
export const documentTaxable = (lines: readonly TaxedLineInput[], intraState: boolean) => lineTaxTotals([...lines], intraState).taxableTotal;

/**
 * The GST summary by month and branch GSTIN. The tax is from the GST ledgers of the Ledger Mapping: output tax at
 * credit less debit (a credit note or a cancelled invoice's reversal lowers it), input tax at debit less credit. The
 * taxable value beside it is from the documents (see GstTaxableMonth): a month with documents but no tax posted still
 * shows its taxable value.
 */
export function gstSummary(rows: readonly GstLedgerMonth[], roles: GstLedgerRoles, gstinOf: (branchId: string) => string | null, taxable: readonly GstTaxableMonth[] = []): GstSummaryRow[] {
  const out = new Map<string, GstSummaryRow>();
  const keyOf = Object.entries(roles).reduce<Record<string, keyof GstLedgerRoles>>((m, [k, id]) => (id ? { ...m, [id]: k as keyof GstLedgerRoles } : m), {});
  const rowOf = (month: string, branchId: string) => {
    const key = `${month}|${branchId}`;
    const row = out.get(key) ?? { month, branchId, gstin: gstinOf(branchId), taxableOut: 0, cgstOut: 0, sgstOut: 0, igstOut: 0, output: 0, taxableIn: 0, cgstIn: 0, sgstIn: 0, igstIn: 0, input: 0, net: 0 };
    out.set(key, row);
    return row;
  };
  for (const r of rows) {
    const role = keyOf[r.ledgerId];
    if (!role) continue;
    const row = rowOf(r.month, r.branchId);
    const amount = role.endsWith('Out') ? r.credit - r.debit : r.debit - r.credit;
    row[role] = r2(row[role] + amount);
  }
  for (const t of taxable) {
    const row = rowOf(t.month, t.branchId);
    const field = t.side === 'OUT' ? 'taxableOut' : 'taxableIn';
    row[field] = r2(row[field] + t.taxable);
  }
  const list = [...out.values()];
  for (const r of list) {
    r.output = r2(r.cgstOut + r.sgstOut + r.igstOut);
    r.input = r2(r.cgstIn + r.sgstIn + r.igstIn);
    r.net = r2(r.output - r.input);
  }
  return list.sort((a, b) => a.month.localeCompare(b.month) || (a.gstin ?? '').localeCompare(b.gstin ?? '') || a.branchId.localeCompare(b.branchId));
}

type GstTotalField = 'taxableOut' | 'cgstOut' | 'sgstOut' | 'igstOut' | 'output' | 'taxableIn' | 'cgstIn' | 'sgstIn' | 'igstIn' | 'input' | 'net';
export function gstSummaryTotals(rows: readonly GstSummaryRow[]) {
  const sum = (f: GstTotalField) => r2(rows.reduce((t, r) => t + r[f], 0));
  return {
    taxableOut: sum('taxableOut'), cgstOut: sum('cgstOut'), sgstOut: sum('sgstOut'), igstOut: sum('igstOut'), output: sum('output'),
    taxableIn: sum('taxableIn'), cgstIn: sum('cgstIn'), sgstIn: sum('sgstIn'), igstIn: sum('igstIn'), input: sum('input'), net: sum('net'),
  };
}

// ---------------------------------------------------------------- books checks

export interface BooksCheck { key: string; label: string; pass: boolean; left: number; right: number; difference: number; details?: unknown[] }

/** Trial Balance: closing debits equal closing credits (and the period's debits its credits). */
export function trialBalanceCheck(totals: TrialBalanceTotals): BooksCheck {
  const difference = r2(totals.closingDr - totals.closingCr);
  const moves = r2(totals.debit - totals.credit);
  return { key: 'TB_BALANCED', label: 'Trial Balance: debits equal credits', pass: difference === 0 && moves === 0, left: totals.closingDr, right: totals.closingCr, difference: difference || moves };
}

/** Balance Sheet: assets equal liabilities, capital and the profit and loss carried in. */
export function balanceSheetCheck(bs: BalanceSheet): BooksCheck {
  return { key: 'BS_BALANCED', label: 'Balance Sheet: assets equal liabilities, capital and profit and loss', pass: bs.difference === 0, left: bs.totalAssets, right: bs.totalLiabilitiesAndPnl, difference: bs.difference };
}

/**
 * What a party's ledger should hold (debit positive) from its open items and money on account: customers' open bills
 * (R) less vendors' open bills (P), less unallocated receipts and unadjusted credit notes, plus unallocated payments
 * and unadjusted debit notes.
 */
export interface PartyOpenSide { receivable: number; payable: number; receiptsOnAccount: number; paymentsOnAccount: number; debitNotesOpen: number; creditNotesOpen: number }
export const partyExpectedBalance = (p: PartyOpenSide) =>
  r2(p.receivable - p.payable - p.receiptsOnAccount + p.paymentsOnAccount + p.debitNotesOpen - p.creditNotesOpen);

export interface PartyCheckRow { partyId: string; partyCode: string; partyName: string; ledgerBalance: number; openItems: number; difference: number }

/** Each party ledger's balance equals what its open items and money on account say. Fails on any party with a difference. */
export function partyOpenItemsCheck(rows: readonly { partyId: string; partyCode: string; partyName: string; ledgerBalance: number; open: PartyOpenSide }[]): BooksCheck {
  const details: PartyCheckRow[] = rows
    .map((r) => { const openItems = partyExpectedBalance(r.open); return { partyId: r.partyId, partyCode: r.partyCode, partyName: r.partyName, ledgerBalance: r2(r.ledgerBalance), openItems, difference: r2(r.ledgerBalance - openItems) }; })
    .filter((r) => r.difference !== 0)
    .sort((a, b) => Math.abs(b.difference) - Math.abs(a.difference) || a.partyCode.localeCompare(b.partyCode));
  const left = r2(rows.reduce((t, r) => t + r.ledgerBalance, 0));
  const right = r2(rows.reduce((t, r) => t + partyExpectedBalance(r.open), 0));
  return {
    key: 'PARTY_OPEN_ITEMS', label: 'Party ledgers equal their open items and money on account', pass: details.length === 0, left, right,
    difference: r2(details.reduce((t, r) => t + Math.abs(r.difference), 0)), details,
  };
}
