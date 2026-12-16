import {
  GATE_PASS_STATUS_LABEL, GatePassAction, gatePassActionRefusal, GatePassKind, GatePassStatus, GRN_STATUS_LABEL, GrnAction, grnActionRefusal, grnNetQty, GrnStatus, GrnVoucher,
} from '@erp/shared';
import { can, PermissionHolder } from '@/lib/permissions';
import type { Ref } from './storesUi';

// ---------------------------------------------------------------- gate pass

export interface GatePassLine {
  id: string; seq: number; itemId: string; locationId: string | null; qty: string; returnedQty: string; pendingReturn: number; rate?: string; value?: string; remarks: string | null;
  item: Ref; uom: { code: string }; hsn: { code: string } | null; location: Ref | null;
  grnLines: { qty: string; doc: { id: string; docNo: string; status: string } }[];
}
export interface GatePass {
  id: string; rowVersion: number; docNo: string; docDate: string; kind: GatePassKind; status: GatePassStatus; partyId: string; partyAddress: string | null; godownId: string;
  purpose: string | null; expectedReturnDate: string | null; vehicleNo: string | null; remarks: string | null; reason: string | null; totalQty: string; totalValue?: string;
  pendingReturn: number; overdue: boolean; approvalStep: number | null; waitingFor?: string | null; enteredByName: string | null; authByName: string | null; authAt: string | null;
  branch: Ref; voucherType: Ref; party: Ref; godown: Ref; lines: GatePassLine[];
}
export type GatePassRow = Omit<GatePass, 'lines' | 'branch' | 'voucherType' | 'godown'> & { returnedQty: number };

export interface GatePassFormLine { itemId: string; locationId: string; qty: string; remarks: string }
export interface GatePassForm {
  kind: GatePassKind; docDate: string; partyId: string; partyAddress: string; godownId: string; purpose: string; expectedReturnDate: string; vehicleNo: string; remarks: string;
  lines: GatePassFormLine[];
}
export const emptyGatePassLine = (): GatePassFormLine => ({ itemId: '', locationId: '', qty: '', remarks: '' });
export const emptyGatePassForm = (kind: GatePassKind = 'RGP', today = new Date().toISOString().slice(0, 10)): GatePassForm => ({
  kind, docDate: today, partyId: '', partyAddress: '', godownId: '', purpose: '', expectedReturnDate: '', vehicleNo: '', remarks: '', lines: [emptyGatePassLine()],
});
export const formFromGatePass = (d: GatePass): GatePassForm => ({
  kind: d.kind, docDate: d.docDate.slice(0, 10), partyId: d.partyId, partyAddress: d.partyAddress ?? '', godownId: d.godownId, purpose: d.purpose ?? '',
  expectedReturnDate: d.expectedReturnDate?.slice(0, 10) ?? '', vehicleNo: d.vehicleNo ?? '', remarks: d.remarks ?? '',
  lines: d.lines.map((l) => ({ itemId: l.itemId, locationId: l.locationId ?? '', qty: String(Number(l.qty)), remarks: l.remarks ?? '' })),
});

/** The body for the API: complete lines only; a non-returnable pass sends no return date. */
export function gatePassBody(f: GatePassForm, rowVersion?: number) {
  const opt = (k: string, v: string) => (v.trim() ? { [k]: v.trim() } : {});
  return {
    kind: f.kind, docDate: f.docDate, partyId: f.partyId, godownId: f.godownId, ...opt('partyAddress', f.partyAddress), ...opt('purpose', f.purpose), ...opt('vehicleNo', f.vehicleNo),
    ...opt('remarks', f.remarks), ...(f.kind === 'RGP' && f.expectedReturnDate ? { expectedReturnDate: f.expectedReturnDate } : {}),
    lines: f.lines.filter((l) => l.itemId && Number(l.qty) > 0).map((l) => ({ itemId: l.itemId, locationId: l.locationId || null, qty: Number(l.qty), ...opt('remarks', l.remarks) })),
    ...(rowVersion !== undefined ? { rowVersion } : {}),
  };
}

export function gatePassFormProblem(f: GatePassForm): string | null {
  if (!f.partyId) return 'Choose the party the goods go to';
  if (!f.godownId) return 'Choose the godown the goods leave from';
  if (f.kind === 'RGP' && !f.expectedReturnDate) return 'A returnable gate pass needs the date the goods are expected back';
  if (!f.lines.some((l) => l.itemId && Number(l.qty) > 0)) return 'Add at least one line with an item and a quantity';
  return null;
}

export type DocAct = Exclude<GatePassAction, 'edit'>;
export const ACT_LABEL: Record<DocAct, string> = { submit: 'Submit for approval', approve: 'Approve', reject: 'Reject', cancel: 'Cancel' };
const perm = (resource: string, a: DocAct) => `sto.${resource}.${a === 'submit' ? 'edit' : a === 'reject' ? 'approve' : a}`;

export const gatePassActions = (user: PermissionHolder | null | undefined, d: Pick<GatePass, 'status' | 'lines'>) =>
  (Object.keys(ACT_LABEL) as DocAct[]).filter((a) => !gatePassActionRefusal(d.status, a, { returned: d.lines.some((l) => Number(l.returnedQty) > 0) }) && can(user, perm('gate_pass', a)));
export { GATE_PASS_STATUS_LABEL, GRN_STATUS_LABEL };

// ---------------------------------------------------------------- GRN

export interface GrnLine {
  id: string; seq: number; itemId: string; locationId: string | null; stockType: string; pkgNos: string | null; pkgQty: string | null; receivedQty: string; rejectedQty: string; qty: string;
  pendingQty: string; rate?: string; amount?: string; poLineId: string | null; gatePassLineId: string | null; qcAcceptedQty: string; qcRejectedQty: string; qcPending: number; remarks: string | null;
  item: Ref; uom: { code: string }; location: Ref | null;
  /** 5d: the line of the sales return the goods came back on. */
  salesReturnLineId?: string | null; salesReturnLine?: { id: string; doc: { id: string; docNo: string } } | null;
  /** 5e: the challan line the goods came back on, with their serial numbers. */
  challanLineId?: string | null; serialIds?: string[]; challanLine?: { id: string; doc: { id: string; docNo: string } } | null;
  poLine: { id: string; doc: { id: string; docNo: string } } | null; gatePassLine: { id: string; doc: { id: string; docNo: string } } | null;
}
export interface Grn {
  id: string; rowVersion: number; docNo: string; docDate: string; status: GrnStatus; vendorId: string; vendorAddress: string | null; currencyId: string | null; currencyRate: string;
  refNo: string | null; refDate: string | null; transporter: string | null; gateEntryNo: string | null; vehicleNo: string | null; driverName: string | null; lrNo: string | null; lrDate: string | null;
  godownId: string; department: string | null; challanNo: string | null; noPoReason: string | null; remarks: string | null; reason: string | null;
  totalReceived: string; totalRejected: string; totalQty: string; totalAmount?: string; baseTotal?: string; approvalStep: number | null; waitingFor?: string | null;
  enteredByName: string | null; authByName: string | null; authAt: string | null; qcDone: boolean; billed: boolean;
  branch: Ref; voucherType: Ref; vendor: Ref; currency: { code: string } | null; godown: Ref; po: { id: string; docNo: string } | null; lines: GrnLine[];
}
export type GrnRow = Omit<Grn, 'lines' | 'branch' | 'godown' | 'currency' | 'qcDone' | 'billed'> & { qcPending: number };

/** A pending PO line or gate pass line offered to the GRN form. */
export interface PendingPoLine { poLineId: string; poNo: string; itemId: string; itemCode: string; itemName: string; uom: string; qty: number; pending: number; dueDate: string | null; currencyId: string | null; rate?: number }
export interface PendingGpLine { gatePassLineId: string; gatePassNo: string; itemId: string; itemCode: string; itemName: string; uom: string; qty: number; pending: number; expectedReturnDate: string | null }

export interface GrnFormLine {
  itemId: string; label: string; locationId: string; pkgNos: string; pkgQty: string; receivedQty: string; rejectedQty: string; rate: string; poLineId: string; gatePassLineId: string; ref: string; remarks: string;
  /** The line of a sales return this line receives (made on the Sales Return page; kept on a change). */
  returnLineId?: string;
  /** The line of a returnable or sample challan it receives back, with the serial numbers (5e; kept on a change). */
  challanLineId?: string; serialIds?: string[];
}
export interface GrnForm {
  docDate: string; voucher: GrnVoucher; vendorId: string; vendorAddress: string; currencyId: string; refNo: string; refDate: string; transporter: string; gateEntryNo: string;
  vehicleNo: string; driverName: string; lrNo: string; lrDate: string; godownId: string; department: string; challanNo: string; noPoReason: string; remarks: string; lines: GrnFormLine[];
}
export const emptyGrnLine = (): GrnFormLine => ({ itemId: '', label: '', locationId: '', pkgNos: '', pkgQty: '', receivedQty: '', rejectedQty: '', rate: '', poLineId: '', gatePassLineId: '', ref: '', remarks: '' });
export const emptyGrnForm = (today = new Date().toISOString().slice(0, 10)): GrnForm => ({
  docDate: today, voucher: 'GRN', vendorId: '', vendorAddress: '', currencyId: '', refNo: '', refDate: '', transporter: '', gateEntryNo: '', vehicleNo: '', driverName: '', lrNo: '', lrDate: '',
  godownId: '', department: '', challanNo: '', noPoReason: '', remarks: '', lines: [],
});
const s = (v: string | null | undefined) => v ?? '';
export const formFromGrn = (d: Grn): GrnForm => ({
  docDate: d.docDate.slice(0, 10), voucher: d.voucherType.code as GrnVoucher, vendorId: d.vendorId, vendorAddress: s(d.vendorAddress), currencyId: s(d.currencyId), refNo: s(d.refNo),
  refDate: s(d.refDate).slice(0, 10), transporter: s(d.transporter), gateEntryNo: s(d.gateEntryNo), vehicleNo: s(d.vehicleNo), driverName: s(d.driverName), lrNo: s(d.lrNo),
  lrDate: s(d.lrDate).slice(0, 10), godownId: d.godownId, department: s(d.department), challanNo: s(d.challanNo), noPoReason: s(d.noPoReason), remarks: s(d.remarks),
  lines: d.lines.map((l) => ({
    itemId: l.itemId, label: `${l.item.code} · ${l.item.name}`, locationId: s(l.locationId), pkgNos: s(l.pkgNos), pkgQty: l.pkgQty === null ? '' : String(Number(l.pkgQty)),
    receivedQty: String(Number(l.receivedQty)), rejectedQty: Number(l.rejectedQty) ? String(Number(l.rejectedQty)) : '', rate: l.rate !== undefined && !l.poLineId && !l.gatePassLineId && !l.salesReturnLineId && !l.challanLineId ? String(Number(l.rate)) : '',
    poLineId: s(l.poLineId), gatePassLineId: s(l.gatePassLineId), ref: l.poLine?.doc.docNo ?? l.gatePassLine?.doc.docNo ?? l.salesReturnLine?.doc.docNo ?? l.challanLine?.doc.docNo ?? '', remarks: s(l.remarks), ...(l.salesReturnLineId ? { returnLineId: l.salesReturnLineId } : {}), ...(l.challanLineId ? { challanLineId: l.challanLineId, serialIds: l.serialIds ?? [] } : {}),
  })),
});

/** Lines from Pending PO items: what is left on each line, at the PO rate (skips lines already on the form). */
export function linesFromPo(f: GrnForm, picked: readonly PendingPoLine[]): GrnForm {
  const have = new Set(f.lines.map((l) => l.poLineId));
  const add = picked.filter((p) => !have.has(p.poLineId)).map((p) => ({ ...emptyGrnLine(), itemId: p.itemId, label: `${p.itemCode} · ${p.itemName}`, receivedQty: String(p.pending), poLineId: p.poLineId, ref: p.poNo }));
  return { ...f, currencyId: picked[0]?.currencyId ?? f.currencyId, lines: [...f.lines.filter((l) => l.itemId), ...add] };
}
/** Lines from Pending gate pass: what is still out on each returnable pass line. */
export function linesFromGatePass(f: GrnForm, picked: readonly PendingGpLine[]): GrnForm {
  const have = new Set(f.lines.map((l) => l.gatePassLineId));
  const add = picked.filter((p) => !have.has(p.gatePassLineId)).map((p) => ({ ...emptyGrnLine(), itemId: p.itemId, label: `${p.itemCode} · ${p.itemName}`, receivedQty: String(p.pending), gatePassLineId: p.gatePassLineId, ref: p.gatePassNo }));
  return { ...f, lines: [...f.lines.filter((l) => l.itemId), ...add] };
}

/** The body for the API: complete lines only; a rate only on a line without a PO or gate pass, typed, and never when the role hides it. */
export function grnBody(f: GrnForm, hideCost: boolean, rowVersion?: number) {
  const opt = (k: string, v: string) => (v.trim() ? { [k]: v.trim() } : {});
  const lines = f.lines.filter((l) => l.itemId && Number(l.receivedQty) > 0).map((l) => ({
    itemId: l.itemId, locationId: l.locationId || null, receivedQty: Number(l.receivedQty), ...(Number(l.rejectedQty) > 0 ? { rejectedQty: Number(l.rejectedQty) } : {}),
    ...opt('pkgNos', l.pkgNos), ...(l.pkgQty.trim() ? { pkgQty: Number(l.pkgQty) } : {}), ...opt('remarks', l.remarks),
    ...(l.poLineId ? { poLineId: l.poLineId } : {}), ...(l.gatePassLineId ? { gatePassLineId: l.gatePassLineId } : {}), ...(l.returnLineId ? { salesReturnLineId: l.returnLineId } : {}), ...(l.challanLineId ? { challanLineId: l.challanLineId, serialIds: l.serialIds ?? [] } : {}),
    ...(!hideCost && !l.poLineId && !l.gatePassLineId && !l.returnLineId && !l.challanLineId && l.rate.trim() !== '' ? { rate: Number(l.rate) } : {}),
  }));
  return {
    docDate: f.docDate, voucher: f.voucher, vendorId: f.vendorId, godownId: f.godownId, ...(f.currencyId ? { currencyId: f.currencyId } : {}),
    ...opt('vendorAddress', f.vendorAddress), ...opt('refNo', f.refNo), ...(f.refDate ? { refDate: f.refDate } : {}), ...opt('transporter', f.transporter), ...opt('gateEntryNo', f.gateEntryNo),
    ...opt('vehicleNo', f.vehicleNo), ...opt('driverName', f.driverName), ...opt('lrNo', f.lrNo), ...(f.lrDate ? { lrDate: f.lrDate } : {}), ...opt('department', f.department),
    ...opt('challanNo', f.challanNo), ...(f.voucher === 'GRN' && lines.some((l) => !l.poLineId) ? opt('noPoReason', f.noPoReason) : {}), ...opt('remarks', f.remarks), lines,
    ...(rowVersion !== undefined ? { rowVersion } : {}),
  };
}

/** Why the form cannot be saved yet, or null (the server checks the rest). */
export function grnFormProblem(f: GrnForm): string | null {
  if (!f.vendorId) return 'Choose the vendor or party';
  if (!f.godownId) return 'Choose the godown the goods are received into';
  const lines = f.lines.filter((l) => l.itemId && Number(l.receivedQty) > 0);
  if (!lines.length) return 'Add at least one line with an item and a received quantity';
  if (lines.some((l) => Number(l.rejectedQty || 0) > Number(l.receivedQty))) return 'A line rejects more than it received';
  if (f.voucher === 'SRN' && lines.some((l) => !l.returnLineId)) return 'A sales return GRN is made from its sales return (Receive goods)';
  if (f.voucher === 'CHR' && lines.some((l) => !l.challanLineId)) return 'A challan return GRN is made from its challan (Receive goods back)';
  if (f.voucher === 'GRG' && lines.some((l) => !l.gatePassLineId)) return 'Every line of a return gate pass GRN comes from Pending gate pass';
  if (f.voucher === 'GRN' && lines.some((l) => !l.poLineId) && !f.noPoReason.trim()) return 'Lines without a purchase order need a reason';
  return null;
}

/** Quantity a form line takes in on QC hold. */
export const lineNet = (l: GrnFormLine) => grnNetQty(Number(l.receivedQty) || 0, Number(l.rejectedQty) || 0);

export const grnActions = (user: PermissionHolder | null | undefined, d: Pick<Grn, 'status' | 'qcDone' | 'billed'>) =>
  (Object.keys(ACT_LABEL) as DocAct[]).filter((a) => !grnActionRefusal(d.status, a as GrnAction, { qcDone: d.qcDone, billed: d.billed }) && can(user, perm('grn', a)));
