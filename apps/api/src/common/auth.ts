import {
  BadRequestException, CanActivate, createParamDecorator, ExecutionContext, ForbiddenException,
  Injectable, SetMetadata, UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ADMIN_ROLE, BRANCH_HEADER, FY_HEADER } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { logContext } from './logging';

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
  /**
   * Sales scope (05): every one of the user's roles is "own parties only", so the user sees only parties (and their
   * documents) where the marketing user is the user or someone reporting to them. False when any role sees all.
   */
  ownPartiesOnly: boolean;
  /** Active branches this user works in (sys_user_branch). */
  branches: BranchRef[];
  /** The branch of this request (X-Branch), checked against `branches`; undefined when the header is not sent. */
  branch?: BranchRef;
  /** The financial year of this request (X-FY), checked against the company's years. */
  fy?: FyRef;
}

export interface BranchRef { id: string; code: string; name: string }
export interface FyRef {
  id: string; code: string; isOpen: boolean;
  /** Earlier years closed by the year-end close (6a): their pending documents are worked in this year. */
  carried?: string[];
}

/** What the access token carries: identity only. Permissions and the active flag are read fresh per request. */
export interface AccessClaims {
  sub: string;      // user id
  tid: string;      // tenant id
  typ: 'access';
  /** The registered device (sys_device) of the session, when the client named one: checked on every request. */
  did?: string;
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
        branches: {
          where: { isActive: true, branch: { tenantId, isActive: true } },
          select: { branch: { select: { id: true, code: true, name: true } } },
          orderBy: { branch: { code: 'asc' } },
        },
        roles: {
          where: { role: { tenantId, isActive: true } },
          select: { role: { select: { key: true, ownPartiesOnly: true, permissions: { select: { permission: true } }, hiddenFields: { select: { field: true } } } } },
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
    ownPartiesOnly: user.roles.length > 0 && user.roles.every((r) => r.role.ownPartiesOnly),
    branches: user.branches.map((b) => b.branch),
  };
}

/**
 * Reads X-Branch and X-FY (codes) for a signed-in user. A branch must be one of the user's active branches
 * (403 BRANCH_NOT_ALLOWED); a year must be an active year of the company (400 FY_NOT_FOUND).
 */
export async function resolveContext(prisma: PrismaService, user: AuthUser, headers: Record<string, string | string[] | undefined>): Promise<void> {
  const one = (name: string) => { const v = headers[name.toLowerCase()]; return (Array.isArray(v) ? v[0] : v)?.trim(); };
  const branchCode = one(BRANCH_HEADER);
  if (branchCode) {
    const branch = user.branches.find((b) => b.code === branchCode.toUpperCase());
    if (!branch) throw new ForbiddenException({ code: 'BRANCH_NOT_ALLOWED', message: `You do not work in branch ${branchCode}` });
    user.branch = branch;
  }
  const fyCode = one(FY_HEADER);
  if (fyCode) {
    const fy = await prisma.financialYear.findFirst({ where: { tenantId: user.tenantId, code: fyCode, isActive: true }, select: { id: true, code: true, isOpen: true, startDate: true } });
    if (!fy) throw new BadRequestException({ code: 'FY_NOT_FOUND', message: `Unknown financial year ${fyCode}` });
    const closed = await prisma.financialYear.findMany({ where: { tenantId: user.tenantId, closeState: { not: 'OPEN' }, startDate: { lt: fy.startDate } }, select: { code: true } });
    user.fy = { id: fy.id, code: fy.code, isOpen: fy.isOpen, ...(closed.length ? { carried: closed.map((c) => c.code) } : {}) };
  }
}

/** Branch and year a document is written in. Every query of branch-owned data filters by both. */
export interface WorkContext { tenantId: string; branchId: string; branchCode: string; fyCode: string; fyOpen: boolean; carriedFy?: string[] }

/** The work context of a request; 400 CONTEXT_REQUIRED when X-Branch or X-FY is missing. */
export function requireContext(user: AuthUser): WorkContext {
  if (!user.branch || !user.fy) {
    throw new BadRequestException({ code: 'CONTEXT_REQUIRED', message: 'Choose a branch and a financial year (X-Branch and X-FY headers)' });
  }
  return { tenantId: user.tenantId, branchId: user.branch.id, branchCode: user.branch.code, fyCode: user.fy.code, fyOpen: user.fy.isOpen, ...(user.fy.carried ? { carriedFy: user.fy.carried } : {}) };
}

/** Handler parameter for branch-owned routes: @Context() ctx: WorkContext. */
export const Context = createParamDecorator((_d, ctx: ExecutionContext): WorkContext => requireContext(ctx.switchToHttp().getRequest().user));

/**
 * Verifies the bearer token, then reloads the user from the database so a deactivation, a removed role or a
 * changed role takes effect on the very next request. Then checks the route's required permission, and the branch
 * and financial year the request names (X-Branch, X-FY).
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
    // A device blocked (Registered Devices) is refused on its very next request, even with a live access token.
    if (claims.did) {
      const device = await this.prisma.device.findFirst({ where: { id: claims.did, tenantId: claims.tid }, select: { status: true } });
      if (device?.status !== 'APPROVED') throw new UnauthorizedException({ code: 'DEVICE_BLOCKED', message: 'This device is blocked. Ask an administrator.' });
    }
    req.user = user;
    const log = logContext.getStore();
    if (log) Object.assign(log, { userId: user.userId, tenantId: user.tenantId });
    const need = this.reflector.getAllAndOverride<string>(PERM, [ctx.getHandler(), ctx.getClass()]);
    // No bypass for Admin: Admin edits its own role in Role Master, so its rights must come from that role.
    if (need && !user.permissions.includes(need)) {
      throw new ForbiddenException(`Missing permission ${need}`);
    }
    // Branch access (sys_user_branch) is enforced on every request that names a branch.
    await resolveContext(this.prisma, user, req.headers);
    return true;
  }
}
