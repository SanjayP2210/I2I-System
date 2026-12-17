/**
 * npm run seed:demo: a demo company (code DMO) and a second one (DMO2) with invented sample data, for the manual
 * test walk-through in docs/MANUAL_TEST_GUIDE.md. Safe to run twice: every row is found by its natural key first.
 * The password of every demo user comes from DEMO_PASSWORD and is printed only to this console.
 * The staging site uses its own seed with one generated password per user (src/staging/seed-staging.ts).
 */
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { DEMO_USERS } from '../src/demo/demo-data';
import { seedDemoCompanies } from '../src/demo/seed-company';

const prisma = new PrismaClient();

async function main() {
  const password = process.env.DEMO_PASSWORD;
  if (!password || password.length < 10) throw new Error('Set DEMO_PASSWORD (at least 10 characters, not a common password) before npm run seed:demo');
  const hash = await bcrypt.hash(password, 10);
  const lines = await seedDemoCompanies(prisma, { hashFor: async () => hash });
  for (const l of lines) console.log(l);
  console.log(`Users: ${DEMO_USERS.map((u) => u.username).join(', ')}`);
  console.log(`Password for every demo user (from DEMO_PASSWORD, not stored anywhere): ${password}`);
}

main()
  .catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
