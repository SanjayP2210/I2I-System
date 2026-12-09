import {
  CanActivate, createParamDecorator, ExecutionContext, ForbiddenException,
  Injectable, SetMetadata, UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ADMIN_ROLE } from '@erp/shared';
import { PrismaService } from '../prisma.service';

/** The signed-in user as every handler sees it. Built from the database on each request, never from the token alone. */
export interface AuthUser {
  userId: string;
  tenantId: string;
  username: string;
  /** Union of the permissions of the user's active roles. Admin too: its rights come from its role. */
  permissions: string[];
  /** Holds the role with key `admin`. Used for the "never zero active Admins" rule, not to skip checks. */
  isAdmin: boolean;
  /** Fields (snake_case) hidden by any of the user's active roles; removed from every request and response. */
  hiddenFields: string[];
}

/** What the access token carries: identity only. Permissions and the active flag are read fresh per request. */
export interface AccessClaims {
  sub: string;      // user id
  tid: string;      // tenant id
  typ: 'access';
}

export const IS_PUBLIC = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const PERM = 'requiredPermission';
export const RequirePerm = (permission: string) => SetMetadata(PERM, permission);

export const CurrentUser = createParamDecorator((_d, ctx: ExecutionContext): AuthUser =>
  ctx.switchToHttp().getRequest().user);

/**
 * Loads an active user of an active tenant with the permissions of their active roles in that tenant.
 * Returns null when the user, the tenant or the tenant link is not valid, so callers refuse the request.
 */
export async function loadAuthUser(prisma: PrismaService, userId: string, tenantId: string): Promise<AuthUser | null> {
  const [tenant, user] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { isActive: true } }),
    prisma.user.findFirst({
      where: { id: userId, tenantId, isActive: true },
      select: {
        id: true, username: true,
        roles: {
          where: { role: { tenantId, isActive: true } },
          select: { role: { select: { key: true, permissions: { select: { permission: true } }, hiddenFields: { select: { field: true } } } } },
        },
      },
    }),
  ]);
  if (!tenant?.isActive || !user) return null;
  return {
    userId: user.id,
    tenantId,
    username: user.username,
    permissions: [...new Set(user.roles.flatMap((r) => r.role.permissions.map((p) => p.permission)))],
    isAdmin: user.roles.some((r) => r.role.key === ADMIN_ROLE),
    hiddenFields: [...new Set(user.roles.flatMap((r) => r.role.hiddenFields.map((h) => h.field)))],
  };
}

/**
 * Verifies the bearer token, then reloads the user from the database so a deactivation, a removed role or a
 * changed role takes effect on the very next request. Finally checks the route's required permission.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private jwt: JwtService, private reflector: Reflector, private prisma: PrismaService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()])) return true;
    const req = ctx.switchToHttp().getRequest();
    const header: string = req.headers['authorization'] || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) throw new UnauthorizedException();
    let claims: AccessClaims;
    try {
      claims = await this.jwt.verifyAsync<AccessClaims>(token);
    } catch {
      throw new UnauthorizedException();
    }
    if (claims.typ !== 'access' || !claims.sub || !claims.tid) throw new UnauthorizedException();
    const user = await loadAuthUser(this.prisma, claims.sub, claims.tid);
    if (!user) throw new UnauthorizedException();
    req.user = user;
    const need = this.reflector.getAllAndOverride<string>(PERM, [ctx.getHandler(), ctx.getClass()]);
    // No bypass for Admin: Admin edits its own role in Role Master, so its rights must come from that role.
    if (need && !user.permissions.includes(need)) {
      throw new ForbiddenException(`Missing permission ${need}`);
    }
    return true;
  }
}
