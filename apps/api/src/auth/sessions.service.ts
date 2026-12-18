import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../prisma.service';
import { AccessClaims, loadAuthUser } from '../common/auth';

/** Access tokens are short-lived (identity only); refresh tokens are opaque, stored hashed, and rotated on every use. */
const ACCESS_TTL = process.env.ACCESS_TOKEN_TTL || '15m';
const REFRESH_DAYS = Number(process.env.REFRESH_TOKEN_DAYS || 30);

export const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');
const newRefreshToken = () => randomBytes(32).toString('base64url');
const DAY = 24 * 60 * 60 * 1000;
/**
 * 6f: a session ends SESSION_MAX_DAYS (default 90) after its sign-in however often it is refreshed; the refresh
 * window alone would keep a stolen refresh token alive for ever.
 */
export const sessionMaxDays = (env = process.env) => (Number(env.SESSION_MAX_DAYS) > 0 ? Number(env.SESSION_MAX_DAYS) : 90);
/** When a refresh token issued now stops working: the refresh window, never past the session's absolute end. */
export function refreshExpiry(signedInAt = new Date(), now = Date.now(), env = process.env): Date {
  return new Date(Math.min(now + (Number(env.REFRESH_TOKEN_DAYS) || REFRESH_DAYS) * DAY, signedInAt.getTime() + sessionMaxDays(env) * DAY));
}

export interface TokenPair { accessToken: string; refreshToken: string; expiresIn: string }

@Injectable()
export class SessionsService {
  constructor(private prisma: PrismaService, private jwt: JwtService) {}

  signAccess(userId: string, tenantId: string, deviceId?: string | null): Promise<string> {
    const claims: AccessClaims = { sub: userId, tid: tenantId, typ: 'access', ...(deviceId ? { did: deviceId } : {}) };
    return this.jwt.signAsync(claims, { expiresIn: ACCESS_TTL });
  }

  /** Starts a session for a user who has just proved their password. */
  async start(userId: string, tenantId: string, deviceName: string, deviceId?: string | null): Promise<TokenPair> {
    const refreshToken = newRefreshToken();
    await this.prisma.userDevice.create({
      data: {
        tenantId, userId, deviceName: deviceName.slice(0, 200) || 'unknown', tokenHash: hashToken(refreshToken),
        expiresAt: refreshExpiry(), createdBy: userId, updatedBy: userId, deviceId: deviceId ?? null,
      },
    });
    return { accessToken: await this.signAccess(userId, tenantId, deviceId), refreshToken, expiresIn: ACCESS_TTL };
  }

  /**
   * Swaps a refresh token for a new pair. The old token stops working (rotation); a revoked or expired session,
   * or a user or tenant that is no longer active, is refused and the session is closed.
   */
  async refresh(refreshToken: string): Promise<TokenPair> {
    const oldHash = hashToken(refreshToken);
    const session = await this.prisma.userDevice.findUnique({ where: { tokenHash: oldHash } });
    if (!session || session.revokedAt || session.expiresAt <= new Date()) throw new UnauthorizedException();
    if (session.createdAt.getTime() + sessionMaxDays() * DAY <= Date.now()) {
      await this.revokeSession(session.id);
      throw new UnauthorizedException({ code: 'SESSION_EXPIRED', message: 'Your session has ended. Sign in again.' });
    }
    const device = session.deviceId ? await this.prisma.device.findUnique({ where: { id: session.deviceId }, select: { status: true } }) : null;
    if (!(await loadAuthUser(this.prisma, session.userId, session.tenantId)) || (session.deviceId && device?.status !== 'APPROVED')) {
      await this.revokeSession(session.id);
      throw new UnauthorizedException();
    }
    const next = newRefreshToken();
    // Conditional on the old hash, so two simultaneous refreshes with the same token cannot both succeed.
    const res = await this.prisma.userDevice.updateMany({
      where: { id: session.id, tokenHash: oldHash, revokedAt: null },
      data: { tokenHash: hashToken(next), lastSeenAt: new Date(), expiresAt: refreshExpiry(session.createdAt), rowVersion: { increment: 1 }, updatedBy: session.userId },
    });
    if (res.count !== 1) throw new UnauthorizedException();
    if (session.deviceId) await this.prisma.device.update({ where: { id: session.deviceId }, data: { lastSeenAt: new Date() } });
    return { accessToken: await this.signAccess(session.userId, session.tenantId, session.deviceId), refreshToken: next, expiresIn: ACCESS_TTL };
  }

  /** Signs one session out. Unknown tokens are ignored so sign-out never fails. */
  async end(refreshToken: string): Promise<{ userId: string; tenantId: string } | null> {
    const session = await this.prisma.userDevice.findUnique({ where: { tokenHash: hashToken(refreshToken) } });
    if (!session || session.revokedAt) return null;
    await this.revokeSession(session.id);
    return { userId: session.userId, tenantId: session.tenantId };
  }

  private revokeSession(id: string) {
    return this.prisma.userDevice.update({ where: { id }, data: { revokedAt: new Date(), rowVersion: { increment: 1 } } });
  }
}
