import { execSync } from 'child_process';
import { join } from 'path';
import { PrismaClient } from '@prisma/client';
import { isStaleRun, newRunName, RUN_ENV, urlFor } from './e2e-db';

/**
 * Creates this run's own database and applies all migrations (see e2e-db.ts for why each run has its own).
 * Also drops run databases left over by killed runs. Never empties a database another run may be using.
 */
export default async function globalSetup() {
  const name = newRunName();
  const admin = new PrismaClient({ datasources: { db: { url: urlFor('postgres') } } });
  try {
    const all = await admin.$queryRaw<{ datname: string }[]>`SELECT datname FROM pg_database`;
    for (const { datname } of all) {
      if (isStaleRun(datname)) await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${datname}" WITH (FORCE)`);
    }
    await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`); // name made by newRunName: letters, digits, _
  } finally {
    await admin.$disconnect();
  }
  execSync('npx prisma migrate deploy', { cwd: join(__dirname, '..'), env: { ...process.env, DATABASE_URL: urlFor(name) }, stdio: 'pipe' });
  // Test workers start after global setup and inherit this.
  process.env[RUN_ENV] = name;
}
