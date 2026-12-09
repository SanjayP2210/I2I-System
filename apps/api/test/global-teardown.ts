import { PrismaClient } from '@prisma/client';
import { runDatabaseName, urlFor } from './e2e-db';

/** Drops this run's database (only this run's: other runs keep theirs). */
export default async function globalTeardown() {
  const name = runDatabaseName();
  const admin = new PrismaClient({ datasources: { db: { url: urlFor('postgres') } } });
  try {
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  } finally {
    await admin.$disconnect();
  }
}
