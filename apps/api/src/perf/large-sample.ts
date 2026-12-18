/**
 * 6f: a large sample dataset (invented data only) and the query-plan check of the slowest list and report queries.
 * Used by `npm run perf:plans` (scripts/perf-plans.ts, on any database you may fill) and by test/query-plans.e2e-spec.ts
 * (CI, smaller scale). The data: one sample company, parties, posted journal vouchers with their ledger rows across
 * the year, and audit rows. Nothing here is a real company, name or amount.
 */
import { randomUUID } from 'crypto';
import { Prisma, PrismaClient } from '@prisma/client';
import { DEFAULT_SETTINGS } from '@erp/shared';
import { provisionStandardData } from '../masters/standard-data';
import { provisionTenantRoles } from '../roles/provision';

type Db = PrismaClient;
export interface SampleCompany { tenantId: string; branchId: string; fyCode: string; fyStart: Date; fyEnd: Date; partyIds: string[] }
export interface SampleScale { parties: number; vouchers: number; auditRows: number }
export const CI_SCALE: SampleScale = { parties: 300, vouchers: 10_000, auditRows: 30_000 };
export const FULL_SCALE: SampleScale = { parties: 5_000, vouchers: 300_000, auditRows: 1_000_000 };

const CHUNK = 5_000;
const chunks = (n: number) => Array.from({ length: Math.ceil(n / CHUNK) }, (_, i) => [i * CHUNK, Math.min(n, (i + 1) * CHUNK)] as const);
const DAY = 86_400_000;

/** A sample company with the standard data, one branch and an open year (2026-27). */
export async function makeSampleCompany(prisma: Db, code: string, partyCount: number): Promise<SampleCompany> {
  const tenant = await prisma.tenant.create({ data: { code, name: `Sample Load Co ${code}`, settings: DEFAULT_SETTINGS as object } });
  const branch = await prisma.branch.create({ data: { tenantId: tenant.id, code: 'HO', name: 'Head Office (sample)' } });
  const fyStart = new Date('2026-04-01'), fyEnd = new Date('2027-03-31');
  await prisma.financialYear.create({ data: { tenantId: tenant.id, code: '2627', startDate: fyStart, endDate: fyEnd, isCurrent: true } });
  await provisionStandardData(prisma, tenant.id);
  await provisionTenantRoles(prisma, tenant.id);
  for (const [a, b] of chunks(partyCount)) {
    await prisma.party.createMany({ data: Array.from({ length: b - a }, (_, i) => ({ tenantId: tenant.id, type: 'CUSTOMER', code: `C${String(a + i).padStart(6, '0')}`, name: `Sample Customer ${a + i}` })) });
  }
  const partyIds = (await prisma.party.findMany({ where: { tenantId: tenant.id }, select: { id: true } })).map((p) => p.id);
  return { tenantId: tenant.id, branchId: branch.id, fyCode: '2627', fyStart, fyEnd, partyIds };
}

/**
 * Posted journals (two ledger rows each, balanced: Dr a party's debtor ledger, Cr sales) spread over the year, and
 * audit rows. Inserted in chunks of 5,000 inside a transaction each (the balance check runs at commit).
 */
export async function seedLargeSample(prisma: Db, c: SampleCompany, scale: SampleScale): Promise<void> {
  const jv = await prisma.voucherType.findFirstOrThrow({ where: { tenantId: c.tenantId, code: 'JV' } });
  const [dr, cr] = await prisma.ledger.findMany({ where: { tenantId: c.tenantId }, orderBy: { code: 'asc' }, take: 2, select: { id: true } });
  const days = Math.round((c.fyEnd.getTime() - c.fyStart.getTime()) / DAY);
  for (const [a, b] of chunks(scale.vouchers)) {
    const rows = Array.from({ length: b - a }, (_, i) => {
      const n = a + i;
      return { n, id: randomUUID(), date: new Date(c.fyStart.getTime() + (n % (days + 1)) * DAY), partyId: c.partyIds.length ? c.partyIds[n % c.partyIds.length] : null, amount: new Prisma.Decimal(100 + (n % 900)) };
    });
    await prisma.$transaction(async (tx) => {
      await tx.accVoucher.createMany({
        data: rows.map((r) => ({ id: r.id, tenantId: c.tenantId, branchId: c.branchId, fyCode: c.fyCode, voucherTypeId: jv.id, docNo: `JV/S/${r.n}`, docDate: r.date, partyId: r.partyId, adjustReason: 'Sample load data', totalDebit: r.amount, totalCredit: r.amount, status: 'AU' })),
      });
      await tx.ledgerEntry.createMany({
        data: rows.flatMap((r) => [
          { tenantId: c.tenantId, branchId: c.branchId, fyCode: c.fyCode, txnDate: r.date, voucherId: r.id, voucherTypeId: jv.id, docType: 'acc.journal', docId: r.id, docNo: `JV/S/${r.n}`, ledgerId: dr.id, partyId: r.partyId, debit: r.amount },
          { tenantId: c.tenantId, branchId: c.branchId, fyCode: c.fyCode, txnDate: r.date, voucherId: r.id, voucherTypeId: jv.id, docType: 'acc.journal', docId: r.id, docNo: `JV/S/${r.n}`, ledgerId: cr.id, credit: r.amount },
        ]),
      });
    }, { timeout: 120_000 });
  }
  const start = Date.now() - scale.auditRows * 1000;
  for (const [a, b] of chunks(scale.auditRows)) {
    await prisma.auditLog.createMany({ data: Array.from({ length: b - a }, (_, i) => ({ tenantId: c.tenantId, action: 'UPDATE', entity: (a + i) % 3 ? 'mst.party' : 'acc.journal', entityId: randomUUID(), createdAt: new Date(start + (a + i) * 1000) })) });
  }
  await prisma.$executeRawUnsafe('ANALYZE sys_audit_log, acc_ledger_entry, acc_voucher, mst_party');
}

/** The slowest list and report queries, as the services run them (same filters and order). Values are bound by Postgres. */
export function planQueries(c: SampleCompany): { name: string; table: string; sql: string; params: unknown[] }[] {
  const month = [new Date(c.fyStart.getTime() + 60 * DAY), new Date(c.fyStart.getTime() + 90 * DAY)];
  return [
    { name: 'Audit log, newest first', table: 'sys_audit_log', sql: 'SELECT * FROM sys_audit_log WHERE tenant_id = $1::uuid ORDER BY created_at DESC LIMIT 50', params: [c.tenantId] },
    { name: 'Day Book, one month', table: 'acc_ledger_entry', sql: 'SELECT * FROM acc_ledger_entry WHERE tenant_id = $1::uuid AND branch_id = $2::uuid AND txn_date BETWEEN $3::date AND $4::date ORDER BY txn_date, seq LIMIT 50', params: [c.tenantId, c.branchId, ...month] },
    { name: 'Party ledger', table: 'acc_ledger_entry', sql: 'SELECT * FROM acc_ledger_entry WHERE tenant_id = $1::uuid AND party_id = $2::uuid ORDER BY txn_date, seq', params: [c.tenantId, c.partyIds[0] ?? c.tenantId] },
    { name: 'Journal list, newest first', table: 'acc_voucher', sql: 'SELECT * FROM acc_voucher WHERE tenant_id = $1::uuid AND branch_id = $2::uuid AND fy_code = $3 ORDER BY doc_date DESC, created_at DESC LIMIT 25', params: [c.tenantId, c.branchId, c.fyCode] },
    { name: 'Ledger balance to a date', table: 'acc_ledger_entry', sql: 'SELECT ledger_id, sum(debit), sum(credit) FROM acc_ledger_entry WHERE tenant_id = $1::uuid AND ledger_id = (SELECT id FROM mst_ledger WHERE tenant_id = $1::uuid ORDER BY code LIMIT 1) AND txn_date <= $2::date GROUP BY ledger_id', params: [c.tenantId, month[0]] },
    { name: 'Party list by name', table: 'mst_party', sql: 'SELECT * FROM mst_party WHERE tenant_id = $1::uuid ORDER BY name LIMIT 25', params: [c.tenantId] },
  ];
}

export interface PlanResult { name: string; table: string; seqScan: boolean; ms: number; plan: string }

/** Every node of a JSON plan. */
function nodes(p: Record<string, unknown>): Record<string, unknown>[] {
  return [p, ...((p.Plans as Record<string, unknown>[] | undefined) ?? []).flatMap(nodes)];
}

/** EXPLAIN ANALYZE of each query: whether it reads the large table whole (Seq Scan), and how long it took. */
export async function checkPlans(prisma: Db, c: SampleCompany): Promise<PlanResult[]> {
  const out: PlanResult[] = [];
  for (const q of planQueries(c)) {
    const [row] = await prisma.$queryRawUnsafe<{ 'QUERY PLAN': { Plan: Record<string, unknown>; 'Execution Time': number }[] }[]>(`EXPLAIN (ANALYZE, FORMAT JSON) ${q.sql}`, ...q.params);
    const top = row['QUERY PLAN'][0];
    const all = nodes(top.Plan);
    out.push({
      name: q.name, table: q.table, ms: Math.round(top['Execution Time'] * 10) / 10,
      seqScan: all.some((n) => n['Node Type'] === 'Seq Scan' && n['Relation Name'] === q.table),
      plan: all.map((n) => `${n['Node Type']}${n['Index Name'] ? ` using ${n['Index Name']}` : ''}${n['Relation Name'] ? ` on ${n['Relation Name']}` : ''}`).join(' > '),
    });
  }
  return out;
}
