import { InvoiceAction, invoiceActionRefusal, InvoiceStatus } from '@erp/shared';
import { can, PermissionHolder } from '@/lib/permissions';
import type { Invoice, InvoiceFromOrder } from '@/lib/types';
import { LinePlace, placeBody, placeOf } from './places';

/** The Invoice Entry form (08 Invoice Entry): the header fields and the quantity to invoice now per order line. */
export interface InvoiceForm {
  orderId: string; invoiceType: string; docDate: string; billToAddress: string; shipToAddress: string; transporterName: string; transporterGstin: string;
  transportMode: string; vehicleNo: string; lrNo: string; lrDate: string; remarks: string;
  /** Quantity to invoice now, per order line id; blank leaves the line off the invoice. */
  qty: Record<string, string>;
  /** Where each order line's goods leave from (blank: the branch's main godown); not used for an invoice made from a challan. */
  place: Record<string, LinePlace>;
}

const d10 = (s: string | null | undefined) => s?.slice(0, 10) ?? '';
export const emptyInvoiceForm = (docDate = new Date().toISOString().slice(0, 10)): InvoiceForm => ({
  orderId: '', invoiceType: '', docDate, billToAddress: '', shipToAddress: '', transporterName: '', transporterGstin: '', transportMode: '', vehicleNo: '', lrNo: '', lrDate: '', remarks: '', qty: {}, place: {},
});

/** The form of a saved invoice: its fields and its lines' quantities. */
export const formFromInvoice = (inv: Invoice): InvoiceForm => ({
  orderId: inv.orderId, invoiceType: inv.invoiceType, docDate: d10(inv.docDate), billToAddress: inv.billToAddress ?? '', shipToAddress: inv.shipToAddress ?? '',
  transporterName: inv.transporterName ?? '', transporterGstin: inv.transporterGstin ?? '', transportMode: inv.transportMode ?? '', vehicleNo: inv.vehicleNo ?? '',
  lrNo: inv.lrNo ?? '', lrDate: d10(inv.lrDate), remarks: inv.remarks ?? '', qty: Object.fromEntries(inv.lines.map((l) => [l.orderLineId, String(Number(l.qty))])),
  place: Object.fromEntries(inv.lines.map((l) => [l.orderLineId, placeOf(l)])),
});

/** A new invoice starts from the order: its suggested type, its addresses and every line's quantity still left to invoice. */
export const formFromOrder = (f: InvoiceForm, s: InvoiceFromOrder): InvoiceForm => ({
  ...f, invoiceType: s.suggestedType, billToAddress: s.invoiceAddress ?? '', shipToAddress: s.deliveryAddress ?? '',
  qty: Object.fromEntries(s.lines.filter((l) => l.pending > 0).map((l) => [l.id, String(l.pending)])),
});

/** The lines to send: only those with a positive quantity. */
export const invoiceLines = (f: InvoiceForm) => Object.entries(f.qty).filter(([, q]) => Number(q) > 0).map(([orderLineId, q]) => ({ orderLineId, qty: Number(q), ...placeBody(f.place[orderLineId]) }));

/** The body to save: blank optional fields left out, the transporter GSTIN in capitals, the rowVersion on a change. */
export function invoiceBody(f: InvoiceForm, rowVersion?: number) {
  const opt = (v: string) => v.trim() || undefined;
  return {
    orderId: f.orderId, invoiceType: f.invoiceType, docDate: f.docDate, billToAddress: opt(f.billToAddress), shipToAddress: opt(f.shipToAddress),
    transporterName: opt(f.transporterName), transporterGstin: opt(f.transporterGstin.toUpperCase()), transportMode: opt(f.transportMode),
    vehicleNo: opt(f.vehicleNo), lrNo: opt(f.lrNo), lrDate: opt(f.lrDate), remarks: opt(f.remarks), lines: invoiceLines(f), ...(rowVersion !== undefined ? { rowVersion } : {}),
  };
}

export type InvoiceAct = Exclude<InvoiceAction, 'edit'>;
export const INVOICE_ACT_LABEL: Record<InvoiceAct, string> = { submit: 'Submit for approval', approve: 'Approve and issue', reject: 'Reject', cancel: 'Cancel invoice' };
export const INVOICE_ACT_PERM: Record<InvoiceAct, string> = { submit: 'dis.invoice.edit', approve: 'dis.invoice.approve', reject: 'dis.invoice.approve', cancel: 'dis.invoice.cancel' };

/** The action buttons an invoice shows: allowed in its status and held by the user (the server checks both again). */
export const invoiceActions = (user: PermissionHolder | null | undefined, status: InvoiceStatus) =>
  (Object.keys(INVOICE_ACT_LABEL) as InvoiceAct[]).filter((a) => !invoiceActionRefusal(status, a) && can(user, INVOICE_ACT_PERM[a]));
