import { Body, Controller, Delete, Get, Injectable, NotFoundException, BadRequestException, Module, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsArray, IsBoolean, IsInt, IsOptional, IsString } from 'class-validator';
import { ACTIONS, ADMIN_LOCKED_PERMISSIONS, ADMIN_ROLE, HIDEABLE_FIELDS, isKnownPermission, MODULES, withImpliedView } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, CurrentUser, RequirePerm } from '../common/auth';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, ListQuery, paging } from '../common/list';

class RoleDto {
  @IsString() name: string;
  @IsOptional() @IsString() description?: string;
  /** Grid selections, e.g. ["mst.party.view", "ord.order.create"]. Any action includes View: the server adds it. */
  @IsArray() permissions: string[];
  @IsOptional() @IsArray() hiddenFields?: string[];
  /** Per-permission approval limits, e.g. {"ord.order.approve": 50000}. Missing = unlimited. */
  @IsOptional() approvalLimits?: Record<string, number>;
  /** Sales scope (05): users whose every role has this see only parties where they or their reports are the marketing user. */
  @IsOptional() @IsBoolean() ownPartiesOnly?: boolean;
}
class UpdateRoleDto extends RoleDto {
  /** The rowVersion the client loaded; a mismatch means someone else saved first (409). */
  @IsInt() rowVersion: number;
}

/** Error text for the first bad limit (not an Approve key, or not a non-negative amount with at most 2 decimals), else null. */
export function invalidApprovalLimit(limits: unknown): string | null {
  if (limits == null) return null;
  if (typeof limits !== 'object' || Array.isArray(limits)) return 'approvalLimits must be an object';
  for (const [key, v] of Object.entries(limits)) {
    if (!key.endsWith('.approve')) return `Approval limit set on ${key}, which is not an Approve permission`;
    // The 1e13 cap keeps paise exact in a JS number; the column (numeric 18,2) holds more.
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || Math.abs(v * 100 - Math.round(v * 100)) > 1e-6 || v >= 1e13) {
      return `Approval limit for ${key} must be an amount of 0 or more with at most 2 decimals`;
    }
  }
  return null;
}

/** True if the amount is within the role's configured limit (null limit = unlimited). */
export function withinApprovalLimit(limit: number | null | undefined, amount: number): boolean {
  return limit == null || amount <= limit;
}

/** The locked Admin rights missing from a permission set (01_DECISIONS #26). */
export function missingAdminRights(permissions: readonly string[]): string[] {
  return ADMIN_LOCKED_PERMISSIONS.filter((k) => !permissions.includes(k));
}

@Injectable()
export class RolesService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  catalog() {
    return { modules: MODULES, actions: ACTIONS, hideableFields: HIDEABLE_FIELDS, adminLockedPermissions: ADMIN_LOCKED_PERMISSIONS };
  }

  private readonly include = { permissions: true, hiddenFields: true, _count: { select: { users: true } } } as const;

  async list(tenantId: string, q: ListQuery) {
    const p = paging(q);
    const where = { tenantId, ...(q.q ? { name: { contains: q.q, mode: 'insensitive' as const } } : {}) };
    const [items, total] = await Promise.all([
      this.prisma.role.findMany({ where, orderBy: { name: 'asc' }, include: this.include, take: p.take, skip: p.skip }),
      this.prisma.role.count({ where }),
    ]);
    return listPage(items, total, p);
  }

  async get(tenantId: string, id: string) {
    const role = await this.prisma.role.findFirst({ where: { id, tenantId }, include: this.include });
    if (!role) throw new NotFoundException();
    return role;
  }

  /** Validates the grid and returns its permissions with View added wherever another action is ticked. */
  private check(dto: RoleDto): string[] {
    const bad = dto.permissions.filter((p) => typeof p !== 'string' || !isKnownPermission(p));
    if (bad.length) throw new BadRequestException({ code: 'UNKNOWN_PERMISSION', message: `Unknown permissions: ${bad.join(', ')}` });
    const badFields = (dto.hiddenFields ?? []).filter((f) => !(HIDEABLE_FIELDS as readonly string[]).includes(f));
    if (badFields.length) throw new BadRequestException(`Unknown hidden fields: ${badFields.join(', ')}`);
    const badLimit = invalidApprovalLimit(dto.approvalLimits);
    if (badLimit) throw new BadRequestException(badLimit);
    return withImpliedView(dto.permissions);
  }

  async create(u: AuthUser, dto: RoleDto) {
    const permissions = this.check(dto);
    return this.prisma.$transaction(async (tx) => {
      const role = await tx.role.create({
        data: {
          tenantId: u.tenantId, name: dto.name, description: dto.description, ownPartiesOnly: dto.ownPartiesOnly ?? false, createdBy: u.userId, updatedBy: u.userId,
          permissions: { create: this.permissionRows(u, permissions, dto) },
          hiddenFields: { create: this.hiddenRows(u, dto) },
        },
      });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: 'role', entityId: role.id, after: { ...dto, permissions } }, tx);
      return role;
    });
  }

  private permissionRows(u: AuthUser, permissions: string[], dto: RoleDto) {
    return permissions.map((permission) => ({
      tenantId: u.tenantId, permission, approvalLimit: dto.approvalLimits?.[permission] ?? null, createdBy: u.userId, updatedBy: u.userId }));
  }

  private hiddenRows(u: AuthUser, dto: RoleDto) {
    return (dto.hiddenFields ?? []).map((field) => ({ tenantId: u.tenantId, field, createdBy: u.userId, updatedBy: u.userId }));
  }

  /** Every role is editable, seeded ones included; the Admin role keeps its locked rights. */
  async update(u: AuthUser, id: string, { rowVersion, ...dto }: UpdateRoleDto) {
    const permissions = this.check(dto);
    const role = await this.prisma.role.findFirst({ where: { id, tenantId: u.tenantId }, include: { permissions: true } });
    if (!role) throw new NotFoundException();
    if (role.key === ADMIN_ROLE) {
      const missing = missingAdminRights(permissions);
      if (missing.length) {
        throw new BadRequestException({ code: 'ADMIN_RIGHTS_LOCKED', message: `The Admin role always keeps ${missing.join(' and ')}, so the company can always manage users and roles` });
      }
    }
    await this.prisma.$transaction(async (tx) => {
      // Version check first: if someone else saved the role, nothing below runs.
      const res = await tx.role.updateMany({
        where: { id, tenantId: u.tenantId, rowVersion },
        data: { name: dto.name, description: dto.description, ...(dto.ownPartiesOnly !== undefined ? { ownPartiesOnly: dto.ownPartiesOnly } : {}), ...versionBump(u) },
      });
      assertVersionMatched(res.count);
      await tx.rolePermission.deleteMany({ where: { roleId: id } });
      await tx.roleHiddenField.deleteMany({ where: { roleId: id } });
      await tx.rolePermission.createMany({ data: this.permissionRows(u, permissions, dto).map((p) => ({ ...p, roleId: id })) });
      await tx.roleHiddenField.createMany({ data: this.hiddenRows(u, dto).map((h) => ({ ...h, roleId: id })) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: 'role', entityId: id, before: role.permissions.map((p) => p.permission), after: { ...dto, permissions } }, tx);
    });
    return { ok: true };
  }

  async remove(u: AuthUser, id: string) {
    const role = await this.prisma.role.findFirst({ where: { id, tenantId: u.tenantId }, include: { _count: { select: { users: true } } } });
    if (!role) throw new NotFoundException();
    if (role.isSystem) throw new BadRequestException({ code: 'SEEDED_ROLE', message: 'Seeded roles cannot be deleted' });
    if (role._count.users) throw new BadRequestException({ code: 'ROLE_IN_USE', message: 'Role is assigned to users' });
    await this.prisma.$transaction(async (tx) => {
      await tx.role.delete({ where: { tenantId: u.tenantId, id } });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'DELETE', entity: 'role', entityId: id, before: { name: role.name } }, tx);
    });
    return { ok: true };
  }
}

@ApiTags('roles')
@Controller('roles')
export class RolesController {
  constructor(private svc: RolesService) {}
  @Get('catalog') @RequirePerm('sys.role.view') catalog() { return this.svc.catalog(); }
  @Get() @RequirePerm('sys.role.view') list(@CurrentUser() u: AuthUser, @Query() q: ListQuery) { return this.svc.list(u.tenantId, q); }
  @Get(':id') @RequirePerm('sys.role.view') get(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u.tenantId, id); }
  @Post() @RequirePerm('sys.role.create') create(@CurrentUser() u: AuthUser, @Body() d: RoleDto) { return this.svc.create(u, d); }
  @Put(':id') @RequirePerm('sys.role.edit') update(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateRoleDto) { return this.svc.update(u, id, d); }
  @Delete(':id') @RequirePerm('sys.role.delete') remove(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.remove(u, id); }
}

@Module({ providers: [RolesService], controllers: [RolesController] })
export class RolesModule {}
