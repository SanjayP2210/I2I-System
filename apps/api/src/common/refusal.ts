import type { AuditEntry, AuditService } from './audit.service';

/**
 * Audits a refusal and throws it. The audit entry is written on its own connection, never with the caller's
 * transaction client: the refusal rolls that transaction back, and the entry must survive it (as ApprovalService and
 * every `refuse()` helper do). Use it for maker-checker, status and permission refusals inside a transaction.
 */
export async function refuseAudited(audit: Pick<AuditService, 'log'>, entry: AuditEntry, error: Error): Promise<never> {
  await audit.log(entry);
  throw error;
}
