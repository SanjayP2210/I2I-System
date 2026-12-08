import { execSync } from 'child_process';
import { join } from 'path';
import { PrismaClient } from '@prisma/client';
import { e2eDatabaseName, e2eDatabaseUrl } from './e2e-db';

/** Creates the e2e database if needed, applies all migrations, and deletes every row so each run starts empty. */
export default async function globalSetup() {
  const url = e2eDatabaseUrl();
  const name = e2eDatabaseName();

  const server = new URL(url);
  server.pathname = '/postgres';
  const admin = new PrismaClient({ datasources: { db: { url: server.toString() } } });
  try {
    const found = await admin.$queryRaw<{ n: number }[]>`SELECT 1 AS n FROM pg_database WHERE datname = ${name}`;
    if (!found.length) await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`); // name checked by e2eDatabaseUrl
  } finally {
    await admin.$disconnect();
  }

  execSync('npx prisma migrate deploy', { cwd: join(__dirname, '..'), env: { ...process.env, DATABASE_URL: url }, stdio: 'pipe' });

  const db = new PrismaClient({ datasources: { db: { url } } });
  try {
    const tables = await db.$queryRaw<{ tablename: string }[]>`
      SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
    if (tables.length) await db.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} CASCADE`);
  } finally {
    await db.$disconnect();
  }
}
