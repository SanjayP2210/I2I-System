import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DEFAULT_SETTINGS, isUsableMaster, MasterApprovalStatus, masterDecisionRefusal, masterStatusOnSave, TenantSettings } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser } from '../common/auth';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { ApprovalService } from '../workflow/approval.service';
import { PartyLedgerService } from './party-ledger';

/** The masters under maker-checker, with the approval rules' document type (Approval Rules page, gap 3). */
export const APPROVAL_MASTERS = { party: 'mst.party', item: 'mst.item', ledger: 'mst.ledger' } as const;
export type MasterKind = keyof typeof APPROVAL_MASTERS;

type Row = { id: string; approvalStatus: string; enteredBy: string | null; approvedBy: string | null; isActive: boolean };
/** The Prisma delegate of a master, typed only as far as these generic steps need. */
type Delegate = {
  findFirst(a: object): Promise<Row | null>;
  updateMany(a: object): Promise<{ count: number }>;
};
const delegate = (db: Prisma.TransactionClient, kind: MasterKind) => db[kind] as unknown as Delegate;

/**
 * Master approval (05_ROLES_PERMISSIONS): with the company setting masterApprovalRequired on, a new or changed party,
 * item or ledger is submitted, and another user approves it through ApprovalService (maker-checker, Role Master limits,
 * Approval Rules steps) or rejects it with a reason. Off (the default), every save is approved, as before.
 */
@Injectable()
export class MasterApprovalService {
  constructor(private prisma: PrismaService, private audit: AuditService, private approvals: ApprovalService, private partyLedgers: PartyLedgerService) {}

  async approvalOn(db: Prisma.TransactionClient, tenantId: string): Promise<boolean> {
    const t = await db.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } });
    return ({ ...DEFAULT_SETTINGS, ...(t.settings as Partial<TenantSettings>) }).masterApprovalRequired;
  }

  /** Approval fields of a save: the status masterStatusOnSave gives, the user as the maker, no approver yet. */
  async stamp(db: Prisma.TransactionClient, u: AuthUser, draft?: boolean) {
    const approvalStatus = masterStatusOnSave({ approvalOn: await this.approvalOn(db, u.tenantId), draft });
    return { approvalStatus, enteredBy: u.userId, approvedBy: null, approvedAt: null, rejectReason: null };
  }

  /** Adds the names of the maker and the checker, for lists and forms. */
  async withNames<T extends { enteredBy: string | null; approvedBy: string | null }>(tenantId: string, rows: T[]) {
    const ids = [...new Set(rows.flatMap((r) => [r.enteredBy, r.approvedBy]).filter((x): x is string => !!x))];
    const users = ids.length ? await this.prisma.user.findMany({ where: { tenantId, id: { in: ids } }, select: { id: true, fullName: true } }) : [];
    const name = (id: string | null) => (id ? users.find((x) => x.id === id)?.fullName ?? null : null);
    return rows.map((r) => ({ ...r, enteredByName: name(r.enteredBy), approvedByName: name(r.approvedBy) }));
  }

  private async load(tx: Prisma.TransactionClient, u: AuthUser, kind: MasterKind, id: string) {
    const row = await delegate(tx, kind).findFirst({ where: { id, tenantId: u.tenantId } });
    if (!row) throw new NotFoundException();
    return row;
  }

  private refuse(r: { code: string; message: string }): never {
    throw r.code === 'MAKER_CHECKER' ? new ForbiddenException(r) : new BadRequestException(r);
  }

  /** Approves a submitted master. ApprovalService refuses the maker and a user without the step's role, and audits. */
  approve(u: AuthUser, kind: MasterKind, id: string, rowVersion: number) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, kind, id);
      const refusal = masterDecisionRefusal({ status: before.approvalStatus as MasterApprovalStatus, enteredBy: null, userId: u.userId });
      if (refusal) this.refuse(refusal);
      // A master has no amount: within any limit, so the first step's role approves it in one step.
      const decision = await this.approvals.approve(u, { docType: APPROVAL_MASTERS[kind], docId: id, amount: 0, entryUserId: before.enteredBy }, tx);
      if (decision.outcome !== 'APPROVED') throw new BadRequestException({ code: 'NOT_APPROVED', message: 'The approval rules need another step for this master' });
      const res = await delegate(tx, kind).updateMany({
        where: { id, tenantId: u.tenantId, rowVersion, approvalStatus: 'SUBMITTED' },
        data: { approvalStatus: 'APPROVED', approvedBy: u.userId, approvedAt: new Date(), rejectReason: null, ...versionBump(u) },
      });
      assertVersionMatched(res.count);
      // 4a: an approved customer party gets its own ledger when it has none.
      if (kind === 'party') await this.partyLedgers.ensure(tx, u.tenantId, u.userId, id);
      return { id, approvalStatus: 'APPROVED' as const };
    });
  }

  /** Rejects a submitted master with a reason; the maker may change it, which submits it again. */
  reject(u: AuthUser, kind: MasterKind, id: string, rowVersion: number, reason: string) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, kind, id);
      const refusal = masterDecisionRefusal({ status: before.approvalStatus as MasterApprovalStatus, enteredBy: before.enteredBy, userId: u.userId, reject: true, reason });
      if (refusal) {
        await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'REJECT_REFUSED', entity: APPROVAL_MASTERS[kind], entityId: id, reason: refusal.message });
        this.refuse(refusal);
      }
      const res = await delegate(tx, kind).updateMany({
        where: { id, tenantId: u.tenantId, rowVersion, approvalStatus: 'SUBMITTED' },
        data: { approvalStatus: 'REJECTED', approvedBy: u.userId, approvedAt: new Date(), rejectReason: reason.trim(), ...versionBump(u) },
      });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'REJECT', entity: APPROVAL_MASTERS[kind], entityId: id, before: { approvalStatus: before.approvalStatus }, after: { approvalStatus: 'REJECTED' }, reason: reason.trim() }, tx);
      return { id, approvalStatus: 'REJECTED' as const };
    });
  }

  /**
   * For documents (Phase 2): refuses a master that is not approved and active (400 MASTER_NOT_APPROVED), or that is
   * not the company's (404). Pass the document's transaction.
   */
  async assertUsable(db: Prisma.TransactionClient, kind: MasterKind, tenantId: string, id: string): Promise<void> {
    const row = await delegate(db, kind).findFirst({ where: { id, tenantId } });
    if (!row) throw new NotFoundException(`${kind} not found`);
    if (!isUsableMaster(row)) {
      throw new BadRequestException({ code: 'MASTER_NOT_APPROVED', message: `This ${kind} is ${row.isActive ? 'not approved yet' : 'inactive'}: only approved, active masters can be used on documents` });
    }
  }
}
