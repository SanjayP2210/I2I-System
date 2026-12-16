import { RETURN_DECISIONS, returnCancelRefusal, ReturnDecision, ReturnReason, ReturnStatus } from '@erp/shared';
import { PermissionHolder } from '@/lib/permissions';
import { FlowAct, flowActions, Ref, SoldLine, SoldSerial } from './aftersalesForm';

export interface ReturnLineForm { invoiceLineId: string; serialId: string | null; label: string; qty: string; rate: string; max: number; remarks: string }
export interface ReturnForm { docDate: string; invoiceId: string | null; returnReason: ReturnReason; decision: ReturnDecision; serviceRequestId: string | null; customerRef: string; remarks: string; lines: ReturnLineForm[] }
export interface SalesReturn {
  id: string; rowVersion: number; docNo: string; docDate: string; returnReason: ReturnReason; decision: ReturnDecision; status: ReturnStatus; reason: string | null; customerRef: string | null; remarks: string | null;
  totalValue: string; enteredBy: string | null; enteredByName: string | null; authByName: string | null; authAt: string | null; settledOn: string | null; settledByName: string | null; waitingFor: string | null; settleRefusal: string | null;
  branch: { code: string; name: string }; party: Ref; invoice: { id: string; docNo: string; docDate: string }; serviceRequest: { id: string; docNo: string } | null;
  order: { id: string; docNo: string; status: string } | null; creditNote: { id: string; docNo: string | null; status: string; total: string } | null; repairJobcards: { id: string; docNo: string; status: string }[];
  grns: { id: string; docNo: string; status: string }[];
  lines: { id: string; seq: number; invoiceLineId: string; item: Ref; uom: { code: string }; serialId: string | null; serial: { id: string; serialNo: string } | null; qty: string; rate: string; amount: string; remarks: string | null; received: number; accepted: number; rejected: number }[];
}

export const emptyReturn = (today: string, serviceRequestId: string | null = null): ReturnForm => ({ docDate: today, invoiceId: null, returnReason: 'DAMAGED', decision: 'CREDIT', serviceRequestId, customerRef: '', remarks: '', lines: [] });
export const toReturnForm = (d: SalesReturn): ReturnForm => ({
  docDate: d.docDate.slice(0, 10), invoiceId: d.invoice.id, returnReason: d.returnReason, decision: d.decision, serviceRequestId: d.serviceRequest?.id ?? null, customerRef: d.customerRef ?? '', remarks: d.remarks ?? '',
  lines: d.lines.map((l) => ({ invoiceLineId: l.invoiceLineId, serialId: l.serialId, label: `${l.item.code} · ${l.item.name}${l.serial ? ` (${l.serial.serialNo})` : ''}`, qty: String(Number(l.qty)), rate: l.rate, max: Number.MAX_SAFE_INTEGER, remarks: l.remarks ?? '' })),
});
/** A line of the invoice comes back: one serial number (one unit), or a quantity of it. */
export const returnLineOf = (l: SoldLine, s?: SoldSerial): ReturnLineForm => ({
  invoiceLineId: l.id, serialId: s?.id ?? null, label: `${l.item.code} · ${l.item.name}${s ? ` (${s.serialNo})` : ''}`, qty: s ? '1' : String(Number(l.qty)), rate: l.rate, max: s ? 1 : Number(l.qty), remarks: '',
});

export function returnFormError(f: ReturnForm): string | null {
  if (!f.invoiceId) return 'Choose the invoice the goods were sold on';
  if (!f.lines.length) return 'Add at least one item that comes back';
  for (const [i, l] of f.lines.entries()) {
    if (!(Number(l.qty) > 0)) return `Line ${i + 1}: enter a quantity`;
    if (Number(l.qty) > l.max) return `Line ${i + 1}: the invoice has only ${l.max}`;
  }
  return null;
}
const opt = (v: string) => (v.trim() ? v.trim() : undefined);
export const returnPayload = (f: ReturnForm) => ({
  docDate: f.docDate, invoiceId: f.invoiceId, returnReason: f.returnReason, decision: f.decision, serviceRequestId: f.serviceRequestId, customerRef: opt(f.customerRef), remarks: opt(f.remarks),
  lines: f.lines.map((l) => ({ invoiceLineId: l.invoiceLineId, serialId: l.serialId, qty: Number(l.qty), remarks: opt(l.remarks) })),
});
export const returnValue = (f: ReturnForm) => f.lines.reduce((s, l) => s + Number(l.qty || 0) * Number(l.rate || 0), 0);

/** The document actions, without Cancel while goods of it are on a GRN or it is settled. */
export const returnActions = (u: (PermissionHolder & { userId?: string }) | null, d: Pick<SalesReturn, 'status' | 'enteredBy' | 'grns'>): FlowAct[] =>
  flowActions(u, 'ser.sales_return', d).filter((a) => (a !== 'submit' || d.status !== 'CL') && (a !== 'cancel' || !returnCancelRefusal(d.status, d.grns.length > 0)));

/** Whether some of the goods may still be put on a return GRN. */
export const canReceive = (d: Pick<SalesReturn, 'status' | 'grns' | 'lines'>) => d.status === 'AU' && !d.grns.some((g) => g.status !== 'AU') && d.lines.some((l) => l.received < Number(l.qty));
/** Decisions open when settling: replace and credit may change places after QC; a repair stays one. */
export const settleChoices = (decision: ReturnDecision): [ReturnDecision, string][] =>
  (Object.entries(RETURN_DECISIONS) as [ReturnDecision, string][]).filter(([k]) => (decision === 'REPAIR' ? k === 'REPAIR' : k !== 'REPAIR'));
