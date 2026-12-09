import { LEDGER_GROUPS, PARTY_TYPES } from '@erp/shared';
import { createTestApp, makeTenant, TestApp } from './helpers';

/**
 * Database rules from 03_DATABASE, checked on the migrated schema itself, so a new table or column that breaks
 * them fails here: standard columns on every table, every foreign key indexed, enumerations checked by the
 * database, money numeric(18,2) and rates numeric(18,4).
 */
describe('Database schema rules (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => { t = await createTestApp(); });
  afterAll(() => t.close());

  const STANDARD = ['id', 'tenant_id', 'created_at', 'created_by', 'updated_at', 'updated_by', 'row_version', 'is_active'];
  /** sys_tenant is the tenant: its own id is the tenant id. */
  const EXEMPT: Record<string, string[]> = { sys_tenant: ['tenant_id'] };

  it('every table has the standard columns (01_DECISIONS #29)', async () => {
    const cols = await t.prisma.$queryRaw<{ table_name: string; column_name: string }[]>`
      SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name <> '_prisma_migrations'`;
    const byTable = new Map<string, Set<string>>();
    for (const c of cols) (byTable.get(c.table_name) ?? byTable.set(c.table_name, new Set()).get(c.table_name)!).add(c.column_name);
    expect(byTable.size).toBeGreaterThanOrEqual(14);
    const missing: string[] = [];
    for (const [table, have] of byTable) {
      for (const c of STANDARD) if (!have.has(c) && !(EXEMPT[table] ?? []).includes(c)) missing.push(`${table}.${c}`);
    }
    expect(missing).toEqual([]);
  });

  it('every foreign key is indexed (its columns lead an index)', async () => {
    const unindexed = await t.prisma.$queryRaw<{ fk: string }[]>`
      SELECT c.conrelid::regclass::text || '.' || c.conname AS fk
      FROM pg_constraint c
      WHERE c.contype = 'f' AND c.connamespace = 'public'::regnamespace
        AND NOT EXISTS (
          SELECT 1 FROM pg_index i
          WHERE i.indrelid = c.conrelid
            AND array_to_string((i.indkey::int2[])[0:array_length(c.conkey, 1) - 1], ',') = array_to_string(c.conkey, ','))`;
    expect(unindexed.map((r) => r.fk)).toEqual([]);
  });

  it('the database refuses party types and ledger groups that are not in packages/shared', async () => {
    const co = await makeTenant(t.prisma, 'Schema Co');
    await expect(t.prisma.party.create({ data: { tenantId: co.id, code: 'BAD-T', name: 'Bad type', type: 'OTHER' } })).rejects.toThrow();
    await expect(t.prisma.ledger.create({ data: { tenantId: co.id, code: 'BAD-G', name: 'Bad group', group: 'OTHER' } })).rejects.toThrow();
    for (const type of PARTY_TYPES) await t.prisma.party.create({ data: { tenantId: co.id, code: `OK-${type}`, name: type, type } });
    for (const group of LEDGER_GROUPS) await t.prisma.ledger.create({ data: { tenantId: co.id, code: `OK-${group}`, name: group, group } });
  });

  it('stores money as numeric(18,2) and rates as numeric(18,4)', async () => {
    const types = await t.prisma.$queryRaw<{ col: string; precision: number; scale: number }[]>`
      SELECT table_name || '.' || column_name AS col, numeric_precision AS precision, numeric_scale AS scale
      FROM information_schema.columns
      WHERE table_schema = 'public' AND data_type = 'numeric'`;
    const of = (col: string) => types.find((x) => x.col === col);
    expect(of('mst_ledger.opening_balance')).toMatchObject({ precision: 18, scale: 2 });
    expect(of('sys_role_permission.approval_limit')).toMatchObject({ precision: 18, scale: 2 });
    expect(of('mst_item.sales_rate')).toMatchObject({ precision: 18, scale: 4 });
    expect(of('mst_item.purchase_rate')).toMatchObject({ precision: 18, scale: 4 });
  });
});
