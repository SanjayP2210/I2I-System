import { orderInvoiced, RepairAction, repairActionRefusal, RepairResult, RepairStatus, RepairType, WarrantyStatus } from '@erp/shared';
import { can, PermissionHolder } from '@/lib/permissions';
import { FlowAct, Ref } from './aftersalesForm';

export interface PendingGrn { id: string; grn: { id: string; docNo: string; docDate: string }; party: Ref; item: Ref; qty: string; left: number }
export interface RepairLineForm { itemId: string | null; item: Ref | null; qty: string; rate: string; remarks: string }
export interface RepairForm {
  docDate: string; grnLineId: string | null; serialId: string | null; serialNo: string; invoiceId: string | null; serviceRequestId: string | null; repairType: RepairType;
  fault: string; physicalCondition: string; missingParts: string; productRemarks: string; remarks: string; lines: RepairLineForm[];
}
export interface RepairJobcard {
  id: string; rowVersion: number; docNo: string; docDate: string; repairType: RepairType; status: RepairStatus; reason: string | null; qty: string; warrantyStatus: WarrantyStatus; warrantyEnd: string | null;
  fault: string; physicalCondition: string | null; missingParts: string | null; productRemarks: string | null; remarks: string | null; totalCharges: string; result: RepairResult | null; testReport: string | null; conclusion: string | null;
  repairedOn: string | null; testedOn: string | null; closedOn: string | null; closingRemarks: string | null; enteredBy: string | null; enteredByName: string | null; authByName: string | null; authAt: string | null;
  repairedByName: string | null; testedByName: string | null; closedByName: string | null; waitingFor: string | null; billable: boolean; branch: { code: string; name: string };
  party: Ref; item: Ref; uom: { code: string }; serial: { id: string; serialNo: string } | null; invoice: { id: string; docNo: string } | null; order: { id: string; docNo: string; status: string } | null; serviceRequest: { id: string; docNo: string } | null;
  grnLine: { id: string; seq: number; qty: string; doc: { id: string; docNo: string; docDate: string } };
  invoices: { id: string; docNo: string | null; status: string; invoiceTotal: string }[]; challans: { id: string; docNo: string | null; status: string }[];
  lines: { id: string; seq: number; itemId: string; item: Ref; uom: { code: string }; isService: boolean; qty: string; rate: string; amount: string; godown: Ref | null; remarks: string | null }[];
}

export const emptyRepair = (today: string, serviceRequestId: string | null = null): RepairForm => ({
  docDate: today, grnLineId: null, serialId: null, serialNo: '', invoiceId: null, serviceRequestId, repairType: 'CHARGEABLE', fault: '', physicalCondition: '', missingParts: '', productRemarks: '', remarks: '', lines: [],
});
export const toRepairForm = (d: RepairJobcard): RepairForm => ({
  docDate: d.docDate.slice(0, 10), grnLineId: d.grnLine.id, serialId: d.serial?.id ?? null, serialNo: d.serial?.serialNo ?? '', invoiceId: d.invoice?.id ?? null, serviceRequestId: d.serviceRequest?.id ?? null, repairType: d.repairType,
  fault: d.fault, physicalCondition: d.physicalCondition ?? '', missingParts: d.missingParts ?? '', productRemarks: d.productRemarks ?? '', remarks: d.remarks ?? '',
  lines: d.lines.map((l) => ({ itemId: l.itemId, item: l.item, qty: String(Number(l.qty)), rate: String(Number(l.rate)), remarks: l.remarks ?? '' })),
});

/** The first thing wrong with the form, or null (warranty and stock are checked by the API). */
export function repairFormError(f: RepairForm): string | null {
  if (!f.grnLineId) return 'Choose the machine from its repair GRN';
  if (f.serialNo.trim() && !f.serialId) return 'Find the machine by its serial number, or clear the number';
  if (!f.fault.trim()) return 'Describe the fault';
  const bad = f.lines.findIndex((l) => !l.itemId || !(Number(l.qty) > 0) || Number(l.rate || 0) < 0);
  return bad >= 0 ? `Line ${bad + 1}: choose the item and enter a quantity` : null;
}
const opt = (v: string) => (v.trim() ? v.trim() : undefined);
export const repairPayload = (f: RepairForm) => ({
  docDate: f.docDate, grnLineId: f.grnLineId, serialId: f.serialId, invoiceId: f.serialId ? null : f.invoiceId, serviceRequestId: f.serviceRequestId, repairType: f.repairType, fault: f.fault.trim(),
  physicalCondition: opt(f.physicalCondition), missingParts: opt(f.missingParts), productRemarks: opt(f.productRemarks), remarks: opt(f.remarks),
  lines: f.lines.map((l) => ({ itemId: l.itemId, qty: Number(l.qty), ...(l.rate.trim() ? { rate: Number(l.rate) } : {}), remarks: opt(l.remarks) })),
});
export const repairTotal = (f: RepairForm) => f.lines.reduce((s, l) => s + Number(l.qty || 0) * Number(l.rate || 0), 0);

const PERM = 'ser.repair_jobcard';
export function repairActions(u: (PermissionHolder & { userId?: string }) | null, d: Pick<RepairJobcard, 'status' | 'enteredBy'>): FlowAct[] {
  const ok = (a: RepairAction) => !repairActionRefusal(d.status, a);
  const out: FlowAct[] = [];
  if (can(u, `${PERM}.edit`) && ok('submit')) out.push('submit');
  if (can(u, `${PERM}.approve`) && ok('approve') && u?.userId !== d.enteredBy) out.push('approve', 'reject');
  if (can(u, `${PERM}.cancel`) && ok('cancel')) out.push('cancel');
  return out;
}

/** What is left to do on a done card before it closes: bill it (chargeable), send the machine back. */
export function repairNext(d: Pick<RepairJobcard, 'status' | 'billable' | 'order' | 'challans'>): { bill: boolean; return: boolean; close: boolean; waiting: string | null } {
  if (d.status !== 'RD') return { bill: false, return: false, close: false, waiting: null };
  const bill = d.billable && (!d.order || d.order.status === 'X');
  const back = d.challans.some((c) => c.status === 'AU');
  const invoiced = !d.billable || orderInvoiced(d.order?.status);
  const waiting = [!invoiced && !bill ? `order ${d.order?.docNo} to be invoiced` : null, d.challans.length && !back ? 'the repair-return challan to be issued' : null].filter(Boolean).join(' and ');
  return { bill, return: !d.challans.length, close: back && invoiced, waiting: waiting ? `Waiting for ${waiting}` : null };
}
