import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { ACTIONS, DEFAULT_SETTINGS, MODULES } from '@erp/shared';

const prisma = new PrismaClient();

/** Creates one demo tenant with an Admin role and user. Credentials come from env, never hardcoded in the app. */
async function main() {
  const code = process.env.SEED_TENANT_CODE || 'DEMO';
  const username = process.env.SEED_ADMIN_USER || 'admin';
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!password || password.length < 8) throw new Error('Set SEED_ADMIN_PASSWORD (min 8 chars)');

  const tenant = await prisma.tenant.upsert({
    where: { code },
    update: {},
    create: { code, name: process.env.SEED_TENANT_NAME || 'Demo Company', settings: DEFAULT_SETTINGS as any },
  });
  await prisma.branch.upsert({
    where: { tenantId_code: { tenantId: tenant.id, code: 'HO' } },
    update: {},
    create: { tenantId: tenant.id, code: 'HO', name: 'Head Office' },
  });
  await prisma.financialYear.upsert({
    where: { tenantId_code: { tenantId: tenant.id, code: '2627' } },
    update: {},
    create: { tenantId: tenant.id, code: '2627', startDate: new Date('2026-04-01'), endDate: new Date('2027-03-31'), isCurrent: true },
  });

  const all = MODULES.flatMap((m) => m.resources.flatMap((r) => ACTIONS.map((a) => `${m.key}.${r.key}.${a}`)));
  const role = await prisma.role.upsert({
    where: { tenantId_name: { tenantId: tenant.id, name: 'Admin' } },
    update: {},
    create: { tenantId: tenant.id, name: 'Admin', isSystem: true, permissions: { create: all.map((permission) => ({ tenantId: tenant.id, permission })) } },
  });
  await prisma.user.upsert({
    where: { tenantId_username: { tenantId: tenant.id, username } },
    update: {},
    create: { tenantId: tenant.id, username, fullName: 'Administrator', passwordHash: await bcrypt.hash(password, 10), roles: { create: [{ roleId: role.id }] } },
  });
  console.log(`Seeded tenant ${code} with admin user ${username}`);
}

main().finally(() => prisma.$disconnect());
