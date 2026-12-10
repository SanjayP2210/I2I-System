/** Master approval rules (05_ROLES_PERMISSIONS). Pure, shared by the API and the web app; unit-tested in apps/api/src/masters/master-approval.spec.ts. */

export const MASTER_APPROVAL_STATUSES = ['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED'] as const;
export type MasterApprovalStatus = (typeof MASTER_APPROVAL_STATUSES)[number];
export const MASTER_APPROVAL_LABELS: Record<MasterApprovalStatus, string> = {
  DRAFT: 'Draft', SUBMITTED: 'Waiting for approval', APPROVED: 'Approved', REJECTED: 'Rejected',
};

/**
 * The status a save gives a master (party, item, ledger). With master approval off, every save is approved, as before.
 * With it on, a save is submitted for approval, or kept as a draft when asked; a change to an approved master is
 * submitted again, so it waits for a fresh approval.
 */
export function masterStatusOnSave(p: { approvalOn: boolean; draft?: boolean }): MasterApprovalStatus {
  if (!p.approvalOn) return 'APPROVED';
  return p.draft ? 'DRAFT' : 'SUBMITTED';
}

/**
 * Whether a user may approve or reject a master: it must be waiting (SUBMITTED), and the approver must differ from the
 * user who entered or last changed it (maker-checker). Returns the refusal, or null. A reject needs a reason.
 */
export function masterDecisionRefusal(p: { status: MasterApprovalStatus; enteredBy: string | null; userId: string; reject?: boolean; reason?: string | null }):
  { code: string; message: string } | null {
  if (p.status !== 'SUBMITTED') return { code: 'NOT_SUBMITTED', message: `Only a master waiting for approval can be approved or rejected; this one is ${MASTER_APPROVAL_LABELS[p.status].toLowerCase()}` };
  if (p.enteredBy && p.enteredBy === p.userId) return { code: 'MAKER_CHECKER', message: 'You entered or last changed this master, so another user must approve it' };
  if (p.reject && !(p.reason ?? '').trim()) return { code: 'REASON_REQUIRED', message: 'Give a reason for the rejection' };
  return null;
}

/** Only approved, active masters may be picked on documents. */
export const isUsableMaster = (m: { approvalStatus: string; isActive: boolean }): boolean => m.approvalStatus === 'APPROVED' && m.isActive;
