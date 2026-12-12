import { ISSUE_STATUS_LABEL, IssueAction, issueActionRefusal, IssueStatus, ReturnKind, ReturnPurpose } from '@erp/shared';
import { can, PermissionHolder } from '@/lib/permissions';
import type { Ref } from './storesUi';

export interface DocRef { id: string; docNo: string }

// ---------------------------------------------------------------- issue to production (3f-1)

export interface IssueLine {
  id: string; seq: number; itemId: string; locationId: string | null; stockType: string; requestedQty: string; qty: string; stockQty: string; returnedQty: string; returnable: number;
  rate?: string; value?: string; requisitionLineId: string | null; jobCardLineId: string | null; remarks: string | null; item: Ref; uom: { code: string }; location: Ref | null;
}
export interface Issue {
  id: string; rowVersion: number; docNo: string | null; docDate: string; status: IssueStatus; godownId: string | null; requisitionId: string | null; jobCardId: string | null;
  prodOrderId: string | null; orderId: string | null; issueTo: string | null; department: string | null; serialNos: string | null; remarks: string | null; reason: string | null;
  totalQty: string; totalValue?: string; waitingFor?: string | null; enteredByName: string | null; authByName: string | null; authAt: string | null;
  branch: Ref; voucherType: Ref | null; godown: Ref | null; requisition: (DocRef & { status: string }) | null; jobCard: (DocRef & { status: string }) | null;
  prodOrder: DocRef | null; order: (DocRef & { party: { name: string } }) | null; lines: IssueLine[]; returns: (DocRef & { kind: ReturnKind; status: IssueStatus })[];
}
export type IssueRow = Omit<Issue, 'lines' | 'returns' | 'branch' | 'voucherType'> & { godown: { code: string } | null; _count: { lines: number } };

export interface IssueFormLine { itemId: string; locationId: string; requestedQty: string; qty: string; remarks: string; requisitionLineId: string; jobCardLineId: string; label?: string }
export interface IssueForm {
  docDate: string; godownId: string; requisitionId: string; jobCardId: string; prodOrderId: string; issueTo: string; department: string; serialNos: string; remarks: string; lines: IssueFormLine[];
}
export const emptyIssueLine = (): IssueFormLine => ({ itemId: '', locationId: '', requestedQty: '', qty: '', remarks: '', requisitionLineId: '', jobCardLineId: '' });
export const emptyIssueForm = (today = new Date().toISOString().slice(0, 10)): IssueForm => ({
  docDate: today, godownId: '', requisitionId: '', jobCardId: '', prodOrderId: '', issueTo: '', department: 'Production', serialNos: '', remarks: '', lines: [emptyIssueLine()],
});
export const formFromIssue = (d: Issue): IssueForm => ({
  docDate: d.docDate.slice(0, 10), godownId: d.godownId ?? '', requisitionId: d.requisitionId ?? '', jobCardId: d.jobCardId ?? '', prodOrderId: d.prodOrderId ?? '',
  issueTo: d.issueTo ?? '', department: d.department ?? '', serialNos: d.serialNos ?? '', remarks: d.remarks ?? '',
  lines: d.lines.map((l) => ({
    itemId: l.itemId, locationId: l.locationId ?? '', requestedQty: String(Number(l.requestedQty)), qty: String(Number(l.qty)), remarks: l.remarks ?? '',
    requisitionLineId: l.requisitionLineId ?? '', jobCardLineId: l.jobCardLineId ?? '', label: `${l.item.code} · ${l.item.name}`,
  })),
});

/** A pending requisition line (the Pending Requisition button) as an issue line: as much as is pending and usable. */
export interface PendingRequisitionRow {
  requisitionId: string; requisitionNo: string; requisitionLineId: string; itemId: string; itemCode: string; itemName: string; uom: string | null; pending: number; usable: number;
  godownId: string | null; jobCardId: string | null; prodOrderId: string | null; department: string | null;
}
export const lineFromPending = (r: PendingRequisitionRow): IssueFormLine => ({
  itemId: r.itemId, locationId: '', requestedQty: String(r.pending), qty: String(Math.max(0, Math.min(r.pending, r.usable))), remarks: '',
  requisitionLineId: r.requisitionLineId, jobCardLineId: '', label: `${r.itemCode} · ${r.itemName}`,
});

/** Lines of a job card's material still to issue, as issue lines. */
export const linesFromJobCard = (materials: { id: string; itemId: string; pendingQty: number; item: Ref }[]): IssueFormLine[] =>
  materials.filter((m) => m.pendingQty > 0).map((m) => ({ ...emptyIssueLine(), itemId: m.itemId, requestedQty: String(m.pendingQty), qty: String(m.pendingQty), jobCardLineId: m.id, label: `${m.item.code} · ${m.item.name}` }));

export function issueBody(f: IssueForm, rowVersion?: number) {
  const opt = (k: string, v: string) => (v.trim() ? { [k]: v.trim() } : {});
  return {
    docDate: f.docDate, godownId: f.godownId, ...opt('requisitionId', f.requisitionId), ...opt('jobCardId', f.jobCardId), ...opt('prodOrderId', f.prodOrderId),
    ...opt('issueTo', f.issueTo), ...opt('department', f.department), ...opt('serialNos', f.serialNos), ...opt('remarks', f.remarks),
    lines: f.lines.filter((l) => l.itemId).map((l) => ({
      itemId: l.itemId, qty: Number(l.qty) || 0, ...opt('locationId', l.locationId), ...(l.requestedQty ? { requestedQty: Number(l.requestedQty) } : {}),
      ...opt('requisitionLineId', l.requisitionLineId), ...opt('jobCardLineId', l.jobCardLineId), ...opt('remarks', l.remarks),
    })),
    ...(rowVersion !== undefined ? { rowVersion } : {}),
  };
}

export function issueFormProblem(f: IssueForm): string | null {
  if (!f.godownId) return 'Choose the godown the material leaves from';
  if (!f.requisitionId && !f.jobCardId && !f.prodOrderId) return 'Say what the material is for: a requisition, a job card or a production order';
  if (!f.lines.some((l) => l.itemId)) return 'Add at least one line';
  if (f.lines.some((l) => l.itemId && (Number(l.qty) < 0 || (l.requestedQty && Number(l.qty) > Number(l.requestedQty))))) return 'A quantity cannot be negative or above what was asked';
  return null;
}

export type IssueAct = Exclude<IssueAction, 'edit'>;
export const ISSUE_ACT_LABEL: Record<IssueAct, string> = { submit: 'Submit for approval', approve: 'Approve and post', reject: 'Reject', cancel: 'Cancel' };
const perm = (resource: string, a: IssueAct) => `sto.${resource}.${a === 'submit' ? 'edit' : a === 'reject' ? 'approve' : a}`;
export const issueActions = (user: PermissionHolder | null | undefined, d: Pick<Issue, 'status' | 'lines'>) =>
  (Object.keys(ISSUE_ACT_LABEL) as IssueAct[]).filter((a) => !issueActionRefusal(d.status, a, 'Issue', { returned: d.lines.some((l) => Number(l.returnedQty) > 0 || l.returnable < Number(l.qty)) }) && can(user, perm('issue', a)));

// ---------------------------------------------------------------- issue return and production return (3f-1)

export interface IssueReturnLine {
  id: string; seq: number; purpose: ReturnPurpose; issueLineId: string | null; itemId: string; locationId: string | null; qty: string; scrapOfItemId?: string | null; scrapOfQty?: string | null; rate?: string; value?: string; remarks: string | null;
  item: Ref; uom: { code: string }; location: Ref | null;
}
export interface IssueReturn {
  id: string; rowVersion: number; docNo: string; docDate: string; kind: ReturnKind; status: IssueStatus; issueId: string | null; jobCardId: string | null; prodOrderId: string | null;
  godownId: string; returnFrom: string | null; remarks: string | null; reason: string | null; totalQty: string; totalValue?: string; waitingFor?: string | null;
  enteredByName: string | null; authByName: string | null; authAt: string | null; branch: Ref; voucherType: Ref; godown: Ref;
  issue: DocRef | null; jobCard: (DocRef & { qty: string; completedQty: string }) | null; prodOrder: DocRef | null; order: DocRef | null; lines: IssueReturnLine[];
}
export type IssueReturnRow = Omit<IssueReturn, 'lines' | 'branch' | 'voucherType' | 'godown' | 'jobCard'> & { godown: { code: string }; jobCard: DocRef | null };

export interface ReturnFormLine { purpose: ReturnPurpose; issueLineId: string; itemId: string; locationId: string; qty: string; rate: string; remarks: string; label?: string; max?: number; scrapOfItemId?: string; scrapOfQty?: string }
export interface ReturnForm { kind: ReturnKind; docDate: string; issueId: string; jobCardId: string; prodOrderId: string; godownId: string; returnFrom: string; remarks: string; lines: ReturnFormLine[] }
export const emptyReturnLine = (purpose: ReturnPurpose = 'MATERIAL'): ReturnFormLine => ({ purpose, issueLineId: '', itemId: '', locationId: '', qty: '', rate: '', remarks: '' });
export const emptyReturnForm = (kind: ReturnKind = 'IR', today = new Date().toISOString().slice(0, 10)): ReturnForm => ({
  kind, docDate: today, issueId: '', jobCardId: '', prodOrderId: '', godownId: '', returnFrom: '', remarks: '', lines: [emptyReturnLine(kind === 'IR' ? 'MATERIAL' : 'FINISHED')],
});
export const formFromReturn = (d: IssueReturn): ReturnForm => ({
  kind: d.kind, docDate: d.docDate.slice(0, 10), issueId: d.issueId ?? '', jobCardId: d.jobCardId ?? '', prodOrderId: d.prodOrderId ?? '', godownId: d.godownId, returnFrom: d.returnFrom ?? '', remarks: d.remarks ?? '',
  lines: d.lines.map((l) => ({ purpose: l.purpose, issueLineId: l.issueLineId ?? '', itemId: l.itemId, locationId: l.locationId ?? '', qty: String(Number(l.qty)), rate: l.rate ? String(Number(l.rate)) : '', remarks: l.remarks ?? '', scrapOfItemId: l.scrapOfItemId ?? '', scrapOfQty: l.scrapOfQty ? String(Number(l.scrapOfQty)) : '', label: `${l.item.code} · ${l.item.name}` })),
});
/** The lines of a posted issue that may still come back, as return lines (quantity left blank: the user says what came back). */
export const linesFromIssue = (lines: IssueLine[]): ReturnFormLine[] =>
  lines.filter((l) => l.returnable > 0).map((l) => ({ ...emptyReturnLine('MATERIAL'), issueLineId: l.id, itemId: l.itemId, label: `${l.item.code} · ${l.item.name}`, max: l.returnable }));

export function returnBody(f: ReturnForm, rowVersion?: number) {
  const opt = (k: string, v: string) => (v.trim() ? { [k]: v.trim() } : {});
  return {
    kind: f.kind, docDate: f.docDate, ...opt('issueId', f.issueId), ...opt('jobCardId', f.jobCardId), ...opt('prodOrderId', f.prodOrderId), ...opt('godownId', f.godownId),
    ...opt('returnFrom', f.returnFrom), ...opt('remarks', f.remarks),
    lines: f.lines.filter((l) => Number(l.qty) > 0).map((l) => ({
      purpose: l.purpose, qty: Number(l.qty), ...opt('issueLineId', l.issueLineId), ...(l.purpose === 'SCRAP' ? { itemId: l.itemId, ...(l.rate ? { rate: Number(l.rate) } : {}), ...(l.scrapOfItemId ? { scrapOfItemId: l.scrapOfItemId, ...(l.scrapOfQty ? { scrapOfQty: Number(l.scrapOfQty) } : {}) } : {}) } : {}),
      ...opt('locationId', l.locationId), ...opt('remarks', l.remarks),
    })),
    ...(rowVersion !== undefined ? { rowVersion } : {}),
  };
}

export function returnFormProblem(f: ReturnForm): string | null {
  if (f.kind === 'IR' && !f.issueId) return 'Choose the issue the material comes back against';
  if (f.kind === 'PR' && !f.jobCardId && !f.prodOrderId) return 'Choose the job card or production order the goods come from';
  const lines = f.lines.filter((l) => Number(l.qty) > 0);
  if (!lines.length) return 'Give a quantity on at least one line';
  if (lines.some((l) => l.max !== undefined && Number(l.qty) > l.max)) return 'A line returns more than is still out on the issue';
  if (lines.some((l) => l.purpose === 'SCRAP' && !l.itemId)) return 'Choose the scrap item';
  return null;
}

export const returnActions = (user: PermissionHolder | null | undefined, d: Pick<IssueReturn, 'status' | 'lines'>) =>
  (Object.keys(ISSUE_ACT_LABEL) as IssueAct[]).filter((a) => !issueActionRefusal(d.status, a, 'Return', { finished: d.lines.some((l) => l.purpose === 'FINISHED') }) && can(user, perm('issue_return', a)));

export { ISSUE_STATUS_LABEL };
