/**
 * Year-end closing (Phase 6a, docs/17_YEAR_END_CLOSING): the close states of a financial year, the pre-close checks, the
 * closing journal that moves the year's profit or loss to reserves, the closing stock by godown and stock type with its
 * FIFO layers, and the proof that every opening equals the prior closing. Pure functions, shared by the API and the web
 * app and unit-tested in apps/api/src/accounts/year-end.spec.ts.
 *
 * Nothing is typed and nothing is copied into the new year: ledgers, open items and stock run across years, so the next
 * year's opening is derived from the rows of the years before it. The close freezes the closing figures beside them.
 */
import type { LedgerSums } from './books';
import { isProfitAndLoss, natureOf } from './books';
import { ACC_DOC_STATUS_LABEL } from './accounts';
import type { AccDocStatus, Refusal, VoucherLineInput } from './accounts';
import { fifoLayers, StockMove, valuate } from './stock';
import type { StockValuation } from './settings';

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const r4 = (n: number) => Math.round((n + Number.EPSILON) * 1e4) / 1e4;

export const YEAR_CLOSE_DOC = { docType: 'acc.year_close', label: 'Year-end close' } as const;
/** The closing journal takes a number of the old year's journal series and this source type in the ledger. */
export const YEAR_CLOSE_VOUCHER = 'JV';

/** sys_fy.close_state: open; soft closed (adjustments only, with approval); hard closed (locked). */
export const YEAR_STATES = { OPEN: 'Open', SOFT: 'Soft closed', HARD: 'Hard closed' } as const;
export type YearState = keyof typeof YEAR_STATES;
/** A run of the close: waiting for the hard close, done, sent back by the checker, or opened again. */
export const YEAR_CLOSE_STATUSES = { SOFT: 'Soft closed', HARD: 'Hard closed', REJECTED: 'Sent back', REOPENED: 'Re-opened' } as const;
export type YearCloseStatus = keyof typeof YEAR_CLOSE_STATUSES;

/**
 * Adjustments of a soft-closed year: journals and stock journals (each approved by another user) and the closing journal
 * itself. The same list is in the database trigger year_lock_guard (migration phase6a_year_end).
 */
export const ADJUSTMENT_DOC_TYPES: readonly string[] = ['acc.journal', 'sto.stock_journal', YEAR_CLOSE_DOC.docType];
/** The number series those adjustments use: every other series takes no number in a soft-closed year. */
export const ADJUSTMENT_SERIES: readonly string[] = ['JV', 'AD'];

/** Why a document may not be numbered or posted in a year of this state, or null. */
export function yearLockRefusal(fyCode: string, state: string | null | undefined, adjustment: boolean): Refusal | null {
  if (state === 'HARD') return { code: 'YEAR_HARD_CLOSED', message: `Financial year ${fyCode} is closed and locked: nothing is posted into it. An Admin can re-open it with a reason` };
  if (state === 'SOFT' && !adjustment) return { code: 'YEAR_SOFT_CLOSED', message: `Financial year ${fyCode} is soft closed: it takes only adjustment journals and stock journals, with approval` };
  return null;
}

/** Why an action is not allowed on a year in this state, or null. */
export function yearActionRefusal(fyCode: string, state: YearState, action: 'soft' | 'hard' | 'reject' | 'reopen'): Refusal | null {
  const is = `Financial year ${fyCode} is ${YEAR_STATES[state].toLowerCase()}`;
  const no = (message: string): Refusal => ({ code: 'INVALID_STATUS', message: `${is}: ${message}` });
  switch (action) {
    case 'soft': return state === 'OPEN' ? null : no('only an open year is soft closed');
    case 'hard': case 'reject': return state === 'SOFT' ? null : no('only a soft-closed year is hard closed or sent back');
    case 'reopen': return state === 'OPEN' ? no('there is nothing to re-open') : null;
  }
}

// ---------------------------------------------------------------- pre-close checks

/** BLOCK stops the close; WARN must be acknowledged; INFO tells what carries on. */
export type CheckLevel = 'BLOCK' | 'WARN' | 'INFO';
export interface CloseCheck { code: string; label: string; level: CheckLevel; pass: boolean; count: number; message: string; details: { label: string; count?: number; amount?: number; link?: string }[] }

export const blockers = (checks: readonly CloseCheck[]) => checks.filter((c) => c.level === 'BLOCK' && !c.pass);
export const warnings = (checks: readonly CloseCheck[]) => checks.filter((c) => c.level === 'WARN' && !c.pass);

/** Why the year cannot be closed with these checks, or null: a blocker is open, or a warning is not acknowledged. */
export function closeRefusal(checks: readonly CloseCheck[], acknowledged: boolean): Refusal | null {
  const b = blockers(checks);
  if (b.length) return { code: 'CLOSE_BLOCKED', message: `The year cannot be closed yet: ${b.map((c) => c.message).join('; ')}` };
  const w = warnings(checks);
  if (w.length && !acknowledged) return { code: 'WARNINGS_NOT_ACKNOWLEDGED', message: `Confirm the warnings first: ${w.map((c) => c.message).join('; ')}`, field: 'acknowledgeWarnings' };
  return null;
}

// ---------------------------------------------------------------- profit and loss to reserves

export interface ClosingJournal { lines: VoucherLineInput[]; income: number; expense: number; result: number }

/**
 * The closing journal of one branch: every income and expense ledger is brought to zero at the year's last day (earlier
 * years not closed yet included, so nothing is left behind) and the difference goes to the reserves ledger: a profit to
 * its credit, a loss to its debit. No lines when there is nothing to move.
 */
export function closingJournal(sums: readonly LedgerSums[], reservesLedgerId: string): ClosingJournal {
  const lines: VoucherLineInput[] = [];
  let income = 0;
  let expense = 0;
  for (const s of [...sums].sort((a, b) => a.code.localeCompare(b.code))) {
    const nature = natureOf(s.group);
    if (!isProfitAndLoss(nature)) continue;
    const bal = r2(s.earlier + s.opening + s.debit - s.credit);
    if (nature === 'INCOME') income -= bal; else expense += bal;
    if (!bal) continue;
    lines.push({ ledgerId: s.ledgerId, debit: bal < 0 ? r2(-bal) : 0, credit: bal > 0 ? bal : 0 });
  }
  const result = r2(income - expense);
  if (result) lines.push({ ledgerId: reservesLedgerId, debit: result < 0 ? r2(-result) : 0, credit: result > 0 ? result : 0 });
  return { lines, income: r2(income), expense: r2(expense), result };
}

// ---------------------------------------------------------------- closing stock

export interface StockBucket { godownId: string; locationId: string | null; stockType: string; qty: number }
export interface ClosingStockItem { qty: number; value: number; rate: number; buckets: (StockBucket & { rate: number; value: number })[]; layers: { qty: number; rate: number }[] }

/**
 * The closing stock of one item in one branch: its quantity and value by the company's valuation method, shared over the
 * godowns, locations and stock types that hold it (at the item's rate; the paise left over go to the largest one, so the
 * parts add up to the whole), and its FIFO layers, oldest first (kept whatever the method, for the proof).
 */
export function closingStock(method: StockValuation, moves: readonly (StockMove & { godownId: string; locationId: string | null; stockType: string })[]): ClosingStockItem {
  const v = valuate(method, moves);
  const by = new Map<string, StockBucket>();
  for (const m of moves) {
    const k = `${m.godownId}|${m.locationId ?? ''}|${m.stockType}`;
    const b = by.get(k) ?? { godownId: m.godownId, locationId: m.locationId, stockType: m.stockType, qty: 0 };
    b.qty = r4(b.qty + m.qtyIn - m.qtyOut);
    by.set(k, b);
  }
  const buckets = [...by.values()].filter((b) => b.qty !== 0).sort((a, b) => b.qty - a.qty)
    .map((b) => ({ ...b, rate: v.rate, value: r2(v.qty ? (v.value * b.qty) / v.qty : b.qty * v.rate) }));
  if (buckets.length) buckets[0].value = r2(buckets[0].value + v.value - buckets.reduce((s, b) => s + b.value, 0));
  return { ...v, buckets, layers: fifoLayers(moves) };
}

/** Journals the system proposes: the closing stock of a year, and its reversal on the next year's first day. */
export const JOURNAL_PURPOSES = { CLOSING_STOCK: 'Closing stock', CLOSING_STOCK_REVERSAL: 'Opening stock (closing stock reversed)' } as const;
export type JournalPurpose = keyof typeof JOURNAL_PURPOSES;

/**
 * The closing-stock journal of one branch: the stock's value goes to the closing-stock ledger (an asset) and to the credit
 * of the profit and loss stock ledger. `reversal` swaps the sides: the same value is the next year's opening stock. No
 * lines for a value of nil; a value below zero (negative stock allowed) swaps the sides too.
 */
export function closingStockLines(value: number, assetLedgerId: string, pnlLedgerId: string, reversal = false): VoucherLineInput[] {
  const v = r2(reversal ? -value : value);
  if (!v) return [];
  const a = Math.abs(v);
  return [{ ledgerId: v > 0 ? assetLedgerId : pnlLedgerId, debit: a, credit: 0 }, { ledgerId: v > 0 ? pnlLedgerId : assetLedgerId, debit: 0, credit: a }];
}

export interface ClosingStockPosition {
  /** The branch's Stock Valuation on the year's last day, at the company's valuation method. */
  value: number;
  /** The closing-stock ledger's balance on that day. */
  booked: number;
  /** The branch's live closing-stock journal, or null. */
  journal: { status: AccDocStatus; amount: number } | null;
}

/** What is still to do for a branch's closing stock before the hard close, or null: an approved journal, and the books at the stock's value. */
export function closingStockProblem(p: ClosingStockPosition): string | null {
  const { journal: j } = p;
  if (!j && r2(p.value)) return 'no closing-stock journal yet: propose it';
  if (j && j.amount !== Math.abs(r2(p.value))) return j.status === 'AU' ? 'the stock changed after its journal was approved: cancel the journal, then propose it again' : 'the stock changed since the journal was proposed: propose it again';
  if (j && j.status !== 'AU') return `its journal is ${ACC_DOC_STATUS_LABEL[j.status].toLowerCase()}: submit and approve it`;
  if (r2(p.booked) !== r2(p.value)) return 'the closing-stock ledger holds another amount: move what was there before to profit and loss with a journal';
  return null;
}

// ---------------------------------------------------------------- the proof: opening equals prior closing

export interface CarryRow { key: string; closing: number; opening: number; closingQty?: number; openingQty?: number; difference: number; match: boolean }

/** Lines up the frozen closing with the opening worked out now, by key. A key on one side only is a difference. */
export function carryProof(closing: readonly { key: string; amount: number; qty?: number }[], opening: readonly { key: string; amount: number; qty?: number }[]): CarryRow[] {
  const open = new Map(opening.map((o) => [o.key, o]));
  const keys = [...closing.map((c) => c.key), ...opening.filter((o) => !closing.some((c) => c.key === o.key)).map((o) => o.key)];
  const close = new Map(closing.map((c) => [c.key, c]));
  return keys.map((key) => {
    const c = close.get(key);
    const o = open.get(key);
    const a = r2(c?.amount ?? 0);
    const b = r2(o?.amount ?? 0);
    const withQty = c?.qty !== undefined || o?.qty !== undefined;
    const qa = r4(c?.qty ?? 0);
    const qb = r4(o?.qty ?? 0);
    return { key, closing: a, opening: b, ...(withQty ? { closingQty: qa, openingQty: qb } : {}), difference: r2(b - a), match: a === b && (!withQty || qa === qb) };
  });
}

/**
 * What is open of a bill (or of money on account) on the close: its amount less what was settled by documents dated up
 * to the year's last day, as the books stood when the year was closed. Settlements of the new year do not count.
 */
export function outstandingAtClose(amount: number, allocations: readonly { amount: number; status: string; otherDate: string; allocatedAt: string | null; releasedAt: string | null }[], yearEnd: string, closedAt: string): number {
  const settled = allocations.filter((a) => a.otherDate <= yearEnd && a.allocatedAt !== null && a.allocatedAt <= closedAt
    && (a.status === 'ACTIVE' || (a.status === 'RELEASED' && a.releasedAt !== null && a.releasedAt > closedAt)));
  return r2(amount - settled.reduce((s, a) => s + a.amount, 0));
}
