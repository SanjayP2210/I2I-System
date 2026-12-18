import { ALL_PERMISSIONS, HIDEABLE_FIELDS, PARTY_TYPES, ROLE_KEYS, STANDARD_GST_RATES, STANDARD_UOMS } from '@erp/shared';
import { GSTIN_RE } from '../masters/masters.module';
import {
  DEMO_APPROVAL_RULES, DEMO_BOMS, DEMO_BRANCHES, DEMO_CITIES, DEMO_GRANTS, DEMO_HIDDEN_FIELDS, DEMO_HSN, DEMO_ITEMS,
  DEMO_PARTIES, DEMO_PAYMENT_TERMS, DEMO_USERS, financialYearOf,
} from './demo-data';

const unique = (xs: string[]) => new Set(xs).size === xs.length;

describe('demo data (npm run seed:demo)', () => {
  it('has one user per seeded role and a second Sales user reporting to the first', () => {
    for (const role of ROLE_KEYS) expect(DEMO_USERS.some((u) => u.role === role)).toBe(true);
    expect(DEMO_USERS.filter((u) => u.role === 'sales')).toHaveLength(2);
    expect(DEMO_USERS.find((u) => u.username === 'sales2')?.reportsTo).toBe('sales1');
    expect(unique(DEMO_USERS.map((u) => u.username))).toBe(true);
    for (const u of DEMO_USERS) for (const b of u.branches) expect(DEMO_BRANCHES.some((x) => x.code === b)).toBe(true);
  });

  it('has two branches on one GSTIN and one on another, each GSTIN valid', () => {
    const gstins = DEMO_BRANCHES.map((b) => b.gstin);
    expect(new Set(gstins).size).toBe(2);
    for (const g of gstins) expect(GSTIN_RE.test(g)).toBe(true);
  });

  it('has 6 customers and 3 vendors with valid GSTINs whose state matches their city', () => {
    expect(DEMO_PARTIES.filter((p) => p.type === 'CUSTOMER')).toHaveLength(6);
    expect(DEMO_PARTIES.filter((p) => p.type === 'VENDOR')).toHaveLength(3);
    expect(unique(DEMO_PARTIES.map((p) => p.code))).toBe(true);
    for (const p of DEMO_PARTIES) {
      expect(PARTY_TYPES).toContain(p.type);
      expect(GSTIN_RE.test(p.gstin)).toBe(true);
      expect(DEMO_CITIES.find((c) => c.name === p.city)?.state).toBe(p.gstin.slice(0, 2));
      expect(DEMO_PAYMENT_TERMS.some((t) => t.code === p.term)).toBe(true);
    }
  });

  it('has 20 items on seeded units and demo HSN codes with active standard slabs', () => {
    expect(DEMO_ITEMS).toHaveLength(20);
    expect(unique(DEMO_ITEMS.map((i) => i.code))).toBe(true);
    for (const i of DEMO_ITEMS) {
      expect(STANDARD_UOMS.some((u) => u.code === i.uom)).toBe(true);
      expect(DEMO_HSN.some((h) => h.code === i.hsn)).toBe(true);
    }
    for (const h of DEMO_HSN) expect(STANDARD_GST_RATES.find((r) => r.code === h.tax)?.isActive).toBe(true);
    expect(DEMO_ITEMS.some((i) => i.purchaseRate > 0)).toBe(true);
  });

  it('has payment terms that add up to 100', () => {
    for (const t of DEMO_PAYMENT_TERMS) expect(t.advancePct + t.balancePct).toBe(100);
  });

  it('builds BOMs for two products from demo items only', () => {
    expect(DEMO_BOMS).toHaveLength(2);
    for (const b of DEMO_BOMS) {
      expect(DEMO_ITEMS.some((i) => i.code === b.product)).toBe(true);
      for (const l of b.lines) expect(DEMO_ITEMS.some((i) => i.code === l.item && i.code !== b.product)).toBe(true);
    }
  });

  it('grants only catalog keys and hides only hideable fields', () => {
    for (const grants of Object.values(DEMO_GRANTS)) for (const g of grants!) expect(ALL_PERMISSIONS).toContain(g.key);
    for (const fields of Object.values(DEMO_HIDDEN_FIELDS)) for (const f of fields!) expect(HIDEABLE_FIELDS).toContain(f);
    for (const r of DEMO_APPROVAL_RULES) expect(ALL_PERMISSIONS).toContain(`${r.docType}.approve`);
  });

  it('has approval bands of one step that do not overlap', () => {
    const byStep = new Map<string, typeof DEMO_APPROVAL_RULES[number][]>();
    for (const r of DEMO_APPROVAL_RULES) byStep.set(`${r.docType}:${r.step}`, [...(byStep.get(`${r.docType}:${r.step}`) ?? []), r]);
    for (const rules of byStep.values()) {
      const sorted = [...rules].sort((a, b) => a.min - b.min);
      for (let i = 1; i < sorted.length; i++) expect(sorted[i].min).toBeGreaterThan(sorted[i - 1].max ?? Infinity);
    }
  });

  it('finds the financial year of a date', () => {
    expect(financialYearOf(new Date('2026-12-10'))).toEqual({ code: '2627', start: '2026-04-01', end: '2027-03-31' });
    expect(financialYearOf(new Date('2027-03-31'))).toEqual({ code: '2627', start: '2026-04-01', end: '2027-03-31' });
    expect(financialYearOf(new Date('2027-04-01')).code).toBe('2728');
  });

  it('6h: the godowns of the locations exist, and each godown used by QC has a rejected bay', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { DEMO_LOCATIONS, DEMO_GODOWNS, DEMO_LEDGERS } = require('./demo-data');
    const godowns = DEMO_GODOWNS.map((g: { code: string }) => g.code);
    expect(DEMO_LOCATIONS.every((l: { godown: string }) => godowns.includes(l.godown))).toBe(true);
    expect(DEMO_LOCATIONS.filter((l: { isRejected?: boolean }) => l.isRejected).map((l: { godown: string }) => l.godown).sort()).toEqual(['HO-MAIN', 'WK-RM']);
    expect(DEMO_LEDGERS.find((l: { code: string }) => l.code === 'TRAVEL')).toMatchObject({ group: 'EXPENSE' });
  });
});
