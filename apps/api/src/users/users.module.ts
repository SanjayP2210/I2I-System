import { BadRequestException, Body, Controller, Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ArrayMinSize, IsArray, IsBoolean, IsInt, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import * as bcrypt from 'bcryptjs';
import { Prisma } from '@prisma/client';
import { ADMIN_ROLE } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, CurrentUser, RequirePerm } from '../common/auth';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, ListQuery, paging } from '../common/list';
import { assertPasswordAllowed } from '../common/password';

class CreateUserDto {
  @IsString() username: string;
  @IsString() fullName: string;
  @IsOptional() @IsString() email?: string;
  /** Password policy: the company's minimum length, not the username, not a common password (400 WEAK_PASSWORD). */
  @IsString() @MinLength(8, { message: 'Use at least 8 characters' }) @MaxLength(200) password: string;
  @IsArray() roleIds: string[];
  /** Branches the user works in (sys_user_branch); at least one, or the user cannot sign in. */
  @IsArray() @ArrayMinSize(1, { message: 'Give the user at least one branch' }) @IsUUID('all', { each: true }) branchIds: string[];
  /** Reporting head (08 User Master): Sales' own-party scope covers a user and everyone reporting to them. */
  @IsOptional() @IsUUID() reportsToId?: string | null;
}
class UpdateUserDto {
  @IsOptional() @IsString() fullName?: string;
  @IsOptional() @IsString() email?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsString() @MinLength(8, { message: 'Use at least 8 characters' }) @MaxLength(200) password?: string;
  @IsOptional() @IsArray() roleIds?: string[];
  @IsOptional() @IsArray() @ArrayMinSize(1, { message: 'Give the user at least one branch' }) @IsUUID('all', { each: true }) branchIds?: string[];
  @IsOptional() @IsUUID() reportsToId?: string | null;
  /** The rowVersion the client loaded; a mismatch means someone else saved first (409). */
  @IsInt() rowVersion: number;
}

const SAFE = { id: true, username: true, fullName: true, email: true, isActive: true, lockedUntil: true, reportsToId: true, reportsTo: { select: { id: true, fullName: true } }, rowVersion: true, roles: { select: { role: { select: { id: true, name: true } } } }, branches: { select: { branch: { select: { id: true, code: true, name: true } } } } } as const;

/**
 * Never zero active Admins (01_DECISIONS #27). Call inside the transaction that changes a user, after the change.
 * The lock on the company's Admin role row makes concurrent user changes wait for each other, so two people cannot
 * each remove "the other" last Admin at the same time.
 */
export async function lockAdminRole(tx: Prisma.TransactionClient, tenantId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "sys_role" WHERE "tenant_id" = ${tenantId}::uuid AND "key" = ${ADMIN_ROLE} FOR UPDATE`;
}
export async function assertAnAdminRemains(tx: Prisma.TransactionClient, tenantId: string): Promise<void> {
  const admins = await tx.user.count({
    where: { tenantId, isActive: true, roles: { some: { role: { tenantId, key: ADMIN_ROLE, isActive: true } } } },
  });
  if (admins === 0) throw new BadRequestException({ code: 'LAST_ADMIN', message: 'The company must keep at least one active user with the Admin role' });
}

@Injectable()
export class UsersService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  async list(tenantId: string, q: ListQuery) {
    const p = paging(q);
    const where = { tenantId, ...(q.q ? { OR: [{ username: { contains: q.q, mode: 'insensitive' as const } }, { fullName: { contains: q.q, mode: 'insensitive' as const } }] } : {}) };
    const [items, total] = await Promise.all([
      this.prisma.user.findMany({ where, select: SAFE, orderBy: { username: 'asc' }, take: p.take, skip: p.skip }),
      this.prisma.user.count({ where }),
    ]);
    return listPage(items, total, p);
  }

  async get(tenantId: string, id: string) {
    const user = await this.prisma.user.findFirst({ where: { id, tenantId }, select: SAFE });
    if (!user) throw new NotFoundException();
    return user;
  }

  /** Role ids come from the request body: every one must belong to the caller's tenant. Returns them de-duplicated. */
  private async rolesInTenant(tenantId: string, roleIds: string[]): Promise<string[]> {
    const ids = [...new Set(roleIds)];
    const found = await this.prisma.role.count({ where: { tenantId, id: { in: ids } } });
    if (found !== ids.length) throw new NotFoundException('Role not found');
    return ids;
  }

  /** Branch ids come from the request body: every one must be a branch of the caller's tenant. */
  private async branchesInTenant(tenantId: string, branchIds: string[]): Promise<string[]> {
    const ids = [...new Set(branchIds)];
    const found = await this.prisma.branch.count({ where: { tenantId, id: { in: ids } } });
    if (found !== ids.length) throw new NotFoundException('Branch not found');
    return ids;
  }

  /**
   * The reporting head must be a user of the same company (404 otherwise) and may not be the user or anyone reporting
   * to them, so the reporting tree has no loops (400 REPORTING_LOOP).
   */
  private async checkReportsTo(tenantId: string, userId: string | null, headId: string) {
    if (!(await this.prisma.user.count({ where: { id: headId, tenantId } }))) throw new NotFoundException('Reporting head not found');
    if (!userId) return;
    const below = await this.prisma.$queryRaw<{ id: string }[]>`
      WITH RECURSIVE tree AS (
        SELECT "id" FROM "sys_user" WHERE "id" = ${userId}::uuid
        UNION
        SELECT c."id" FROM "sys_user" c JOIN tree ON c."reports_to_id" = tree."id" WHERE c."tenant_id" = ${tenantId}::uuid
      ) SELECT "id"::text AS "id" FROM tree`;
    if (below.some((r) => r.id === headId)) {
      throw new BadRequestException({ code: 'REPORTING_LOOP', message: 'A user cannot report to themselves or to someone who reports to them', fieldErrors: [{ field: 'reportsToId', message: 'Would make a loop' }] });
    }
  }

  async create(u: AuthUser, dto: CreateUserDto) {
    const roleIds = await this.rolesInTenant(u.tenantId, dto.roleIds);
    const branchIds = await this.branchesInTenant(u.tenantId, dto.branchIds);
    if (dto.reportsToId) await this.checkReportsTo(u.tenantId, null, dto.reportsToId);
    await assertPasswordAllowed(this.prisma, u.tenantId, dto.username, dto.password);
    const passwordHash = await bcrypt.hash(dto.password, 10);
    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
      data: {
        tenantId: u.tenantId, username: dto.username, fullName: dto.fullName, email: dto.email,
        passwordHash, reportsToId: dto.reportsToId ?? null, createdBy: u.userId, updatedBy: u.userId,
        roles: { create: roleIds.map((roleId) => ({ roleId, tenantId: u.tenantId, createdBy: u.userId, updatedBy: u.userId })) },
        branches: { create: branchIds.map((branchId) => ({ branchId, tenantId: u.tenantId, createdBy: u.userId, updatedBy: u.userId })) },
      },
      select: SAFE,
      });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: 'user', entityId: user.id, after: { username: dto.username, fullName: dto.fullName, roleIds, branchIds } }, tx);
      return user;
    });
  }

  async update(u: AuthUser, id: string, { rowVersion, ...dto }: UpdateUserDto) {
    const existing = await this.prisma.user.findFirst({ where: { id, tenantId: u.tenantId }, select: SAFE });
    if (!existing) throw new NotFoundException();
    // Stops an administrator locking themselves (and possibly the company) out.
    if (id === u.userId && dto.isActive === false) throw new BadRequestException({ code: 'SELF_DEACTIVATION', message: 'You cannot deactivate your own account' });
    const roleIds = dto.roleIds && (await this.rolesInTenant(u.tenantId, dto.roleIds));
    const branchIds = dto.branchIds && (await this.branchesInTenant(u.tenantId, dto.branchIds));
    if (dto.reportsToId) await this.checkReportsTo(u.tenantId, id, dto.reportsToId);
    if (dto.password) await assertPasswordAllowed(this.prisma, u.tenantId, existing.username, dto.password);
    const passwordHash = dto.password ? await bcrypt.hash(dto.password, 10) : undefined;
    return this.prisma.$transaction(async (tx) => {
      await lockAdminRole(tx, u.tenantId);
      // Version check first: if someone else saved the user, nothing below runs.
      const res = await tx.user.updateMany({
        where: { id, tenantId: u.tenantId, rowVersion },
        // A password reset also lifts a sign-in lock (too many failed attempts).
        data: { fullName: dto.fullName, email: dto.email, isActive: dto.isActive, passwordHash, ...(dto.reportsToId !== undefined ? { reportsToId: dto.reportsToId } : {}), ...(passwordHash ? { failedLogins: 0, lockedUntil: null } : {}), ...versionBump(u) },
      });
      assertVersionMatched(res.count);
      if (roleIds) {
        await tx.userRole.deleteMany({ where: { userId: id } });
        await tx.userRole.createMany({ data: roleIds.map((roleId) => ({ userId: id, roleId, tenantId: u.tenantId, createdBy: u.userId, updatedBy: u.userId })) });
      }
      // Branch access applies on the user's next request, like roles (AuthGuard re-reads it).
      if (branchIds) {
        await tx.userBranch.deleteMany({ where: { userId: id, tenantId: u.tenantId } });
        await tx.userBranch.createMany({ data: branchIds.map((branchId) => ({ userId: id, branchId, tenantId: u.tenantId, createdBy: u.userId, updatedBy: u.userId })) });
      }
      // Deactivation or a password reset signs the user out everywhere: their refresh tokens stop working.
      // (Access tokens are already refused on the next request by AuthGuard, which re-reads the user.)
      if (dto.isActive === false || passwordHash) {
        await tx.userDevice.updateMany({ where: { userId: id, tenantId: u.tenantId, revokedAt: null }, data: { revokedAt: new Date(), updatedBy: u.userId } });
      }
      // Deactivating a user or taking the Admin role away must leave someone who can manage the company.
      await assertAnAdminRemains(tx, u.tenantId);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: 'user', entityId: id, before: existing, after: { ...dto, roleIds, branchIds, password: dto.password ? '***' : undefined } }, tx);
      return tx.user.findFirstOrThrow({ where: { id, tenantId: u.tenantId }, select: SAFE });
    });
  }
}

@ApiTags('users')
@Controller('users')
export class UsersController {
  constructor(private svc: UsersService) {}
  @Get() @RequirePerm('sys.user.view') list(@CurrentUser() u: AuthUser, @Query() q: ListQuery) { return this.svc.list(u.tenantId, q); }
  @Get(':id') @RequirePerm('sys.user.view') get(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u.tenantId, id); }
  @Post() @RequirePerm('sys.user.create') create(@CurrentUser() u: AuthUser, @Body() d: CreateUserDto) { return this.svc.create(u, d); }
  @Put(':id') @RequirePerm('sys.user.edit') update(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateUserDto) { return this.svc.update(u, id, d); }
}

@Module({ providers: [UsersService], controllers: [UsersController] })
export class UsersModule {}
