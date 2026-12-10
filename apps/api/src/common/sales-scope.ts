import { Prisma } from '@prisma/client';
import { AuthUser } from './auth';

type Db = { $queryRaw: <T>(q: TemplateStringsArray | Prisma.Sql, ...v: unknown[]) => Prisma.PrismaPromise<T> };

/**
 * Sales scope (05_ROLES_PERMISSIONS): the users whose parties this user may see: the user and everyone reporting to
 * them at any depth (sys_user.reports_to_id), or null when the user is not limited (a role that sees all parties).
 * UNION stops a loop in the reporting tree from running forever.
 */
export async function scopeUserIds(db: Db, u: AuthUser): Promise<string[] | null> {
  if (!u.ownPartiesOnly) return null;
  const rows = await db.$queryRaw<{ id: string }[]>`
    WITH RECURSIVE tree AS (
      SELECT "id" FROM "sys_user" WHERE "id" = ${u.userId}::uuid AND "tenant_id" = ${u.tenantId}::uuid
      UNION
      SELECT c."id" FROM "sys_user" c JOIN tree ON c."reports_to_id" = tree."id" WHERE c."tenant_id" = ${u.tenantId}::uuid
    )
    SELECT "id"::text AS "id" FROM tree`;
  return rows.map((r) => r.id);
}

/** Party filter for a scope: parties whose marketing user is in it (none without a marketing user). */
export const partyScope = (ids: string[] | null) => (ids ? { marketingUserId: { in: ids } } : {});
