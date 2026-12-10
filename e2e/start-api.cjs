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

  const env = { ...process.env, DATABASE_URL: url.toString() };
  execSync('npx prisma migrate deploy', { cwd: api, env, stdio: 'pipe' });
  execSync('npx ts-node prisma/seed.ts', { cwd: api, env: { ...env, SEED_TENANT_CODE: process.env.UI_TENANT, SEED_ADMIN_USER: 'admin', SEED_ADMIN_PASSWORD: process.env.UI_ADMIN_PASSWORD, SEED_TENANT_NAME: 'Sample Engineering Works' }, stdio: 'pipe' });

  const db = new PrismaClient({ datasources: { db: { url: url.toString() } } });
  const tenant = await db.tenant.findUniqueOrThrow({ where: { code: process.env.UI_TENANT } });
  const user = await db.user.findFirstOrThrow({ where: { tenantId: tenant.id, username: 'admin' } });
  const works = await db.branch.create({ data: { tenantId: tenant.id, code: 'WK', name: 'Sample Works' } });
  await db.userBranch.create({ data: { tenantId: tenant.id, userId: user.id, branchId: works.id } });
  await db.$disconnect();

  const child = spawn(process.execPath, ['dist/main.js'], { cwd: api, env: { ...env, PORT: process.env.UI_API_PORT }, stdio: 'inherit' });
  const stop = () => child.kill();
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  child.on('exit', (code) => process.exit(code ?? 0));
}

main().catch((e) => { console.error(e); process.exit(1); });
