import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, HttpException, HttpStatus, Injectable, Module, Post, Req, UnauthorizedException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import type { Request } from 'express';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, CurrentUser, loadAuthUser, Public } from '../common/auth';
import { hashToken, SessionsService } from './sessions.service';
import { DevicesService } from '../devices/devices.module';
import { assertPasswordAllowed, tenantSettings } from '../common/password';
import { lockMessage } from './login-limits';
import { windowStore } from '../common/window-store';

class LoginDto {
  @IsString() @MaxLength(20) tenant: string; // tenant code, e.g. RE
  @IsString() @MaxLength(60) username: string;
  @IsString() @MaxLength(200) password: string;
  /** A random id the browser keeps for itself (Registered Devices); required when the company approves devices. */
  @IsOptional() @IsString() @MinLength(8) @MaxLength(100) deviceId?: string;
  @IsOptional() @IsString() @MaxLength(100) deviceName?: string;
}
class RefreshDto {
  @IsString() @MaxLength(200) refreshToken: string;
}
class ChangePasswordDto {
  @IsString() @MaxLength(200) currentPassword: string;
  @IsString() @MinLength(8, { message: 'newPassword: at least 8 characters' }) @MaxLength(200) newPassword: string;
  /** This session's refresh token: it stays signed in; every other session of the user is signed out. */
  @IsOptional() @IsString() @MaxLength(200) refreshToken?: string;
}

const deviceOf = (req: Request) => String(req.headers['user-agent'] ?? 'unknown');
const ipOf = (req: Request) => String(req.ip ?? req.socket?.remoteAddress ?? 'unknown');

/** 429 with a message the sign-in page shows as it is. */
const tooMany = (message: string, retryAfterSeconds: number) =>
  new HttpException({ code: 'TOO_MANY_ATTEMPTS', message, retryAfterSeconds }, HttpStatus.TOO_MANY_REQUESTS);

/**
 * Failed sign-ins per client address, for names that match no user (a username lock cannot cover them). In Redis
 * when REDIS_URL is set (shared by every API container), in memory otherwise (common/window-store.ts);
 * LOGIN_IP_MAX_FAILURES (default 50) in LOGIN_IP_WINDOW_MINUTES (default 15).
 */
export const ipFailureRule = (env = process.env) => ({
  max: Number(env.LOGIN_IP_MAX_FAILURES) || 50,
  windowMs: (Number(env.LOGIN_IP_WINDOW_MINUTES) || 15) * 60_000,
});
const ipKey = (ip: string) => `login-ip:${ip}`;

@Injectable()
export class AuthService {
  constructor(private prisma: PrismaService, private audit: AuditService, private sessions: SessionsService, private devices: DevicesService) {}

  /**
   * Sign-in rate limits (05 Sign-in security). A username with loginMaxFailures failed sign-ins in a row is locked for
   * loginLockMinutes: refused with 429 even with the right password, audited once as LOGIN_LOCKED. A client address
   * with too many failures is refused for a while too. A successful sign-in, or a password reset, clears the count.
   */
  async login(dto: LoginDto, device: string, ip = 'unknown') {
    const now = Date.now();
    const rule = ipFailureRule();
    const ipWait = await windowStore().check(ipKey(ip), rule.max, rule.windowMs, false);
    if (ipWait) throw tooMany(lockMessage(ipWait, 'from this computer'), Math.ceil(ipWait / 1000));
    const tenant = await this.prisma.tenant.findUnique({ where: { code: dto.tenant } });
    const user = tenant && (await this.prisma.user.findUnique({ where: { tenantId_username: { tenantId: tenant.id, username: dto.username } } }));
    if (user?.lockedUntil && user.lockedUntil.getTime() > now) {
      const wait = user.lockedUntil.getTime() - now;
      throw tooMany(lockMessage(wait), Math.ceil(wait / 1000));
    }
    if (!tenant || !tenant.isActive || !user || !user.isActive || !(await bcrypt.compare(dto.password, user.passwordHash))) {
      await windowStore().add(ipKey(ip), rule.windowMs);
      if (tenant && user) await this.failed(tenant.id, user.id, ip);
      throw new UnauthorizedException('Invalid credentials');
    }
    if (user.failedLogins || user.lockedUntil) await this.prisma.user.update({ where: { tenantId: tenant.id, id: user.id }, data: { failedLogins: 0, lockedUntil: null } });
    // Same loader the guard uses, so the login response and every later request agree on permissions.
    const auth = await loadAuthUser(this.prisma, user.id, tenant.id);
    if (!auth) throw new UnauthorizedException('Invalid credentials');
    // Every piece of work happens in a branch (05: branch scope), so a user without one cannot sign in.
    if (!auth.branches.length) {
      throw new ForbiddenException({ code: 'NO_BRANCH', message: 'You are not set up to work in any branch. Ask an administrator to give you a branch.' });
    }
    // Registered Devices: a new device may be held (403 DEVICE_PENDING) until an Admin approves it.
    const deviceId = await this.devices.atSignIn({ tenantId: tenant.id, userId: user.id, isAdmin: auth.isAdmin, deviceKey: dto.deviceId, userAgent: device, name: dto.deviceName });
    const tokens = await this.sessions.start(user.id, tenant.id, device, deviceId);
    await this.audit.log({ tenantId: tenant.id, userId: user.id, action: 'LOGIN', entity: 'user', entityId: user.id });
    return {
      ...tokens,
      user: { id: user.id, username: user.username, fullName: user.fullName, isAdmin: auth.isAdmin, permissions: auth.permissions, tenant: tenant.name },
      // What the sign-in page offers next: the user's branches and the company's years (the current one first).
      ...(await workChoices(this.prisma, auth)),
    };
  }

  /** Counts a failed sign-in; at the company's limit the username is locked and the lock audited. */
  private async failed(tenantId: string, userId: string, ip: string) {
    const { loginMaxFailures, loginLockMinutes } = await tenantSettings(this.prisma, tenantId);
    await this.prisma.$transaction(async (tx) => {
      // Atomic increment, so simultaneous wrong guesses each count.
      const { failedLogins } = await tx.user.update({ where: { tenantId: tenantId, id: userId }, data: { failedLogins: { increment: 1 } }, select: { failedLogins: true } });
      if (failedLogins < loginMaxFailures) return;
      const lockedUntil = new Date(Date.now() + loginLockMinutes * 60_000);
      await tx.user.update({ where: { tenantId: tenantId, id: userId }, data: { failedLogins: 0, lockedUntil } });
      await this.audit.log({ tenantId, userId, action: 'LOGIN_LOCKED', entity: 'user', entityId: userId, after: { failedAttempts: failedLogins, lockedUntil, ip } }, tx);
    });
  }

  /**
   * Profile page: a user changes their own password. The current password must be right and the new one different.
   * Every other session of the user ends (their refresh tokens stop working); the session sending its refresh token
   * stays signed in. Audited without any password.
   */
  async changePassword(u: AuthUser, dto: ChangePasswordDto) {
    const user = await this.prisma.user.findFirstOrThrow({ where: { id: u.userId, tenantId: u.tenantId } });
    if (!(await bcrypt.compare(dto.currentPassword, user.passwordHash))) {
      throw new BadRequestException({ code: 'WRONG_PASSWORD', message: 'The current password is not right', fieldErrors: [{ field: 'currentPassword', message: 'Not right' }] });
    }
    if (dto.currentPassword === dto.newPassword) {
      throw new BadRequestException({ code: 'SAME_PASSWORD', message: 'Choose a password different from the current one', fieldErrors: [{ field: 'newPassword', message: 'Same as the current one' }] });
    }
    await assertPasswordAllowed(this.prisma, u.tenantId, user.username, dto.newPassword, 'newPassword');
    const keep = dto.refreshToken ? hashToken(dto.refreshToken) : undefined;
    const passwordHash = await bcrypt.hash(dto.newPassword, 10);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { tenantId: u.tenantId, id: user.id }, data: { passwordHash, rowVersion: { increment: 1 }, updatedBy: u.userId } });
      const ended = await tx.userDevice.updateMany({
        where: { userId: user.id, tenantId: u.tenantId, revokedAt: null, ...(keep ? { tokenHash: { not: keep } } : {}) },
        data: { revokedAt: new Date(), updatedBy: u.userId },
      });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'PASSWORD_CHANGE', entity: 'user', entityId: user.id, after: { otherSessionsEnded: ended.count } }, tx);
    });
    return { ok: true };
  }

  async logout(refreshToken: string) {
    const ended = await this.sessions.end(refreshToken);
    if (ended) await this.audit.log({ tenantId: ended.tenantId, userId: ended.userId, action: 'LOGOUT', entity: 'user', entityId: ended.userId });
    return { ok: true };
  }
}

/** The branches a user may choose and the company's active financial years, the current year first. */
export async function workChoices(prisma: PrismaService, u: AuthUser) {
  const years = await prisma.financialYear.findMany({
    where: { tenantId: u.tenantId, isActive: true },
    orderBy: [{ isCurrent: 'desc' }, { code: 'desc' }],
    select: { id: true, code: true, startDate: true, endDate: true, isCurrent: true, isOpen: true },
  });
  return { branches: u.branches, financialYears: years };
}

/**
 * Profile for the web app: the signed-in user, display names, hidden fields, the branch and year choices, and the
 * branch and year of this request (X-Branch, X-FY) once chosen.
 */
@Injectable()
export class ProfileService {
  constructor(private prisma: PrismaService) {}

  async me(u: AuthUser) {
    const [user, tenant] = await Promise.all([
      this.prisma.user.findFirst({ where: { id: u.userId, tenantId: u.tenantId }, select: { fullName: true } }),
      this.prisma.tenant.findUnique({ where: { id: u.tenantId }, select: { name: true, code: true, settings: true } }),
    ]);
    if (!user || !tenant) throw new UnauthorizedException();
    return {
      ...u, fullName: user.fullName, tenantName: tenant.name, tenantCode: tenant.code, hiddenFields: u.hiddenFields,
      // The web app shows master approval (status, Save as draft) only when the company has it on.
      masterApprovalRequired: !!(tenant.settings as { masterApprovalRequired?: boolean } | null)?.masterApprovalRequired,
      ...(await workChoices(this.prisma, u)),
      context: { branch: u.branch ?? null, fy: u.fy ?? null },
    };
  }
}

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private svc: AuthService, private profile: ProfileService, private sessions: SessionsService, private devices: DevicesService) {}

  @Public() @Post('login') @HttpCode(200)
  login(@Body() dto: LoginDto, @Req() req: Request) { return this.svc.login(dto, deviceOf(req), ipOf(req)); }

  /** New access + refresh token pair; the refresh token sent is used up. */
  @Public() @Post('refresh') @HttpCode(200)
  refresh(@Body() dto: RefreshDto) { return this.sessions.refresh(dto.refreshToken); }

  /** Ends the session that owns this refresh token. Public so an expired access token can still sign out. */
  @Public() @Post('logout') @HttpCode(200)
  logout(@Body() dto: RefreshDto) { return this.svc.logout(dto.refreshToken); }

  @Get('me')
  me(@CurrentUser() u: AuthUser) { return this.profile.me(u); }

  /** Any signed-in user, for their own registered devices (Profile page); no permission key. */
  @Get('devices')
  myDevices(@CurrentUser() u: AuthUser) { return this.devices.mine(u); }

  /** Any signed-in user, for their own password (Profile page); no permission key. */
  @Post('password') @HttpCode(200)
  changePassword(@CurrentUser() u: AuthUser, @Body() dto: ChangePasswordDto) { return this.svc.changePassword(u, dto); }
}

@Module({
  providers: [AuthService, ProfileService, SessionsService],
  controllers: [AuthController],
})
export class AuthModule {}
