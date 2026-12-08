import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma.service';

@Injectable()
export class AuditService {
  constructor(private prisma: PrismaService) {}

  log(p: { tenantId: string; userId?: string; action: string; entity: string; entityId?: string; before?: unknown; after?: unknown }) {
    return this.prisma.auditLog.create({
      data: {
        tenantId: p.tenantId,
        userId: p.userId,
        action: p.action,
        entity: p.entity,
        entityId: p.entityId,
        before: p.before as any,
        after: p.after as any,
      },
    });
  }
}
