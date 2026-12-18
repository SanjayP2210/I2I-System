import {
  BadRequestException, Body, Controller, ForbiddenException, Get, Global, HttpCode, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { Prisma } from '@prisma/client';
import { DEFAULT_SETTINGS, deviceAtSignIn, DeviceStatus, TenantSettings } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, CurrentUser, RequirePerm } from '../common/auth';
import { listPage, ListQuery, paging } from '../common/list';
import { assertVersionMatched, versionBump } from '../common/versioning';

class DeviceListQuery extends ListQuery { @IsOptional() @IsIn(['REQUESTED', 'APPROVED', 'BLOCKED']) status?: DeviceStatus; }
class RenameDto { @IsString() @MinLength(1) @MaxLength(100) name: string; @IsInt() rowVersion: number; }
class DecideDto { @IsInt() rowVersion: number; @IsOptional() @IsString() @MaxLength(300) reason?: string; }

const USER = { select: { id: true, username: true, fullName: true } } as const;
const SELECT = {
  id: true, tenantId: true, userId: true, name: true, userAgent: true, status: true, lastSeenAt: true, decidedBy: true, decidedAt: true,
  isActive: true, createdAt: true, updatedAt: true, rowVersion: true, user: USER,
} as const;

/** A readable default name from the browser's user agent, e.g. "Chrome on Windows". */
export function deviceNameFrom(userAgent: string): string {
  const browser = /Edg\//.test(userAgent) ? 'Edge' : /Chrome\//.test(userAgent) ? 'Chrome' : /Firefox\//.test(userAgent) ? 'Firefox' : /Safari\//.test(userAgent) ? 'Safari' : 'Browser';
  const os = /Windows/.test(userAgent) ? 'Windows' : /Android/.test(userAgent) ? 'Android' : /iPhone|iPad/.test(userAgent) ? 'iOS' : /Mac OS/.test(userAgent) ? 'macOS' : /Linux/.test(userAgent) ? 'Linux' : '';
  return os ? `${browser} on ${os}` : browser;
}

/** Registered Devices (/admin/devices; own devices on /profile). */
@Injectable()
export class DevicesService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  /**
   * The device of a sign-in that has proved its password: known, or registered now with the status deviceAtSignIn
   * gives. Throws 403 DEVICE_PENDING (held until an Admin approves it) or DEVICE_BLOCKED. Returns the device id, or
   * null when the client sent no device id and the company does not require approval.
   */
  async atSignIn(p: { tenantId: string; userId: string; isAdmin: boolean; deviceKey?: string; userAgent: string; name?: string }): Promise<string | null> {
    const tenant = await this.prisma.tenant.findUniqueOrThrow({ where: { id: p.tenantId }, select: { settings: true } });
    const ruleOn = ({ ...DEFAULT_SETTINGS, ...(tenant.settings as Partial<TenantSettings>) }).deviceApprovalRequired;
    if (!p.deviceKey) {
      if (ruleOn && !p.isAdmin) throw new BadRequestException({ code: 'DEVICE_ID_REQUIRED', message: 'This sign-in does not say which device it is from; use the ERP web app' });
      return null;
    }
    const key = { tenantId_userId_deviceKey: { tenantId: p.tenantId, userId: p.userId, deviceKey: p.deviceKey } };
    const known = await this.prisma.device.findUnique({ where: key });
    const companyHasApprovedDevice = !known && ruleOn && !p.isAdmin
      ? (await this.prisma.device.count({ where: { tenantId: p.tenantId, status: 'APPROVED' } })) > 0
      : true;
    const decision = deviceAtSignIn({ known: known?.status as DeviceStatus | undefined, ruleOn, isAdmin: p.isAdmin, companyHasApprovedDevice });
    let id = known?.id;
    if (known) {
      const promoted = known.status === 'REQUESTED' && decision.status === 'APPROVED';
      await this.prisma.$transaction(async (tx) => {
        await tx.device.update({
          where: { id: known.id, tenantId: p.tenantId },
          data: { lastSeenAt: new Date(), userAgent: p.userAgent.slice(0, 300), ...(promoted ? { status: 'APPROVED', decidedAt: new Date(), rowVersion: { increment: 1 } } : {}) },
        });
        if (promoted) {
          await this.audit.log({ tenantId: p.tenantId, userId: p.userId, entity: 'device', entityId: known.id, action: 'DEVICE_APPROVE', before: { status: known.status }, after: { status: 'APPROVED' }, reason: `Approved without review: ${decision.exemption}` }, tx);
        }
      });
    } else {
      const created = await this.prisma.$transaction(async (tx) => {
        const row = await tx.device.create({
          data: {
            tenantId: p.tenantId, userId: p.userId, deviceKey: p.deviceKey!, name: (p.name?.trim() || deviceNameFrom(p.userAgent)).slice(0, 100),
            userAgent: p.userAgent.slice(0, 300), status: decision.status, createdBy: p.userId, updatedBy: p.userId,
            ...(decision.status === 'APPROVED' ? { decidedAt: new Date() } : {}),
          },
        });
        await this.audit.log({
          tenantId: p.tenantId, userId: p.userId, entity: 'device', entityId: row.id,
          action: decision.status === 'APPROVED' ? 'DEVICE_APPROVE' : 'DEVICE_REQUEST',
          after: { name: row.name, status: row.status }, reason: decision.exemption ? `Approved without review: ${decision.exemption}` : undefined,
        }, tx);
        return row;
      });
      id = created.id;
    }
    if (decision.status === 'BLOCKED') throw new ForbiddenException({ code: 'DEVICE_BLOCKED', message: 'This device is blocked. Ask an administrator.' });
    if (decision.status === 'REQUESTED') {
      throw new ForbiddenException({ code: 'DEVICE_PENDING', message: 'This device is new, so an administrator must approve it before you can sign in. Try again once it is approved.' });
    }
    return id!;
  }

  /** Whether a session's device may still be used (the guard asks on every request). */
  async isApproved(tenantId: string, deviceId: string): Promise<boolean> {
    const d = await this.prisma.device.findFirst({ where: { id: deviceId, tenantId }, select: { status: true } });
    return d?.status === 'APPROVED';
  }

  async list(u: AuthUser, q: DeviceListQuery) {
    const p = paging(q);
    const where: Prisma.DeviceWhereInput = {
      tenantId: u.tenantId, ...(q.status ? { status: q.status } : {}),
      ...(q.q ? { OR: [{ name: { contains: q.q, mode: 'insensitive' } }, { user: { username: { contains: q.q, mode: 'insensitive' } } }, { user: { fullName: { contains: q.q, mode: 'insensitive' } } }] } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.device.findMany({ where, select: SELECT, orderBy: [{ status: 'desc' }, { lastSeenAt: 'desc' }], take: p.take, skip: p.skip }),
      this.prisma.device.count({ where }),
    ]);
    return listPage(items, total, p);
  }

  /** The signed-in user's own devices (Profile page). */
  async mine(u: AuthUser) {
    const items = await this.prisma.device.findMany({ where: { tenantId: u.tenantId, userId: u.userId }, select: SELECT, orderBy: { lastSeenAt: 'desc' } });
    return listPage(items, items.length, { page: 1, pageSize: Math.max(items.length, 1) });
  }

  async get(u: AuthUser, id: string) {
    const row = await this.prisma.device.findFirst({ where: { id, tenantId: u.tenantId }, select: SELECT });
    if (!row) throw new NotFoundException();
    return row;
  }

  rename(u: AuthUser, id: string, dto: RenameDto) {
    return this.change(u, id, dto.rowVersion, 'DEVICE_RENAME', { name: dto.name.trim() });
  }

  approve(u: AuthUser, id: string, dto: DecideDto) {
    return this.change(u, id, dto.rowVersion, 'DEVICE_APPROVE', { status: 'APPROVED', decidedBy: u.userId, decidedAt: new Date() }, dto.reason);
  }

  /** Blocks a device: its sessions end now, and a request with an access token from it is refused at once. */
  block(u: AuthUser, id: string, dto: DecideDto) {
    return this.change(u, id, dto.rowVersion, 'DEVICE_BLOCK', { status: 'BLOCKED', decidedBy: u.userId, decidedAt: new Date() }, dto.reason);
  }

  private change(u: AuthUser, id: string, rowVersion: number, action: string, data: Prisma.DeviceUpdateManyMutationInput, reason?: string) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.device.findFirst({ where: { id, tenantId: u.tenantId }, select: SELECT });
      if (!before) throw new NotFoundException();
      if (action === 'DEVICE_BLOCK' && before.userId === u.userId) {
        throw new BadRequestException({ code: 'OWN_DEVICE', message: 'You cannot block your own device: another administrator must do it' });
      }
      const res = await tx.device.updateMany({ where: { id, tenantId: u.tenantId, rowVersion }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      if (action === 'DEVICE_BLOCK') {
        await tx.userDevice.updateMany({ where: { tenantId: u.tenantId, deviceId: id, revokedAt: null }, data: { revokedAt: new Date(), updatedBy: u.userId } });
      }
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action, entity: 'device', entityId: id, before: { name: before.name, status: before.status }, after: data, reason }, tx);
      return tx.device.findFirstOrThrow({ where: { id, tenantId: u.tenantId }, select: SELECT });
    });
  }
}

@ApiTags('devices')
@Controller('devices')
export class DevicesController {
  constructor(private svc: DevicesService) {}
  @Get() @RequirePerm('sys.device.view') list(@CurrentUser() u: AuthUser, @Query() q: DeviceListQuery) { return this.svc.list(u, q); }
  @Get(':id') @RequirePerm('sys.device.view') get(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, id); }
  @Put(':id') @RequirePerm('sys.device.edit') rename(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: RenameDto) { return this.svc.rename(u, id, d); }
  @Post(':id/approve') @HttpCode(200) @RequirePerm('sys.device.approve') approve(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: DecideDto) { return this.svc.approve(u, id, d); }
  @Post(':id/block') @HttpCode(200) @RequirePerm('sys.device.approve') block(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: DecideDto) { return this.svc.block(u, id, d); }
}

/** Registered Devices: device approval at sign-in, the device check on every request, and the admin page API. */
@Global()
@Module({ providers: [DevicesService], controllers: [DevicesController], exports: [DevicesService] })
export class DevicesModule {}
