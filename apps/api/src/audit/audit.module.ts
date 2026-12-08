import { Controller, Get, Injectable, Module, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDateString, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { PrismaService } from '../prisma.service';
import { AuthUser, CurrentUser, RequirePerm } from '../common/auth';
import { HiddenFieldsService, stripHidden } from '../common/hidden-fields';

class AuditQuery {
  @IsOptional() @IsString() entity?: string;
  @IsOptional() @IsString() entityId?: string;
  @IsOptional() @IsString() action?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize?: number;
}

/** Removes the viewer's hidden fields from a before/after snapshot (object, or array of rows). */
function scrub(v: unknown, hidden: ReadonlySet<string>): unknown {
  if (!hidden.size || v == null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map((x) => scrub(x, hidden));
  return stripHidden(v as object, hidden);
}

@Injectable()
export class AuditQueryService {
  constructor(private prisma: PrismaService, private hiddenFields: HiddenFieldsService) {}

  async list(u: AuthUser, q: AuditQuery) {
    const pageSize = q.pageSize ?? 50;
    const where = {
      tenantId: u.tenantId,
      ...(q.entity ? { entity: q.entity } : {}),
      ...(q.entityId ? { entityId: q.entityId } : {}),
      ...(q.action ? { action: q.action } : {}),
      ...(q.from || q.to ? { createdAt: { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(q.to) } : {}) } } : {}),
    };
    const [rows, total, hidden] = await Promise.all([
      this.prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, take: pageSize, skip: ((q.page ?? 1) - 1) * pageSize }),
      this.prisma.auditLog.count({ where }),
      this.hiddenFields.forUser(u),
    ]);
    const userIds = [...new Set(rows.map((r) => r.userId).filter((x): x is string => !!x))];
    const users = await this.prisma.user.findMany({ where: { tenantId: u.tenantId, id: { in: userIds } }, select: { id: true, username: true } });
    const names = new Map(users.map((x) => [x.id, x.username]));
    return {
      rows: rows.map((r) => ({ ...r, username: r.userId ? names.get(r.userId) ?? null : null, before: scrub(r.before, hidden), after: scrub(r.after, hidden) })),
      total,
    };
  }
}

@ApiTags('audit')
@Controller('audit')
export class AuditController {
  constructor(private svc: AuditQueryService) {}
  @Get() @RequirePerm('sys.audit.view') list(@CurrentUser() u: AuthUser, @Query() q: AuditQuery) { return this.svc.list(u, q); }
}

@Module({ providers: [AuditQueryService, HiddenFieldsService], controllers: [AuditController] })
export class AuditModule {}
