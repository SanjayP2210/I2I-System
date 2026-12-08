import { Injectable } from '@nestjs/common';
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

/** Writes sys_audit_log. Rows are append-only; created_by and updated_by are the acting user. */
@Injectable()
export class AuditService {
  constructor(private prisma: PrismaService) {}

  log(p: AuditEntry) {
    return this.prisma.auditLog.create({
      data: {
        tenantId: p.tenantId,
        userId: p.userId,
        createdBy: p.userId,
        updatedBy: p.userId,
        action: p.action,
        entity: p.entity,
        entityId: p.entityId,
        before: p.before as any,
        after: p.after as any,
        reason: p.reason,
      },
    });
  }
}
