/**
 * Phase 3f-2: stock reports (07 D; 12 Stores "Stock Reports hub", "Item Master With Min/Max Qty") and Daily Inspection
 * (07 D; 08; 12 Stores "DAILY INSPECTION"). Pure rules shared by the API and the web app. Stock figures are always read
 * from the append-only stock ledger; nothing here is stored.
 */
import { round } from './sales';
import { StockMove, withoutReversed } from './stock';

const r2 = (n: number) => round(n, 2);
const r4 = (n: number) => round(n, 4);
const DAY = 86_400_000;
const dayOf = (d: Date | string) => Date.parse(`${(typeof d === 'string' ? d : d.toISOString()).slice(0, 10)}T00:00:00Z`);

/** Whole days from `from` to `asOf` (dates only). */
export const daysBetween = (from: Date | string, asOf: Date | string) => Math.round((dayOf(asOf) - dayOf(from)) / DAY);

// ---------------------------------------------------------------- ageing

/** Default stock age buckets in days (a company may ask for others on the report: ?buckets=30,60,90,180). */
export const DEFAULT_STOCK_AGE_BUCKETS = [30, 60, 90, 180] as const;

export interface StockAgeBucket { key: string; label: string; from: number; to: number | null }

/** Buckets from rising day edges: 0-30, 31-60, ..., Over N days. */
export function stockAgeBuckets(edges: readonly number[] = DEFAULT_STOCK_AGE_BUCKETS): StockAgeBucket[] {
  const e = [...new Set(edges.map((x) => Math.trunc(x)).filter((x) => x > 0))].sort((a, b) => a - b);
  const out: StockAgeBucket[] = [];
  let from = 0;
  for (const to of e) { out.push({ key: `D${from}_${to}`, label: `${from}-${to} days`, from, to }); from = to + 1; }
  out.push({ key: `D${from}_PLUS`, label: `Over ${from - 1} days`, from, to: null });
  return out;
}

/** Parses ?buckets=30,60,90; null when not valid (1 to 6 whole numbers of days, rising, 1 to 3650). */
export function parseStockAgeBuckets(text: string | undefined): number[] | null {
  if (!text?.trim()) return [...DEFAULT_STOCK_AGE_BUCKETS];
  const parts = text.split(',').map((s) => s.trim());
  if (parts.length < 1 || parts.length > 6 || parts.some((p) => !/^\d+$/.test(p))) return null;
  const n = parts.map(Number);
  if (n.some((x) => x < 1 || x > 3650) || n.some((x, i) => i > 0 && x <= n[i - 1])) return null;
  return n;
}

/** The bucket a quantity of the given age falls in. */
export function stockAgeBucket(days: number, edges: readonly number[] = DEFAULT_STOCK_AGE_BUCKETS): string {
  const b = stockAgeBuckets(edges);
  const d = Math.max(0, days);
  return b.find((x) => d >= x.from && (x.to === null || d <= x.to))!.key;
}

/** A stock ledger row for ageing: its date, the document that posted it, and the move. */
export interface AgeMove extends StockMove { txnDate: Date | string; docId: string }

/**
 * Netting moves within one document: a document that takes an item out and puts it back in (QC moving goods from QC
 * hold to fresh, a stock journal moving it between locations) changes where the goods are, not their age. Its ins
 * and outs of the item cancel; only the net is a receipt or an issue.
 */
export function netByDocument(moves: readonly AgeMove[]): AgeMove[] {
  const live = withoutReversed(moves) as AgeMove[];
  const by = new Map<string, AgeMove>();
  const order: string[] = [];
  for (const m of live) {
    const prev = by.get(m.docId);
    if (!prev) { by.set(m.docId, { ...m }); order.push(m.docId); continue; }
    const value = prev.qtyIn * prev.rate + m.qtyIn * m.rate;
    const qtyIn = prev.qtyIn + m.qtyIn;
    by.set(m.docId, { ...prev, qtyIn, qtyOut: prev.qtyOut + m.qtyOut, rate: qtyIn > 0 ? value / qtyIn : prev.rate });
  }
  return order.map((id) => {
    const m = by.get(id)!;
    const net = r4(m.qtyIn - m.qtyOut);
    return { ...m, qtyIn: net > 0 ? net : 0, qtyOut: net < 0 ? -net : 0 };
  }).filter((m) => m.qtyIn > 0 || m.qtyOut > 0);
}

/**
 * Age of the stock held on `asOf`: receipts are layers (oldest first), issues take the oldest layers first (FIFO, as
 * goods physically move), and what is left is aged from its receipt date. Rows after `asOf` are ignored. Value at each
 * layer's receipt rate. Returns quantity and value by bucket (every bucket present), the totals and the oldest age.
 */
export function stockAgeing(moves: readonly AgeMove[], asOf: Date | string, edges: readonly number[] = DEFAULT_STOCK_AGE_BUCKETS) {
  const cut = dayOf(asOf);
  const layers: { qty: number; rate: number; date: Date | string }[] = [];
  for (const m of netByDocument(moves.filter((x) => dayOf(x.txnDate) <= cut))) {
    if (m.qtyIn > 0) layers.push({ qty: m.qtyIn, rate: m.rate, date: m.txnDate });
    let out = m.qtyOut;
    while (out > 0 && layers.length) {
      const take = Math.min(out, layers[0].qty);
      layers[0].qty = r4(layers[0].qty - take);
      out = r4(out - take);
      if (layers[0].qty <= 0) layers.shift();
    }
  }
  const buckets: Record<string, { qty: number; value: number }> = Object.fromEntries(stockAgeBuckets(edges).map((b) => [b.key, { qty: 0, value: 0 }]));
  let oldestDays: number | null = null;
  for (const l of layers) {
    const days = Math.max(0, daysBetween(l.date, asOf));
    const b = buckets[stockAgeBucket(days, edges)];
    b.qty = r4(b.qty + l.qty);
    b.value = r2(b.value + l.qty * l.rate);
    oldestDays = oldestDays === null ? days : Math.max(oldestDays, days);
  }
  const qty = r4(layers.reduce((s, l) => s + l.qty, 0));
  const value = r2(layers.reduce((s, l) => s + l.qty * l.rate, 0));
  return { qty, value, buckets, oldestDays };
}

// ---------------------------------------------------------------- non-moving

/** Default days without movement for the Non-moving Stock report. */
export const DEFAULT_NON_MOVING_DAYS = 90;

/**
 * Last real movement of an item on or before `asOf`: the latest row that is not cancelled out by a reversal and not a
 * move within one document (QC, location changes). Null when it never moved.
 */
export function lastMovement(moves: readonly AgeMove[], asOf: Date | string): { date: string | null; lastIn: string | null; lastOut: string | null } {
  const cut = dayOf(asOf);
  const iso = (d: Date | string) => (typeof d === 'string' ? d : d.toISOString()).slice(0, 10);
  let date: string | null = null; let lastIn: string | null = null; let lastOut: string | null = null;
  for (const m of netByDocument(moves.filter((x) => dayOf(x.txnDate) <= cut))) {
    const d = iso(m.txnDate);
    if (!date || d > date) date = d;
    if (m.qtyIn > 0 && (!lastIn || d > lastIn)) lastIn = d;
    if (m.qtyOut > 0 && (!lastOut || d > lastOut)) lastOut = d;
  }
  return { date, lastIn, lastOut };
}

/** An item with stock is non-moving when it has not moved for at least `days` days up to `asOf` (or never moved). */
export function isNonMoving(qty: number, lastMove: string | null, asOf: Date | string, days: number): boolean {
  if (!(qty > 0)) return false;
  if (!lastMove) return true;
  return daysBetween(lastMove, asOf) >= days;
}

// ---------------------------------------------------------------- consumption

/** Item consumption groupings: by item, by job card and item, by order and item. */
export const CONSUMPTION_GROUPS = ['item', 'jobCard', 'order'] as const;
export type ConsumptionGroup = (typeof CONSUMPTION_GROUPS)[number];

/** Material issued to production less what came back unused, at the cost it went out at. */
export function consumption(issued: { qty: number; value: number }, returned: { qty: number; value: number }) {
  const qty = r4(issued.qty - returned.qty);
  const value = r2(issued.value - returned.value);
  return { qty, value, rate: qty > 0 ? r4(value / qty) : 0 };
}

// ---------------------------------------------------------------- min and max

export const MIN_MAX_STATUSES = { BELOW_MIN: 'Below minimum', ABOVE_MAX: 'Above maximum', OK: 'Within levels' } as const;
export type MinMaxStatus = keyof typeof MIN_MAX_STATUSES;

/**
 * One item's reorder position. Below minimum when usable stock is under the minimum; above maximum when a maximum is
 * set and stock is over it. The suggested order brings stock plus what is already on open POs and indents up to the
 * maximum (the minimum when no maximum is set), in whole batches, and only when that cover is below the minimum
 * (the Material Shortage List's minimum-stock rule, 06 Purchase step 1).
 */
export function minMaxPosition(l: { minQty: number; maxQty: number; batchQty: number; stock: number; onOrder: number; onIndent: number }) {
  const status: MinMaxStatus = l.stock < l.minQty ? 'BELOW_MIN' : l.maxQty > 0 && l.stock > l.maxQty ? 'ABOVE_MAX' : 'OK';
  const cover = r4(l.stock + l.onOrder + l.onIndent);
  const target = l.maxQty > 0 ? l.maxQty : l.minQty;
  let suggested = 0;
  if (l.minQty > 0 && cover < l.minQty) {
    const want = r4(target - cover);
    suggested = l.batchQty > 0 ? r4(Math.ceil(r4(want / l.batchQty)) * l.batchQty) : want;
  }
  return { status, cover, suggested: Math.max(0, suggested), excess: status === 'ABOVE_MAX' ? r4(l.stock - l.maxQty) : 0 };
}

// ---------------------------------------------------------------- valuation report

/** Totals of valuation rows (value only for roles that see rates). */
export function valuationTotals(rows: readonly { qty: number; value?: number }[]) {
  return { totalQty: r4(rows.reduce((s, r) => s + r.qty, 0)), totalValue: r2(rows.reduce((s, r) => s + (r.value ?? 0), 0)) };
}

// ---------------------------------------------------------------- daily inspection

/** Daily Inspection: own approval (qc.inspection) and number series (DI, per branch). */
export const INSPECTION_DOC = { docType: 'qc.inspection', series: 'DI', label: 'Daily inspection' } as const;
/** What is inspected: an item, a process or a machine. */
export const INSPECTION_SUBJECTS = { ITEM: 'Item', PROCESS: 'Process', MACHINE: 'Machine' } as const;
export type InspectionSubject = keyof typeof INSPECTION_SUBJECTS;
export const INSPECTION_SUBJECT_CODES = Object.keys(INSPECTION_SUBJECTS) as InspectionSubject[];
export const INSPECTION_SHIFTS = { GENERAL: 'General', FIRST: 'First', SECOND: 'Second', THIRD: 'Third' } as const;
export type InspectionShift = keyof typeof INSPECTION_SHIFTS;
export const INSPECTION_SHIFT_CODES = Object.keys(INSPECTION_SHIFTS) as InspectionShift[];
export const INSPECTION_RESULTS = { PASS: 'Pass', FAIL: 'Fail' } as const;
export type InspectionResult = keyof typeof INSPECTION_RESULTS;
export const INSPECTION_RESULT_CODES = Object.keys(INSPECTION_RESULTS) as InspectionResult[];

/** Draft, submitted, authorised, rejected, cancelled. */
export const INSPECTION_STATUSES = ['DR', 'SB', 'AU', 'RJ', 'CN'] as const;
export type InspectionStatus = (typeof INSPECTION_STATUSES)[number];
export const INSPECTION_STATUS_LABEL: Record<InspectionStatus, string> = { DR: 'Draft', SB: 'Pending authorisation', AU: 'Authorised', RJ: 'Rejected', CN: 'Cancelled' };
export const INSPECTION_ACTIONS = ['edit', 'submit', 'approve', 'reject', 'cancel'] as const;
export type InspectionAction = (typeof INSPECTION_ACTIONS)[number];

/** Why an inspection action is refused, or null (the same steps as other quality documents). */
export function inspectionActionRefusal(status: InspectionStatus, action: InspectionAction): string | null {
  const is = `Inspection is ${INSPECTION_STATUS_LABEL[status]}`;
  const only = (ok: InspectionStatus[], what: string) => (ok.includes(status) ? null : `${is}: ${what}`);
  switch (action) {
    case 'edit': return only(['DR', 'RJ'], 'only a draft or a rejected inspection can be changed');
    case 'submit': return only(['DR', 'RJ'], 'only a draft or a rejected inspection can be submitted');
    case 'approve': case 'reject': return only(['SB'], 'only a submitted inspection can be approved or rejected');
    case 'cancel': return only(['DR', 'SB', 'AU', 'RJ'], 'it can no longer be cancelled');
  }
}

/** Why the subject of an inspection is refused, or null: an item needs the item, a process its name, a machine the machine. */
export function inspectionSubjectRefusal(s: { subject: InspectionSubject; itemId?: string | null; process?: string | null; machineId?: string | null }): string | null {
  if (s.subject === 'ITEM' && !s.itemId) return 'Choose the item inspected';
  if (s.subject === 'PROCESS' && !s.process?.trim()) return 'Name the process inspected';
  if (s.subject === 'MACHINE' && !s.machineId) return 'Choose the machine inspected';
  return null;
}

/** Why a parameter line is refused, or null: a parameter name and a result; a failed parameter needs its measured value. */
export function inspectionLineRefusal(l: { parameter?: string | null; result?: string | null; value?: string | null }): string | null {
  if (!l.parameter?.trim()) return 'Name the parameter checked';
  if (!l.result || !INSPECTION_RESULT_CODES.includes(l.result as InspectionResult)) return 'Mark the parameter Pass or Fail';
  if (l.result === 'FAIL' && !l.value?.trim()) return 'A failed parameter needs the value measured';
  return null;
}

/** The inspection fails when any parameter fails. */
export function inspectionResult(lines: readonly { result: string }[]): InspectionResult {
  return lines.some((l) => l.result === 'FAIL') ? 'FAIL' : 'PASS';
}

/** The company's valuation method in words, for report headings. */
export const STOCK_VALUATION_LABEL: Record<string, string> = { FIFO: 'FIFO (first in, first out)', WEIGHTED_AVG: 'Weighted average' };
