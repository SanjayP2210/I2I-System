import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../prisma.service';
import { AccessClaims, loadAuthUser } from '../common/auth';
import { AuditService } from '../common/audit.service';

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

/**
 * 6f2: a refresh token that was already swapped for a new one and is sent again was copied (or the same browser
 * raced itself). Inside this many seconds of the swap it is only refused (two tabs refreshing at once); after it the
 * whole session ends and the owner signs in again. REFRESH_REUSE_GRACE_SECONDS, default 10.
 */
export const reuseGraceSeconds = (env = process.env) => (Number(env.REFRESH_REUSE_GRACE_SECONDS) >= 0 && env.REFRESH_REUSE_GRACE_SECONDS !== undefined && env.REFRESH_REUSE_GRACE_SECONDS !== '' ? Number(env.REFRESH_REUSE_GRACE_SECONDS) : 10);

export interface TokenPair { accessToken: string; refreshToken: string; expiresIn: string }

@Injectable()
export class SessionsService {
  constructor(private prisma: PrismaService, private jwt: JwtService, private audit: AuditService) {}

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
    // tenant-scan: ok the refresh token is the key of the session; the tenant comes from the row it opens
    const session = await this.prisma.userDevice.findUnique({ where: { tokenHash: oldHash } });
    if (!session) {
      await this.refuseReuse(oldHash);
      throw new UnauthorizedException();
    }
    if (session.revokedAt || session.expiresAt <= new Date()) throw new UnauthorizedException();
    if (session.createdAt.getTime() + sessionMaxDays() * DAY <= Date.now()) {
      await this.revokeSession(session.id, session.tenantId);
      throw new UnauthorizedException({ code: 'SESSION_EXPIRED', message: 'Your session has ended. Sign in again.' });
    }
    const device = session.deviceId ? await this.prisma.device.findFirst({ where: { id: session.deviceId, tenantId: session.tenantId }, select: { status: true } }) : null;
    if (!(await loadAuthUser(this.prisma, session.userId, session.tenantId)) || (session.deviceId && device?.status !== 'APPROVED')) {
      await this.revokeSession(session.id, session.tenantId);
      throw new UnauthorizedException();
    }
    const next = newRefreshToken();
    // Conditional on the old hash, so two simultaneous refreshes with the same token cannot both succeed.
    // The swap and the record of the retired token are one transaction: a token is never swapped without being remembered.
    const swapped = await this.prisma.$transaction(async (tx) => {
      const res = await tx.userDevice.updateMany({
        where: { id: session.id, tenantId: session.tenantId, tokenHash: oldHash, revokedAt: null },
        data: { tokenHash: hashToken(next), lastSeenAt: new Date(), expiresAt: refreshExpiry(session.createdAt), rowVersion: { increment: 1 }, updatedBy: session.userId },
      });
      if (res.count !== 1) return false;
      await tx.userDeviceOldToken.create({ data: { tenantId: session.tenantId, sessionId: session.id, tokenHash: oldHash } });
      // A retired token older than the refresh window is expired anyway: forget it, so the list stays short.
      await tx.userDeviceOldToken.deleteMany({ where: { tenantId: session.tenantId, sessionId: session.id, retiredAt: { lt: new Date(Date.now() - (Number(process.env.REFRESH_TOKEN_DAYS) || REFRESH_DAYS) * DAY) } } });
      return true;
    });
    if (!swapped) throw new UnauthorizedException();
    if (session.deviceId) await this.prisma.device.updateMany({ where: { id: session.deviceId, tenantId: session.tenantId }, data: { lastSeenAt: new Date() } });
    return { accessToken: await this.signAccess(session.userId, session.tenantId, session.deviceId), refreshToken: next, expiresIn: ACCESS_TTL };
  }

  /**
   * A token no session holds: if a session once held it, it was used up and is being replayed. After the grace
   * time the session ends (audited as REFRESH_REUSE, without the token); inside it the call is only refused.
   * The audit row is written outside any transaction: nothing was changed for the caller.
   */
  private async refuseReuse(hash: string) {
    // tenant-scan: ok a retired token is the key of its record; the tenant comes from the row it opens
    const old = await this.prisma.userDeviceOldToken.findUnique({ where: { tokenHash: hash } });
    if (!old) return;
    const session = await this.prisma.userDevice.findFirst({ where: { id: old.sessionId, tenantId: old.tenantId }, select: { id: true, userId: true, revokedAt: true } });
    if (!session || session.revokedAt) return;
    if (Date.now() - old.retiredAt.getTime() < reuseGraceSeconds() * 1000) return;
    await this.revokeSession(session.id, old.tenantId);
    await this.audit.log({ tenantId: old.tenantId, userId: session.userId, action: 'REFRESH_REUSE', entity: 'user_device', entityId: session.id, reason: 'A refresh token that was already used was sent again: the session was ended' });
  }

  /** Signs one session out. Unknown tokens are ignored so sign-out never fails. */
  async end(refreshToken: string): Promise<{ userId: string; tenantId: string } | null> {
    const session = await this.prisma.userDevice.findUnique({ where: { tokenHash: hashToken(refreshToken) } });
    if (!session || session.revokedAt) return null;
    await this.revokeSession(session.id, session.tenantId);
    return { userId: session.userId, tenantId: session.tenantId };
  }

  private revokeSession(id: string, tenantId: string) {
    return this.prisma.userDevice.update({ where: { id, tenantId }, data: { revokedAt: new Date(), rowVersion: { increment: 1 } } });
  }
}
