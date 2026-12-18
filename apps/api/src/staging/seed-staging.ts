import '../env';
import 'reflect-metadata';
import * as bcrypt from 'bcryptjs';
import { NestFactory } from '@nestjs/core';
import { BRANCH_HEADER, FY_HEADER, OPENING_STOCK_DOC, ORDER_DOC, PROD_ORDER_DOC } from '@erp/shared';
import { AppModule } from '../app.module';
import { PrismaService } from '../prisma.service';
import { AuthUser, loadAuthUser, resolveContext, WorkContext } from '../common/auth';
import { isStaging } from '../common/runtime';
import { DEMO_BOMS, DEMO_ITEMS, DEMO_PARTIES, DEMO_USERS, financialYearOf } from '../demo/demo-data';
import { seedDemoCompanies } from '../demo/seed-company';
import { SalesDocsService } from '../sales/sales-docs.service';
import { RequisitionService } from '../purchase/requisition.service';
import { generatePassword, STAGING_COMPANIES, STAGING_SETTINGS } from './staging-data';
import { seedProductionSample } from './production-sample';
import { NumberingService } from '../numbering/numbering.service';

/**
 * The staging seed (docs/STAGING.md): sample data only. In the image: `node dist/staging/seed-staging.js`.
 *
 * Loads a sample company ABC Traders with one user per role, branches, masters (parties, items, HSN, ledgers,
 * godowns, machines, BOMs), number series and approval rules, a second company XYZ Industries to check isolation,
 * and a few documents in different states made through the app's own services (numbering, audit and approvals
 * apply). Both companies use the test providers (FAKE) for e-invoice, email and SMS.
 *
 * Every user gets a generated password, printed once to this console and kept nowhere else: not in a file, a log
 * table or the database (only its bcrypt hash). Refuses to run outside APP_ENV=staging, and when the company is
 * already there (reset staging first), so the printed passwords are always the ones that work.
 */
async function signedIn(prisma: PrismaService, tenantId: string, username: string, branch: string, fy: string): Promise<{ u: AuthUser; ctx: WorkContext }> {
  const row = await prisma.user.findFirstOrThrow({ where: { tenantId, username }, select: { id: true } });
  const u = (await loadAuthUser(prisma, row.id, tenantId))!;
  await resolveContext(prisma, u, { [BRANCH_HEADER.toLowerCase()]: branch, [FY_HEADER.toLowerCase()]: fy });
  return { u, ctx: { tenantId, branchId: u.branch!.id, branchCode: u.branch!.code, fyCode: u.fy!.code, fyOpen: u.fy!.isOpen } };
}

async function main() {
  if (!isStaging()) throw new Error('This is the staging seed: it runs only with APP_ENV=staging');
  // This process only writes: no background worker takes jobs off the queue while it runs.
  process.env.PROCESS_ROLE = 'api';
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const prisma = app.get(PrismaService);
    if (await prisma.tenant.findUnique({ where: { code: STAGING_COMPANIES.main.code } })) {
      throw new Error(`Company ${STAGING_COMPANIES.main.code} is already loaded. Reset staging first (docs/STAGING.md, "Reset staging"), then seed again.`);
    }
    const passwords = new Map<string, string>();
    const hashFor = async (username: string, tenant: string) => {
      const p = generatePassword();
      passwords.set(`${tenant} / ${username}`, p);
      return bcrypt.hash(p, 10);
    };
    const summary = await seedDemoCompanies(prisma, { hashFor, names: STAGING_COMPANIES, settings: STAGING_SETTINGS });

    // Sample documents, through the services: a draft, one waiting for approval, one approved; a requisition.
    const tenant = await prisma.tenant.findUniqueOrThrow({ where: { code: STAGING_COMPANIES.main.code } });
    const fy = financialYearOf(new Date()).code;
    const sales = app.get(SalesDocsService);
    const reqs = app.get(RequisitionService);
    const today = new Date().toISOString().slice(0, 10);
    const id = async (model: 'party' | 'item', code: string) =>
      (await (prisma[model] as any).findFirstOrThrow({ where: { tenantId: tenant.id, code }, select: { id: true } })).id as string;
    const docs: string[] = [];
    const attempt = async (label: string, fn: () => Promise<string>) => {
      try { docs.push(`${label}: ${await fn()}`); } catch (e) { docs.push(`${label}: skipped (${e instanceof Error ? e.message : String(e)})`); }
    };
    const seller = await signedIn(prisma, tenant.id, 'sales1', 'HO', fy);
    const checker = await signedIn(prisma, tenant.id, 'ctrl1', 'HO', fy);
    const customers = DEMO_PARTIES.filter((p) => p.type === 'CUSTOMER' && p.marketing).slice(0, 3);
    const lines = [{ itemId: await id('item', 'PMP-5HP'), qty: 2 }, { itemId: await id('item', 'SEAL-25'), qty: 4 }];
    for (const [i, c] of customers.entries()) {
      await attempt(`Quotation for ${c.code}`, async () => {
        const q = await sales.create(seller.u, seller.ctx, 'quotation', { docDate: today, partyId: await id('party', c.code), lines, notes: 'Sample quotation (staging)' });
        if (i === 0) return `${q.docNo} draft`;
        const sent = await sales.act(seller.u, seller.ctx, 'quotation', q.id, 'submit', { rowVersion: q.rowVersion });
        if (i === 1) return `${q.docNo} waiting for approval`;
        await sales.act(checker.u, checker.ctx, 'quotation', q.id, 'approve', { rowVersion: (sent as { rowVersion: number }).rowVersion });
        return `${q.docNo} approved`;
      });
    }
    const store = await signedIn(prisma, tenant.id, 'stores1', 'WK', fy);
    await attempt('Purchase requisition', async () => {
      const r = await reqs.create(store.u, store.ctx, { docDate: today, department: 'Stores', remarks: 'Sample requisition (staging)', lines: [{ itemId: await id('item', 'BRG-6205'), qty: 20 }] });
      return `${r.docNo} draft`;
    });

    // Pre-go-live: an authorised production order for 2 pumps, nothing on a job card yet, and its parts in HO-MAIN,
    // so issue to job card (docs/FULL_TEST_GUIDE.md 4.4) can start at once.
    await attempt('Production order ready for a job card', async () => {
      const numbering = app.get(NumberingService);
      const series = { OP: ORDER_DOC.series, PROD: PROD_ORDER_DOC.series, OS: OPENING_STOCK_DOC.voucher } as const;
      const bom = DEMO_BOMS.find((b) => b.product === 'PMP-5HP')!;
      const user = async (username: string) => (await prisma.user.findFirstOrThrow({ where: { tenantId: tenant.id, username }, select: { id: true } })).id;
      const r = await seedProductionSample(prisma, {
        tenantId: tenant.id, branchCode: 'HO', fyCode: fy, date: financialYearOf(new Date()).start, godownCode: 'HO-MAIN', customerCode: 'C-CITY', productCode: 'PMP-5HP', qty: 2,
        materials: bom.lines.map((l) => ({ code: l.item, qtyPer: l.qty, stock: Math.ceil(l.qty * 2 * 2), rate: DEMO_ITEMS.find((x) => x.code === l.item)?.purchaseRate || 100 })),
        enteredBy: await user('prod1'), authBy: await user('admin'),
        docNo: (s, branchId) => numbering.next({ tenantId: tenant.id, branchId, fyCode: fy }, series[s]),
      });
      return `${r.prodOrderNo} authorised, 2 to make (order ${r.orderNo}; parts on opening stock ${r.openingStockNo} in HO-MAIN)`;
    });

    for (const l of summary) console.log(l);
    for (const d of docs) console.log(d);
    console.log('');
    console.log('Sign-in details (shown only now; not saved anywhere: copy them to your password manager):');
    for (const [who, p] of passwords) console.log(`  ${who.padEnd(20)} ${p}`);
    console.log(`Roles of the users: ${DEMO_USERS.map((u) => `${u.username}=${u.role}`).join(', ')}`);
  } finally {
    await app.close();
  }
}

if (require.main === module) {
  main().catch((e: unknown) => {
    console.error(`Staging seed failed: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  });
}
