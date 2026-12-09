import { Controller, Get, Injectable, Module, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsDateString, IsOptional, IsString } from 'class-validator';
import { PrismaService } from '../prisma.service';
import { AuthUser, CurrentUser, RequirePerm } from '../common/auth';
import { listPage, ListQuery, paging } from '../common/list';

class AuditQuery extends ListQuery {
  @IsOptional() @IsString() entity?: string;
  @IsOptional() @IsString() entityId?: string;
  @IsOptional() @IsString() action?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}

/** Audit log list. The before and after snapshots lose the viewer's hidden fields in HiddenFieldsInterceptor. */
@Injectable()
export class AuditQueryService {
  constructor(private prisma: PrismaService) {}

  async list(u: AuthUser, q: AuditQuery) {
    const p = paging(q, 50);
    const where = {
      tenantId: u.tenantId,
      ...(q.entity ? { entity: q.entity } : {}),
      ...(q.entityId ? { entityId: q.entityId } : {}),
      ...(q.action ? { action: q.action } : {}),
      ...(q.from || q.to ? { createdAt: { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(q.to) } : {}) } } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, take: p.take, skip: p.skip }),
      this.prisma.auditLog.count({ where }),
    ]);
    const userIds = [...new Set(rows.map((r) => r.userId).filter((x): x is string => !!x))];
    const users = await this.prisma.user.findMany({ where: { tenantId: u.tenantId, id: { in: userIds } }, select: { id: true, username: true } });
    const names = new Map(users.map((x) => [x.id, x.username]));
    return listPage(rows.map((r) => ({ ...r, username: r.userId ? names.get(r.userId) ?? null : null })), total, p);
  }
}

@ApiTags('audit')
@Controller('audit')
export class AuditController {
  constructor(private svc: AuditQueryService) {}
  @Get() @RequirePerm('sys.audit.view') list(@CurrentUser() u: AuthUser, @Query() q: AuditQuery) { return this.svc.list(u, q); }
}

@Module({ providers: [AuditQueryService], controllers: [AuditController] })
export class AuditModule {}
