/**
 * Material shortage, indents and requisitions (Phase 3b). The rules every screen and the API share (06 Purchase flow
 * steps 1-2, 08 Material Shortage List and Indent List, 12 Stores reference "Item Indent" and "Requisition").
 */

/** Approval document type, permission resource and number series of an indent ({T}/{B}/IND/nnnnn/{FY}). */
export const INDENT_DOC = { docType: 'pur.indent', series: 'IND', label: 'Indent' } as const;
/** Permission resource and number series of a requisition ({T}/{B}/REQ/nnnnn/{FY}). */
export const REQUISITION_DOC = { docType: 'sto.requisition', series: 'REQ', label: 'Requisition' } as const;
/** Event names (04 Events). */
export const SHORTAGE_CALCULATED = 'shortage.calculated';
export const INDENT_APPROVED = 'indent.approved';

const r4 = (n: number) => Math.round(n * 10000) / 10000;

// ---------------------------------------------------------------- indent

/** Draft, submitted, authorised (Purchase works from these), rejected, cancelled, closed (fully on purchase orders, 3c). */
export const INDENT_STATUSES = ['DR', 'SB', 'AU', 'RJ', 'CN', 'CL'] as const;
export type IndentStatus = (typeof INDENT_STATUSES)[number];
export const INDENT_STATUS_LABEL: Record<IndentStatus, string> = { DR: 'Draft', SB: 'Submitted', AU: 'Authorised', RJ: 'Rejected', CN: 'Cancelled', CL: 'Closed' };
/** Statuses whose quantity counts as "on indent" in the shortage list. A rejected or cancelled indent's quantity returns to the list. */
export const OPEN_INDENT_STATUSES: readonly IndentStatus[] = ['DR', 'SB', 'AU'];
export const INDENT_ACTIONS = ['edit', 'submit', 'approve', 'reject', 'cancel', 'revise'] as const;
export type IndentAction = (typeof INDENT_ACTIONS)[number];
export const INDENT_REASON_ACTIONS: readonly IndentAction[] = ['reject', 'cancel'];

/** Where an indent line comes from: the shortage list (orders and requisitions), the minimum stock level, or by hand (customised parts). */
export const INDENT_SOURCES = { SHORTAGE: 'Shortage', MIN_STOCK: 'Minimum stock', MANUAL: 'Manual' } as const;
export type IndentSource = keyof typeof INDENT_SOURCES;
export const INDENT_SOURCE_CODES = Object.keys(INDENT_SOURCES) as IndentSource[];
/** Departments that raise indents (legacy: Purchase, Factory). */
export const INDENT_DEPARTMENTS = { PURCHASE: 'Purchase', PRODUCTION: 'Production', STORES: 'Stores' } as const;
export type IndentDepartment = keyof typeof INDENT_DEPARTMENTS;
export const INDENT_DEPARTMENT_CODES = Object.keys(INDENT_DEPARTMENTS) as IndentDepartment[];

/**
 * Why an indent action is refused, or null. Draft or rejected: edit and submit. Submitted: approve or reject.
 * Authorised: revise (revision + 1, back to draft, the number kept) or cancel. Cancelled and closed indents are final.
 */
export function indentActionRefusal(status: IndentStatus, action: IndentAction): string | null {
  const is = `Indent is ${INDENT_STATUS_LABEL[status]}`;
  const only = (ok: IndentStatus[], what: string) => (ok.includes(status) ? null : `${is}: ${what}`);
  switch (action) {
    case 'edit': return only(['DR', 'RJ'], 'only a draft or a rejected indent can be changed (revise an authorised one)');
    case 'submit': return only(['DR', 'RJ'], 'only a draft or a rejected indent can be submitted');
    case 'approve': case 'reject': return only(['SB'], 'only a submitted indent can be approved or rejected');
    case 'revise': return only(['AU'], 'only an authorised indent is revised');
    case 'cancel': return only(['DR', 'SB', 'AU', 'RJ'], 'it can no longer be cancelled');
  }
}

/**
 * The manual indent rule (06 Hybrid BOM model: customised parts trigger a manual indent and a new part code if none
 * exists): a manual line needs a reason on the indent, an order to say what it is for, and a customised part: a part
 * Design added or changed in that order's BOM, or a new part code made from the indent.
 */
export function manualIndentRefusal(i: { reason?: string | null; orderId?: string | null; lines: readonly { seq: number; customised: boolean; newPart: boolean }[] }): { code: string; message: string; field?: string } | null {
  if (!i.lines.length) return null;
  if (!i.reason?.trim()) return { code: 'MANUAL_REASON_REQUIRED', message: 'Say why the parts are indented by hand', field: 'manualReason' };
  if (!i.orderId) return { code: 'MANUAL_NEEDS_ORDER', message: 'A manual indent is for the customised parts of an order: choose the order', field: 'orderId' };
  const bad = i.lines.find((l) => !l.customised && !l.newPart);
  if (bad) return { code: 'NOT_CUSTOMISED_PART', message: `Line ${bad.seq}: a manual indent is for customised parts only (a part added or changed in the order BOM, or a new part code); standard parts come from the shortage list` };
  return null;
}

// ---------------------------------------------------------------- requisition

/** Draft, open (sent to Stores: Issue and Indent work on it), closed, cancelled. */
export const REQUISITION_STATUSES = ['DR', 'OP', 'CL', 'CN'] as const;
export type RequisitionStatus = (typeof REQUISITION_STATUSES)[number];
export const REQUISITION_STATUS_LABEL: Record<RequisitionStatus, string> = { DR: 'Draft', OP: 'Open', CL: 'Closed', CN: 'Cancelled' };
export const REQUISITION_ACTIONS = ['edit', 'submit', 'issue', 'indent', 'close', 'cancel'] as const;
export type RequisitionAction = (typeof REQUISITION_ACTIONS)[number];

/** Why a requisition action is refused, or null. A draft is changed and sent to Stores; an open one is issued, indented, closed or cancelled. */
export function requisitionActionRefusal(status: RequisitionStatus, action: RequisitionAction): string | null {
  const is = `Requisition is ${REQUISITION_STATUS_LABEL[status]}`;
  switch (action) {
    case 'edit': case 'submit': return status === 'DR' ? null : `${is}: only a draft is changed or sent to Stores`;
    case 'issue': case 'indent': case 'close': return status === 'OP' ? null : `${is}: only an open requisition is issued, indented or closed`;
    case 'cancel': return status === 'DR' || status === 'OP' ? null : `${is}: it can no longer be cancelled`;
  }
}

// ---------------------------------------------------------------- shortage

/** What an order BOM line still needs: required quantity of a part for the order's product quantity not yet produced. */
export interface ShortageDemand {
  key: string; itemId: string; orderId: string; prodOrderId?: string | null;
  required: number;
  /** Earlier dates are served first (the order's delivery date). */
  needBy?: string | null;
}
/** Quantity on open purchase orders or open indents; orderId null when it is not for one order (minimum stock). */
export interface ShortageSupply { itemId: string; orderId: string | null; qty: number }
/** Minimum stock level of an item in the branch (the godowns' levels added up). */
export interface ShortageLevel { itemId: string; minQty: number; maxQty: number; batchQty: number }

export const SHORTAGE_STATUSES = { SHORT: 'Short', INDENTED: 'On indent', ON_ORDER: 'On order', IN_STOCK: 'In stock' } as const;
export type ShortageStatus = keyof typeof SHORTAGE_STATUSES;

export interface ShortageLine {
  key: string; source: 'SHORTAGE' | 'MIN_STOCK'; itemId: string; orderId: string | null; prodOrderId: string | null;
  required: number; stock: number; onOrder: number; onIndent: number; shortage: number; status: ShortageStatus;
  /** Minimum stock lines: the level that was breached. */
  minQty?: number; maxQty?: number;
}

const statusOf = (l: { shortage: number; onIndent: number; onOrder: number }): ShortageStatus =>
  l.shortage > 0 ? 'SHORT' : l.onIndent > 0 ? 'INDENTED' : l.onOrder > 0 ? 'ON_ORDER' : 'IN_STOCK';

/** Rounds a reorder quantity up to whole batches (no batch: as it is). */
export const toBatch = (qty: number, batch: number) => (batch > 0 ? r4(Math.ceil(r4(qty / batch)) * batch) : r4(qty));

/**
 * The Material Shortage List (06 Purchase step 1): for each order BOM line, shortage = required - usable stock - quantity
 * on open purchase orders - quantity on open indents, and for each item below its minimum stock level a line to bring it
 * back up. Per item, supply is used in this order: open POs and indents for the line's own order, then free stock
 * (earliest need first), then POs and indents not tied to an order. What is left after the orders' needs is what the
 * minimum stock level sees; when stock + on order + on indent is below the minimum, the line asks for enough to reach the
 * maximum (the minimum when no maximum is set), rounded up to whole batches. Rejected and cancelled indents are not open,
 * so their quantity shows on the list again. Pure: the API reads the stock ledger, open POs and open indents and calls this.
 */
export function computeShortage(i: {
  demands: readonly ShortageDemand[];
  stock: Readonly<Record<string, number>>;
  openPos: readonly ShortageSupply[];
  openIndents: readonly ShortageSupply[];
  levels?: readonly ShortageLevel[];
}): ShortageLine[] {
  const pool = (list: readonly ShortageSupply[]) => {
    const m = new Map<string, number>();
    for (const s of list) if (s.qty > 0) m.set(`${s.itemId}|${s.orderId ?? ''}`, r4((m.get(`${s.itemId}|${s.orderId ?? ''}`) ?? 0) + s.qty));
    return m;
  };
  const po = pool(i.openPos);
  const ind = pool(i.openIndents);
  const stock = new Map(Object.entries(i.stock).map(([k, v]) => [k, Math.max(0, v)]));
  const take = (m: Map<string, number>, k: string, want: number) => {
    const have = m.get(k) ?? 0;
    const got = r4(Math.min(have, Math.max(0, want)));
    if (got > 0) m.set(k, r4(have - got));
    return got;
  };
  const demands = [...i.demands].sort((a, b) => (a.needBy ?? '9999').localeCompare(b.needBy ?? '9999') || a.key.localeCompare(b.key));
  const out: ShortageLine[] = [];
  for (const d of demands) {
    let need = r4(Math.max(0, d.required));
    const own = `${d.itemId}|${d.orderId}`;
    const free = `${d.itemId}|`;
    let onOrder = take(po, own, need); need = r4(need - onOrder);
    let onIndent = take(ind, own, need); need = r4(need - onIndent);
    const fromStock = take(stock, d.itemId, need); need = r4(need - fromStock);
    const freePo = take(po, free, need); onOrder = r4(onOrder + freePo); need = r4(need - freePo);
    const freeInd = take(ind, free, need); onIndent = r4(onIndent + freeInd); need = r4(need - freeInd);
    const line = { required: r4(d.required), stock: fromStock, onOrder, onIndent, shortage: need };
    out.push({ key: d.key, source: 'SHORTAGE', itemId: d.itemId, orderId: d.orderId, prodOrderId: d.prodOrderId ?? null, ...line, status: statusOf(line) });
  }
  for (const lv of i.levels ?? []) {
    if (!(lv.minQty > 0)) continue;
    const s = stock.get(lv.itemId) ?? 0;
    const p = po.get(`${lv.itemId}|`) ?? 0;
    const n = ind.get(`${lv.itemId}|`) ?? 0;
    const have = r4(s + p + n);
    if (have >= lv.minQty) continue;
    const target = lv.maxQty > lv.minQty ? lv.maxQty : lv.minQty;
    const line = { required: r4(target), stock: r4(s), onOrder: r4(p), onIndent: r4(n), shortage: toBatch(target - have, lv.batchQty) };
    out.push({ key: `MIN:${lv.itemId}`, source: 'MIN_STOCK', itemId: lv.itemId, orderId: null, prodOrderId: null, ...line, status: statusOf(line), minQty: lv.minQty, maxQty: lv.maxQty });
  }
  return out;
}

/**
 * The no-duplicate rule: an indent may ask for at most what a shortage line still lacks after the quantity already on
 * open indents. Returns why a requested quantity is refused, or null.
 */
export function indentQtyRefusal(requested: number, line: Pick<ShortageLine, 'shortage' | 'onIndent'> | undefined): string | null {
  if (!line || line.shortage <= 0) return 'Nothing is short on this line: the quantity is already covered by stock, open purchase orders or an open indent';
  if (!(requested > 0)) return 'The quantity must be more than zero';
  if (requested > line.shortage) return `Only ${line.shortage} is short (${line.onIndent} is already on open indents); ${requested} would indent it twice`;
  return null;
}

/** Stock level rule: quantities not negative, the maximum (when set) not below the minimum. */
export function stockLevelRefusal(l: { minQty: number; maxQty: number; batchQty: number }): string | null {
  if (l.minQty < 0 || l.maxQty < 0 || l.batchQty < 0) return 'Quantities cannot be negative';
  if (l.maxQty > 0 && l.maxQty < l.minQty) return 'The maximum must be at least the minimum';
  return null;
}
