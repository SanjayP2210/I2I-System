import { PrismaClient } from '@prisma/client';
import globalSetup from './global-setup';
import { e2eBaseName, isStaleRun, newRunName, RUN_ENV, runDatabaseName, urlFor } from './e2e-db';
import { bearer, createTestApp, makeTenant, signIn, TestApp } from './helpers';

/**
 * The cause of the 2026-12-09 flaky failure: every run emptied one shared database at its start, so a run started
 * during another run wiped the first run's data mid-suite. Each run now has its own database. This starts a second
 * "run" in the middle of this suite, exactly as the overlapping run did, and checks nothing here is touched.
 */
describe('E2E runs are isolated (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); });
  afterAll(() => t.close());

  const admin = () => new PrismaClient({ datasources: { db: { url: urlFor('postgres') } } });

  it('closing an app releases its database connections, so suites do not pile them up', async () => {
    // The cause of the 2026-12-09 master-links failure: app.close() left Prisma's pool open, about two connections per
    // suite, until a suite's setup was refused a connection once another run or the dev API shared the server.
    const db = admin();
    const count = async () => (await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = ${runDatabaseName()}`)[0].n;
    try {
      const before = await count();
      const other = await createTestApp();
      await Promise.all([1, 2, 3, 4].map(() => other.prisma.tenant.count())); // open several pooled connections
      expect(await count()).toBeGreaterThan(before);
      await other.close();
      expect(await count()).toBe(before);
    } finally {
      await db.$disconnect();
    }
  });

  it('another run starting in the middle of this one leaves this run\'s data alone', async () => {
    const co = await makeTenant(t.prisma, 'Isolation Co');
    const token = (await signIn(t, co.code, co.admin)).accessToken;
    const mine = runDatabaseName();

    await globalSetup(); // what another session's `npm run test:e2e` does at its start
    const other = process.env[RUN_ENV]!;
    process.env[RUN_ENV] = mine;
    try {
      expect(other).not.toBe(mine);
      expect(await t.prisma.tenant.count({ where: { id: co.id } })).toBe(1);
      expect((await t.http().get('/api/v1/auth/me').set(bearer(token))).status).toBe(200);
    } finally {
      const db = admin();
      await db.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${other}" WITH (FORCE)`);
      await db.$disconnect();
    }
  });

  it('names run databases after the base, and treats only old ones as leftovers', () => {
    const base = e2eBaseName();
    const name = newRunName(new Date('2026-12-09T07:00:00Z'));
    expect(name).toMatch(new RegExp(`^${base}_20261209070000_[a-f0-9]{6}$`));
    expect(isStaleRun(name, new Date('2026-12-09T12:59:00Z'))).toBe(false);
    expect(isStaleRun(name, new Date('2026-12-09T13:01:00Z'))).toBe(true);
    expect(isStaleRun(base, new Date('2030-01-01'))).toBe(false);   // the base database itself, never
    expect(isStaleRun('erp', new Date('2030-01-01'))).toBe(false);  // the dev database, never
  });

  it('drops a leftover database of a killed run at the next run\'s start', async () => {
    const leftover = newRunName(new Date(Date.now() - 7 * 3600_000));
    const db = admin();
    try {
      await db.$executeRawUnsafe(`CREATE DATABASE "${leftover}"`);
      const mine = runDatabaseName();
      await globalSetup();
      const other = process.env[RUN_ENV]!;
      process.env[RUN_ENV] = mine;
      const names = (await db.$queryRaw<{ datname: string }[]>`SELECT datname FROM pg_database`).map((r) => r.datname);
      expect(names).not.toContain(leftover);
      expect(names).toContain(mine);
      await db.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${other}" WITH (FORCE)`);
    } finally {
      await db.$disconnect();
    }
  });
});
