/**
 * Bill of Material, order BOM, production planning and production order (Phase 2c). The rules every screen and the
 * API share (06 Hybrid BOM model, 08 Production, 12 Stores reference "Production").
 */
import { OrderStatus } from './statuses';
import { round } from './sales';

/** Approval document type of a master BOM; its permission resource is prd.bom. */
export const BOM_DOC = { docType: 'prd.bom', label: 'Bill of Material' } as const;
/** Approval document type, permission resource and number series of a production order. */
export const PROD_ORDER_DOC = { docType: 'prd.order', series: 'PROD', label: 'Production order' } as const;

// ---------------------------------------------------------------- master BOM

/** A master BOM is a document: draft, submitted, authorised or rejected. Revising an authorised one starts a draft. */
export const BOM_STATUSES = ['DR', 'SB', 'AU', 'RJ'] as const;
export type BomStatus = (typeof BOM_STATUSES)[number];
export const BOM_STATUS_LABEL: Record<BomStatus, string> = { DR: 'Draft', SB: 'Submitted', AU: 'Authorised', RJ: 'Rejected' };
export const BOM_ACTIONS = ['edit', 'submit', 'approve', 'reject', 'revise'] as const;
export type BomAction = (typeof BOM_ACTIONS)[number];

/**
 * Why a master BOM action is refused, or null. Draft or rejected: edit and submit. Submitted: approve or reject.
 * Authorised: revise only (revision + 1, back to draft, the authorised version kept in its history). An authorised
 * BOM is never edited in place, so an order's copy always names the revision it came from.
 */
export function bomActionRefusal(status: BomStatus, action: BomAction): string | null {
  const is = `BOM is ${BOM_STATUS_LABEL[status]}`;
  const only = (ok: BomStatus[], what: string) => (ok.includes(status) ? null : `${is}: ${what}`);
  switch (action) {
    case 'edit': return only(['DR', 'RJ'], 'only a draft or a rejected BOM can be changed (revise an authorised one)');
    case 'submit': return only(['DR', 'RJ'], 'only a draft or a rejected BOM can be submitted');
    case 'approve': case 'reject': return only(['SB'], 'only a submitted BOM can be approved or rejected');
    case 'revise': return only(['AU'], 'only an authorised BOM is revised');
  }
}

export interface BomLineInput { itemId: string; qty: number; scrapPct?: number }

/**
 * Why a BOM's lines are refused, or null: at least one line (unless empty is allowed: an order BOM of a custom
 * machine starts empty), a positive quantity, scrap from 0 to below 100 %, the product not in its own BOM, and an
 * item at most once.
 */
export function bomLinesRefusal(productItemId: string, lines: readonly BomLineInput[], opts: { allowEmpty?: boolean } = {}): string | null {
  if (!lines.length && !opts.allowEmpty) return 'Add at least one line';
  const seen = new Set<string>();
  for (const [i, l] of lines.entries()) {
    const at = `Line ${i + 1}`;
    if (!(l.qty > 0)) return `${at}: the quantity must be more than zero`;
    const scrap = l.scrapPct ?? 0;
    if (scrap < 0 || scrap >= 100) return `${at}: scrap must be from 0 to below 100 %`;
    if (l.itemId === productItemId) return `${at}: a product cannot be a part of itself`;
    if (seen.has(l.itemId)) return `${at}: the item is already in this BOM; change its quantity instead`;
    seen.add(l.itemId);
  }
  return null;
}

/** Quantity to issue for an order: per-unit quantity times the order quantity, plus scrap. */
export const requiredQty = (qtyPer: number, scrapPct: number, orderQty: number) => round(qtyPer * orderQty * (1 + scrapPct / 100), 4);

// ---------------------------------------------------------------- order BOM

export interface MasterBomForCopy {
  bomId: string;
  revision: number;
  lines: { itemId: string; qty: number; uomId: string; scrapPct: number; remarks?: string | null }[];
}
export interface OrderBomCopyLine {
  productItemId: string; itemId: string; qty: number; uomId: string; scrapPct: number; remarks: string | null;
  origin: 'MASTER'; masterBomId: string; masterRevision: number;
}

/**
 * The lines an order BOM gets from the master BOMs when the order is authorised (06 Hybrid BOM model). For each
 * product on the order (each item once, in order-line order) that has an authorised master BOM and is not covered
 * yet, the master's lines are copied with their per-unit quantity, unit and scrap, and the revision they came from.
 * Products already in the order BOM keep Design's changes; products with no master BOM add nothing (a fully custom
 * machine starts from an empty order BOM).
 */
export function copyMasterBoms(orderItemIds: readonly string[], masters: ReadonlyMap<string, MasterBomForCopy>, covered: ReadonlySet<string>): OrderBomCopyLine[] {
  const out: OrderBomCopyLine[] = [];
  const done = new Set<string>(covered);
  for (const product of orderItemIds) {
    if (done.has(product)) continue;
    done.add(product);
    const m = masters.get(product);
    if (!m) continue;
    for (const l of m.lines) {
      out.push({ productItemId: product, itemId: l.itemId, qty: l.qty, uomId: l.uomId, scrapPct: l.scrapPct, remarks: l.remarks ?? null, origin: 'MASTER', masterBomId: m.bomId, masterRevision: m.revision });
    }
  }
  return out;
}

/** BOM status of an order, for the order list: red when no BOM exists, amber when some products lack one. */
export type OrderBomStatus = 'NONE' | 'PARTIAL' | 'FULL';
export const ORDER_BOM_STATUS_LABEL: Record<OrderBomStatus, string> = { NONE: 'No BOM', PARTIAL: 'BOM partly', FULL: 'BOM ready' };
export function orderBomStatus(orderItemIds: readonly string[], bomProductIds: readonly string[]): OrderBomStatus {
  const products = new Set(bomProductIds);
  if (!products.size) return 'NONE';
  return orderItemIds.every((i) => products.has(i)) ? 'FULL' : 'PARTIAL';
}

/** Order statuses in which Design may change an order's BOM: authorised, held, or in production. */
export const ORDER_BOM_EDITABLE: readonly OrderStatus[] = ['A', 'H', 'PE'];
export function orderBomEditRefusal(orderStatus: OrderStatus): string | null {
  return ORDER_BOM_EDITABLE.includes(orderStatus) ? null : 'The order BOM is changed only while the order is authorised, held or in production';
}

export interface OrderBomEditLine extends BomLineInput { id?: string; productItemId: string; uomId?: string; remarks?: string | null }
export interface OrderBomExistingLine { id: string; productItemId: string; itemId: string; qty: number; scrapPct: number; origin: 'MASTER' | 'ADDED'; changed: boolean }

/**
 * Why an order BOM edit is refused, or null: each line's product must be on the order, lines are checked per
 * product as a BOM, and a line id must be one of this order BOM's own lines.
 */
export function orderBomLinesRefusal(orderItemIds: readonly string[], lines: readonly OrderBomEditLine[], existing: readonly OrderBomExistingLine[]): string | null {
  const products = new Set(orderItemIds);
  const ids = new Set(existing.map((e) => e.id));
  for (const [i, l] of lines.entries()) {
    if (!products.has(l.productItemId)) return `Line ${i + 1}: the product is not on this order`;
    if (l.id && !ids.has(l.id)) return `Line ${i + 1}: not a line of this order BOM`;
  }
  for (const p of products) {
    const why = bomLinesRefusal(p, lines.filter((l) => l.productItemId === p), { allowEmpty: true });
    if (why) return why;
  }
  return null;
}

/**
 * Where each edited line comes from: a kept line keeps its origin and is marked changed when its item, quantity or
 * scrap differ from before (or were changed earlier); a new line is ADDED. Removed lines are the existing ones not
 * sent back.
 */
export function orderBomDiff(lines: readonly OrderBomEditLine[], existing: readonly OrderBomExistingLine[]) {
  const byId = new Map(existing.map((e) => [e.id, e]));
  const kept = lines.map((l) => {
    const e = l.id ? byId.get(l.id) : undefined;
    if (!e) return { line: l, origin: 'ADDED' as const, changed: false };
    const changed = e.changed || e.itemId !== l.itemId || e.qty !== l.qty || e.scrapPct !== (l.scrapPct ?? 0) || e.productItemId !== l.productItemId;
    return { line: l, origin: e.origin, changed };
  });
  const sent = new Set(lines.map((l) => l.id).filter(Boolean));
  return { kept, removed: existing.filter((e) => !sent.has(e.id)) };
}

// ---------------------------------------------------------------- planning

export const PLAN_DATE_FIELDS = ['designStart', 'designEnd', 'purchaseStart', 'purchaseEnd', 'productionStart', 'productionEnd'] as const;
export type PlanDateField = (typeof PLAN_DATE_FIELDS)[number];
export type PlanDates = Partial<Record<PlanDateField, string | null>>;

/** Why planning dates are refused, or null: each pair's end on or after its start. */
export function planDatesRefusal(d: PlanDates): { field: PlanDateField; message: string } | null {
  for (const stage of ['design', 'purchase', 'production'] as const) {
    const s = d[`${stage}Start`];
    const e = d[`${stage}End`];
    if (s && e && e.slice(0, 10) < s.slice(0, 10)) return { field: `${stage}End`, message: `The ${stage} end date must be on or after its start` };
  }
  return null;
}

// ---------------------------------------------------------------- production order

/** Production order statuses (06 common set): authorised releases it to the floor; closed when all is produced. */
export const PROD_STATUSES = ['DR', 'SB', 'AU', 'RJ', 'CL', 'CN'] as const;
export type ProdStatus = (typeof PROD_STATUSES)[number];
export const PROD_STATUS_LABEL: Record<ProdStatus, string> = { DR: 'Draft', SB: 'Submitted', AU: 'Authorised', RJ: 'Rejected', CL: 'Completed', CN: 'Cancelled' };
/** Production order types of the legacy list. Only S.O. Production (against a sales order) is built in 2c. */
export const PROD_TYPES = { SO: 'S.O. Production' } as const;
export const PROD_ACTIONS = ['edit', 'submit', 'approve', 'reject', 'progress', 'cancel'] as const;
export type ProdAction = (typeof PROD_ACTIONS)[number];
export const PROD_REASON_ACTIONS: readonly ProdAction[] = ['reject', 'cancel'];

export interface ProdState { status: ProdStatus; completedQty?: number }

/**
 * Why a production order action is refused, or null. Draft or rejected: edit, submit. Submitted: approve, reject.
 * Authorised: progress entries until the full quantity is produced (then Completed). Cancel, with a reason, while
 * nothing has been produced.
 */
export function prodActionRefusal(p: ProdState, action: ProdAction): string | null {
  const is = `Production order is ${PROD_STATUS_LABEL[p.status]}`;
  const only = (ok: ProdStatus[], what: string) => (ok.includes(p.status) ? null : `${is}: ${what}`);
  switch (action) {
    case 'edit': return only(['DR', 'RJ'], 'only a draft or a rejected one can be changed');
    case 'submit': return only(['DR', 'RJ'], 'only a draft or a rejected one can be submitted');
    case 'approve': case 'reject': return only(['SB'], 'only a submitted one can be approved or rejected');
    case 'progress': return only(['AU'], 'progress is entered on an authorised production order');
    case 'cancel':
      if ((p.completedQty ?? 0) > 0) return `${is}: part of it is produced, so it cannot be cancelled`;
      return only(['DR', 'SB', 'AU', 'RJ'], 'it is already completed or cancelled');
  }
}

export interface ProductionGateInput {
  orderStatus: OrderStatus;
  clearedAt?: Date | string | null;
  planningReleasedAt?: Date | string | null;
  /** Lines of the order BOM for this product. */
  bomLines: number;
  qty: number;
  /** Ordered quantity of the product not yet on a live production order. */
  pendingQty: number;
}

/**
 * Why a production order cannot be raised (or changed) for this order and product, or null. The order must be
 * authorised (or already in production), cleared (gate 1) and in planning; the product must have order BOM lines;
 * the quantity must be positive and within what is still to be produced.
 */
export function productionGateRefusal(g: ProductionGateInput): { code: string; message: string } | null {
  if (g.orderStatus !== 'A' && g.orderStatus !== 'PE') return { code: 'ORDER_NOT_AUTHORISED', message: 'Only an authorised order goes to production' };
  if (!g.clearedAt) return { code: 'ORDER_NOT_CLEARED', message: 'The order is not cleared: Order Clearance must confirm payment terms and the advance first' };
  if (!g.planningReleasedAt) return { code: 'ORDER_NOT_PLANNED', message: 'The order is not in planning yet: move it to planning first' };
  if (g.bomLines < 1) return { code: 'BOM_REQUIRED', message: 'The product has no lines on the order BOM: Design must complete the BOM first' };
  if (!(g.qty > 0)) return { code: 'QTY_REQUIRED', message: 'The quantity must be more than zero' };
  if (g.qty > g.pendingQty) return { code: 'QTY_ABOVE_PENDING', message: `Only ${g.pendingQty} of this product is still to be produced for the order` };
  return null;
}

/** Why a progress entry is refused, or null: a positive quantity within what is left to produce. */
export function progressRefusal(qty: number, completedQty: number, orderQty: number): string | null {
  if (!(qty > 0)) return 'The quantity must be more than zero';
  const left = round(orderQty - completedQty, 4);
  return qty > left ? `Only ${left} is left to produce` : null;
}

// ---------------------------------------------------------------- part codes

/**
 * Part code naming rule (company setting partCodePattern; the exact rule is to be confirmed with Design, 16).
 * Tokens: {G} item group code, {T} item type code, {YY} or {YYYY} year, {MM} month, {N:n} running serial padded to
 * n digits (once, at the end). Empty pattern: Design types every code.
 */
export const DEFAULT_PART_CODE_PATTERN = '{G}{T}{YY}{N:4}';

export function partCodePatternRefusal(pattern: string): string | null {
  if (!pattern) return null;
  const serial = pattern.match(/\{N:(\d)\}/g) ?? [];
  if (serial.length !== 1 || !/\{N:[1-9]\}$/.test(pattern)) return 'The pattern needs one running serial {N:n} (n from 1 to 9) at the end';
  const rest = pattern.replace(/\{(G|T|YY|YYYY|MM|N:\d)\}/g, '');
  if (/[{}]/.test(rest)) return 'Use only the tokens {G}, {T}, {YY}, {YYYY}, {MM} and {N:n}';
  if (/[^A-Za-z0-9/_-]/.test(rest)) return 'Fixed text may hold only letters, digits, / _ and -';
  return null;
}

export interface PartCodeParts { group?: string | null; type?: string | null; date: Date }

/** The code before the serial, or an error naming what is missing. */
export function partCodePrefix(pattern: string, p: PartCodeParts): { prefix: string; width: number } | { error: string } {
  const head = pattern.replace(/\{N:\d\}$/, '');
  if (head.includes('{G}') && !p.group?.trim()) return { error: 'Enter the item group: the part code rule uses it' };
  if (head.includes('{T}') && !p.type?.trim()) return { error: 'Enter the item type: the part code rule uses it' };
  const y = p.date.getUTCFullYear();
  const prefix = head
    .replace('{G}', (p.group ?? '').trim().toUpperCase()).replace('{T}', (p.type ?? '').trim().toUpperCase())
    .replace('{YYYY}', String(y)).replace('{YY}', String(y).slice(2)).replace('{MM}', String(p.date.getUTCMonth() + 1).padStart(2, '0'));
  return { prefix, width: Number(/\{N:(\d)\}$/.exec(pattern)?.[1] ?? 4) };
}

/** The next part code after the highest serial already used with this prefix. */
export function nextPartCode(prefix: string, width: number, usedCodes: readonly string[]): string {
  let max = 0;
  for (const c of usedCodes) {
    if (!c.startsWith(prefix)) continue;
    const tail = c.slice(prefix.length);
    if (/^\d+$/.test(tail)) max = Math.max(max, Number(tail));
  }
  return `${prefix}${String(max + 1).padStart(width, '0')}`;
}

/** Item source (12 Stores reference, Item Master): drives planning (make) and purchase (buy). */
export const ITEM_SOURCES = { MFG_INHOUSE: 'Mfg Inhouse', MFG_OUTSOURCE: 'Mfg Outsource', BOUGHT_OUT: 'Bought Out' } as const;
export type ItemSource = keyof typeof ITEM_SOURCES;
