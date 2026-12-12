/**
 * Purchase order and vendor price master (Phase 3c). The rules every screen and the API share (06 Purchase flow step 3,
 * 08 Purchase Order and Purchase Lines View, 12 Stores reference "Store Purchase Order form" and "PO Item List").
 */
import { lineTax, lineTaxTotals, TaxedDocTotals, TaxedLine } from './line-tax';
import { round } from './sales';
import type { ShortageSupply } from './purchase';

/** Approval document type, permission resource and number series of a purchase order ({T}/{B}/G/POI/{FY}/nnnn). */
export const PO_DOC = { docType: 'pur.po', series: 'POI', label: 'Purchase order' } as const;
/** Approval document type and permission resource of the vendor price master. */
export const VENDOR_PRICE_DOC = { docType: 'mst.vendor_price', label: 'Vendor price' } as const;
/** Raised after a purchase order's last approval commits (04 Events). */
export const PO_APPROVED = 'po.approved';

const r4 = (n: number) => round(n, 4);

// ---------------------------------------------------------------- statuses and actions

/** Draft, submitted (Pending Authorisation), authorised (sent to the vendor), rejected, cancelled, closed (fully received). */
export const PO_STATUSES = ['DR', 'SB', 'AU', 'RJ', 'CN', 'CL'] as const;
export type PoStatus = (typeof PO_STATUSES)[number];
export const PO_STATUS_LABEL: Record<PoStatus, string> = { DR: 'Draft', SB: 'Pending authorisation', AU: 'Authorised', RJ: 'Rejected', CN: 'Cancelled', CL: 'Closed' };
/** POs whose lines hold indent quantity: every one not cancelled (a rejected PO is edited and submitted again, or cancelled). */
export const LIVE_PO_STATUSES: readonly PoStatus[] = ['DR', 'SB', 'AU', 'RJ', 'CL'];
/** POs that count as ordered: authorised (open until received) and closed. Their indent quantity leaves "on indent". */
export const ORDERED_PO_STATUSES: readonly PoStatus[] = ['AU', 'CL'];
export const PO_ACTIONS = ['edit', 'submit', 'approve', 'reject', 'cancel'] as const;
export type PoAction = (typeof PO_ACTIONS)[number];
export const PO_REASON_ACTIONS: readonly PoAction[] = ['reject', 'cancel'];

/**
 * Why a purchase order action is refused, or null. Draft or rejected: edit and submit. Submitted: approve or reject.
 * Cancel: anything not yet final, but an authorised PO only while nothing has been received against it.
 */
export function poActionRefusal(status: PoStatus, action: PoAction, o: { received?: boolean } = {}): string | null {
  const is = `Purchase order is ${PO_STATUS_LABEL[status]}`;
  const only = (ok: PoStatus[], what: string) => (ok.includes(status) ? null : `${is}: ${what}`);
  switch (action) {
    case 'edit': return only(['DR', 'RJ'], 'only a draft or a rejected purchase order can be changed');
    case 'submit': return only(['DR', 'RJ'], 'only a draft or a rejected purchase order can be submitted');
    case 'approve': case 'reject': return only(['SB'], 'only a submitted purchase order can be approved or rejected');
    case 'cancel':
      if (status === 'AU' && o.received) return `${is}: goods have been received against it, so it can no longer be cancelled`;
      return only(['DR', 'SB', 'AU', 'RJ'], 'it can no longer be cancelled');
  }
}

/** PO type (legacy "G" = general). */
export const PO_TYPES = { GENERAL: 'General', JOB_WORK: 'Job work', SERVICE: 'Service', CAPITAL: 'Capital goods' } as const;
export type PoType = keyof typeof PO_TYPES;
export const PO_TYPE_CODES = Object.keys(PO_TYPES) as PoType[];
/** Tax type: GST by the HSN rate in force on the PO date (CGST and SGST in the branch's state, IGST outside), or none on the PO (import, outside GST). */
export const PO_TAX_TYPES = { GST: 'GST', NO_GST: 'No GST (import or outside GST)' } as const;
export type PoTaxType = keyof typeof PO_TAX_TYPES;
export const PO_TAX_TYPE_CODES = Object.keys(PO_TAX_TYPES) as PoTaxType[];
/** QC type: who inspects the goods (12 Stores: Own or Supplier). */
export const QC_TYPES = { OWN: 'Own QC', SUPPLIER: 'Supplier QC' } as const;
export type QcType = keyof typeof QC_TYPES;
export const QC_TYPE_CODES = Object.keys(QC_TYPES) as QcType[];

// ---------------------------------------------------------------- totals and tax

/** One PO line as entered: quantity, rate in the PO's currency, discount %, the GST rate in force on the PO date and the tax category. */
export interface PoLineInput { qty: number; rate: number; discPct?: number; gstRate: number; taxCategory?: string | null }
export interface PoTotals extends TaxedDocTotals {
  totalQty: number;
  /** The grand total in the company's currency (grand total x currency rate): the amount the Approval Rules see. */
  baseTotal: number;
}

/** The shared line tax of every document (01 #41), with the PO's tax type: a No GST PO carries its lines as non-GST. */
const asTaxed = (l: PoLineInput, taxType: PoTaxType) => ({ qty: l.qty, listRate: l.rate, discPct: l.discPct ?? 0, gstRate: l.gstRate, taxCategory: taxType === 'NO_GST' ? 'NON_GST' : l.taxCategory });

/** One line: net rate after the discount, amount, CGST and SGST within the state or IGST across (lineTax). */
export function poLineTax(l: PoLineInput, intraState: boolean, taxType: PoTaxType = 'GST'): TaxedLine {
  return lineTax(asTaxed(l, taxType), intraState);
}

/** The PO's totals: the sales documents' lineTaxTotals plus the total quantity and the grand total in the company's currency. */
export function poTotals(lines: readonly PoLineInput[], intraState: boolean, taxType: PoTaxType = 'GST', currencyRate = 1): PoTotals {
  const t = lineTaxTotals(lines.map((l) => asTaxed(l, taxType)), intraState);
  return { ...t, totalQty: r4(lines.reduce((s, l) => s + l.qty, 0)), baseTotal: round(t.grandTotal * (currencyRate > 0 ? currencyRate : 1), 2) };
}

export interface PoTaxRow { title: string; ratePct: number; amount: number }

/**
 * The PO's tax summary (legacy "PO TAX": title, tax %, amount): one row per tax and rate, CGST and SGST at half the
 * slab each within the state, IGST at the slab across. Rows with no tax are left out.
 */
export function poTaxSummary(lines: readonly PoLineInput[], intraState: boolean, taxType: PoTaxType = 'GST'): PoTaxRow[] {
  const by = new Map<string, PoTaxRow>();
  const add = (title: string, ratePct: number, amount: number) => {
    if (!(amount > 0)) return;
    const k = `${title}|${ratePct}`;
    const row = by.get(k) ?? { title, ratePct, amount: 0 };
    row.amount = round(row.amount + amount, 2);
    by.set(k, row);
  };
  for (const l of lines) {
    const t = poLineTax(l, intraState, taxType);
    add('CGST', round(t.gstRate / 2, 3), t.cgstAmount);
    add('SGST', round(t.gstRate / 2, 3), t.sgstAmount);
    add('IGST', t.gstRate, t.igstAmount);
  }
  const order = ['CGST', 'SGST', 'IGST'];
  return [...by.values()].sort((a, b) => a.ratePct - b.ratePct || order.indexOf(a.title) - order.indexOf(b.title));
}

/** A line's due date: the PO date plus its delivery days, else the PO's delivery date, else its required date. */
export function poLineDueDate(docDate: string, deliveryDays: number | null | undefined, deliveryDate?: string | null, requiredDate?: string | null): string | null {
  if (deliveryDays !== null && deliveryDays !== undefined && deliveryDays >= 0) {
    const d = new Date(`${docDate.slice(0, 10)}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + deliveryDays);
    return d.toISOString().slice(0, 10);
  }
  return (deliveryDate ?? requiredDate)?.slice(0, 10) ?? null;
}

// ---------------------------------------------------------------- indent to PO

/** What is left of an indent line to put on a purchase order: its quantity less what live POs already hold. */
export const indentLinePending = (qty: number, onPos: number) => Math.max(0, r4(qty - onPos));

/**
 * The indent-to-PO quantity rule: a PO line takes an authorised indent line of the same item, for at most what other
 * live POs (not cancelled) do not already hold. Partial quantities are allowed, so one indent line can be split over
 * several POs, and one PO can cover lines of several indents. Returns why the quantity is refused, or null.
 */
export function poIndentQtyRefusal(i: { requested: number; indentQty: number; onOtherPos: number; indentStatus: string; sameItem: boolean }): string | null {
  if (i.indentStatus !== 'AU') return 'Only an authorised indent is put on a purchase order';
  if (!i.sameItem) return 'The item differs from the indent line\'s item';
  if (!(i.requested > 0)) return 'The quantity must be more than zero';
  const left = indentLinePending(i.indentQty, i.onOtherPos);
  if (r4(i.requested) > left) return `Only ${left} of the indent line is not on another purchase order; ${r4(i.requested)} would order it twice`;
  return null;
}

/** A PO line for the open-PO count: its item, the order it is for (null: for stock), quantities and the PO's status. */
export interface PoSupplyLine {
  itemId: string; orderId: string | null; qty: number; grnQty: number; status: string;
  /** 3e: received on authorised GRNs but still waiting for QC (on its way to usable stock, so not short yet). */
  qcPending?: number;
}

/**
 * Quantity on open purchase orders for the shortage list: authorised POs not yet received (ordered less received), by
 * item and order. Drafts, submitted and rejected POs are not ordered yet (their indent quantity still counts as on
 * indent); cancelled POs hold nothing; closed POs are received. 3e: plus what was received but still waits for QC.
 */
export function openPoSupply(lines: readonly PoSupplyLine[]): ShortageSupply[] {
  const by = new Map<string, ShortageSupply>();
  for (const l of lines) {
    // 3e: goods waiting for QC still count (an authorised or a fully received PO); QC rejection takes them off, so a
    // rejection that leaves an order short shows on the shortage list again, and a reopen puts the quantity back on order.
    if (l.status !== 'AU' && l.status !== 'CL') continue;
    const open = r4((l.status === 'AU' ? Math.max(0, l.qty - l.grnQty) : 0) + Math.max(0, l.qcPending ?? 0));
    if (!(open > 0)) continue;
    const k = `${l.itemId}|${l.orderId ?? ''}`;
    const s = by.get(k) ?? { itemId: l.itemId, orderId: l.orderId, qty: 0 };
    s.qty = r4(s.qty + open);
    by.set(k, s);
  }
  return [...by.values()];
}

// ---------------------------------------------------------------- vendor price master

export interface VendorPriceRow {
  id: string; vendorId: string; itemId: string; rate: number; minQty: number; validFrom: string; validTo: string | null;
  approvalStatus: string; isActive: boolean; currencyId?: string | null;
}

/** A vendor price's own rule: rate and minimum quantity not negative, valid to (when set) not before valid from. */
export function vendorPriceRefusal(p: { rate: number; minQty: number; validFrom: string; validTo?: string | null }): { code: string; message: string; field: string } | null {
  if (!(p.rate >= 0)) return { code: 'INVALID_PRICE', message: 'The rate cannot be negative', field: 'rate' };
  if (!(p.minQty >= 0)) return { code: 'INVALID_PRICE', message: 'The minimum quantity cannot be negative', field: 'minQty' };
  if (p.validTo && p.validTo.slice(0, 10) < p.validFrom.slice(0, 10)) return { code: 'INVALID_DATES', message: 'Valid to must be on or after valid from', field: 'validTo' };
  return null;
}

/** Two prices of the same vendor, item, currency and minimum quantity whose validity overlaps (the second would be ambiguous). */
export function vendorPricesOverlap(a: Pick<VendorPriceRow, 'vendorId' | 'itemId' | 'minQty' | 'validFrom' | 'validTo' | 'currencyId'>, b: Pick<VendorPriceRow, 'vendorId' | 'itemId' | 'minQty' | 'validFrom' | 'validTo' | 'currencyId'>): boolean {
  if (a.vendorId !== b.vendorId || a.itemId !== b.itemId || (a.currencyId ?? null) !== (b.currencyId ?? null) || r4(a.minQty) !== r4(b.minQty)) return false;
  const aTo = a.validTo?.slice(0, 10) ?? '9999-12-31';
  const bTo = b.validTo?.slice(0, 10) ?? '9999-12-31';
  return a.validFrom.slice(0, 10) <= bTo && b.validFrom.slice(0, 10) <= aTo;
}

/**
 * The price a PO line takes by default: an approved, active price of the item (and of the vendor, when given) in the
 * PO's currency, valid on the PO date, whose minimum quantity the line reaches. The lowest rate wins; on a tie the
 * larger minimum quantity, then the later valid-from date. Null when none applies (the item's purchase rate is used).
 */
export function vendorPriceOn<T extends VendorPriceRow>(prices: readonly T[], q: { itemId: string; vendorId?: string | null; on: string; qty?: number; currencyId?: string | null }): T | null {
  const on = q.on.slice(0, 10);
  const ok = prices.filter((p) => p.approvalStatus === 'APPROVED' && p.isActive && p.itemId === q.itemId && (!q.vendorId || p.vendorId === q.vendorId)
    && (p.currencyId ?? null) === (q.currencyId ?? null)
    && p.validFrom.slice(0, 10) <= on && (!p.validTo || p.validTo.slice(0, 10) >= on) && (q.qty === undefined || p.minQty <= q.qty));
  ok.sort((a, b) => a.rate - b.rate || b.minQty - a.minQty || b.validFrom.localeCompare(a.validFrom));
  return ok[0] ?? null;
}

// ---------------------------------------------------------------- draft POs from pending indents

/**
 * Groups picked pending indent lines into one draft PO per vendor: the vendor the user chose for the line, else the
 * vendor of the best price in the vendor price master. Lines with neither are returned in `missing`.
 */
export function groupByVendor<T extends { chosenVendorId?: string | null; suggestedVendorId?: string | null }>(lines: readonly T[]): { groups: Map<string, T[]>; missing: T[] } {
  const groups = new Map<string, T[]>();
  const missing: T[] = [];
  for (const l of lines) {
    const v = l.chosenVendorId || l.suggestedVendorId;
    if (!v) { missing.push(l); continue; }
    groups.set(v, [...(groups.get(v) ?? []), l]);
  }
  return { groups, missing };
}
