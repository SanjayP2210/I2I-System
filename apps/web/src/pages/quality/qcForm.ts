import { qcInspected, qcInwardActionRefusal, QcInwardStatus, qcLineRefusal, rejectionMemoActionRefusal, RejectionMemoStatus } from '@erp/shared';
import { can, PermissionHolder } from '@/lib/permissions';

export interface Ref { id: string; code: string; name: string }

// ---------------------------------------------------------------- QC inward (GAM)

export interface QcLine {
  id: string; seq: number; grnLineId: string; itemId: string; stockType: string; grnQty: string; inspectedQty: string; acceptedQty: string; rejectedQty: string;
  rejectionReasonId: string | null; locationId: string | null; rate?: string; remarks: string | null; qcPending: number;
  item: Ref; uom: { code: string }; location: { id: string; code: string } | null; rejectionReason: Ref | null;
}
export interface QcInward {
  id: string; rowVersion: number; docNo: string; docDate: string; status: QcInwardStatus; grnId: string; vendorId: string; godownId: string; rejectedLocationId: string | null;
  refNo: string | null; refDate: string | null; remarks: string | null; totalQty: string; totalAccepted: string; totalRejected: string; totalValue?: string; reason: string | null;
  qcBy: string | null; authBy: string | null; authAt: string | null; qcByName: string | null; authByName: string | null; waitingFor: string | null;
  branch: Ref; vendor: Ref; grn: { id: string; docNo: string; docDate: string; refNo: string | null }; godown: Ref; rejectedLocation: Ref | null;
  rejectionMemos: { id: string; docNo: string; status: string; qty: string; qcInwardLineId: string }[]; lines: QcLine[];
}
export type QcInwardRow = Omit<QcInward, 'lines' | 'branch' | 'rejectedLocation' | 'rejectionMemos' | 'waitingFor'>;

/** What the form starts from: a GRN's lines still waiting for QC and its godown's rejected-stock locations. */
export interface FromGrn {
  grnId: string; grnNo: string; grnDate: string; refNo: string | null; vendor: Ref; godown: Ref; rejectedLocations: Ref[];
  lines: { grnLineId: string; seq: number; item: Ref; uom: string; location: { id: string; code: string } | null; grnQty: number; qcAcceptedQty: number; qcRejectedQty: number; waiting: number }[];
}

export interface QcFormLine { grnLineId: string; label: string; waiting: number; acceptedQty: string; rejectedQty: string; rejectionReasonId: string; remarks: string }
export interface QcForm { docDate: string; grnId: string; rejectedLocationId: string; refNo: string; refDate: string; remarks: string; lines: QcFormLine[] }

export const emptyQcForm = (grnId = '', today = new Date().toISOString().slice(0, 10)): QcForm => ({ docDate: today, grnId, rejectedLocationId: '', refNo: '', refDate: '', remarks: '', lines: [] });

/**
 * Lines of a new GAM from the GRN: every line waiting, accepting all of it by default (QC changes what it rejects).
 * Editing a GAM keeps its own quantities; `waiting` already leaves this GAM out.
 */
export function linesFromGrn(f: QcForm, g: FromGrn, own?: QcInward): QcForm {
  const lines = g.lines.map((l): QcFormLine => {
    const mine = own?.lines.find((x) => x.grnLineId === l.grnLineId);
    return {
      grnLineId: l.grnLineId, label: `${l.item.code} · ${l.item.name}`, waiting: l.waiting,
      acceptedQty: mine ? String(Number(mine.acceptedQty)) : String(l.waiting), rejectedQty: mine ? String(Number(mine.rejectedQty)) : '0',
      rejectionReasonId: mine?.rejectionReasonId ?? '', remarks: mine?.remarks ?? '',
    };
  });
  const firstRejected = g.rejectedLocations[0]?.id ?? '';
  return { ...f, grnId: g.grnId, lines, rejectedLocationId: f.rejectedLocationId || firstRejected };
}

export const formFromQc = (d: QcInward): QcForm => ({
  docDate: d.docDate.slice(0, 10), grnId: d.grnId, rejectedLocationId: d.rejectedLocationId ?? '', refNo: d.refNo ?? '', refDate: d.refDate?.slice(0, 10) ?? '', remarks: d.remarks ?? '', lines: [],
});

const n = (v: string) => Number(v) || 0;
/** Lines left at zero are not inspected now (they stay on QC hold) and are left out. */
export const inspectedLines = (f: QcForm) => f.lines.filter((l) => qcInspected(n(l.acceptedQty), n(l.rejectedQty)) > 0);

export function qcBody(f: QcForm, rowVersion?: number) {
  const lines = inspectedLines(f);
  return {
    docDate: f.docDate, grnId: f.grnId, rejectedLocationId: lines.some((l) => n(l.rejectedQty) > 0) ? f.rejectedLocationId || null : null,
    refNo: f.refNo.trim() || undefined, refDate: f.refDate || undefined, remarks: f.remarks.trim() || undefined,
    lines: lines.map((l) => ({ grnLineId: l.grnLineId, acceptedQty: n(l.acceptedQty), rejectedQty: n(l.rejectedQty), rejectionReasonId: n(l.rejectedQty) > 0 ? l.rejectionReasonId || null : null, remarks: l.remarks.trim() || undefined })),
    ...(rowVersion !== undefined ? { rowVersion } : {}),
  };
}

/** Why the form cannot be saved yet, or null (the same rules the server checks). */
export function qcFormProblem(f: QcForm): string | null {
  if (!f.grnId) return 'Choose the GRN to inspect';
  const lines = inspectedLines(f);
  if (!lines.length) return 'Accept or reject some quantity on at least one line';
  for (const [i, l] of f.lines.entries()) {
    if (!qcInspected(n(l.acceptedQty), n(l.rejectedQty))) continue;
    const why = qcLineRefusal({ acceptedQty: n(l.acceptedQty), rejectedQty: n(l.rejectedQty), reasonId: l.rejectionReasonId || null, waiting: l.waiting });
    if (why) return `Line ${i + 1}: ${why}`;
  }
  if (lines.some((l) => n(l.rejectedQty) > 0) && !f.rejectedLocationId) return 'Choose the rejected-stock location for the rejected goods';
  return null;
}

export type QcAct = 'submit' | 'approve' | 'reject' | 'cancel';
export const QC_ACT_LABEL: Record<QcAct, string> = { submit: 'Submit for approval (QC By)', approve: 'Approve (Auth By)', reject: 'Reject', cancel: 'Cancel' };
const qcPerm = (a: QcAct) => `qc.inward.${a === 'submit' ? 'edit' : a === 'reject' ? 'approve' : a}`;
export const qcActions = (user: PermissionHolder | null | undefined, d: Pick<QcInward, 'status' | 'rejectionMemos'>) =>
  (Object.keys(QC_ACT_LABEL) as QcAct[]).filter((a) => !qcInwardActionRefusal(d.status, a) && can(user, qcPerm(a)));

// ---------------------------------------------------------------- rejection memo

export interface RejectionMemo {
  id: string; rowVersion: number; docNo: string; docDate: string; status: RejectionMemoStatus; qty: string; rate?: string; amount?: string; returnedQty: string; reopenedQty: string;
  reopenReason: string | null; reopenedAt: string | null; reopenedByName: string | null; remarks: string | null; reason: string | null; pendingReturn: number; poLineId: string | null;
  rejectionReasonId: string; enteredByName: string | null; authByName: string | null; authAt: string | null; waitingFor: string | null;
  vendor: Ref; item: Ref; godown: Ref; location: Ref | null; rejectionReason: Ref; branch: Ref; qcInward: { id: string; docNo: string; docDate: string };
  grnLine: { id: string; seq: number; doc: { id: string; docNo: string } };
  poLine: { id: string; seq: number; qty: string; grnQty: string; reopenedQty: string; doc: { id: string; docNo: string; status: string } } | null;
  gatePasses: { id: string; docNo: string; docDate: string; status: string; totalQty: string }[];
}
export type RejectionMemoRow = Pick<RejectionMemo, 'id' | 'docNo' | 'docDate' | 'status' | 'qty' | 'returnedQty' | 'reopenedQty' | 'pendingReturn' | 'vendor' | 'item'> & {
  rejectionReason: { code: string; name: string }; qcInward: { id: string; docNo: string };
};

export type MemoAct = 'submit' | 'approve' | 'reject';
export const MEMO_ACT_LABEL: Record<MemoAct, string> = { submit: 'Submit for approval', approve: 'Approve', reject: 'Reject' };
const memoPerm = (a: MemoAct) => `qc.rejection_memo.${a === 'submit' ? 'edit' : 'approve'}`;
export const memoActions = (user: PermissionHolder | null | undefined, d: Pick<RejectionMemo, 'status'>) =>
  (Object.keys(MEMO_ACT_LABEL) as MemoAct[]).filter((a) => !rejectionMemoActionRefusal(d.status, a) && can(user, memoPerm(a)));
/** The return gate pass (Stores: sto.gate_pass.create) while goods are still to go back. */
export const canReturn = (user: PermissionHolder | null | undefined, d: Pick<RejectionMemo, 'status' | 'pendingReturn'>) =>
  can(user, 'sto.gate_pass.create') && !rejectionMemoActionRefusal(d.status, 'return', { pendingReturn: d.pendingReturn });
/** The buyer's reopen on the PO (purchase right), once per memo, only for goods received against a PO. */
export const canReopen = (user: PermissionHolder | null | undefined, d: Pick<RejectionMemo, 'status' | 'poLineId' | 'reopenedQty'>) =>
  can(user, 'pur.po.edit') && !rejectionMemoActionRefusal(d.status, 'reopen', { hasPo: !!d.poLineId, reopened: Number(d.reopenedQty) > 0 });
