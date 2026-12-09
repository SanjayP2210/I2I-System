import { Body, Controller, ForbiddenException, Get, HttpCode, Injectable, Module, Post, Req, UnauthorizedException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsString, MaxLength } from 'class-validator';
import type { Request } from 'express';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, CurrentUser, loadAuthUser, Public } from '../common/auth';
import { SessionsService } from './sessions.service';

class LoginDto {
  @IsString() @MaxLength(20) tenant: string; // tenant code, e.g. RE
  @IsString() @MaxLength(60) username: string;
  @IsString() @MaxLength(200) password: string;
}
class RefreshDto {
  @IsString() @MaxLength(200) refreshToken: string;
}

const deviceOf = (req: Request) => String(req.headers['user-agent'] ?? 'unknown');

@Injectable()
export class AuthService {
  constructor(private prisma: PrismaService, private audit: AuditService, private sessions: SessionsService) {}

  async login(dto: LoginDto, device: string) {
    const tenant = await this.prisma.tenant.findUnique({ where: { code: dto.tenant } });
    const user = tenant && (await this.prisma.user.findUnique({ where: { tenantId_username: { tenantId: tenant.id, username: dto.username } } }));
    if (!tenant || !tenant.isActive || !user || !user.isActive || !(await bcrypt.compare(dto.password, user.passwordHash))) {
      throw new UnauthorizedException('Invalid credentials');
    }
    // Same loader the guard uses, so the login response and every later request agree on permissions.
    const auth = await loadAuthUser(this.prisma, user.id, tenant.id);
    if (!auth) throw new UnauthorizedException('Invalid credentials');
    // Every piece of work happens in a branch (05: branch scope), so a user without one cannot sign in.
    if (!auth.branches.length) {
      throw new ForbiddenException({ code: 'NO_BRANCH', message: 'You are not set up to work in any branch. Ask an administrator to give you a branch.' });
    }
    const tokens = await this.sessions.start(user.id, tenant.id, device);
    await this.audit.log({ tenantId: tenant.id, userId: user.id, action: 'LOGIN', entity: 'user', entityId: user.id });
    return {
      ...tokens,
      user: { id: user.id, username: user.username, fullName: user.fullName, isAdmin: auth.isAdmin, permissions: auth.permissions, tenant: tenant.name },
      // What the sign-in page offers next: the user's branches and the company's years (the current one first).
      ...(await workChoices(this.prisma, auth)),
    };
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
      this.prisma.tenant.findUnique({ where: { id: u.tenantId }, select: { name: true, code: true } }),
    ]);
    if (!user || !tenant) throw new UnauthorizedException();
    return {
      ...u, fullName: user.fullName, tenantName: tenant.name, tenantCode: tenant.code, hiddenFields: u.hiddenFields,
      ...(await workChoices(this.prisma, u)),
      context: { branch: u.branch ?? null, fy: u.fy ?? null },
    };
  }
}

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private svc: AuthService, private profile: ProfileService, private sessions: SessionsService) {}

  @Public() @Post('login') @HttpCode(200)
  login(@Body() dto: LoginDto, @Req() req: Request) { return this.svc.login(dto, deviceOf(req)); }

  /** New access + refresh token pair; the refresh token sent is used up. */
  @Public() @Post('refresh') @HttpCode(200)
  refresh(@Body() dto: RefreshDto) { return this.sessions.refresh(dto.refreshToken); }

  /** Ends the session that owns this refresh token. Public so an expired access token can still sign out. */
  @Public() @Post('logout') @HttpCode(200)
  logout(@Body() dto: RefreshDto) { return this.svc.logout(dto.refreshToken); }

  @Get('me')
  me(@CurrentUser() u: AuthUser) { return this.profile.me(u); }
}

@Module({
  providers: [AuthService, ProfileService, SessionsService],
  controllers: [AuthController],
})
export class AuthModule {}
