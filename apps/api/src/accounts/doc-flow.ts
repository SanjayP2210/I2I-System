import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AccDocAction, accDocActionRefusal, AccDocStatus } from '@erp/shared';
import { AuditService } from '../common/audit.service';
import { AuthUser } from '../common/auth';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { ApprovalService } from '../workflow/approval.service';
import { fail } from './posting.service';

type Tx = Prisma.TransactionClient;
export type FlowAction = 'submit' | 'approve' | 'reject' | 'cancel';

/** The columns every 4b accounting document shares (DR, SB, AU, RJ, CN with Approval Rules). */
export interface FlowRow { id: string; status: string; enteredBy: string | null; approvalStep: number | null; approverIds: string[]; docNo: string | null }

export interface FlowSpec<T extends FlowRow> {
  docType: string;
  label: string;
  /** updateMany of the document's table (rowVersion and status are added to the where). */
  update: (tx: Tx, where: Record<string, unknown>, data: Record<string, unknown>) => Promise<{ count: number }>;
  /** The Approval Rules amount. */
  amount: (row: T) => string;
  /** Checks before a submit or an approval (for example the three-way match). */
  check?: (tx: Tx, row: T) => Promise<void>;
  /** The last approval: number it, post it; returns the columns to set (docNo, voucherId, ...). */
  post: (tx: Tx, row: T, now: Date) => Promise<Record<string, unknown>>;
  /** Cancelling a posted document: reverse it (refused when not allowed). */
  cancelPosted?: (tx: Tx, row: T, reason: string) => Promise<void>;
  /** Cancelling one not posted yet (release planned allocations). */
  cancelOpen?: (tx: Tx, row: T) => Promise<void>;
}

/** Audits and refuses an action the status does not allow (INVALID_STATUS, audited STATUS_REFUSED). */
export async function refuseStatus(audit: AuditService, u: AuthUser, docType: string, label: string, row: { id: string; status: string }, action: AccDocAction) {
  const why = accDocActionRefusal(label, row.status as AccDocStatus, action);
  if (!why) return;
  await audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'STATUS_REFUSED', entity: docType, entityId: row.id, before: { status: row.status }, after: { action }, reason: why });
  throw fail('INVALID_STATUS', why);
}

/**
 * Submit, approve (Approval Rules steps and limits, maker-checker; the last approval posts), reject and cancel (both
 * with a reason) of a 4b document, in the caller's transaction: rowVersion on every change (409 when stale), audited.
 */
export async function runFlow<T extends FlowRow>(tx: Tx, audit: AuditService, approvals: ApprovalService, u: AuthUser, before: T, action: FlowAction, dto: { rowVersion: number; reason?: string }, spec: FlowSpec<T>) {
  await refuseStatus(audit, u, spec.docType, spec.label, before, action);
  const reason = dto.reason?.trim() || null;
  if ((action === 'reject' || action === 'cancel') && !reason) {
    throw new BadRequestException({ code: 'REASON_REQUIRED', message: `Give a reason to ${action} the ${spec.label.toLowerCase()}`, fieldErrors: [{ field: 'reason', message: 'Required' }] });
  }
  const now = new Date();
  let data: Record<string, unknown> = {};
  let auditAction = action.toUpperCase();
  const save = async (d: Record<string, unknown>) => {
    const res = await spec.update(tx, { id: before.id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: before.status }, { ...d, ...versionBump(u) });
    assertVersionMatched(res.count);
  };
  switch (action) {
    case 'submit': {
      await spec.check?.(tx, before);
      const first = await approvals.nextApprover(u.tenantId, spec.docType, spec.amount(before));
      data = { status: 'SB', enteredBy: u.userId, submittedAt: now, approvalStep: first?.step ?? null, approverIds: [], reason: null };
      await save(data);
      break;
    }
    case 'approve': {
      const d = await approvals.approve(u, { docType: spec.docType, docId: before.id, amount: spec.amount(before), entryUserId: before.enteredBy, atStep: before.approvalStep, approvedBy: before.approverIds }, tx);
      const approverIds = [...before.approverIds, u.userId];
      if (d.outcome !== 'APPROVED') { data = { approvalStep: d.nextStep, approverIds }; auditAction = 'NEXT_STEP'; await save(data); break; }
      await spec.check?.(tx, before);
      // Claim the row first (rowVersion), so two approvers never post twice.
      await save({ approverIds });
      const posted = await spec.post(tx, before, now);
      data = { status: 'AU', authBy: u.userId, authAt: now, reason: null, ...posted };
      const res = await spec.update(tx, { id: before.id, tenantId: u.tenantId }, { ...data, updatedBy: u.userId });
      assertVersionMatched(res.count);
      auditAction = 'POST';
      break;
    }
    case 'reject':
      await approvals.assertCanReject(u, { docType: spec.docType, docId: before.id, entryUserId: before.enteredBy });
      data = { status: 'RJ', reason }; await save(data); break;
    case 'cancel': {
      if (before.status === 'AU') {
        if (!spec.cancelPosted) throw fail('INVALID_STATUS', `${spec.label} is posted and locked: it cannot be cancelled`);
        data = { status: 'CN', reason };
        await save(data);
        await spec.cancelPosted(tx, before, reason!);
      } else {
        data = { status: 'CN', reason };
        await save(data);
        await spec.cancelOpen?.(tx, before);
      }
      break;
    }
  }
  await audit.log({
    tenantId: u.tenantId, userId: u.userId, action: auditAction, entity: spec.docType, entityId: before.id,
    before: { status: before.status }, after: { status: data.status ?? before.status, ...(data.docNo ? { docNo: data.docNo } : {}), ...(data.approvalStep ? { approvalStep: data.approvalStep } : {}) }, reason: reason ?? undefined,
  }, tx);
}
