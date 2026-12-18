/**
 * Starts the API for the Playwright path on its own throwaway database (invented sample data only):
 * drops and recreates the UI database, applies the migrations, runs the seed (one company, admin user), adds a
 * second branch so the sign-in asks for a branch and year, then runs the built API (apps/api/dist) in the foreground.
 * Playwright starts this as a web server and stops it at the end. Needs `npm run build` first.
 */
const { execSync, spawn } = require('child_process');
const { join } = require('path');
const { PrismaClient } = require('@prisma/client');

const api = join(__dirname, '..', 'apps', 'api');
const url = new URL(process.env.UI_DATABASE_URL || 'postgresql://erp:erp@localhost:5433/erp_ui');
const name = url.pathname.slice(1);
if (!/^[a-z0-9_]+_ui$/.test(name)) throw new Error(`UI database name must end in "_ui" (got "${name}"): it is dropped on every run`);
const at = (db) => { const u = new URL(url); u.pathname = `/${db}`; return u.toString(); };

async function main() {
  const admin = new PrismaClient({ datasources: { db: { url: at('postgres') } } });
  await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
  await admin.$disconnect();

  // GSP jobs (slice 2d-2): a throwaway credentials key, a short retry delay and, with REDIS_URL (CI), its own queue prefix.
  const env = {
    ...process.env, DATABASE_URL: url.toString(), GSP_CREDENTIALS_KEY: process.env.GSP_CREDENTIALS_KEY || require('crypto').randomBytes(32).toString('hex'),
    GSP_RETRY_DELAY_MS: '200', QUEUE_PREFIX: name,
  };
  execSync('npx prisma migrate deploy', { cwd: api, env, stdio: 'pipe' });
  execSync('npx ts-node prisma/seed.ts', { cwd: api, env: { ...env, SEED_TENANT_CODE: process.env.UI_TENANT, SEED_ADMIN_USER: 'admin', SEED_ADMIN_PASSWORD: process.env.UI_ADMIN_PASSWORD, SEED_TENANT_NAME: 'Sample Engineering Works' }, stdio: 'pipe' });

  const db = new PrismaClient({ datasources: { db: { url: url.toString() } } });
  const tenant = await db.tenant.findUniqueOrThrow({ where: { code: process.env.UI_TENANT } });
  const user = await db.user.findFirstOrThrow({ where: { tenantId: tenant.id, username: 'admin' } });
  const works = await db.branch.create({ data: { tenantId: tenant.id, code: 'WK', name: 'Sample Works' } });
  await db.userBranch.create({ data: { tenantId: tenant.id, userId: user.id, branchId: works.id } });

  // Phase 2a sample data: both branches in Gujarat, a pump with an HSN code and rate, a customer in Gujarat, and a
  // second administrator to approve what the first one enters (maker-checker).
  const gujarat = await db.state.findFirstOrThrow({ where: { tenantId: tenant.id, gstStateCode: '24' } });
  // One sample GSTIN for both branches (slice 2d-1: invoices need it; they share its INV series).
  await db.branch.updateMany({ where: { tenantId: tenant.id }, data: { stateId: gujarat.id, gstin: '24AAACS1234F1Z5' } });
  const tax = await db.tax.findFirstOrThrow({ where: { tenantId: tenant.id, rate: 18 } });
  const hsn = await db.hsn.create({ data: { tenantId: tenant.id, code: '84137010', description: 'Sample centrifugal pumps', taxId: tax.id } });
  await db.hsnRate.create({ data: { tenantId: tenant.id, hsnId: hsn.id, taxId: tax.id, effectiveFrom: new Date('2017-07-01') } });
  const nos = await db.uom.findFirstOrThrow({ where: { tenantId: tenant.id, code: 'NOS' } });
  await db.item.create({ data: { tenantId: tenant.id, code: 'SMP-PUMP', name: 'Sample Monoblock Pump 2 HP', uomId: nos.id, hsnId: hsn.id, salesRate: 18500, purchaseRate: 12000 } });
  // A sample GSTIN, so the slice 2d-2 invoice needs an IRN (B2B) from the test GSP.
  await db.party.create({ data: { tenantId: tenant.id, code: 'SMP-CUST', name: 'Sample Textiles Pvt Ltd', type: 'CUSTOMER', stateId: gujarat.id, gstin: '24AABCS9999K1Z1' } });
  // Phase 3c: a supplier in the branches' state (CGST and SGST on its purchase orders).
  await db.party.create({ data: { tenantId: tenant.id, code: 'SMP-VEND', name: 'Sample Castings Supplier', type: 'VENDOR', stateId: gujarat.id, gstin: '24AABCS8888L1Z2' } });
  // Phase 5h: an expense head for the staff expense claim of the browser path.
  await db.ledger.create({ data: { tenantId: tenant.id, code: 'SMP-TRAVEL', name: 'Sample Travel Expense', group: 'EXPENSE' } });
  // Phase 3a sample data: a godown in the Sample Works branch, for the opening stock the dispatch steps take from.
  const main = await db.godown.create({ data: { tenantId: tenant.id, branchId: works.id, code: 'MAIN', name: 'Sample Main Store' } });
  // Phase 3e: a rejected-stock bay in MAIN, where QC puts rejected goods (never usable stock).
  const bin = await db.locationType.findFirstOrThrow({ where: { tenantId: tenant.id, code: 'BIN' } });
  await db.location.create({ data: { tenantId: tenant.id, godownId: main.id, locationTypeId: bin.id, code: 'REJ', name: 'Sample Rejected Bay', isRejected: true } });
  const adminRole = await db.role.findFirstOrThrow({ where: { tenantId: tenant.id, key: 'admin' } });
  const bcrypt = require('bcryptjs');
  const branches = await db.branch.findMany({ where: { tenantId: tenant.id }, select: { id: true } });
  const checker = await db.user.create({ data: {
    tenantId: tenant.id, username: 'checker', fullName: 'Sample Checker', passwordHash: await bcrypt.hash(process.env.UI_CHECKER_PASSWORD, 10),
    roles: { create: [{ tenantId: tenant.id, roleId: adminRole.id }] }, branches: { create: branches.map((b) => ({ tenantId: tenant.id, branchId: b.id })) },
  } });
  // Pre-go-live: issue to job card (e2e/phase6.spec.ts). In the Head Office branch, which no other browser step uses,
  // so the Sample Works stock and numbers the other steps check stay as they are: an authorised production order for
  // 3 sample assemblies (nothing on a job card), its order BOM of 2 shafts each, and 10 shafts on opening stock.
  const ho = await db.branch.findFirstOrThrow({ where: { tenantId: tenant.id, code: 'HO' } });
  await db.godown.create({ data: { tenantId: tenant.id, branchId: ho.id, code: 'HO-STORE', name: 'Sample Head Office Store' } });
  await db.item.create({ data: { tenantId: tenant.id, code: 'SMP-ASSY', name: 'Sample Pump Assembly', uomId: nos.id, hsnId: hsn.id, salesRate: 25000, purchaseRate: 0 } });
  await db.item.create({ data: { tenantId: tenant.id, code: 'SMP-SHAFT', name: 'Sample Pump Shaft', uomId: nos.id, hsnId: hsn.id, salesRate: 900, purchaseRate: 400 } });
  const { seedProductionSample } = require(join(api, 'dist', 'staging', 'production-sample.js'));
  await seedProductionSample(db, {
    tenantId: tenant.id, branchCode: 'HO', fyCode: '2627', date: '2026-04-01', godownCode: 'HO-STORE', customerCode: 'SMP-CUST', productCode: 'SMP-ASSY', qty: 3,
    materials: [{ code: 'SMP-SHAFT', qtyPer: 2, stock: 10, rate: 400 }], enteredBy: user.id, authBy: checker.id,
    docNo: async (series) => `${process.env.UI_TENANT}/HO/${series}/SAMPLE-1/2627`,
  });
  await db.$disconnect();

  const child = spawn(process.execPath, ['dist/main.js'], { cwd: api, env: { ...env, PORT: process.env.UI_API_PORT, RATE_LIMIT: 'off' }, stdio: 'inherit' });
  const stop = () => child.kill();
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  child.on('exit', (code) => process.exit(code ?? 0));
}

main().catch((e) => { console.error(e); process.exit(1); });
