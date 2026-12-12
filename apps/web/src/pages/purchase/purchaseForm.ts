import {
  IndentAction, indentActionRefusal, IndentSource, IndentStatus, RequisitionAction, requisitionActionRefusal, RequisitionStatus, ShortageStatus,
} from '@erp/shared';
import { can, PermissionHolder } from '@/lib/permissions';

export interface Ref { id: string; code: string; name: string }
export interface DocRef { id: string; docNo: string }

// ---------------------------------------------------------------- shortage

export interface ShortageRow {
  key: string; source: 'SHORTAGE' | 'MIN_STOCK'; itemId: string; orderId: string | null; prodOrderId: string | null;
  required: number; stock: number; onOrder: number; onIndent: number; shortage: number; status: ShortageStatus; statusLabel: string;
  minQty?: number; maxQty?: number;
  orderNo: string | null; orderDate: string | null; deliveryDate: string | null; partyName: string | null; prodOrderNo: string | null; productCode: string | null;
  itemCode: string; itemName: string; uom: string | null; rate?: number; value?: number;
}

/** Lines picked for Raise indent: only short lines; the quantity typed (blank: the whole shortage), never above it. */
export function raiseBody(picked: ReadonlyMap<string, string>, rows: readonly Pick<ShortageRow, 'key' | 'shortage'>[], department?: string) {
  const lines = [...picked.entries()].flatMap(([key, typed]) => {
    const row = rows.find((r) => r.key === key);
    if (!row || row.shortage <= 0) return [];
    const qty = typed.trim() === '' ? undefined : Number(typed);
    return [{ key, ...(qty !== undefined ? { qty } : {}) }];
  });
  return { lines, ...(department ? { department } : {}) };
}

/** Why the picked lines cannot be raised yet, or null. */
export function raiseProblem(picked: ReadonlyMap<string, string>, rows: readonly Pick<ShortageRow, 'key' | 'shortage' | 'itemCode'>[]): string | null {
  if (!picked.size) return 'Tick the short lines to indent';
  for (const [key, typed] of picked) {
    const row = rows.find((r) => r.key === key);
    if (!row) continue;
    if (typed.trim() === '') continue;
    const q = Number(typed);
    if (!(q > 0)) return `${row.itemCode}: the quantity must be more than zero`;
    if (q > row.shortage) return `${row.itemCode}: at most ${row.shortage} is short`;
  }
  return null;
}

// ---------------------------------------------------------------- indent

export interface IndentLine {
  id: string; seq: number; itemId: string; uomId: string; qty: string; poQty: string; stockQty: string; minQty: string; maxQty: string; rate?: string;
  requiredDate: string | null; source: IndentSource; newPart: boolean; requisitionLineId: string | null; remarks: string | null;
  item: Ref & { approvalStatus: string }; uom: { id: string; code: string };
}
export interface Indent {
  id: string; rowVersion: number; docNo: string; docDate: string; status: IndentStatus; department: string; revision: number;
  orderId: string | null; prodOrderId: string | null; requisitionId: string | null; machineDetails: string | null; manualReason: string | null; remarks: string | null; reason: string | null;
  totalQty: string; totalValue?: string; approvalStep: number | null; enteredByName: string | null; authByName: string | null; createdByName: string | null; authAt: string | null;
  revisions?: { revision: number; at: string; totalQty: string }[];
  branch: Ref; order: (DocRef & { party: { name: string } }) | null; prodOrder: DocRef | null; requisition: DocRef | null; lines: IndentLine[];
}
export type IndentRow = Omit<Indent, 'lines' | 'branch' | 'requisition' | 'order'> & { order: DocRef | null; _count: { lines: number } };

/** One line as typed: an item, or a new part code (name, unit, group and type) on a manual line. */
export interface IndentFormLine {
  itemId: string; qty: string; requiredDate: string; remarks: string; source: IndentSource; requisitionLineId: string | null;
  newPart: boolean; newName: string; newUomId: string; newGroup: string; newType: string; newCode: string;
}
export interface IndentForm {
  docDate: string; department: string; orderId: string; prodOrderId: string; machineDetails: string; manualReason: string; remarks: string; lines: IndentFormLine[];
}

export const emptyIndentLine = (): IndentFormLine => ({ itemId: '', qty: '', requiredDate: '', remarks: '', source: 'MANUAL', requisitionLineId: null, newPart: false, newName: '', newUomId: '', newGroup: '', newType: '', newCode: '' });
export const emptyIndentForm = (today = new Date().toISOString().slice(0, 10)): IndentForm => ({
  docDate: today, department: 'PRODUCTION', orderId: '', prodOrderId: '', machineDetails: '', manualReason: '', remarks: '', lines: [emptyIndentLine()],
});

export const formFromIndent = (d: Indent): IndentForm => ({
  docDate: d.docDate.slice(0, 10), department: d.department, orderId: d.orderId ?? '', prodOrderId: d.prodOrderId ?? '', machineDetails: d.machineDetails ?? '',
  manualReason: d.manualReason ?? '', remarks: d.remarks ?? '',
  lines: d.lines.map((l) => ({
    ...emptyIndentLine(), itemId: l.itemId, qty: String(Number(l.qty)), requiredDate: l.requiredDate?.slice(0, 10) ?? '', remarks: l.remarks ?? '', source: l.source,
    requisitionLineId: l.requisitionLineId,
  })),
});

const filled = (l: IndentFormLine) => Number(l.qty) > 0 && (l.newPart ? !!l.newName.trim() && !!l.newUomId : !!l.itemId);

/** The body for the API: complete lines only; a new part code goes as newPart, the rest by item. */
export function indentBody(f: IndentForm, rowVersion?: number) {
  const lines = f.lines.filter(filled).map((l) => ({
    ...(l.newPart
      ? { newPart: { name: l.newName.trim(), uomId: l.newUomId, ...(l.newCode.trim() ? { code: l.newCode.trim() } : {}), ...(l.newGroup.trim() ? { itemGroup: l.newGroup.trim() } : {}), ...(l.newType.trim() ? { itemType: l.newType.trim() } : {}) } }
      : { itemId: l.itemId }),
    qty: Number(l.qty), source: l.newPart ? 'MANUAL' : l.source,
    ...(l.requiredDate ? { requiredDate: l.requiredDate } : {}),
    ...(l.requisitionLineId ? { requisitionLineId: l.requisitionLineId } : {}),
    ...(l.remarks.trim() ? { remarks: l.remarks.trim() } : {}),
  }));
  return {
    docDate: f.docDate, department: f.department, orderId: f.orderId || null, prodOrderId: f.prodOrderId || null,
    ...(f.machineDetails.trim() ? { machineDetails: f.machineDetails.trim() } : {}),
    ...(f.manualReason.trim() ? { manualReason: f.manualReason.trim() } : {}),
    ...(f.remarks.trim() ? { remarks: f.remarks.trim() } : {}),
    lines, ...(rowVersion !== undefined ? { rowVersion } : {}),
  };
}

/** Why the form cannot be saved yet, or null. Manual lines need the reason and the order (the server checks the parts). */
export function indentFormProblem(f: IndentForm): string | null {
  if (!f.lines.some(filled)) return 'Add at least one line with an item (or a new part) and a quantity';
  const manual = f.lines.filter(filled).some((l) => l.source === 'MANUAL' || l.newPart);
  if (manual && !f.manualReason.trim()) return 'Say why the parts are indented by hand';
  if (manual && !f.orderId) return 'A manual indent is for the customised parts of an order: choose the order';
  return null;
}

export type IndentAct = Exclude<IndentAction, 'edit'>;
export const INDENT_ACT_LABEL: Record<IndentAct, string> = { submit: 'Submit for approval', approve: 'Approve', reject: 'Reject', cancel: 'Cancel', revise: 'Revise' };
const INDENT_PERM: Record<IndentAct, string> = { submit: 'pur.indent.edit', approve: 'pur.indent.approve', reject: 'pur.indent.approve', cancel: 'pur.indent.cancel', revise: 'pur.indent.edit' };
export const indentActions = (user: PermissionHolder | null | undefined, status: IndentStatus) =>
  (Object.keys(INDENT_ACT_LABEL) as IndentAct[]).filter((a) => !indentActionRefusal(status, a) && can(user, INDENT_PERM[a]));

// ---------------------------------------------------------------- requisition

export interface RequisitionLine {
  id: string; seq: number; itemId: string; qty: string; stockQty: string; issuedQty: string; freeStock: number; requiredDate: string | null; remarks: string | null;
  item: Ref; uom: { code: string };
}
export interface Requisition {
  id: string; rowVersion: number; docNo: string; docDate: string; requiredDate: string | null; status: RequisitionStatus; department: string | null;
  godownId: string | null; orderId: string | null; prodOrderId: string | null; jobCardId: string | null; jobCardNo: string | null; remarks: string | null; reason: string | null; enteredByName: string | null;
  godown: Ref | null; order: DocRef | null; prodOrder: DocRef | null; jobCard: DocRef | null; lines: RequisitionLine[];
  indents: (DocRef & { status: IndentStatus })[]; issues: { id: string; docNo: string | null; status: string; createdAt: string }[];
}
export type RequisitionRow = Omit<Requisition, 'lines' | 'indents' | 'issues' | 'enteredByName' | 'godown'> & { godown: { code: string } | null; _count: { lines: number } };

export interface RequisitionFormLine { itemId: string; qty: string; requiredDate: string; remarks: string }
export interface RequisitionForm {
  docDate: string; requiredDate: string; godownId: string; department: string; orderId: string; prodOrderId: string; jobCardId: string; jobCardNo: string; remarks: string; lines: RequisitionFormLine[];
}
export const emptyRequisitionLine = (): RequisitionFormLine => ({ itemId: '', qty: '', requiredDate: '', remarks: '' });
export const emptyRequisitionForm = (today = new Date().toISOString().slice(0, 10)): RequisitionForm => ({
  docDate: today, requiredDate: '', godownId: '', department: 'Production', orderId: '', prodOrderId: '', jobCardId: '', jobCardNo: '', remarks: '', lines: [emptyRequisitionLine()],
});
export const formFromRequisition = (d: Requisition): RequisitionForm => ({
  docDate: d.docDate.slice(0, 10), requiredDate: d.requiredDate?.slice(0, 10) ?? '', godownId: d.godownId ?? '', department: d.department ?? '', orderId: d.orderId ?? '',
  prodOrderId: d.prodOrderId ?? '', jobCardId: d.jobCardId ?? '', jobCardNo: d.jobCardId ? '' : d.jobCardNo ?? '', remarks: d.remarks ?? '',
  lines: d.lines.map((l) => ({ itemId: l.itemId, qty: String(Number(l.qty)), requiredDate: l.requiredDate?.slice(0, 10) ?? '', remarks: l.remarks ?? '' })),
});

export function requisitionBody(f: RequisitionForm, rowVersion?: number) {
  const opt = (k: string, v: string) => (v.trim() ? { [k]: v.trim() } : {});
  return {
    docDate: f.docDate, ...opt('requiredDate', f.requiredDate), godownId: f.godownId || null, ...opt('department', f.department),
    orderId: f.orderId || null, prodOrderId: f.prodOrderId || null, ...opt('jobCardId', f.jobCardId), ...(f.jobCardId ? {} : opt('jobCardNo', f.jobCardNo)), ...opt('remarks', f.remarks),
    lines: f.lines.filter((l) => l.itemId && Number(l.qty) > 0).map((l) => ({ itemId: l.itemId, qty: Number(l.qty), ...opt('requiredDate', l.requiredDate), ...opt('remarks', l.remarks) })),
    ...(rowVersion !== undefined ? { rowVersion } : {}),
  };
}

export function requisitionFormProblem(f: RequisitionForm): string | null {
  if (!f.lines.some((l) => l.itemId && Number(l.qty) > 0)) return 'Add at least one line with an item and a quantity';
  if (!f.orderId && !f.prodOrderId && !f.jobCardId && !f.jobCardNo.trim()) return 'Say what the material is for: a production order, an order or a job card';
  return null;
}

export type RequisitionAct = Exclude<RequisitionAction, 'edit'>;
export const REQUISITION_ACT_LABEL: Record<RequisitionAct, string> = { submit: 'Send to Stores', issue: 'Issue', indent: 'Indent', close: 'Close', cancel: 'Cancel' };
const REQ_PERM: Record<RequisitionAct, string> = { submit: 'sto.requisition.edit', issue: 'sto.issue.create', indent: 'pur.indent.create', close: 'sto.requisition.edit', cancel: 'sto.requisition.cancel' };
export const requisitionActions = (user: PermissionHolder | null | undefined, status: RequisitionStatus) =>
  (Object.keys(REQUISITION_ACT_LABEL) as RequisitionAct[]).filter((a) => !requisitionActionRefusal(status, a) && can(user, REQ_PERM[a]));
