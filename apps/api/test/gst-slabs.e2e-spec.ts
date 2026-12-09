import * as ExcelJS from 'exceljs';
import { STANDARD_GST_RATES } from '@erp/shared';
import { bearer, createTestApp, makeTenant, signIn, TestApp, TestTenant } from './helpers';

/**
 * 01_DECISIONS #37: standard GST slabs are vendor-maintained (migrations) and locked for companies, which may only
 * deactivate or reactivate them and add their own slabs; HSN/SAC rates are dated, so old documents keep old rates.
 */
describe('GST slabs and dated HSN rates (e2e)', () => {
  let t: TestApp;
  let A: TestTenant;
  let B: TestTenant;
  let a: string;
  let b: string;
  const tax: Record<string, { id: string; rowVersion: number } & Record<string, unknown>> = {};

  beforeAll(async () => {
    t = await createTestApp();
    A = await makeTenant(t.prisma, 'Slabs Alpha');
    B = await makeTenant(t.prisma, 'Slabs Beta');
    a = (await signIn(t, A.code, A.admin)).accessToken;
    b = (await signIn(t, B.code, B.admin)).accessToken;
    for (const r of (await api(a).get('/tax-rates?pageSize=100')).body.items) tax[r.code] = r;
  });
  afterAll(() => t.close());

  const api = (token: string) => ({
    get: (p: string) => t.http().get(`/api/v1/masters${p}`).set(bearer(token)),
    post: (p: string, body: object) => t.http().post(`/api/v1/masters${p}`).set(bearer(token)).send(body),
    put: (p: string, body: object) => t.http().put(`/api/v1/masters${p}`).set(bearer(token)).send(body),
  });
  const slabBody = (r: Record<string, unknown>) => ({
    code: r.code, name: r.name, rate: Number(r.rate), isActive: r.isActive, rowVersion: r.rowVersion,
    effectiveFrom: r.effectiveFrom ? String(r.effectiveFrom).slice(0, 10) : null, effectiveTo: r.effectiveTo ? String(r.effectiveTo).slice(0, 10) : null,
  });
  const fresh = async (code: string) => (await api(a).get(`/tax-rates/${tax[code].id}`)).body;

  describe('standard slabs', () => {
    it('every seeded slab is standard', () => {
      for (const s of STANDARD_GST_RATES) expect(tax[s.code]).toMatchObject({ isStandard: true });
    });

    it.each([
      ['rate', { rate: 17 }],
      ['name', { name: 'My eighteen' }],
      ['code', { code: 'GST18X' }],
      ['effectiveFrom', { effectiveFrom: '2026-01-01' }],
      ['effectiveTo', { effectiveTo: '2026-12-31' }],
    ])('refuses a change of its %s, and changes nothing', async (_f, change) => {
      const before = await fresh('GST18');
      const res = await api(a).put(`/tax-rates/${before.id}`, { ...slabBody(before), ...change });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('STANDARD_SLAB_LOCKED');
      expect(await fresh('GST18')).toEqual(before);
    });

    it('cannot be unlocked through the request body', async () => {
      const before = await fresh('GST5');
      const res = await api(a).put(`/tax-rates/${before.id}`, { ...slabBody(before), isStandard: false, rate: 6 });
      expect(res.status).toBe(400);
      expect((await fresh('GST5')).isStandard).toBe(true);
    });

    it('can be deactivated and reactivated (28% still applies to some tobacco goods), audited', async () => {
      const off = await api(a).put(`/tax-rates/${tax.GST18.id}`, { ...slabBody(await fresh('GST18')), isActive: false });
      expect(off.status).toBe(200);
      expect(off.body).toMatchObject({ isActive: false, rate: '18', isStandard: true });
      expect((await api(a).put(`/tax-rates/${tax.GST18.id}`, { ...slabBody(off.body), isActive: true })).body.isActive).toBe(true);
      const on = await api(a).put(`/tax-rates/${tax.GST28.id}`, { ...slabBody(await fresh('GST28')), isActive: true });
      expect(on.body).toMatchObject({ isActive: true, rate: '28' });
      expect(await t.prisma.auditLog.count({ where: { tenantId: A.id, entity: 'tax', entityId: tax.GST28.id, action: 'UPDATE' } })).toBe(1);
    });

    it('a company\'s change of a slab never touches another company\'s', async () => {
      const theirs = (await api(b).get('/tax-rates?q=GST28')).body.items.find((x: { code: string }) => x.code === 'GST28');
      expect(theirs.isActive).toBe(false);
    });
  });

  describe('custom slabs', () => {
    it('a company adds its own special rate, which is not standard and stays editable', async () => {
      const res = await api(a).post('/tax-rates', { code: 'GST0.1', name: 'Merchant export 0.1%', rate: 0.1, isStandard: true });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ isStandard: false, cgstRate: '0.05', igstRate: '0.1' });
      const upd = await api(a).put(`/tax-rates/${res.body.id}`, { code: 'GST0.1', name: 'Merchant export', rate: 0.1, rowVersion: res.body.rowVersion });
      expect(upd.status).toBe(200);
      expect(upd.body.name).toBe('Merchant export');
    });
  });

  describe('dated HSN rates', () => {
    let hsn: { id: string; rowVersion: number };
    const rateOn = (id: string, on: string, token = a) => api(token).get(`/hsn/${id}/rate?on=${on}`);
    const change = (body: object) => api(a).put(`/hsn/${hsn.id}`, { code: '84581100', description: 'Sample lathe', rowVersion: hsn.rowVersion, ...body });

    it('a new code\'s rate applies from the start of GST, or of its slab when that is later', async () => {
      const res = await api(a).post('/hsn', { code: '84581100', description: 'Sample lathe', taxId: tax.GST18.id });
      expect(res.status).toBe(201);
      hsn = res.body;
      expect(res.body.rates).toEqual([expect.objectContaining({ effectiveFrom: '2017-07-01T00:00:00.000Z', tax: expect.objectContaining({ code: 'GST18' }) })]);
      const late = await api(a).post('/hsn', { code: '22021010', description: 'Sample drink', taxId: tax.GST40.id });
      expect(late.body.rates[0].effectiveFrom).toBe('2025-09-22T00:00:00.000Z');
    });

    it('a rate change needs the date it applies from, after the current one', async () => {
      expect((await change({ taxId: tax.GST5.id })).body.code).toBe('RATE_FROM_REQUIRED');
      expect((await change({ taxId: tax.GST5.id, rateFrom: '2017-07-01' })).body.code).toBe('RATE_FROM_ORDER');
      expect((await change({ taxId: tax.GST12.id, rateFrom: '2026-01-01' })).body.code).toBe('TAX_NOT_IN_FORCE'); // 12% ended 21 Sep 2025
      const still = (await api(a).get(`/hsn/${hsn.id}`)).body;
      expect(still).toMatchObject({ taxId: tax.GST18.id, rowVersion: hsn.rowVersion });
      expect(still.rates).toHaveLength(1);
    });

    it('old documents keep the old rate: the rate on a date is the one in force then', async () => {
      const res = await change({ taxId: tax.GST5.id, rateFrom: '2025-09-22' });
      expect(res.status).toBe(200);
      expect(res.body.tax.code).toBe('GST5');
      expect(res.body.rates.map((r: { tax: { code: string } }) => r.tax.code)).toEqual(['GST5', 'GST18']);
      expect((await rateOn(hsn.id, '2025-09-21')).body.tax.code).toBe('GST18');
      expect((await rateOn(hsn.id, '2025-09-22')).body.tax.code).toBe('GST5');
      expect((await rateOn(hsn.id, '2026-12-09')).body).toMatchObject({ effectiveFrom: '2025-09-22', tax: { code: 'GST5', cgstRate: '2.5' } });
      expect((await rateOn(hsn.id, '2017-06-30')).body.code).toBe('NO_RATE_ON_DATE');
    });

    it('another company cannot read a code\'s rate', async () => {
      expect((await rateOn(hsn.id, '2026-01-01', b)).status).toBe(404);
    });

    it('imported codes get their dated rate too', async () => {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Sheet1');
      ws.addRow(['code', 'description', 'gstrate']);
      ws.addRow(['84589100', 'Sample lathe, other', 18]);
      const buf = Buffer.from(await wb.xlsx.writeBuffer());
      const res = await t.http().post('/api/v1/import/hsn?dryRun=false').set(bearer(a)).attach('file', buf, 'hsn.xlsx');
      expect(res.body.created).toBe(1);
      const id = (await api(a).get('/hsn?q=84589100')).body.items[0].id;
      expect((await rateOn(id, '2020-01-01')).body.tax.code).toBe('GST18');
    });
  });
});
