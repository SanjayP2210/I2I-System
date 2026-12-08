import { Body, Controller, Delete, Get, Injectable, NotFoundException, BadRequestException, Module, Param, Post, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsArray, IsInt, IsOptional, IsString } from 'class-validator';
import { ACTIONS, HIDEABLE_FIELDS, MODULES } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, CurrentUser, RequirePerm } from '../common/auth';
import { assertVersionMatched, versionBump } from '../common/versioning';

class RoleDto {
  @IsString() name: string;
  @IsOptional() @IsString() description?: string;
  /** Grid selections, e.g. ["mst.party.view", "ord.order.create"] */
  @IsArray() permissions: string[];
  @IsOptional() @IsArray() hiddenFields?: string[];
  /** Per-permission approval limits, e.g. {"ord.order.approve": 50000}. Missing = unlimited. */
  @IsOptional() approvalLimits?: Record<string, number>;
}
class UpdateRoleDto extends RoleDto {
  /** The rowVersion the client loaded; a mismatch means someone else saved first (409). */
  @IsInt() rowVersion: number;
}

const VALID = new Set(MODULES.flatMap((m) => m.resources.flatMap((r) => ACTIONS.map((a) => `${m.key}.${r.key}.${a}`))));

/** Error text for the first bad limit (not an Approve key, or not a non-negative amount with at most 2 decimals), else null. */
export function invalidApprovalLimit(limits: unknown): string | null {
  if (limits == null) return null;
  if (typeof limits !== 'object' || Array.isArray(limits)) return 'approvalLimits must be an object';
  for (const [key, v] of Object.entries(limits)) {
    if (!key.endsWith('.approve')) return `Approval limit set on ${key}, which is not an Approve permission`;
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

@Injectable()
export class RolesService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  catalog() { return { modules: MODULES, actions: ACTIONS, hideableFields: HIDEABLE_FIELDS }; }

  list(tenantId: string) {
    return this.prisma.role.findMany({
      where: { tenantId }, orderBy: { name: 'asc' },
      include: { permissions: true, hiddenFields: true, _count: { select: { users: true } } },
    });
  }

  private check(dto: RoleDto) {
    const bad = dto.permissions.filter((p) => !VALID.has(p));
    if (bad.length) throw new BadRequestException(`Unknown permissions: ${bad.join(', ')}`);
    const badFields = (dto.hiddenFields ?? []).filter((f) => !(HIDEABLE_FIELDS as readonly string[]).includes(f));
    if (badFields.length) throw new BadRequestException(`Unknown hidden fields: ${badFields.join(', ')}`);
    const badLimit = invalidApprovalLimit(dto.approvalLimits);
    if (badLimit) throw new BadRequestException(badLimit);
  }

  async create(u: AuthUser, dto: RoleDto) {
    this.check(dto);
    const role = await this.prisma.role.create({
      data: {
        tenantId: u.tenantId, name: dto.name, description: dto.description, createdBy: u.userId, updatedBy: u.userId,
        permissions: { create: this.permissionRows(u, dto) },
        hiddenFields: { create: this.hiddenRows(u, dto) },
      },
    });
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: 'role', entityId: role.id, after: dto });
    return role;
  }

  private permissionRows(u: AuthUser, dto: RoleDto) {
    return dto.permissions.map((permission) => ({
      tenantId: u.tenantId, permission, approvalLimit: dto.approvalLimits?.[permission] ?? null }));
  }

  private hiddenRows(u: AuthUser, dto: RoleDto) {
    return (dto.hiddenFields ?? []).map((field) => ({ tenantId: u.tenantId, field }));
  }

  async update(u: AuthUser, id: string, { rowVersion, ...dto }: UpdateRoleDto) {
    this.check(dto);
    const role = await this.prisma.role.findFirst({ where: { id, tenantId: u.tenantId }, include: { permissions: true } });
    if (!role) throw new NotFoundException();
    if (role.isSystem) throw new BadRequestException('System roles cannot be edited');
    await this.prisma.$transaction(async (tx) => {
      // Version check first: if someone else saved the role, nothing below runs.
      const res = await tx.role.updateMany({
        where: { id, tenantId: u.tenantId, rowVersion },
        data: { name: dto.name, description: dto.description, ...versionBump(u) },
      });
      assertVersionMatched(res.count);
      await tx.rolePermission.deleteMany({ where: { roleId: id } });
      await tx.roleHiddenField.deleteMany({ where: { roleId: id } });
      await tx.rolePermission.createMany({ data: this.permissionRows(u, dto).map((p) => ({ ...p, roleId: id })) });
      await tx.roleHiddenField.createMany({ data: this.hiddenRows(u, dto).map((h) => ({ ...h, roleId: id })) });
    });
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: 'role', entityId: id, before: role.permissions.map((p) => p.permission), after: dto });
    return { ok: true };
  }

  async remove(u: AuthUser, id: string) {
    const role = await this.prisma.role.findFirst({ where: { id, tenantId: u.tenantId }, include: { _count: { select: { users: true } } } });
    if (!role) throw new NotFoundException();
    if (role.isSystem) throw new BadRequestException('System roles cannot be deleted');
    if (role._count.users) throw new BadRequestException('Role is assigned to users');
    await this.prisma.role.delete({ where: { id } });
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'DELETE', entity: 'role', entityId: id });
    return { ok: true };
  }
}

@ApiTags('roles')
@Controller('roles')
export class RolesController {
  constructor(private svc: RolesService) {}
  @Get('catalog') @RequirePerm('sys.roles.view') catalog() { return this.svc.catalog(); }
  @Get() @RequirePerm('sys.roles.view') list(@CurrentUser() u: AuthUser) { return this.svc.list(u.tenantId); }
  @Post() @RequirePerm('sys.roles.create') create(@CurrentUser() u: AuthUser, @Body() d: RoleDto) { return this.svc.create(u, d); }
  @Put(':id') @RequirePerm('sys.roles.edit') update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() d: UpdateRoleDto) { return this.svc.update(u, id, d); }
  @Delete(':id') @RequirePerm('sys.roles.delete') remove(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.svc.remove(u, id); }
}

@Module({ providers: [RolesService, AuditService], controllers: [RolesController] })
export class RolesModule {}
