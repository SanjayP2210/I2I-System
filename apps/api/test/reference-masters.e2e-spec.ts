import { STANDARD_CURRENCIES, STANDARD_GST_RATES, STANDARD_STATES, STANDARD_UOMS } from '@erp/shared';
import { bearer, createTestApp, makeTenant, signIn, TestApp, TestTenant } from './helpers';

/**
 * Phase 1 reference masters: the same contract for each (list envelope, record, create, update with rowVersion and
 * 409 when stale, unique codes, audit in the same transaction, tenant isolation), each master's own rules, and the
 * standard data a new company starts with.
 */
describe('Reference masters (e2e)', () => {
  let t: TestApp;
  let A: TestTenant;
  let B: TestTenant;
  let a: string;
  let b: string;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    t = await createTestApp();
    A = await makeTenant(t.prisma, 'Masters Alpha');
    B = await makeTenant(t.prisma, 'Masters Beta');
    a = (await signIn(t, A.code, A.admin)).accessToken;
    b = (await signIn(t, B.code, B.admin)).accessToken;
    const st = (tenantId: string, code: string) => t.prisma.state.findFirstOrThrow({ where: { tenantId, code } });
    ids.countryA = (await t.prisma.country.findFirstOrThrow({ where: { tenantId: A.id, code: 'IN' } })).id;
    ids.stateA = (await st(A.id, 'MH')).id;
    ids.stateB = (await st(B.id, 'MH')).id;
    ids.taxA = (await t.prisma.tax.findFirstOrThrow({ where: { tenantId: A.id, code: 'GST18' } })).id;
    ids.taxB = (await t.prisma.tax.findFirstOrThrow({ where: { tenantId: B.id, code: 'GST18' } })).id;
  });
  afterAll(() => t.close());

  const api = (token: string) => ({
    get: (p: string) => t.http().get(`/api/v1/masters${p}`).set(bearer(token)),
    post: (p: string, body: object) => t.http().post(`/api/v1/masters${p}`).set(bearer(token)).send(body),
    put: (p: string, body: object) => t.http().put(`/api/v1/masters${p}`).set(bearer(token)).send(body),
  });

  it('a new company starts with the standard data only: India, its states with GST codes, currencies, units and GST rates', async () => {
    const states = (await api(a).get('/states?pageSize=100')).body;
    expect(states.total).toBe(STANDARD_STATES.length);
    expect(states.items.find((s: { code: string }) => s.code === 'GJ')).toMatchObject({ gstStateCode: '24', country: { code: 'IN' } });
    expect((await api(a).get('/currencies?pageSize=100')).body.total).toBe(STANDARD_CURRENCIES.length);
    expect((await api(a).get('/uoms?pageSize=100')).body.total).toBe(STANDARD_UOMS.length);
    const taxes = (await api(a).get('/tax-rates?pageSize=100')).body.items as { code: string; cgstRate: string; sgstRate: string; igstRate: string; isActive: boolean }[];
    expect(taxes).toHaveLength(STANDARD_GST_RATES.length);
    expect(taxes.find((x) => x.code === 'GST18')).toMatchObject({ cgstRate: '9', sgstRate: '9', igstRate: '18', isActive: true });
    expect(taxes.find((x) => x.code === 'GST28')!.isActive).toBe(false);
    for (const empty of ['/cities', '/payment-terms', '/hsn', '/godowns', '/machines']) expect((await api(a).get(empty)).body.total).toBe(0);
    const inr = (await api(a).get('/currencies?q=INR')).body.items[0];
    expect(Number(inr.rateToInr)).toBe(1);
    expect((await api(a).get('/currencies?q=USD')).body.items[0].rateToInr).toBeNull();
  });

  // path, a valid new record, a change to it, the field that must be unique
  const cases: [string, () => object, object, string][] = [
    ['countries', () => ({ code: 'NP', name: 'Nepal' }), { name: 'Nepal (updated)' }, 'code'],
    ['states', () => ({ countryId: ids.countryA, code: 'XS', name: 'Sample State', gstStateCode: null }), { name: 'Sample State 2' }, 'code'],
    ['cities', () => ({ stateId: ids.stateA, name: 'Sampleville', stdCode: '020' }), { stdCode: '0212' }, 'name'],
    ['regions', () => ({ name: 'Sample Zone' }), { isActive: false }, 'name'],
    ['industries', () => ({ name: 'Sample Industry' }), { isActive: false }, 'name'],
    ['currencies', () => ({ code: 'CHF', name: 'Swiss Franc', symbol: 'CHF', rateToInr: 95.1234 }), { rateToInr: 96.5 }, 'code'],
    ['payment-terms', () => ({ code: 'ADV30', name: '30% advance, balance 45 days after dispatch', advancePct: 30, balancePct: 70, trigger: 'DISPATCH', days: 45 }), { days: 60 }, 'code'],
    ['uoms', () => ({ code: 'KIT', name: 'Kits' }), { name: 'Kit' }, 'code'],
    ['tax-rates', () => ({ code: 'GST1.5', name: 'Sample 1.5%', rate: 1.5 }), { name: 'Sample 1.5% rate' }, 'code'],
    ['hsn', () => ({ code: '84581100', description: 'Sample lathe', taxId: ids.taxA }), { description: 'Sample lathe, CNC' }, 'code'],
    ['godowns', () => ({ branchId: A.branchId, code: 'MAIN', name: 'Main store' }), { name: 'Main store, ground floor' }, 'code'],
    ['machines', () => ({ model: 'SM-100', name: 'Sample machine', category: 'Lathe', warrantyMonths: 12 }), { warrantyMonths: 18 }, 'model'],
  ];

  describe.each(cases)('%s', (path, make, change, unique) => {
    let row: { id: string; rowVersion: number } & Record<string, unknown>;

    it('creates, lists, reads and updates a record, audited', async () => {
      const created = await api(a).post(`/${path}`, make());
      expect(created.status).toBe(201);
      row = created.body;
      const list = await api(a).get(`/${path}?pageSize=100`);
      expect(Object.keys(list.body).sort()).toEqual(['items', 'page', 'pageSize', 'total']);
      expect(list.body.items.map((r: { id: string }) => r.id)).toContain(row.id);
      expect((await api(a).get(`/${path}/${row.id}`)).body.id).toBe(row.id);
      const upd = await api(a).put(`/${path}/${row.id}`, { ...make(), ...change, rowVersion: row.rowVersion });
      expect(upd.status).toBe(200);
      expect(upd.body.rowVersion).toBe(row.rowVersion + 1);
      expect(await t.prisma.auditLog.count({ where: { tenantId: A.id, entityId: row.id } })).toBe(2);
    });

    it('refuses a stale save with 409 and changes nothing', async () => {
      const current = (await api(a).get(`/${path}/${row.id}`)).body;
      const stale = await api(a).put(`/${path}/${row.id}`, { ...make(), rowVersion: row.rowVersion });
      expect(stale.status).toBe(409);
      expect(stale.body.code).toBe('VERSION_CONFLICT');
      expect((await api(a).get(`/${path}/${row.id}`)).body).toEqual(current);
    });

    it(`refuses a second record with the same ${unique}`, async () => {
      const dup = await api(a).post(`/${path}`, make());
      expect(dup.status).toBe(409);
      expect(dup.body.code).toBe('DUPLICATE');
    });

    it('refuses an invalid record with field errors', async () => {
      const res = await api(a).post(`/${path}`, {});
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
      expect(res.body.fieldErrors.length).toBeGreaterThan(0);
    });

    it('tenant isolation: another company never sees or changes it', async () => {
      expect((await api(b).get(`/${path}?pageSize=100`)).body.items.map((r: { id: string }) => r.id)).not.toContain(row.id);
      expect((await api(b).get(`/${path}/${row.id}`)).status).toBe(404);
      const current = (await api(a).get(`/${path}/${row.id}`)).body;
      expect((await api(b).put(`/${path}/${row.id}`, { ...make(), rowVersion: current.rowVersion })).status).toBe(404);
      expect((await api(a).get(`/${path}/${row.id}`)).body).toEqual(current);
    });
  });

  describe('rules', () => {
    it('a city, HSN code or godown cannot point at another company\'s state, GST rate or branch', async () => {
      expect((await api(a).post('/cities', { stateId: ids.stateB, name: 'Foreign City' })).status).toBe(404);
      expect((await api(a).post('/hsn', { code: '84589100', description: 'X', taxId: ids.taxB })).status).toBe(404);
      expect((await api(a).post('/godowns', { branchId: B.branchId, code: 'FOREIGN', name: 'X' })).status).toBe(404);
    });

    it('regions and industries stay in their company: a party cannot take another company\'s, and both may use the same name', async () => {
      const made: Record<string, string> = {};
      for (const [path, name] of [['regions', 'Beta Zone'], ['industries', 'Beta Industry']]) {
        made[path] = (await api(b).post(`/${path}`, { name })).body.id;
        expect((await api(a).get(`/${path}?q=Beta`)).body.total).toBe(0);
        expect((await api(a).post(`/${path}`, { name })).status).toBe(201);
        // The same name in other capitals and spacing is the same one, in the same company only.
        expect((await api(a).post(`/${path}`, { name: `  ${name.toUpperCase().replace(' ', '   ')} ` })).body.code).toBe('DUPLICATE');
      }
      const party = { code: 'ISO-1', name: 'Isolation Sample Co', type: 'CUSTOMER' };
      expect((await api(a).post('/parties', { ...party, regionId: made.regions })).status).toBe(404);
      expect((await api(a).post('/parties', { ...party, industryId: made.industries })).status).toBe(404);
      const own = await api(b).post('/parties', { ...party, regionId: made.regions, industryId: made.industries });
      expect(own.body).toMatchObject({ region: { name: 'Beta Zone' }, industry: { name: 'Beta Industry' } });
    });

    it('two states cannot share a GST state code', async () => {
      const res = await api(a).post('/states', { countryId: ids.countryA, code: 'ZZ', name: 'Duplicate code', gstStateCode: '27' });
      expect(res.body.code).toBe('DUPLICATE');
    });

    it('advance and balance add up to 100%; the trigger is one of the known ones', async () => {
      expect((await api(a).post('/payment-terms', { code: 'BAD', name: 'X', advancePct: 30, balancePct: 60, trigger: 'ORDER', days: 0 })).body.code).toBe('PAYMENT_SPLIT');
      expect((await api(a).post('/payment-terms', { code: 'BAD2', name: 'X', advancePct: 0, balancePct: 100, trigger: 'SOMETIME', days: 0 })).body.code).toBe('VALIDATION_FAILED');
    });

    it('a GST rate splits into equal CGST and SGST and IGST equal to the total; dates must be in order', async () => {
      const res = await api(a).post('/tax-rates', { code: 'GST7.5', name: 'Sample', rate: 7.5 });
      expect(res.body).toMatchObject({ rate: '7.5', cgstRate: '3.75', sgstRate: '3.75', igstRate: '7.5' });
      expect((await api(a).post('/tax-rates', { code: 'GSTX', name: 'X', rate: 5, effectiveFrom: '2027-01-01', effectiveTo: '2026-01-01' })).body.code).toBe('DATES_REVERSED');
    });

    it('SAC codes (services) are 6 digits starting 99, and only services use them', async () => {
      expect((await api(a).post('/hsn', { code: '998719', description: 'Repair of machinery', isService: true, taxId: ids.taxA })).status).toBe(201);
      expect((await api(a).post('/hsn', { code: '998720', description: 'X', isService: false, taxId: ids.taxA })).body.code).toBe('HSN_KIND');
      expect((await api(a).post('/hsn', { code: '8458', description: 'X', isService: true, taxId: ids.taxA })).body.code).toBe('HSN_KIND');
    });

    it('INR is the home currency: its rate is always 1, and currency codes never change', async () => {
      const inr = (await api(a).get('/currencies?q=INR')).body.items[0];
      expect((await api(a).put(`/currencies/${inr.id}`, { code: 'INR', name: inr.name, symbol: inr.symbol, rateToInr: 2, rowVersion: inr.rowVersion })).body.code).toBe('HOME_CURRENCY_RATE');
      expect((await api(a).put(`/currencies/${inr.id}`, { code: 'XXX', name: inr.name, symbol: inr.symbol, rowVersion: inr.rowVersion })).body.code).toBe('CODE_FIXED');
    });

    it('lists filter by parent: states of a country, cities of a state, godowns of a branch', async () => {
      expect((await api(a).get(`/cities?stateId=${ids.stateA}`)).body.items.every((c: { stateId: string }) => c.stateId === ids.stateA)).toBe(true);
      expect((await api(a).get(`/godowns?branchId=${A.branchId}`)).body.total).toBe(1);
      expect((await api(a).get(`/states?countryId=${ids.countryA}&pageSize=100`)).body.total).toBe(STANDARD_STATES.length + 1);
    });

    it('a deactivated master stays in the list (masters are never deleted)', async () => {
      const uom = (await api(a).get('/uoms?q=OTH')).body.items[0];
      const res = await api(a).put(`/uoms/${uom.id}`, { code: 'OTH', name: uom.name, isActive: false, rowVersion: uom.rowVersion });
      expect(res.body.isActive).toBe(false);
      expect((await api(a).get('/uoms?q=OTH')).body.total).toBe(1);
    });
  });
});
