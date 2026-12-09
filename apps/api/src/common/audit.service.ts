import { Global, Injectable, Module } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';

export interface AuditEntry {
  tenantId: string;
  userId?: string;
  action: string;
  entity: string;
  entityId?: string;
  before?: unknown;
  after?: unknown;
  /** Why: required for overrides and cancellations. */
  reason?: string;
}

/**
 * Writes sys_audit_log. Pass the transaction of the change (01_DECISIONS #32): the change and its audit row are
 * saved together or not at all. Rows are append-only; created_by and updated_by are the acting user.
 */
@Injectable()
export class AuditService {
  constructor(private prisma: PrismaService) {}

  async log(p: AuditEntry, db: Prisma.TransactionClient = this.prisma): Promise<{ id: string }> {
    return db.auditLog.create({
      data: {
        tenantId: p.tenantId,
        userId: p.userId,
        createdBy: p.userId,
        updatedBy: p.userId,
        action: p.action,
        entity: p.entity,
        entityId: p.entityId,
        before: p.before as Prisma.InputJsonValue | undefined,
        after: p.after as Prisma.InputJsonValue | undefined,
        reason: p.reason,
      },
    });
  }
}

/** One AuditService for the whole app. */
@Global()
@Module({ providers: [AuditService], exports: [AuditService] })
export class AuditCoreModule {}
