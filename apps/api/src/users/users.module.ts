import { BadRequestException, Body, Controller, Get, Injectable, Module, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsArray, IsBoolean, IsInt, IsOptional, IsString, MinLength } from 'class-validator';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, CurrentUser, RequirePerm } from '../common/auth';
import { assertVersionMatched, versionBump } from '../common/versioning';

class CreateUserDto {
  @IsString() username: string;
  @IsString() fullName: string;
  @IsOptional() @IsString() email?: string;
  @IsString() @MinLength(8) password: string;
  @IsArray() roleIds: string[];
}
class UpdateUserDto {
  @IsOptional() @IsString() fullName?: string;
  @IsOptional() @IsString() email?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsString() @MinLength(8) password?: string;
  @IsOptional() @IsArray() roleIds?: string[];
  /** The rowVersion the client loaded; a mismatch means someone else saved first (409). */
  @IsInt() rowVersion: number;
}

const SAFE = { id: true, username: true, fullName: true, email: true, isActive: true, rowVersion: true, roles: { select: { role: { select: { id: true, name: true } } } } } as const;

@Injectable()
export class UsersService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  list(tenantId: string) { return this.prisma.user.findMany({ where: { tenantId }, select: SAFE, orderBy: { username: 'asc' } }); }

  /** Role ids come from the request body: every one must belong to the caller's tenant. Returns them de-duplicated. */
  private async rolesInTenant(tenantId: string, roleIds: string[]): Promise<string[]> {
    const ids = [...new Set(roleIds)];
    const found = await this.prisma.role.count({ where: { tenantId, id: { in: ids } } });
    if (found !== ids.length) throw new NotFoundException('Role not found');
    return ids;
  }

  async create(u: AuthUser, dto: CreateUserDto) {
    const roleIds = await this.rolesInTenant(u.tenantId, dto.roleIds);
    const user = await this.prisma.user.create({
      data: {
        tenantId: u.tenantId, username: dto.username, fullName: dto.fullName, email: dto.email,
        passwordHash: await bcrypt.hash(dto.password, 10), createdBy: u.userId, updatedBy: u.userId,
        roles: { create: roleIds.map((roleId) => ({ roleId })) },
      },
      select: SAFE,
    });
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: 'user', entityId: user.id, after: { username: dto.username, roleIds } });
    return user;
  }

  async update(u: AuthUser, id: string, { rowVersion, ...dto }: UpdateUserDto) {
    const existing = await this.prisma.user.findFirst({ where: { id, tenantId: u.tenantId }, select: SAFE });
    if (!existing) throw new NotFoundException();
    // Stops an administrator locking themselves (and possibly the company) out.
    if (id === u.userId && dto.isActive === false) throw new BadRequestException('You cannot deactivate your own account');
    const roleIds = dto.roleIds && (await this.rolesInTenant(u.tenantId, dto.roleIds));
    const passwordHash = dto.password ? await bcrypt.hash(dto.password, 10) : undefined;
    await this.prisma.$transaction(async (tx) => {
      // Version check first: if someone else saved the user, nothing below runs.
      const res = await tx.user.updateMany({
        where: { id, tenantId: u.tenantId, rowVersion },
        data: { fullName: dto.fullName, email: dto.email, isActive: dto.isActive, passwordHash, ...versionBump(u) },
      });
      assertVersionMatched(res.count);
      if (roleIds) {
        await tx.userRole.deleteMany({ where: { userId: id } });
        await tx.userRole.createMany({ data: roleIds.map((roleId) => ({ userId: id, roleId })) });
      }
      // Deactivation or a password reset signs the user out everywhere: their refresh tokens stop working.
      // (Access tokens are already refused on the next request by AuthGuard, which re-reads the user.)
      if (dto.isActive === false || passwordHash) {
        await tx.userDevice.updateMany({ where: { userId: id, tenantId: u.tenantId, revokedAt: null }, data: { revokedAt: new Date(), updatedBy: u.userId } });
      }
    });
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: 'user', entityId: id, before: existing, after: { ...dto, roleIds, password: dto.password ? '***' : undefined } });
    return this.prisma.user.findFirstOrThrow({ where: { id, tenantId: u.tenantId }, select: SAFE });
  }
}

@ApiTags('users')
@Controller('users')
export class UsersController {
  constructor(private svc: UsersService) {}
  @Get() @RequirePerm('sys.users.view') list(@CurrentUser() u: AuthUser) { return this.svc.list(u.tenantId); }
  @Post() @RequirePerm('sys.users.create') create(@CurrentUser() u: AuthUser, @Body() d: CreateUserDto) { return this.svc.create(u, d); }
  @Put(':id') @RequirePerm('sys.users.edit') update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() d: UpdateUserDto) { return this.svc.update(u, id, d); }
}

@Module({ providers: [UsersService, AuditService], controllers: [UsersController] })
export class UsersModule {}
