import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { AuthUser } from '../common/auth';
import { AuditService } from '../common/audit.service';

/** One step of a document's approval chain: the active rule of its type whose amount band holds the amount. */
export interface ChainStep { ruleId: string; step: number; roleId: string; roleName: string; minAmount: Prisma.Decimal; maxAmount: Prisma.Decimal | null }
/** A role of the approver that grants the document's approve permission, with its limit (null = any amount). */
export interface Grant { roleId: string; approvalLimit: Prisma.Decimal | null }

export type ApprovalDecision =
  /** The document is approved. step is null when its type has no rules for the amount (single-step approval). */
  | { outcome: 'APPROVED'; step: number | null }
  /** The amount is above this approver's limit: the document waits for the next step's role. */
  | { outcome: 'NEXT_STEP'; step: number; nextStep: number; nextRoleId: string; nextRoleName: string };

export interface ApprovalInput {
  chain: ChainStep[];
  /** The step the document is waiting at; default the first step of the chain. */
  atStep?: number | null;
  grants: Grant[];
  amount: Prisma.Decimal;
  permission: string;
  userId: string;
  entryUserId?: string | null;
  /** Users who approved earlier steps of this document: one person approves one step only. */
  approvedBy?: string[];
}

const money = (d: Prisma.Decimal) => d.toFixed(2);

/**
 * The maker-checker rule, shared by approve and reject: the user who entered a document (its entryUserId) may neither
 * approve nor reject it. No entry user recorded: no restriction (the same exception for both). Cancel is not covered:
 * the entry user may still cancel with a reason. Returns the refusal message, or null.
 */
export function makerCheckerRefusal(userId: string, entryUserId: string | null | undefined, action: 'approve' | 'reject'): string | null {
  return entryUserId && entryUserId === userId ? `You entered this document, so another user must ${action} it` : null;
}

/**
 * The approval rules, as a pure function (unit-tested in approval.spec.ts). Refuses (403) when the approver entered
 * the document (maker-checker) or approved an earlier step, holds no role granting the permission, or does not hold
 * the role of the step the document waits at. Within the approver's limit the document is approved; above it, it moves
 * to the next step of the chain, or is refused when there is none. With no chain, the limit alone decides.
 */
export function decideApproval(i: ApprovalInput): ApprovalDecision {
  const maker = makerCheckerRefusal(i.userId, i.entryUserId, 'approve');
  if (maker) throw new ForbiddenException({ code: 'MAKER_CHECKER', message: maker });
  if (i.approvedBy?.includes(i.userId)) throw new ForbiddenException({ code: 'MAKER_CHECKER', message: 'You approved an earlier step of this document, so another user must approve this one' });
  if (!i.grants.length) throw new ForbiddenException(`Missing permission ${i.permission}`);
  const limit = i.grants.some((g) => g.approvalLimit === null)
    ? null
    : i.grants.reduce((m, g) => (g.approvalLimit!.gt(m) ? g.approvalLimit! : m), i.grants[0].approvalLimit!);
  const within = limit === null || i.amount.lte(limit);
  const above = () => `Amount ${money(i.amount)} is above your approval limit of ${money(limit!)}`;

  if (!i.chain.length) {
    if (!within) throw new ForbiddenException({ code: 'ABOVE_LIMIT', message: `${above()}; it needs a higher role` });
    return { outcome: 'APPROVED', step: null };
  }
  const steps = [...i.chain].sort((a, b) => a.step - b.step);
  const at = i.atStep ?? steps[0].step;
  const idx = steps.findIndex((s) => s.step === at);
  if (idx < 0) throw new BadRequestException({ code: 'STEP_NOT_FOUND', message: `Step ${at} is not in this document's approval rules` });
  const current = steps[idx];
  if (!i.grants.some((g) => g.roleId === current.roleId)) {
    throw new ForbiddenException({ code: 'NOT_STEP_APPROVER', message: `Step ${current.step} is approved by the ${current.roleName} role` });
  }
  if (within) return { outcome: 'APPROVED', step: current.step };
  const next = steps[idx + 1];
  if (!next) throw new ForbiddenException({ code: 'ABOVE_LIMIT', message: `${above()} and no higher step is set: add one on the Approval Rules page` });
  return { outcome: 'NEXT_STEP', step: current.step, nextStep: next.step, nextRoleId: next.roleId, nextRoleName: next.roleName };
}

/**
 * The one place approvals are decided. Every document's approve action calls approve (or, for a single-step check,
 * assertCanApprove) before changing status. Limits come from Role Master (sys_role_permission.approval_limit), steps
 * from the Approval Rules page (sys_approval_rule), never from code.
 */
@Injectable()
export class ApprovalService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  /** The approval chain of a document type for an amount: active rules whose band holds it, of active roles, by step. */
  async chain(tenantId: string, docType: string, amount: number | string | Prisma.Decimal, db: Prisma.TransactionClient = this.prisma): Promise<ChainStep[]> {
    const value = new Prisma.Decimal(amount);
    const rules = await db.approvalRule.findMany({
      where: {
        tenantId, docType, isActive: true, minAmount: { lte: value },
        OR: [{ maxAmount: null }, { maxAmount: { gte: value } }],
        role: { tenantId, isActive: true },
      },
      orderBy: [{ step: 'asc' }, { minAmount: 'asc' }],
      include: { role: { select: { name: true } } },
    });
    return rules.map((r) => ({ ruleId: r.id, step: r.step, roleId: r.roleId, roleName: r.role.name, minAmount: r.minAmount, maxAmount: r.maxAmount }));
  }

  /** Who approves next: the first step after `afterStep` (or the first step), or null when the chain is done or empty. */
  async nextApprover(tenantId: string, docType: string, amount: number | string, afterStep?: number | null): Promise<ChainStep | null> {
    const steps = await this.chain(tenantId, docType, amount);
    return steps.find((s) => afterStep == null || s.step > afterStep) ?? null;
  }

  /** The user's roles granting an approve permission, with their limits (My work asks this once per document type). */
  grantsFor(u: AuthUser, permission: string): Promise<Grant[]> { return this.grants(u, permission, this.prisma); }

  private grants(u: AuthUser, permission: string, db: Prisma.TransactionClient): Promise<Grant[]> {
    return db.rolePermission.findMany({
      where: { tenantId: u.tenantId, permission, role: { tenantId: u.tenantId, isActive: true, users: { some: { userId: u.userId } } } },
      select: { roleId: true, approvalLimit: true },
    });
  }

  /**
   * Decides an approval of a document and audits the result: the decision in the document's transaction, a refusal
   * on its own (so it is kept when the caller's transaction rolls back).
   */
  async approve(u: AuthUser, doc: { docType: string; docId: string; amount: number | string; entryUserId?: string | null; atStep?: number | null; approvedBy?: string[] },
    tx?: Prisma.TransactionClient): Promise<ApprovalDecision> {
    const db = tx ?? this.prisma;
    const permission = `${doc.docType}.approve`;
    const amount = new Prisma.Decimal(doc.amount);
    const [chain, grants] = await Promise.all([this.chain(u.tenantId, doc.docType, amount, db), this.grants(u, permission, db)]);
    const base = { tenantId: u.tenantId, userId: u.userId, entity: doc.docType, entityId: doc.docId };
    let decision: ApprovalDecision;
    try {
      decision = decideApproval({ chain, atStep: doc.atStep, grants, amount, permission, userId: u.userId, entryUserId: doc.entryUserId, approvedBy: doc.approvedBy });
    } catch (e) {
      const reason = e instanceof ForbiddenException || e instanceof BadRequestException ? (e.getResponse() as { message?: string }).message ?? e.message : String(e);
      await this.audit.log({ ...base, action: 'APPROVE_REFUSED', after: { amount: money(amount), atStep: doc.atStep ?? null }, reason });
      throw e;
    }
    await this.audit.log({ ...base, action: decision.outcome === 'APPROVED' ? 'APPROVE' : 'APPROVE_STEP', after: { amount: money(amount), ...decision } }, db);
    return decision;
  }

  /**
   * Reject is refused to the document's entry user exactly as approve is (makerCheckerRefusal, MAKER_CHECKER 403).
   * The refusal is audited REJECT_REFUSED on its own connection, so it survives the caller's transaction rolling back.
   * Pass the same entryUserId the document passes to approve().
   */
  async assertCanReject(u: AuthUser, doc: { docType: string; docId: string; entryUserId?: string | null }): Promise<void> {
    const message = makerCheckerRefusal(u.userId, doc.entryUserId, 'reject');
    if (!message) return;
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'REJECT_REFUSED', entity: doc.docType, entityId: doc.docId, reason: 'the entry user cannot reject own document' });
    throw new ForbiddenException({ code: 'MAKER_CHECKER', message });
  }

  /**
   * Single-step check, kept for callers without a chain: refuses (403) when the approver entered the document, holds
   * no role granting `permission`, or every such role has a limit below `amount`. A role with no limit allows any amount.
   */
  async assertCanApprove(u: AuthUser, permission: string, amount: number | string, entryUserId?: string | null): Promise<void> {
    if (!permission.endsWith('.approve')) throw new Error(`${permission} is not an approve permission`);
    decideApproval({ chain: [], grants: await this.grants(u, permission, this.prisma), amount: new Prisma.Decimal(amount), permission, userId: u.userId, entryUserId });
  }
}
