import { ForbiddenException, Global, Injectable, Module } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { AuthUser } from '../common/auth';

/**
 * The one place approvals are decided. Every document's approve action calls assertCanApprove before changing status.
 * Limits come from Role Master (sys_role_permission.approval_limit), never from code.
 */
@Injectable()
export class ApprovalService {
  constructor(private prisma: PrismaService) {}

  /**
   * Refuses (403) when:
   * - the approver entered the document (maker-checker), or
   * - none of the approver's active roles grants `permission`, or
   * - every role that grants it has a limit below `amount`.
   * A role that grants the permission with no limit (null) allows any amount. Admin is no exception: its limits
   * come from its role like any other (seeded with every Approve permission and no limit).
   */
  async assertCanApprove(u: AuthUser, permission: string, amount: number | string, entryUserId?: string | null): Promise<void> {
    if (!permission.endsWith('.approve')) throw new Error(`${permission} is not an approve permission`);
    if (entryUserId && entryUserId === u.userId) {
      throw new ForbiddenException('You entered this document, so another user must approve it');
    }
    const grants = await this.prisma.rolePermission.findMany({
      where: {
        tenantId: u.tenantId, permission,
        role: { tenantId: u.tenantId, isActive: true, users: { some: { userId: u.userId } } },
      },
      select: { approvalLimit: true },
    });
    if (!grants.length) throw new ForbiddenException(`Missing permission ${permission}`);
    if (grants.some((g) => g.approvalLimit === null)) return;
    const value = new Prisma.Decimal(amount);
    const highest = grants.reduce((m, g) => (g.approvalLimit!.gt(m) ? g.approvalLimit! : m), grants[0].approvalLimit!);
    if (value.gt(highest)) {
      throw new ForbiddenException(`Amount ${value.toFixed(2)} is above your approval limit of ${highest.toFixed(2)}; it needs a higher role`);
    }
  }
}

@Global()
@Module({ providers: [ApprovalService], exports: [ApprovalService] })
export class WorkflowModule {}
