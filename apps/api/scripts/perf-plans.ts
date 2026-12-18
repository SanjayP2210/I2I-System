/**
 * 6f: fills a database with a large sample dataset (invented data only) and prints the query plans of the slowest
 * list and report queries. Run it against a copy or a throwaway database, never production:
 *   DATABASE_URL=postgresql://.../erp_perf npx prisma migrate deploy && DATABASE_URL=... npm run perf:plans [-- --ci]
 * --ci uses the smaller CI scale. Each run adds a new sample company (code PERFxxxx); drop the database after.
 */
import '../src/env';
import { PrismaClient } from '@prisma/client';
import { checkPlans, CI_SCALE, FULL_SCALE, makeSampleCompany, seedLargeSample } from '../src/perf/large-sample';

async function main() {
  if (process.env.NODE_ENV === 'production' && !process.argv.includes('--yes-this-is-a-copy')) {
    throw new Error('Refused: NODE_ENV=production. Run against a copy, with --yes-this-is-a-copy if it truly is one.');
  }
  const scale = process.argv.includes('--ci') ? CI_SCALE : FULL_SCALE;
  const prisma = new PrismaClient();
  try {
    const t0 = Date.now();
    const c = await makeSampleCompany(prisma, `PERF${Date.now().toString(36).slice(-5).toUpperCase()}`, scale.parties);
    await seedLargeSample(prisma, c, scale);
    console.log(`Sample data: ${scale.parties} parties, ${scale.vouchers} journals (${scale.vouchers * 2} ledger rows), ${scale.auditRows} audit rows in ${Math.round((Date.now() - t0) / 1000)} s`);
    for (const r of await checkPlans(prisma, c)) {
      console.log(`${r.seqScan ? 'SEQ SCAN' : 'ok      '} ${String(r.ms).padStart(8)} ms  ${r.name}: ${r.plan}`);
    }
  } finally {
    await prisma.$disconnect();
  }
}
main().catch((e: unknown) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
