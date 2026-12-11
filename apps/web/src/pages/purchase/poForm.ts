import { PoAction, poActionRefusal, PoStatus } from '@erp/shared';
import { can, PermissionHolder } from '@/lib/permissions';
import { DocRef, Ref } from './purchaseForm';

// ---------------------------------------------------------------- purchase order

export interface PoLine {
  id: string; seq: number; itemId: string; uomId: string; indentLineId: string | null; qty: string; grnQty: string; discPct: string; gstRate: string; taxCategory: string;
  rate?: string; netRate?: string; amount?: string; cgstAmount?: string; sgstAmount?: string; igstAmount?: string;
  deliveryDays: number | null; dueDate: string | null; remarks: string | null;
  item: Ref; uom: { id: string; code: string }; hsn: { id: string; code: string } | null;
  indentLine: { id: string; seq: number; qty: string; poQty: string; doc: DocRef } | null;
}
export interface PoTerm { head: string; text: string }
export interface Po {
  id: string; rowVersion: number; docNo: string; docDate: string; status: PoStatus; vendorId: string; vendorAddress: string | null; vendorGstin: string | null;
  poType: string; taxType: string; intraState: boolean; refNo: string | null; refDate: string | null; requiredDate: string | null; deliveryDate: string | null; qcType: string;
  currencyId: string | null; currencyRate: string; paymentTermId: string | null; orderId: string | null; machineDetails: string | null; terms: PoTerm[]; remarks: string | null;
  reason: string | null; totalQty: string; subTotal?: string; discountTotal?: string; taxableTotal?: string; nonTaxableTotal?: string; cgstTotal?: string; sgstTotal?: string;
  igstTotal?: string; taxTotal?: string; grandTotal?: string; baseTotal?: string; taxSummary?: { title: string; ratePct: number; amount: number }[];
  approvalStep: number | null; waitingFor: string | null; received: boolean; enteredByName: string | null; authByName: string | null; createdByName: string | null;
  cancelledByName: string | null; authAt: string | null; cancelledAt: string | null; submittedAt: string | null;
  branch: Ref; vendor: Ref & { gstin: string | null }; currency: { id: string; code: string } | null; paymentTerm: Ref | null;
  order: (DocRef & { party: { name: string } }) | null; lines: PoLine[];
}
export type PoRow = Omit<Po, 'lines' | 'branch' | 'currency' | 'paymentTerm' | 'order' | 'vendor' | 'taxSummary' | 'terms'> & { vendor: Ref; order: DocRef | null; _count: { lines: number } };

/** A line of Pending indents: an approved indent line with what is left to order and the vendor the price master suggests. */
export interface PendingLine {
  indentLineId: string; indentId: string; indentNo: string; indentDate: string; orderId: string | null; orderNo: string | null; itemId: string; itemCode: string; itemName: string;
  uom: string; source: string; qty: number; poQty: number; pending: number; requiredDate: string | null;
  suggestedVendorId: string | null; suggestedVendorName: string | null; suggestedRate?: number | null; vendorPriceId?: string | null; vendorRate?: number | null;
}

export interface PoFormLine {
  itemId: string; itemLabel: string; indentLineId: string | null; indentNo: string | null; pending: number | null;
  qty: string; rate: string; discPct: string; deliveryDays: string; remarks: string;
}
export interface PoForm {
  docDate: string; vendorId: string; vendorAddress: string; poType: string; taxType: string; refNo: string; refDate: string; requiredDate: string; deliveryDate: string;
  qcType: string; currencyId: string; currencyRate: string; paymentTermId: string; orderId: string; machineDetails: string; remarks: string; terms: PoTerm[]; lines: PoFormLine[];
}

export const emptyPoLine = (): PoFormLine => ({ itemId: '', itemLabel: '', indentLineId: null, indentNo: null, pending: null, qty: '', rate: '', discPct: '', deliveryDays: '', remarks: '' });
export const emptyPoForm = (today = new Date().toISOString().slice(0, 10)): PoForm => ({
  docDate: today, vendorId: '', vendorAddress: '', poType: 'GENERAL', taxType: 'GST', refNo: '', refDate: '', requiredDate: '', deliveryDate: '', qcType: 'OWN',
  currencyId: '', currencyRate: '', paymentTermId: '', orderId: '', machineDetails: '', remarks: '', terms: [], lines: [emptyPoLine()],
});

const d10 = (s: string | null | undefined) => s?.slice(0, 10) ?? '';
const num = (s: string | undefined | null) => (s === undefined || s === null ? '' : String(Number(s)));

export const formFromPo = (d: Po): PoForm => ({
  docDate: d10(d.docDate), vendorId: d.vendorId, vendorAddress: d.vendorAddress ?? '', poType: d.poType, taxType: d.taxType, refNo: d.refNo ?? '', refDate: d10(d.refDate),
  requiredDate: d10(d.requiredDate), deliveryDate: d10(d.deliveryDate), qcType: d.qcType, currencyId: d.currencyId ?? '', currencyRate: d.currencyId ? num(d.currencyRate) : '',
  paymentTermId: d.paymentTermId ?? '', orderId: d.orderId ?? '', machineDetails: d.machineDetails ?? '', remarks: d.remarks ?? '', terms: d.terms ?? [],
  lines: d.lines.map((l) => ({
    itemId: l.itemId, itemLabel: `${l.item.code} · ${l.item.name}`, indentLineId: l.indentLineId, indentNo: l.indentLine?.doc.docNo ?? null,
    // What this PO may hold of the indent line: what is left plus what this PO already has.
    pending: l.indentLine ? Math.max(0, Number(l.indentLine.qty) - Number(l.indentLine.poQty) + Number(l.qty)) : null,
    qty: num(l.qty), rate: num(l.rate), discPct: Number(l.discPct) ? num(l.discPct) : '', deliveryDays: l.deliveryDays === null ? '' : String(l.deliveryDays), remarks: l.remarks ?? '',
  })),
});

const filled = (l: PoFormLine) => !!l.itemId && Number(l.qty) > 0;

/** The body for the API: complete lines; a blank rate (or a role that hides rates) takes the vendor price, else the item's purchase rate. */
export function poBody(f: PoForm, opts: { rowVersion?: number; hideRates?: boolean } = {}) {
  const opt = (k: string, v: string) => (v.trim() ? { [k]: v.trim() } : {});
  return {
    docDate: f.docDate, vendorId: f.vendorId, poType: f.poType, taxType: f.taxType, qcType: f.qcType,
    ...opt('vendorAddress', f.vendorAddress), ...opt('refNo', f.refNo), ...opt('refDate', f.refDate), ...opt('requiredDate', f.requiredDate), ...opt('deliveryDate', f.deliveryDate),
    currencyId: f.currencyId || null, ...(f.currencyId && Number(f.currencyRate) > 0 ? { currencyRate: Number(f.currencyRate) } : {}),
    paymentTermId: f.paymentTermId || null, orderId: f.orderId || null, ...opt('machineDetails', f.machineDetails), ...opt('remarks', f.remarks),
    terms: f.terms.filter((t) => t.head.trim() || t.text.trim()).map((t) => ({ head: t.head.trim(), text: t.text.trim() })),
    lines: f.lines.filter(filled).map((l) => ({
      itemId: l.itemId, qty: Number(l.qty), ...(l.indentLineId ? { indentLineId: l.indentLineId } : {}),
      ...(!opts.hideRates && l.rate.trim() !== '' ? { rate: Number(l.rate) } : {}),
      ...(l.discPct.trim() !== '' ? { discPct: Number(l.discPct) } : {}),
      ...(l.deliveryDays.trim() !== '' ? { deliveryDays: Number(l.deliveryDays) } : {}),
      ...opt('remarks', l.remarks),
    })),
    ...(opts.rowVersion !== undefined ? { rowVersion: opts.rowVersion } : {}),
  };
}

/** Why the form cannot be saved yet, or null (the server checks the same and more). */
export function poFormProblem(f: PoForm): string | null {
  if (!f.vendorId) return 'Choose the vendor';
  if (!f.lines.some(filled)) return 'Add at least one line with an item and a quantity';
  for (const [i, l] of f.lines.entries()) {
    if (!filled(l)) continue;
    if (l.pending !== null && Number(l.qty) > l.pending) return `Line ${i + 1}: at most ${l.pending} is left on indent ${l.indentNo}`;
    const disc = Number(l.discPct || 0);
    if (!(disc >= 0 && disc <= 100)) return `Line ${i + 1}: the discount must be between 0 and 100 %`;
    if (l.rate.trim() !== '' && !(Number(l.rate) >= 0)) return `Line ${i + 1}: the rate cannot be negative`;
  }
  const byIndent = new Map<string, number>();
  for (const l of f.lines.filter(filled)) if (l.indentLineId) byIndent.set(l.indentLineId, (byIndent.get(l.indentLineId) ?? 0) + Number(l.qty));
  for (const [id, q] of byIndent) {
    const l = f.lines.find((x) => x.indentLineId === id)!;
    if (l.pending !== null && q > l.pending) return `Indent ${l.indentNo}: the lines take ${q}, but only ${l.pending} is left`;
  }
  if (f.currencyId && !(Number(f.currencyRate) > 0) && f.currencyRate.trim() !== '') return 'The currency rate must be more than zero';
  return null;
}

/** Pending indents picked into the form: a line per indent line (picked again: its quantity is replaced). */
export function addPendingLines(f: PoForm, picked: readonly { line: PendingLine; qty: string }[]): PoForm {
  const lines = f.lines.filter((l) => l.itemId || l.qty);
  for (const { line, qty } of picked) {
    const q = qty.trim() === '' ? String(line.pending) : qty.trim();
    const existing = lines.find((l) => l.indentLineId === line.indentLineId);
    if (existing) { existing.qty = q; continue; }
    lines.push({
      ...emptyPoLine(), itemId: line.itemId, itemLabel: `${line.itemCode} · ${line.itemName}`, indentLineId: line.indentLineId, indentNo: line.indentNo, pending: line.pending, qty: q,
      rate: line.vendorRate !== undefined && line.vendorRate !== null ? String(line.vendorRate) : '',
    });
  }
  return { ...f, lines: lines.length ? lines : [emptyPoLine()], orderId: f.orderId || (picked.length && picked.every((p) => p.line.orderId === picked[0].line.orderId) ? picked[0].line.orderId ?? '' : '') };
}

/** The body of "Make draft POs" from Pending indents: picked lines, a typed quantity (blank: what is left) and a vendor (blank: the suggested one). */
export function fromIndentsBody(picked: readonly { line: PendingLine; qty: string; vendorId: string }[], docDate?: string) {
  return {
    ...(docDate ? { docDate } : {}),
    lines: picked.map((p) => ({ indentLineId: p.line.indentLineId, ...(p.qty.trim() ? { qty: Number(p.qty) } : {}), ...(p.vendorId ? { vendorId: p.vendorId } : {}) })),
  };
}

/** Why the picked pending lines cannot be made into POs yet, or null. */
export function fromIndentsProblem(picked: readonly { line: PendingLine; qty: string; vendorId: string }[]): string | null {
  if (!picked.length) return 'Tick the indent lines to order';
  for (const p of picked) {
    if (p.qty.trim() !== '' && !(Number(p.qty) > 0)) return `${p.line.itemCode}: the quantity must be more than zero`;
    if (Number(p.qty) > p.line.pending) return `${p.line.itemCode}: at most ${p.line.pending} is left on indent ${p.line.indentNo}`;
    if (!p.vendorId && !p.line.suggestedVendorId) return `${p.line.itemCode}: no approved vendor price; choose the vendor`;
  }
  return null;
}

export type PoAct = Exclude<PoAction, 'edit'>;
export const PO_ACT_LABEL: Record<PoAct, string> = { submit: 'Submit for approval', approve: 'Approve', reject: 'Reject', cancel: 'Cancel' };
const PO_PERM: Record<PoAct, string> = { submit: 'pur.po.edit', approve: 'pur.po.approve', reject: 'pur.po.approve', cancel: 'pur.po.cancel' };
export const poActions = (user: PermissionHolder | null | undefined, status: PoStatus, received = false) =>
  (Object.keys(PO_ACT_LABEL) as PoAct[]).filter((a) => !poActionRefusal(status, a, { received }) && can(user, PO_PERM[a]));

// ---------------------------------------------------------------- vendor price master

export interface VendorPrice {
  id: string; rowVersion: number; vendorId: string; itemId: string; uomId: string; currencyId: string | null; rate?: string; minQty: string; validFrom: string; validTo: string | null;
  vendorPartCode: string | null; remarks: string | null; isActive: boolean; approvalStatus: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED'; enteredBy: string | null;
  approvedBy: string | null; approvedAt: string | null; rejectReason: string | null; enteredByName: string | null; approvedByName: string | null;
  vendor: Ref; item: Ref; uom: { id: string; code: string }; currency: { id: string; code: string } | null;
}
export interface VendorPriceForm { vendorId: string; itemId: string; currencyId: string; rate: string; minQty: string; validFrom: string; validTo: string; vendorPartCode: string; remarks: string; isActive: boolean; draft: boolean }
export const emptyVendorPriceForm = (today = new Date().toISOString().slice(0, 10)): VendorPriceForm => ({
  vendorId: '', itemId: '', currencyId: '', rate: '', minQty: '', validFrom: today, validTo: '', vendorPartCode: '', remarks: '', isActive: true, draft: false,
});
export const formFromVendorPrice = (p: VendorPrice): VendorPriceForm => ({
  vendorId: p.vendorId, itemId: p.itemId, currencyId: p.currencyId ?? '', rate: num(p.rate), minQty: Number(p.minQty) ? num(p.minQty) : '', validFrom: d10(p.validFrom),
  validTo: d10(p.validTo), vendorPartCode: p.vendorPartCode ?? '', remarks: p.remarks ?? '', isActive: p.isActive, draft: p.approvalStatus === 'DRAFT',
});
export function vendorPriceBody(f: VendorPriceForm, rowVersion?: number) {
  return {
    vendorId: f.vendorId, itemId: f.itemId, currencyId: f.currencyId || null, rate: Number(f.rate), ...(f.minQty.trim() ? { minQty: Number(f.minQty) } : {}),
    validFrom: f.validFrom, validTo: f.validTo || null, ...(f.vendorPartCode.trim() ? { vendorPartCode: f.vendorPartCode.trim() } : {}),
    ...(f.remarks.trim() ? { remarks: f.remarks.trim() } : {}), isActive: f.isActive, draft: f.draft, ...(rowVersion !== undefined ? { rowVersion } : {}),
  };
}
export function vendorPriceProblem(f: VendorPriceForm): string | null {
  if (!f.vendorId) return 'Choose the vendor';
  if (!f.itemId) return 'Choose the item';
  if (f.rate.trim() === '' || !(Number(f.rate) >= 0)) return 'Enter the rate';
  if (f.minQty.trim() !== '' && !(Number(f.minQty) >= 0)) return 'The minimum quantity cannot be negative';
  if (!f.validFrom) return 'Enter the date the price is valid from';
  if (f.validTo && f.validTo < f.validFrom) return 'Valid to must be on or after valid from';
  return null;
}
