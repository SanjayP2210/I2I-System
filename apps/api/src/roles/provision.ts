import { Prisma, PrismaClient } from '@prisma/client';
import { defaultRolePermissions, ROLE_KEYS, RoleKey, SEEDED_ROLES } from '@erp/shared';

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * Creates the 12 seeded roles of a company (05_ROLES_PERMISSIONS) with their starting rights, and returns their ids
 * by key. Safe to run again: a role that already has its key is left alone, because the company may have changed
 * its rights since; a role of the company's own with the seeded name (and no key) takes the key.
 * Used by the seed and the tests. Existing companies got their roles from migration role_keys_and_catalog.
 */
export async function provisionTenantRoles(db: Db, tenantId: string, byUserId?: string): Promise<Record<RoleKey, string>> {
  const ids = {} as Record<RoleKey, string>;
  for (const key of ROLE_KEYS) {
    const { name, description } = SEEDED_ROLES[key];
    const existing = await db.role.findFirst({ where: { tenantId, key }, select: { id: true } });
    if (existing) {
      ids[key] = existing.id;
      continue;
    }
    const sameName = await db.role.findFirst({ where: { tenantId, name, key: null }, select: { id: true } });
    if (sameName) {
      await db.role.update({ where: { tenantId: tenantId, id: sameName.id }, data: { key, isSystem: true, updatedBy: byUserId } });
      ids[key] = sameName.id;
      continue;
    }
    const role = await db.role.create({
      data: {
        tenantId, key, name, description, isSystem: true, createdBy: byUserId, updatedBy: byUserId,
        // Sales scope (05): the Sales role sees only its own parties; a company can change it in Role Master.
        ownPartiesOnly: key === 'sales',
        permissions: { create: defaultRolePermissions(key).map((permission) => ({ tenantId, permission })) },
      },
      select: { id: true },
    });
    ids[key] = role.id;
  }
  return ids;
}
