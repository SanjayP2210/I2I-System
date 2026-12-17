import type { StockValuation } from './settings';

/**
 * Stock foundation (Phase 3a): voucher types, locations, stock types, the opening stock document and valuation.
 * Stock direction is data (06 "Stock effect is data"): every stock document posts through its voucher type
 * (sys_voucher_type.stock_effect), never through a direction written in code.
 */

// ---------------------------------------------------------------- voucher types

/** Stock effect of a voucher type: +1 adds, 0 none, -1 reduces, ADJ adjusts (each line says up or down). */
export const STOCK_EFFECTS = { '1': 'Adds stock (+1)', '0': 'No stock effect (0)', '-1': 'Reduces stock (-1)', ADJ: 'Adjusts stock (+ or -)' } as const;
export type StockEffect = keyof typeof STOCK_EFFECTS;
export const STOCK_EFFECT_CODES = Object.keys(STOCK_EFFECTS) as StockEffect[];
export const isStockEffect = (v: unknown): v is StockEffect => typeof v === 'string' && v in STOCK_EFFECTS;

export interface StandardVoucherType {
  code: string; name: string;
  /** The number series (sys_number_series doc type, DEFAULT_SERIES key) the documents of this type take; null when none. */
  seriesCode: string | null;
  /** The screen (permission resource, e.g. sto.opening_stock) whose documents use this type; null when not built yet. */
  docType: string | null;
  stockEffect: StockEffect;
}

/**
 * The standard stock voucher types every company starts with (12 Stores "Voucher type master"). A company may change
 * a type's name, series and stock effect, or add its own; the code of a standard type stays (documents look it up).
 */
export const STANDARD_VOUCHER_TYPES: readonly StandardVoucherType[] = [
  { code: 'GRN', name: 'Goods receipt note', seriesCode: 'GR', docType: 'sto.grn', stockEffect: '1' },
  // 3d: the other two GRN voucher types (12 Stores: Repairing Mat., Return Gatepass) share the GRN's number series.
  { code: 'REP', name: 'Repairing material inward', seriesCode: 'GR', docType: 'sto.grn', stockEffect: '1' },
  { code: 'GRG', name: 'Return gate pass (goods back)', seriesCode: 'GR', docType: 'sto.grn', stockEffect: '1' },
  // 5d: goods a customer sends back against an invoice.
  { code: 'SRN', name: 'Sales return inward', seriesCode: 'GR', docType: 'sto.grn', stockEffect: '1' },
  // 5e: goods back against a returnable or sample challan.
  { code: 'CHR', name: 'Challan return inward', seriesCode: 'GR', docType: 'sto.grn', stockEffect: '1' },
  { code: 'OS', name: 'Opening stock', seriesCode: 'OS', docType: 'sto.opening_stock', stockEffect: '1' },
  // 3f-1: returns have their own screen (Issue Returns, sto.issue_return).
  { code: 'IR', name: 'Issue return', seriesCode: 'IR', docType: 'sto.issue_return', stockEffect: '1' },
  { code: 'PR', name: 'Production return', seriesCode: 'PR', docType: 'sto.issue_return', stockEffect: '1' },
  { code: 'ISP', name: 'Issue for production', seriesCode: 'ISP', docType: 'sto.issue', stockEffect: '-1' },
  { code: 'RGP', name: 'Returnable gate pass', seriesCode: 'RGP', docType: 'sto.gate_pass', stockEffect: '-1' },
  { code: 'NGP', name: 'Non-returnable gate pass', seriesCode: 'NGP', docType: 'sto.gate_pass', stockEffect: '-1' },
  // 3e: rejected goods back to the vendor: a non-returnable gate pass taking rejected stock out (shares the NGP series).
  { code: 'RTV', name: 'Return gate pass (rejected goods to vendor)', seriesCode: 'NGP', docType: 'sto.gate_pass', stockEffect: '-1' },
  // 3e: QC inward (GAM) moves goods out of QC hold into fresh or rejected stock, line by line.
  { code: 'QC', name: 'QC inward (goods acceptance memo)', seriesCode: 'QC', docType: 'qc.inward', stockEffect: 'ADJ' },
  { code: 'DC', name: 'Dispatch challan', seriesCode: 'DC', docType: 'dis.challan', stockEffect: '-1' },
  // An invoice made without a challan sends the goods itself; one made from a challan posts nothing (the challan did).
  { code: 'SI', name: 'Sales invoice (goods)', seriesCode: 'INV', docType: 'dis.invoice', stockEffect: '-1' },
  { code: 'SSI', name: 'Service invoice', seriesCode: 'SINV', docType: 'dis.invoice', stockEffect: '0' },
  { code: 'AD', name: 'Stock journal (adjustment)', seriesCode: 'AD', docType: 'sto.stock_journal', stockEffect: 'ADJ' },
  // 5c: parts used in a repair leave stock through this type; the job card itself moves none (12 Stores).
  { code: 'RPI', name: 'Repair parts issue', seriesCode: null, docType: 'ser.repair_jobcard', stockEffect: '-1' },
  { code: 'RJC', name: 'Repair job card', seriesCode: 'RJC', docType: 'ser.repair_jobcard', stockEffect: '0' },
  // Accounting voucher types (Phase 4a): no stock effect. A sales voucher is numbered by its invoice (no series).
  { code: 'SV', name: 'Sales voucher', seriesCode: null, docType: 'dis.invoice', stockEffect: '0' },
  { code: 'RCT', name: 'Receipt', seriesCode: 'RCT', docType: 'acc.receipt', stockEffect: '0' },
  { code: 'JV', name: 'Journal', seriesCode: 'JV', docType: 'acc.journal', stockEffect: '0' },
  // 4b: the stock moved with the GRN and QC, so a bill, payment or note has no stock effect.
  { code: 'PB', name: 'Purchase bill', seriesCode: 'PB', docType: 'acc.vendor_bill', stockEffect: '0' },
  { code: 'PMT', name: 'Vendor payment', seriesCode: 'PMT', docType: 'acc.payment', stockEffect: '0' },
  { code: 'DN', name: 'Debit note', seriesCode: 'DN', docType: 'acc.note', stockEffect: '0' },
  { code: 'CRN', name: 'Credit note', seriesCode: 'CRN', docType: 'acc.note', stockEffect: '0' },
  { code: 'OPB', name: 'Opening balance', seriesCode: 'OPB', docType: 'acc.opening_balance', stockEffect: '0' },
  { code: 'CQR', name: 'Cheque return', seriesCode: 'CQR', docType: 'acc.cheque_return', stockEffect: '0' },
];

/** Voucher type codes the built documents post through. */
export const VOUCHER = {
  OPENING_STOCK: 'OS', CHALLAN: 'DC', INVOICE: 'SI', SERVICE_INVOICE: 'SSI', STOCK_JOURNAL: 'AD',
  GRN: 'GRN', REPAIR_IN: 'REP', RETURN_GATE_PASS: 'GRG', SALES_RETURN: 'SRN', CHALLAN_RETURN: 'CHR', RGP: 'RGP', NGP: 'NGP', RETURN_TO_VENDOR: 'RTV', QC_INWARD: 'QC',
  REPAIR_PARTS: 'RPI', ISSUE: 'ISP', ISSUE_RETURN: 'IR', PRODUCTION_RETURN: 'PR',
} as const;

// ---------------------------------------------------------------- locations

/** Location types every company starts with (12 Stores "Other masters"); a company adds its own. */
export const STANDARD_LOCATION_TYPES: readonly { code: string; name: string }[] = [
  { code: 'BIN', name: 'Bin' }, { code: 'RACK', name: 'Rack' }, { code: 'PALLET', name: 'Pallet' }, { code: 'OPEN', name: 'Open space' },
];

/** Why a location cannot take this parent, or null: same godown, not itself, not one of its own children. */
export function locationParentRefusal(
  self: { id?: string; godownId: string }, parent: { id: string; godownId: string } | null, ancestorsOfParent: readonly string[],
): string | null {
  if (!parent) return null;
  if (parent.godownId !== self.godownId) return 'The parent location must be in the same godown';
  if (self.id && (parent.id === self.id || ancestorsOfParent.includes(self.id))) return 'A location cannot sit inside itself or one of its own sub-locations';
  return null;
}

// ---------------------------------------------------------------- stock types

/** FRESH is usable; QC_HOLD waits for quality control; REJECTED waits to go back to the vendor (06 QC rejection). */
export const STOCK_TYPES = { FRESH: 'Fresh', QC_HOLD: 'QC hold', REJECTED: 'Rejected' } as const;
export type StockType = keyof typeof STOCK_TYPES;
export const STOCK_TYPE_CODES = Object.keys(STOCK_TYPES) as StockType[];
/** Only fresh stock outside a rejected-stock location can be blocked, issued or dispatched. */
export const USABLE_STOCK_TYPES: readonly StockType[] = ['FRESH'];
export const isUsableStock = (stockType: string, locationRejected: boolean): boolean =>
  (USABLE_STOCK_TYPES as readonly string[]).includes(stockType) && !locationRejected;

// ---------------------------------------------------------------- opening stock document

export const OPENING_STOCK_DOC = { docType: 'sto.opening_stock', label: 'Opening stock', voucher: VOUCHER.OPENING_STOCK } as const;
export const OPENING_STOCK_STATUSES = ['DR', 'SB', 'AU', 'RJ', 'CN'] as const;
export type OpeningStockStatus = (typeof OPENING_STOCK_STATUSES)[number];
export const OPENING_STOCK_STATUS_LABEL: Record<OpeningStockStatus, string> = { DR: 'Draft', SB: 'Submitted', AU: 'Posted', RJ: 'Rejected', CN: 'Cancelled' };
export const OPENING_STOCK_ACTIONS = ['edit', 'submit', 'approve', 'reject', 'cancel'] as const;
export type OpeningStockAction = (typeof OPENING_STOCK_ACTIONS)[number];
export const OPENING_STOCK_REASON_ACTIONS: readonly OpeningStockAction[] = ['reject', 'cancel'];

/**
 * Why an action is not allowed on an opening stock entry, or null. Drafts and rejected entries are changed and
 * submitted; a submitted one is approved (numbered and posted to the stock ledger) or rejected; a posted one may be
 * cancelled with a reason (reversing rows in the ledger).
 */
export function openingStockActionRefusal(status: OpeningStockStatus, action: OpeningStockAction): string | null {
  const is = `Opening stock is ${OPENING_STOCK_STATUS_LABEL[status]}`;
  switch (action) {
    case 'edit': case 'submit': return status === 'DR' || status === 'RJ' ? null : `${is}: only a draft or rejected entry is changed or submitted`;
    case 'approve': case 'reject': return status === 'SB' ? null : `${is}: only a submitted entry is approved or rejected`;
    case 'cancel': return status === 'CN' ? `${is} already` : null;
  }
}

/// ---------------------------------------------------------------- stock journal (3a-2)

/** Stock journal: increases and decreases with a reason, posted through the "adjusts" voucher type (AD). */
export const STOCK_JOURNAL_DOC = { docType: 'sto.stock_journal', label: 'Stock journal', voucher: VOUCHER.STOCK_JOURNAL } as const;
/** The same life as opening stock: draft, submitted, posted (AU), rejected, cancelled. */
export const STOCK_JOURNAL_STATUSES = OPENING_STOCK_STATUSES;
export type StockJournalStatus = OpeningStockStatus;
export const STOCK_JOURNAL_STATUS_LABEL = OPENING_STOCK_STATUS_LABEL;
export type StockJournalAction = OpeningStockAction;
/** A journal line increases (+1) or decreases (-1) stock. */
export const JOURNAL_DIRECTIONS = { '1': 'Increase', '-1': 'Decrease' } as const;
export type JournalDirection = 1 | -1;

/** Why an action is not allowed on a stock journal, or null (the opening stock rules, with the journal's name). */
export function stockJournalActionRefusal(status: StockJournalStatus, action: StockJournalAction): string | null {
  return openingStockActionRefusal(status, action)?.replace(/^Opening stock is/, 'Stock journal is') ?? null;
}

/** Totals of a journal: quantity in, quantity out and the value moved either way (the amount the Approval Rules see). */
export function journalTotals(lines: readonly { direction: number; qty: number; value: number }[]) {
  const sum = (d: number, f: 'qty' | 'value') => lines.filter((l) => l.direction === d).reduce((s, l) => s + l[f], 0);
  return { totalIn: r4(sum(1, 'qty')), totalOut: r4(sum(-1, 'qty')), totalValue: r2(sum(1, 'value') + sum(-1, 'value')) };
}

// ---------------------------------------------------------------- dispatch from a godown (3a-2)

/**
 * The godown a new dispatch line starts with: the branch's main godown when it is still an active godown of the
 * branch, else the branch's first active godown by code, else none.
 */
export function defaultDispatchGodown(mainGodownId: string | null | undefined, godowns: readonly { id: string; code: string; isActive?: boolean }[]): string | null {
  const live = godowns.filter((g) => g.isActive !== false);
  if (mainGodownId && live.some((g) => g.id === mainGodownId)) return mainGodownId;
  return [...live].sort((a, b) => a.code.localeCompare(b.code))[0]?.id ?? null;
}

/**
 * How much of each active block (oldest first) a dispatch of `qty` uses up. A block is used whole until the quantity
 * runs out; the last one used may be used in part (the rest is blocked again).
 */
export function blockUse(blocks: readonly { id: string; qty: number }[], qty: number): { id: string; used: number }[] {
  let left = qty;
  return blocks.map((b) => {
    const used = r4(Math.max(0, Math.min(b.qty, left)));
    left = r4(left - used);
    return { id: b.id, used };
  });
}

/** A cancelled dispatch blocks its stock again only for an order that may hold blocks (not held or cancelled: 06). */
export const blocksRestorable = (orderStatus: string): boolean => !['H', 'X'].includes(orderStatus);

// ---------------------------------------------------------------- item ledger (3a-2)

/** Ledger rows of an item in posting order, each with the balance after it, starting from `opening`. */
export function withRunningBalance<T extends { qtyIn: number; qtyOut: number }>(rows: readonly T[], opening = 0): (T & { balance: number })[] {
  let bal = opening;
  return rows.map((r) => { bal = r4(bal + r.qtyIn - r.qtyOut); return { ...r, balance: bal }; });
}

// ---------------------------------------------------------------- valuation

/** One stock ledger row of an item, in posting order (date, then posting sequence). */
export interface StockMove {
  id: string;
  qtyIn: number;
  qtyOut: number;
  /** Receipt rate, or the cost the issue went out at. */
  rate: number;
  /** Set on a reversing row: the row it cancels. */
  reversesId?: string | null;
}

export interface Valuation { qty: number; value: number; rate: number }

const r4 = (n: number) => Math.round(n * 1e4) / 1e4;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** A reversing row and the row it reverses cancel out: neither counts in valuation. */
export function withoutReversed(moves: readonly StockMove[]): StockMove[] {
  const gone = new Set<string>();
  for (const m of moves) if (m.reversesId) { gone.add(m.id); gone.add(m.reversesId); }
  return moves.filter((m) => !gone.has(m.id));
}

interface Layer { qty: number; rate: number }

/**
 * Runs the moves and returns what is left: FIFO keeps receipt layers and takes issues from the oldest; WEIGHTED_AVG
 * keeps a running average that receipts change and issues do not. Stock that went below zero (only when the company
 * allows negative stock) is owed at the last known rate and settled by the next receipt.
 */
function run(method: StockValuation, moves: readonly StockMove[]) {
  const layers: Layer[] = [];
  let qty = 0;
  let value = 0;
  let lastRate = 0;
  for (const m of withoutReversed(moves)) {
    if (m.qtyIn > 0) {
      lastRate = m.rate;
      if (method === 'FIFO') {
        let incoming = m.qtyIn;
        // Settle stock owed (a negative layer) first.
        while (incoming > 0 && layers.length && layers[0].qty < 0) {
          const settle = Math.min(incoming, -layers[0].qty);
          layers[0].qty += settle;
          incoming -= settle;
          if (layers[0].qty === 0) layers.shift();
        }
        if (incoming > 0) layers.push({ qty: incoming, rate: m.rate });
      } else {
        value = qty < 0 ? (qty + m.qtyIn) * m.rate : value + m.qtyIn * m.rate;
      }
      qty += m.qtyIn;
    }
    if (m.qtyOut > 0) {
      if (method === 'FIFO') {
        let outgoing = m.qtyOut;
        while (outgoing > 0 && layers.length && layers[0].qty > 0) {
          const take = Math.min(outgoing, layers[0].qty);
          lastRate = layers[0].rate;
          layers[0].qty -= take;
          outgoing -= take;
          if (layers[0].qty === 0) layers.shift();
        }
        if (outgoing > 0) layers.push({ qty: -outgoing, rate: lastRate });
      } else {
        const avg = qty > 0 ? value / qty : lastRate;
        lastRate = avg;
        value -= m.qtyOut * avg;
      }
      qty -= m.qtyOut;
    }
  }
  if (method === 'FIFO') value = layers.reduce((s, l) => s + l.qty * l.rate, 0);
  return { qty, value, layers, lastRate };
}

/** The FIFO receipt layers left after the moves, oldest first (a negative one is stock owed). */
export function fifoLayers(moves: readonly StockMove[]): { qty: number; rate: number }[] {
  return run('FIFO', moves).layers.map((l) => ({ qty: r4(l.qty), rate: r4(l.rate) })).filter((l) => l.qty !== 0);
}

/** Quantity, value and unit rate of an item's stock after its moves, by the company's valuation method. */
export function valuate(method: StockValuation, moves: readonly StockMove[]): Valuation {
  const s = run(method, moves);
  const qty = r4(s.qty);
  return { qty, value: r2(s.value), rate: qty > 0 ? r4(s.value / s.qty) : r4(s.lastRate) };
}

/**
 * The cost of taking `qty` out now: FIFO from the oldest layers, WEIGHTED_AVG at the running average. Beyond the stock
 * held (negative stock) the last known rate is used.
 */
export function issueCost(method: StockValuation, moves: readonly StockMove[], qty: number): { rate: number; value: number } {
  if (qty <= 0) return { rate: 0, value: 0 };
  const s = run(method, moves);
  if (method === 'WEIGHTED_AVG') {
    const avg = s.qty > 0 ? s.value / s.qty : s.lastRate;
    return { rate: r4(avg), value: r2(qty * avg) };
  }
  let left = qty;
  let value = 0;
  let rate = s.lastRate;
  for (const l of s.layers) {
    if (left <= 0 || l.qty <= 0) continue;
    const take = Math.min(left, l.qty);
    value += take * l.rate;
    rate = l.rate;
    left -= take;
  }
  value += left * rate;
  return { rate: r4(value / qty), value: r2(value) };
}

/** Rows of the stock statement whose value is hidden when the user's role hides the purchase rate. */
export const STOCK_COST_FIELD = 'purchase_rate';
