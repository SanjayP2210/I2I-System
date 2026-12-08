import { Body, Controller, Get, Injectable, Module, Post, UnauthorizedException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { JwtService } from '@nestjs/jwt';
import { IsString } from 'class-validator';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, CurrentUser, Public } from '../common/auth';
import { HiddenFieldsService } from '../common/hidden-fields';

class LoginDto {
  @IsString() tenant: string; // tenant code, e.g. RE
  @IsString() username: string;
  @IsString() password: string;
}

@Injectable()
export class AuthService {
  constructor(private prisma: PrismaService, private jwt: JwtService, private audit: AuditService) {}

  async login(dto: LoginDto) {
    const tenant = await this.prisma.tenant.findUnique({ where: { code: dto.tenant } });
    const user = tenant && (await this.prisma.user.findUnique({
      where: { tenantId_username: { tenantId: tenant.id, username: dto.username } },
      include: { roles: { include: { role: { include: { permissions: true } } } } },
    }));
    if (!tenant || !tenant.isActive || !user || !user.isActive || !(await bcrypt.compare(dto.password, user.passwordHash))) {
      throw new UnauthorizedException('Invalid credentials');
    }
    const permissions = [...new Set(user.roles.flatMap((r) => r.role.permissions.map((p) => p.permission)))];
    const isAdmin = user.roles.some((r) => r.role.name === 'Admin' && r.role.isSystem);
    const payload: AuthUser = { userId: user.id, tenantId: tenant.id, username: user.username, permissions, isAdmin };
    await this.audit.log({ tenantId: tenant.id, userId: user.id, action: 'LOGIN', entity: 'user', entityId: user.id });
    return {
      accessToken: await this.jwt.signAsync(payload, { expiresIn: '12h' }),
      user: { id: user.id, username: user.username, fullName: user.fullName, isAdmin, permissions, tenant: tenant.name },
    };
  }
}

/** Profile for the web app: token claims plus display names and the fields this user's roles hide. */
@Injectable()
export class ProfileService {
  constructor(private prisma: PrismaService, private hiddenFields: HiddenFieldsService) {}

  async me(u: AuthUser) {
    const [user, tenant, hidden] = await Promise.all([
      this.prisma.user.findFirst({ where: { id: u.userId, tenantId: u.tenantId }, select: { fullName: true, isActive: true } }),
      this.prisma.tenant.findUnique({ where: { id: u.tenantId }, select: { name: true, code: true } }),
      this.hiddenFields.forUser(u),
    ]);
    if (!user || !user.isActive || !tenant) throw new UnauthorizedException();
    return { ...u, fullName: user.fullName, tenantName: tenant.name, tenantCode: tenant.code, hiddenFields: [...hidden] };
  }
}

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private svc: AuthService, private profile: ProfileService) {}

  @Public() @Post('login')
  login(@Body() dto: LoginDto) { return this.svc.login(dto); }

  @Get('me')
  me(@CurrentUser() u: AuthUser) { return this.profile.me(u); }
}

@Module({
  providers: [AuthService, AuditService, ProfileService, HiddenFieldsService],
  controllers: [AuthController],
  exports: [AuditService],
})
export class AuthModule {}
