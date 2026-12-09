import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { DEFAULT_SETTINGS } from '@erp/shared';
import { provisionTenantRoles } from '../src/roles/provision';
import { provisionStandardData } from '../src/masters/standard-data';

const prisma = new PrismaClient();

/** Creates one demo company with the standard data (states, currencies, units, GST rates), a Head Office branch, the year 2627, its 12 seeded roles and an admin user who works at HO. Credentials come from env, never hardcoded. */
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
  const branch = await prisma.branch.upsert({
    where: { tenantId_code: { tenantId: tenant.id, code: 'HO' } },
    update: {},
    create: { tenantId: tenant.id, code: 'HO', name: 'Head Office' },
  });
  await prisma.financialYear.upsert({
    where: { tenantId_code: { tenantId: tenant.id, code: '2627' } },
    update: {},
    create: { tenantId: tenant.id, code: '2627', startDate: new Date('2026-04-01'), endDate: new Date('2027-03-31'), isCurrent: true },
  });

  await provisionStandardData(prisma, tenant.id);
  const roles = await provisionTenantRoles(prisma, tenant.id);
  await prisma.user.upsert({
    where: { tenantId_username: { tenantId: tenant.id, username } },
    update: {},
    create: { tenantId: tenant.id, username, fullName: 'Administrator', passwordHash: await bcrypt.hash(password, 10), roles: { create: [{ roleId: roles.admin, tenantId: tenant.id }] }, branches: { create: [{ branchId: branch.id, tenantId: tenant.id }] } },
  });
  console.log(`Seeded tenant ${code} with 12 roles and admin user ${username}`);
}

main().finally(() => prisma.$disconnect());
