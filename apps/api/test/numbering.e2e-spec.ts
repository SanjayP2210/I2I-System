import { NumberingService } from '../src/numbering/numbering.service';
import { bearer, createTestApp, makeTenant, signIn, TestApp, TestTenant } from './helpers';

/**
 * Document numbering (06_FLOWS, 02 rule 8): gap-free and unique under concurrent saves, restarting every financial
 * year, separate per company; new orders use OP; invoice and gate-pass patterns are the company's own settings.
 */
describe('Document numbering (e2e)', () => {
  let t: TestApp;
  let numbers: NumberingService;
  let co: TestTenant;

  beforeAll(async () => {
    t = await createTestApp();
    numbers = t.app.get(NumberingService);
    co = await makeTenant(t.prisma, 'Numbering Co');
    // Invoices need the issuing branch's GSTIN (invented sample).
    await t.prisma.branch.update({ where: { id: co.branchId }, data: { gstin: '27AAAAA0000A1Z5', stateCode: '27' } });
  });
  afterAll(() => t.close());

  it('numbers new orders {T}/{B}/OP/nnnnn/{FY}', async () => {
    expect(await numbers.next({ tenantId: co.id, branchId: co.branchId, fyCode: '2627' }, 'OP')).toBe(`${co.code}/HO/OP/00001/2627`);
    expect(await numbers.next({ tenantId: co.id, branchId: co.branchId, fyCode: '2627' }, 'OP')).toBe(`${co.code}/HO/OP/00002/2627`);
  });

  it('refuses a document type that has no series (OB is a status, not a series)', async () => {
    await expect(numbers.next({ tenantId: co.id, branchId: co.branchId, fyCode: '2627' }, 'OB')).rejects.toThrow(/Unknown document type/);
  });

  it('gives 25 simultaneous saves 25 different, consecutive numbers', async () => {
    const issued = await Promise.all(Array.from({ length: 25 }, () => numbers.next({ tenantId: co.id, branchId: co.branchId, fyCode: '2627' }, 'QT')));
    const serials = issued.map((n) => Number(n.split('/')[3])).sort((a, b) => a - b);
    expect(serials).toEqual(Array.from({ length: 25 }, (_, i) => i + 1));
  });

  it('restarts every financial year and keeps each company separate', async () => {
    const other = await makeTenant(t.prisma, 'Other Numbering Co');
    await t.prisma.financialYear.create({ data: { tenantId: co.id, code: '2728', startDate: new Date('2027-04-01'), endDate: new Date('2028-03-31') } });
    expect(await numbers.next({ tenantId: co.id, branchId: co.branchId, fyCode: '2627' }, 'IND')).toBe(`${co.code}/HO/IND/00001/2627`);
    expect(await numbers.next({ tenantId: co.id, branchId: co.branchId, fyCode: '2728' }, 'IND')).toBe(`${co.code}/HO/IND/00001/2728`);
    expect(await numbers.next({ tenantId: other.id, branchId: other.branchId, fyCode: '2627' }, 'IND')).toBe(`${other.code}/HO/IND/00001/2627`);
  });

  it('uses neutral defaults for invoices and gate passes until the company sets its own in Settings; a series in use keeps its pattern', async () => {
    const admin = (await signIn(t, co.code, co.admin)).accessToken;
    expect(await numbers.next({ tenantId: co.id, branchId: co.branchId, fyCode: '2627' }, 'INV')).toBe('INV/2627/0001');
    expect(await numbers.next({ tenantId: co.id, branchId: co.branchId, fyCode: '2627' }, 'RGP')).toBe('RGP/2627/00001');

    const { rowVersion } = (await t.http().get('/api/v1/settings').set(bearer(admin))).body;
    const res = await t.http().put('/api/v1/settings').set(bearer(admin))
      .send({ rowVersion, numberPatterns: { INV: 'GI-{FY}-{N:4}', RGP: '{T}/RET/{FY}/{N:3}', NGP: '' } });
    expect(res.status).toBe(200);
    expect(res.body.numberPatterns).toEqual({ INV: 'GI-{FY}-{N:4}', RGP: '{T}/RET/{FY}/{N:3}' });

    // A series that has issued numbers keeps its own pattern (gap-free: one unbroken run per year) ...
    expect(await numbers.next({ tenantId: co.id, branchId: co.branchId, fyCode: '2627' }, 'INV')).toBe('INV/2627/0002');
    expect(await numbers.next({ tenantId: co.id, branchId: co.branchId, fyCode: '2627' }, 'RGP')).toBe('RGP/2627/00002');
    expect(await numbers.next({ tenantId: co.id, branchId: co.branchId, fyCode: '2627' }, 'NGP')).toBe('NGP/2627/00001');
    // ... and the Settings pattern starts each new series: here next year's.
    expect(await numbers.next({ tenantId: co.id, branchId: co.branchId, fyCode: '2728' }, 'INV')).toBe('GI-2728-0001');
    expect(await numbers.next({ tenantId: co.id, branchId: co.branchId, fyCode: '2728' }, 'RGP')).toBe(`${co.code}/RET/2728/001`);
  });

  it('refuses patterns that break the numbering or GST rules, naming the series', async () => {
    const admin = (await signIn(t, co.code, co.admin)).accessToken;
    const settings = async () => (await t.http().get('/api/v1/settings').set(bearer(admin))).body;
    for (const [numberPatterns, why] of [
      [{ INV: 'LONG-INVOICE/{FY}/{N:6}' }, /16 characters/],
      [{ SINV: 'SI/{N:4}' }, /\{FY\}/],
      [{ FOC: 'FOC/{FY}' }, /running number/],
      [{ INV: '{B}/{FY}/{N:4}' }, /cannot contain the branch code/],
      [{ QT: 'Q/{FY}/{N:4}' }, /not a series a company can change/],
    ] as const) {
      const before = await settings();
      const res = await t.http().put('/api/v1/settings').set(bearer(admin)).send({ rowVersion: before.rowVersion, numberPatterns });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(why);
      expect(res.body.fieldErrors[0].field).toBe(`numberPatterns.${Object.keys(numberPatterns)[0]}`);
      expect((await settings()).numberPatterns).toEqual(before.numberPatterns);
    }
  });

  describe('branch and financial year', () => {
    it('gives every branch its own series for documents other than invoices; {B} keeps them apart', async () => {
      const c2 = await makeTenant(t.prisma, 'Branch Series Co');
      const b2 = await t.prisma.branch.create({ data: { tenantId: c2.id, code: 'WKS', name: 'Works' } });
      const ho = { tenantId: c2.id, branchId: c2.branchId, fyCode: '2627' };
      const wks = { tenantId: c2.id, branchId: b2.id, fyCode: '2627' };
      expect(await numbers.next(ho, 'PROD')).toBe(`${c2.code}/HO/PROD/00001/2627`);
      expect(await numbers.next(wks, 'PROD')).toBe(`${c2.code}/WKS/PROD/00001/2627`);
      expect(await numbers.next(ho, 'PROD')).toBe(`${c2.code}/HO/PROD/00002/2627`);
      await t.prisma.tenant.update({ where: { id: c2.id }, data: { settings: { numberPatterns: { NGP: '{B}/NGP/{FY}/{N:3}' } } } });
      expect(await numbers.next(ho, 'NGP')).toBe('HO/NGP/2627/001');
      expect(await numbers.next(wks, 'NGP')).toBe('WKS/NGP/2627/001');
    });

    it('refuses a closed financial year, an unknown one, an inactive branch and a branch of another company', async () => {
      const other = await makeTenant(t.prisma, 'Foreign Branch Co');
      await t.prisma.financialYear.create({ data: { tenantId: co.id, code: '2526', startDate: new Date('2025-04-01'), endDate: new Date('2026-03-31'), isOpen: false } });
      await expect(numbers.next({ tenantId: co.id, branchId: co.branchId, fyCode: '2526' }, 'QT')).rejects.toThrow(/closed/);
      await expect(numbers.next({ tenantId: co.id, branchId: co.branchId, fyCode: '3031' }, 'QT')).rejects.toThrow(/Unknown financial year/);
      await expect(numbers.next({ tenantId: co.id, branchId: other.branchId, fyCode: '2627' }, 'QT')).rejects.toThrow(/branch/);
      const shut = await t.prisma.branch.create({ data: { tenantId: co.id, code: 'OLD', name: 'Closed depot', isActive: false } });
      await expect(numbers.next({ tenantId: co.id, branchId: shut.id, fyCode: '2627' }, 'QT')).rejects.toThrow(/branch/);
    });
  });

  describe('invoices: one series per GSTIN registration (01_DECISIONS #36)', () => {
    let c: typeof co;
    const GSTIN_A = '24BBBBB1111B1Z5';
    const GSTIN_B = '29CCCCC2222C1Z5';
    let surat: string; let vapi: string; let blr: string; let noGst: string;

    beforeAll(async () => {
      c = await makeTenant(t.prisma, 'Invoice Series Co');
      await t.prisma.branch.update({ where: { id: c.branchId }, data: { gstin: GSTIN_A, stateCode: '24' } });
      surat = c.branchId;
      vapi = (await t.prisma.branch.create({ data: { tenantId: c.id, code: 'VAPI', name: 'Vapi Works', gstin: GSTIN_A, stateCode: '24' } })).id;
      blr = (await t.prisma.branch.create({ data: { tenantId: c.id, code: 'BLR', name: 'Bengaluru', gstin: GSTIN_B, stateCode: '29' } })).id;
      noGst = (await t.prisma.branch.create({ data: { tenantId: c.id, code: 'STORE', name: 'Store without GSTIN' } })).id;
    });
    const at = (branchId: string) => ({ tenantId: c.id, branchId, fyCode: '2627' });

    it('two branches on one GSTIN never issue the same invoice number, even at the same moment', async () => {
      const issued = await Promise.all(Array.from({ length: 30 }, (_, i) => numbers.next(at(i % 2 ? vapi : surat), 'INV')));
      expect(new Set(issued).size).toBe(30);
      const serials = issued.map((n) => Number(n.split('/')[2])).sort((a, b) => a - b);
      expect(serials).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
      // One series row for the GSTIN, none per branch.
      expect(await t.prisma.numberSeries.count({ where: { tenantId: c.id, docType: 'INV' } })).toBe(1);
      expect((await t.prisma.numberSeries.findFirstOrThrow({ where: { tenantId: c.id, docType: 'INV' } })).branchId).toBeNull();
    });

    it('a branch on another GSTIN has its own invoice series', async () => {
      expect(await numbers.next(at(blr), 'INV')).toBe('INV/2627/0001');
      expect(await numbers.next(at(surat), 'INV')).toBe('INV/2627/0031');
    });

    it('service and free-replacement invoices also run per GSTIN, each type in its own series', async () => {
      expect(await numbers.next(at(surat), 'SINV')).toBe('SINV/2627/0001');
      expect(await numbers.next(at(vapi), 'SINV')).toBe('SINV/2627/0002');
      expect(await numbers.next(at(vapi), 'FOC')).toBe('FOC/2627/0001');
      expect(await numbers.next(at(surat), 'FOC')).toBe('FOC/2627/0002');
    });

    it('other documents stay per branch, even on one GSTIN', async () => {
      expect(await numbers.next(at(surat), 'DC')).toBe(`${c.code}/DC/00001/2627`);
      expect(await numbers.next(at(vapi), 'DC')).toBe(`${c.code}/DC/00001/2627`);
    });

    it('the invoice series restarts every financial year', async () => {
      await t.prisma.financialYear.create({ data: { tenantId: c.id, code: '2728', startDate: new Date('2027-04-01'), endDate: new Date('2028-03-31') } });
      expect(await numbers.next({ ...at(vapi), fyCode: '2728' }, 'INV')).toBe('INV/2728/0001');
    });

    it('a branch without a GSTIN cannot number invoices, but can number other documents', async () => {
      await expect(numbers.next(at(noGst), 'INV')).rejects.toMatchObject({ response: { code: 'GSTIN_REQUIRED' } });
      expect(await numbers.next(at(noGst), 'QT')).toBe(`${c.code}/STORE/QT/00001/2627`);
    });

    it('the database refuses a series row tied to both a branch and a GSTIN, or to neither', async () => {
      await expect(t.prisma.numberSeries.create({ data: { tenantId: c.id, branchId: surat, gstin: GSTIN_A, docType: 'X1', fyCode: '2627', pattern: 'X/{FY}/{N:3}' } })).rejects.toThrow();
      await expect(t.prisma.numberSeries.create({ data: { tenantId: c.id, docType: 'X2', fyCode: '2627', pattern: 'X/{FY}/{N:3}' } })).rejects.toThrow();
    });
  });
});
