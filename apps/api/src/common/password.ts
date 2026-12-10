import { BadRequestException } from '@nestjs/common';
import { DEFAULT_SETTINGS, passwordProblems, TenantSettings } from '@erp/shared';

type Db = { tenant: { findUniqueOrThrow: (a: { where: { id: string }; select: { settings: true } }) => Promise<{ settings: unknown }> } };

/** The company's settings with defaults for keys saved before they existed. */
export async function tenantSettings(db: Db, tenantId: string): Promise<TenantSettings> {
  const t = await db.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } });
  return { ...DEFAULT_SETTINGS, ...((t.settings as object) ?? {}) };
}

/**
 * Password policy on every password set: user create, reset by an administrator, own change. 400 WEAK_PASSWORD
 * with the problems on the given field; the password itself is never echoed or logged.
 */
export async function assertPasswordAllowed(db: Db, tenantId: string, username: string, password: string, field = 'password') {
  const { passwordMinLength } = await tenantSettings(db, tenantId);
  const problems = passwordProblems(password, username, { minLength: passwordMinLength });
  if (problems.length) {
    throw new BadRequestException({ code: 'WEAK_PASSWORD', message: problems.join('. '), fieldErrors: problems.map((message) => ({ field, message })) });
  }
}
