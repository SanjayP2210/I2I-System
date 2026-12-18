import '../env';
import { PrismaClient } from '@prisma/client';
import { OnboardInput, onboardTenant } from './onboard';

/**
 * On the server:  docker compose run --rm api onboard --code=ACME   (from a checkout:  npm run onboard:tenant -w @erp/api -- --code=ACME ...)
 * --code=ACME --name="Acme Works" --fy-start=2026 \
 *   --branch=HO:"Head Office":24AABCA1234F1Z5 --branch=WK:"Works" [--admin-user=admin] [--admin-name="..."] [--admin-email=...]
 * Prints the Admin password ONCE to the console. It is not stored in clear anywhere and not written to a file: copy it
 * to a password manager now and have the Admin change it at the first sign-in.
 */
function parse(argv: string[]): OnboardInput {
  const flags = new Map<string, string[]>();
  for (const a of argv) {
    const m = /^--([a-z-]+)=(.*)$/s.exec(a);
    if (m) flags.set(m[1], [...(flags.get(m[1]) ?? []), m[2]]);
  }
  const one = (k: string) => flags.get(k)?.[0];
  return {
    code: (one('code') ?? '').toUpperCase(), name: one('name') ?? '', fyStartYear: Number(one('fy-start')),
    branches: (flags.get('branch') ?? []).map((b) => { const [code, name, gstin] = b.split(':'); return { code: (code ?? '').toUpperCase(), name: name ?? '', gstin: gstin || undefined }; }),
    adminUsername: one('admin-user'), adminFullName: one('admin-name'), adminEmail: one('admin-email'),
  };
}

async function main() {
  const prisma = new PrismaClient();
  try {
    const r = await onboardTenant(prisma, parse(process.argv.slice(2)));
    console.log(`Company ${r.code} created: year ${r.financialYear}, branches ${r.branches.join(', ')}.`);
    console.log(`Admin user: ${r.adminUsername}`);
    console.log(`Admin password (shown once, not saved anywhere): ${r.adminPassword}`);
  } finally {
    await prisma.$disconnect();
  }
}
main().catch((e: unknown) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
