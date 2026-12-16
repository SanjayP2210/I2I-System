import { challanReturnRefusal, isReturnableChallan, ChallanAction, challanActionRefusal, ChallanStatus, einvoiceRetryRefusal, EinvoiceStatus, parseSerials } from '@erp/shared';
import { can, PermissionHolder } from '@/lib/permissions';
import type { Challan } from '@/lib/types';
import { LinePlace, NO_PLACE, placeBody, placeOf } from './places';

/**
 * The Dispatch Challan form (08, 10 Dispatch Challan). Against an order: the quantity per order line. Without an
 * order (sample, returnable, repair return): the party and item lines.
 */
export interface ChallanForm {
  challanType: string; orderId: string; partyId: string; docDate: string; shipToAddress: string; transporterName: string; vehicleNo: string;
  lrNo: string; lrDate: string; ewayNo: string; remarks: string;
  /** When returnable goods are expected back (5e). */
  expectedReturnDate: string;
  /** Against an order: quantity per order line id; blank leaves the line off. */
  qty: Record<string, string>;
  /** Against an order: where each order line's goods leave from (blank: the branch's main godown). */
  place: Record<string, LinePlace>;
  /** Without an order: item lines, each with its godown and location. */
  items: ({ itemId: string; qty: string; rate: string } & LinePlace)[];
}

const d10 = (s: string | null | undefined) => s?.slice(0, 10) ?? '';
export const emptyChallanForm = (docDate = new Date().toISOString().slice(0, 10)): ChallanForm => ({
  challanType: 'SAMPLE', orderId: '', partyId: '', docDate, shipToAddress: '', transporterName: '', vehicleNo: '', lrNo: '', lrDate: '', ewayNo: '', remarks: '', expectedReturnDate: '', qty: {}, place: {},
  items: [{ itemId: '', qty: '', rate: '', ...NO_PLACE }],
});

export const formFromChallan = (c: Challan): ChallanForm => ({
  challanType: c.challanType, orderId: c.orderId ?? '', partyId: c.partyId, docDate: d10(c.docDate), shipToAddress: c.shipToAddress ?? '', transporterName: c.transporterName ?? '',
  vehicleNo: c.vehicleNo ?? '', lrNo: c.lrNo ?? '', lrDate: d10(c.lrDate), ewayNo: c.ewayNo ?? '', remarks: c.remarks ?? '', expectedReturnDate: d10(c.expectedReturnDate),
  qty: Object.fromEntries(c.lines.filter((l) => l.orderLineId).map((l) => [l.orderLineId as string, String(Number(l.qty))])),
  place: Object.fromEntries(c.lines.filter((l) => l.orderLineId).map((l) => [l.orderLineId as string, placeOf(l)])),
  items: c.orderId ? [] : c.lines.map((l) => ({ itemId: l.item.id, qty: String(Number(l.qty)), rate: String(Number(l.rate)), ...placeOf(l) })),
});

/** The body to save: order lines or item lines by type, blank optional fields left out, the rowVersion on a change. */
export function challanBody(f: ChallanForm, rowVersion?: number) {
  const opt = (v: string) => v.trim() || undefined;
  const againstOrder = f.challanType === 'AGAINST_ORDER';
  const lines = againstOrder
    ? Object.entries(f.qty).filter(([, q]) => Number(q) > 0).map(([orderLineId, q]) => ({ orderLineId, qty: Number(q), ...placeBody(f.place[orderLineId]) }))
    : f.items.filter((l) => l.itemId && Number(l.qty) > 0).map((l) => ({ itemId: l.itemId, qty: Number(l.qty), ...(l.rate.trim() ? { rate: Number(l.rate) } : {}), ...placeBody(l) }));
  return {
    challanType: f.challanType, ...(againstOrder ? { orderId: f.orderId } : { partyId: f.partyId }), docDate: f.docDate, shipToAddress: opt(f.shipToAddress),
    transporterName: opt(f.transporterName), vehicleNo: opt(f.vehicleNo.toUpperCase()), lrNo: opt(f.lrNo), lrDate: opt(f.lrDate), ewayNo: opt(f.ewayNo), remarks: opt(f.remarks),
    ...(isReturnableChallan(f.challanType) ? { expectedReturnDate: opt(f.expectedReturnDate) } : {}), lines, ...(rowVersion !== undefined ? { rowVersion } : {}),
  };
}

export type ChallanAct = Exclude<ChallanAction, 'edit'>;
export const CHALLAN_ACT_LABEL: Record<ChallanAct, string> = { submit: 'Submit for approval', approve: 'Approve and issue', reject: 'Reject', cancel: 'Cancel challan' };
export const CHALLAN_ACT_PERM: Record<ChallanAct, string> = { submit: 'dis.challan.edit', approve: 'dis.challan.approve', reject: 'dis.challan.approve', cancel: 'dis.challan.cancel' };

/** The action buttons a challan shows: allowed in its status (and, for cancel, without a live invoice) and held by the user. */
export const challanActions = (user: PermissionHolder | null | undefined, status: ChallanStatus, hasLiveInvoice: boolean) =>
  (Object.keys(CHALLAN_ACT_LABEL) as ChallanAct[]).filter((a) => !challanActionRefusal(status, a, hasLiveInvoice) && can(user, CHALLAN_ACT_PERM[a]));

/** One click from an issued challan against an order to its invoice, for a user who may create invoices. */
export const canInvoiceChallan = (user: PermissionHolder | null | undefined, c: Pick<Challan, 'status' | 'challanType' | 'liveInvoice'>) =>
  c.status === 'AU' && c.challanType === 'AGAINST_ORDER' && !c.liveInvoice && can(user, 'dis.invoice.create');

/** Serial numbers as typed (one per line or comma-separated) to the list sent to the server, and what is wrong with them. */
export const serialsFromText = (text: string) => parseSerials(text);
export const serialsToText = (serials: readonly string[]) => serials.join('\n');

/** The retry button shows only for a failed e-invoice job and a user with dis.einvoice.create. */
export const canRetryEinvoice = (user: PermissionHolder | null | undefined, invoiceStatus: string, status: EinvoiceStatus) =>
  can(user, 'dis.einvoice.create') && !einvoiceRetryRefusal(invoiceStatus, status);

// ---------------------------------------------------------------- goods back (5e)

export interface ReceiveLine { challanLineId: string; label: string; out: number; serialsOut: string[]; qty: string; serials: string[] }
/** The lines of a challan with goods still out (what live return GRNs already hold is left out), nothing chosen yet. */
export const receiveLines = (c: Pick<Challan, 'lines'>): ReceiveLine[] => c.lines
  .map((l) => ({ challanLineId: l.id, label: `${l.item.code} · ${l.item.name}`, out: Math.round((Number(l.qty) - (l.returning ?? 0)) * 10_000) / 10_000, serialsOut: l.serials, qty: '', serials: [] }))
  .filter((l) => l.out > 0);
export const canReceiveChallan = (user: PermissionHolder | null | undefined, c: Pick<Challan, 'status' | 'challanType' | 'lines'>) =>
  c.status === 'AU' && isReturnableChallan(c.challanType) && can(user, 'sto.grn.create') && receiveLines(c).length > 0;
export function challanReceiveError(godownId: string | null, lines: readonly ReceiveLine[]): string | null {
  if (!godownId) return 'Choose the godown the goods come into';
  const back = lines.filter((l) => Number(l.qty) > 0);
  if (!back.length) return 'Enter what came back';
  for (const l of back) {
    const why = challanReturnRefusal({ qty: Number(l.qty), out: l.out, serialsOut: l.serialsOut.length, serialsNamed: l.serials.length });
    if (why) return `${l.label}: ${why}`;
  }
  return null;
}
export const challanReceiveBody = (godownId: string, lines: readonly ReceiveLine[]) => ({
  godownId, lines: lines.filter((l) => Number(l.qty) > 0).map((l) => ({ challanLineId: l.challanLineId, qty: Number(l.qty), ...(l.serials.length ? { serialNos: l.serials } : {}) })),
});
