import { readFileSync } from 'fs';
import { join } from 'path';
import { cleanName, defaultRolePermissions, nameKey, ROLE_KEYS, STANDARD_INDUSTRIES, STANDARD_REGIONS } from '@erp/shared';
import { Lookups, resolve } from '../import/import.module';

/** Regions and industries: which names are one value (the save, the import and the migration share the rule), and the standard lists. */
describe('Region and industry names', () => {
  it('names that differ only in case or spacing are one value', () => {
    const typed = ['West Zone', 'west zone', ' WEST  ZONE ', 'West\tZone', 'West\u00a0Zone'];
    expect(new Set(typed.map(nameKey))).toEqual(new Set(['west zone']));
  });

  it('other differences stay apart', () => {
    expect(new Set(['West', 'West Zone', 'WestZone', 'West-Zone'].map(nameKey)).size).toBe(4);
  });

  it('a name is stored tidy, in the case it was typed; only spaces is no name', () => {
    expect(cleanName('  Food   and  Beverages ')).toBe('Food and Beverages');
    expect(cleanName(' \t ')).toBe('');
  });

  it('a party import finds the value whatever its case or spacing, and names one that is not in the list', () => {
    const l = new Lookups();
    l.regions.set(nameKey('Tamil Nadu'), 'r1');
    l.industries.set(nameKey('Food and beverages'), 'i1');
    const row = { code: 'P1', name: 'Sample Co', type: 'CUSTOMER' };
    expect(resolve('parties', { ...row, region: 'tamil  NADU', industry: 'FOOD and Beverages' }, l)).toMatchObject({ data: { regionId: 'r1', industryId: 'i1' } });
    expect(resolve('parties', { ...row, region: 'Nowhere' }, l)).toEqual({ error: expect.stringContaining('unknown region "Nowhere"') });
    expect(resolve('parties', { ...row, industry: 'Nothing' }, l)).toEqual({ error: expect.stringContaining('unknown industry "Nothing"') });
    expect(resolve('parties', row, l)).not.toHaveProperty('error');
  });

  it('the standard lists hold no value twice, and existing companies get the same ones from the migration', () => {
    expect(STANDARD_REGIONS).toHaveLength(36); // 28 states and 8 union territories
    const sql = readFileSync(join(__dirname, '..', '..', 'prisma', 'migrations', '20270114090000_region_industry_masters', 'migration.sql'), 'utf8');
    for (const [block, list] of [['regions', STANDARD_REGIONS], ['industries', STANDARD_INDUSTRIES]] as const) {
      expect(new Set(list.map(nameKey)).size).toBe(list.length);
      const text = sql.split(`-- ${block}:begin`)[1].split(`-- ${block}:end`)[0];
      expect([...text.matchAll(/\('([^']+)'\)/g)].map((m) => m[1])).toEqual([...list]);
    }
  });

  it('only Admin maintains the lists; the roles that fill in a party may pick from them', () => {
    const having = (key: string) => ROLE_KEYS.filter((r) => defaultRolePermissions(r).includes(key));
    for (const k of ['mst.region', 'mst.industry']) {
      expect([having(`${k}.create`), having(`${k}.edit`)]).toEqual([['admin'], ['admin']]);
      expect(having(`${k}.view`)).toEqual(expect.arrayContaining(['admin', 'sales', 'accounts']));
    }
  });
});
