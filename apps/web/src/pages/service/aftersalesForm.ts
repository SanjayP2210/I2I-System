import { accDocActionRefusal, AccDocStatus, FrStatus, FrType, frWarrantyRefusal, WarrantyStatus } from '@erp/shared';
import { can, PermissionHolder } from '@/lib/permissions';

/** What the After-sales documents (5b to 5d) share on the web: picking an invoice and its goods, and their actions. */
export type Ref = { id: string; code: string; name: string };
export interface InvoiceRef { id: string; docNo: string; docDate: string; party: Ref }
export interface SoldSerial { id: string; serialNo: string; warrantyEnd: string | null; warranty: WarrantyStatus }
export interface SoldLine { id: string; seq: number; itemId: string; item: Ref; qty: string; rate: string; salesRate: string; warrantyEnd: string | null; warranty: WarrantyStatus; serials: SoldSerial[] }
export interface InvoiceGoods { id: string; docNo: string; docDate: string; party: Ref; shipToAddress: string | null; lines: SoldLine[] }

export type FlowAct = 'submit' | 'approve' | 'reject' | 'cancel';
export const FLOW_ACT_LABEL: Record<FlowAct, string> = { submit: 'Submit', approve: 'Approve', reject: 'Reject', cancel: 'Cancel' };

/** Actions the user may take now on a document: its status allows it, the user holds the key, and approve and reject are never the entry user's. */
export function flowActions(u: (PermissionHolder & { userId?: string }) | null, perm: string, d: { status: string; enteredBy: string | null }, cancelPosted = true): FlowAct[] {
  const ok = (a: FlowAct) => !accDocActionRefusal('It', d.status as AccDocStatus, a);
  const mine = !!u?.userId && u.userId === d.enteredBy;
  const out: FlowAct[] = [];
  if (can(u, `${perm}.edit`) && ok('submit')) out.push('submit');
  if (can(u, `${perm}.approve`) && ok('approve') && !mine) out.push('approve', 'reject');
  if (can(u, `${perm}.cancel`) && ok('cancel') && (cancelPosted || d.status !== 'AU')) out.push('cancel');
  return out;
}
export const flowEditable = (d: { status: string }) => !accDocActionRefusal('It', d.status as AccDocStatus, 'edit');

// ---------------------------------------------------------------- free replacement (5b)

export interface FrLineForm { serialId: string | null; itemId: string | null; label: string; qty: string; rate: string; description: string; warranty: WarrantyStatus }
export interface FrForm { docDate: string; invoiceId: string | null; frType: FrType; serviceRequestId: string | null; deliveryAddress: string; customerRemarks: string; remarks: string; lines: FrLineForm[] }
export interface FreeReplacement {
  id: string; rowVersion: number; docNo: string; docDate: string; frType: FrType; status: FrStatus; reason: string | null; deliveryAddress: string | null; customerRemarks: string | null; remarks: string | null;
  totalValue: string; totalQty: string; enteredBy: string | null; enteredByName: string | null; authByName: string | null; authAt: string | null; requestByName: string | null; waitingFor: string | null;
  party: Ref; invoice: { id: string; docNo: string; docDate: string }; order: { id: string; docNo: string; status: string } | null; serviceRequest: { id: string; docNo: string } | null; branch: { code: string; name: string };
  lines: { id: string; seq: number; itemId: string; item: Ref; uom: { code: string }; serialId: string | null; serial: { id: string; serialNo: string } | null; qty: string; rate: string; amount: string; warrantyStatus: WarrantyStatus; warrantyEnd: string | null; description: string | null }[];
  sentSerials: { id: string; serialNo: string; itemId: string; warrantyEnd: string | null; invoiceLine: { doc: { id: string; docNo: string } } | null }[];
}

export const emptyFr = (today: string, serviceRequestId: string | null = null): FrForm => ({ docDate: today, invoiceId: null, frType: 'WARRANTY', serviceRequestId, deliveryAddress: '', customerRemarks: '', remarks: '', lines: [] });
export const toFrForm = (d: FreeReplacement): FrForm => ({
  docDate: d.docDate.slice(0, 10), invoiceId: d.invoice.id, frType: d.frType, serviceRequestId: d.serviceRequest?.id ?? null, deliveryAddress: d.deliveryAddress ?? '', customerRemarks: d.customerRemarks ?? '', remarks: d.remarks ?? '',
  lines: d.lines.map((l) => ({
    serialId: l.serialId, itemId: l.itemId, label: `${l.item.code} · ${l.item.name}${l.serial ? ` (${l.serial.serialNo})` : ''}`, qty: String(Number(l.qty)), rate: String(Number(l.rate)), description: l.description ?? '', warranty: l.warrantyStatus,
  })),
});

/** A line from the invoice's goods: one serial number (one unit), or the item. */
export const frLineOf = (l: SoldLine, s?: SoldSerial): FrLineForm => ({
  serialId: s?.id ?? null, itemId: l.itemId, label: `${l.item.code} · ${l.item.name}${s ? ` (${s.serialNo})` : ''}`, qty: '1', rate: String(Number(l.salesRate)), description: '', warranty: s?.warranty ?? l.warranty,
});

/** The first thing wrong with the form, or null (the API checks the same rules, and the quantity left on the invoice). */
export function frFormError(f: FrForm): string | null {
  if (!f.invoiceId) return 'Choose the invoice the goods were billed on';
  if (!f.lines.length) return 'Add at least one item';
  for (const [i, l] of f.lines.entries()) {
    if (!l.itemId && !l.serialId) return `Line ${i + 1}: choose the item`;
    if (!(Number(l.qty) > 0)) return `Line ${i + 1}: enter a quantity`;
    const why = frWarrantyRefusal(f.frType, l.label || 'The item', l.warranty);
    if (why) return `Line ${i + 1}: ${why}`;
  }
  return null;
}

const opt = (v: string) => (v.trim() ? v.trim() : undefined);
export const frPayload = (f: FrForm) => ({
  docDate: f.docDate, invoiceId: f.invoiceId, frType: f.frType, serviceRequestId: f.serviceRequestId, deliveryAddress: opt(f.deliveryAddress), customerRemarks: opt(f.customerRemarks), remarks: opt(f.remarks),
  lines: f.lines.map((l) => ({ serialId: l.serialId, itemId: l.itemId, qty: Number(l.qty), rate: Number(l.rate || 0), description: opt(l.description) })),
});
export const frValue = (f: FrForm) => f.lines.reduce((s, l) => s + Number(l.qty || 0) * Number(l.rate || 0), 0);
