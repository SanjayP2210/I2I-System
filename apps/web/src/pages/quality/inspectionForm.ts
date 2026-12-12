import { InspectionAction, inspectionActionRefusal, inspectionLineRefusal, InspectionStatus, inspectionSubjectRefusal, InspectionSubject } from '@erp/shared';
import { can, PermissionHolder } from '@/lib/permissions';

/** One parameter line as the form holds it. */
export interface InspectionLineForm { parameter: string; specification: string; value: string; result: 'PASS' | 'FAIL'; remarks: string }
export interface InspectionForm {
  docDate: string; shift: string; subject: InspectionSubject; itemId: string | null; process: string; machineId: string | null;
  jobCardId: string | null; prodOrderId: string | null; inspectorId: string | null; qty: string; remarks: string; lines: InspectionLineForm[];
}
export interface Inspection {
  id: string; rowVersion: number; docNo: string; docDate: string; shift: string; subject: InspectionSubject; itemId: string | null; process: string | null; machineId: string | null;
  jobCardId: string | null; prodOrderId: string | null; inspectorId: string; inspectorName: string | null; qty: string; result: 'PASS' | 'FAIL'; failedCount: number; remarks: string | null;
  status: InspectionStatus; reason: string | null; enteredBy: string | null; enteredByName: string | null; authByName: string | null; authAt: string | null; waitingFor: string | null;
  branch: { code: string; name: string }; item: { id: string; code: string; name: string } | null; machine: { id: string; model: string; name: string } | null;
  jobCard: { id: string; docNo: string } | null; prodOrder: { id: string; docNo: string } | null;
  lines: { parameter: string; specification: string | null; value: string | null; result: 'PASS' | 'FAIL'; remarks: string | null }[];
}

export const emptyLine = (): InspectionLineForm => ({ parameter: '', specification: '', value: '', result: 'PASS', remarks: '' });
export const emptyInspection = (today: string, jobCardId: string | null = null): InspectionForm => ({
  docDate: today, shift: 'GENERAL', subject: 'ITEM', itemId: null, process: '', machineId: null, jobCardId, prodOrderId: null, inspectorId: null, qty: '', remarks: '', lines: [emptyLine()],
});

export const toForm = (d: Inspection): InspectionForm => ({
  docDate: d.docDate.slice(0, 10), shift: d.shift, subject: d.subject, itemId: d.itemId, process: d.process ?? '', machineId: d.machineId, jobCardId: d.jobCardId,
  prodOrderId: d.jobCardId ? null : d.prodOrderId, inspectorId: d.inspectorId, qty: Number(d.qty) ? String(Number(d.qty)) : '', remarks: d.remarks ?? '',
  lines: d.lines.map((l) => ({ parameter: l.parameter, specification: l.specification ?? '', value: l.value ?? '', result: l.result, remarks: l.remarks ?? '' })),
});

/** The first thing wrong with the form, or null (the API checks the same rules). */
export function inspectionFormError(f: InspectionForm): string | null {
  const subject = inspectionSubjectRefusal({ subject: f.subject, itemId: f.itemId, process: f.process, machineId: f.machineId });
  if (subject) return subject;
  if (!f.lines.length) return 'Add at least one parameter';
  for (const [i, l] of f.lines.entries()) {
    const why = inspectionLineRefusal({ parameter: l.parameter, result: l.result, value: l.value });
    if (why) return `Line ${i + 1}: ${why}`;
  }
  return null;
}

/** The request body: only the subject's own field is sent; empty optional fields are left out. */
export function inspectionPayload(f: InspectionForm) {
  const opt = (v: string) => (v.trim() ? v.trim() : undefined);
  return {
    docDate: f.docDate, shift: f.shift, subject: f.subject,
    itemId: f.subject === 'ITEM' ? f.itemId : null, process: f.subject === 'PROCESS' ? f.process.trim() : null, machineId: f.subject === 'MACHINE' ? f.machineId : null,
    jobCardId: f.jobCardId, prodOrderId: f.jobCardId ? null : f.prodOrderId, ...(f.inspectorId ? { inspectorId: f.inspectorId } : {}),
    ...(f.qty ? { qty: Number(f.qty) } : {}), remarks: opt(f.remarks),
    lines: f.lines.map((l) => ({ parameter: l.parameter.trim(), specification: opt(l.specification), value: opt(l.value), result: l.result, remarks: opt(l.remarks) })),
  };
}

export const INSPECTION_ACT_LABEL: Record<Exclude<InspectionAction, 'edit'>, string> = { submit: 'Submit', approve: 'Approve', reject: 'Reject', cancel: 'Cancel' };

/** Actions the user may take now: the status allows it, the user holds the key, and the approver is not the inspector or entry user. */
export function inspectionActions(u: (PermissionHolder & { userId?: string }) | null, d: Pick<Inspection, 'status' | 'inspectorId' | 'enteredBy'>): Exclude<InspectionAction, 'edit'>[] {
  const out: Exclude<InspectionAction, 'edit'>[] = [];
  const mine = !!u?.userId && (u.userId === d.inspectorId || u.userId === d.enteredBy);
  if (can(u, 'qc.inspection.edit') && !inspectionActionRefusal(d.status, 'submit')) out.push('submit');
  if (can(u, 'qc.inspection.approve') && !mine && !inspectionActionRefusal(d.status, 'approve')) out.push('approve', 'reject');
  if (can(u, 'qc.inspection.cancel') && !inspectionActionRefusal(d.status, 'cancel')) out.push('cancel');
  return out;
}
