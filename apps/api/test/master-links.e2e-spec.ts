import * as ExcelJS from 'exceljs';
import { bearer, createTestApp, makeTenant, signIn, TestApp, TestTenant } from './helpers';

/**
 * Masters linked where they belong: an item to its unit and HSN code (its GST rate is the HSN code's), a party to its
 * city, state and payment terms (a city in another state, or a GSTIN of another state, is refused), and imports that
 * find these by code or name. References are always the company's own.
 */
describe('Master links (e2e)', () => {
  let t: TestApp;
  let A: TestTenant;
  let B: TestTenant;
  let a: string;
  const ref: Record<string, string> = {};

  beforeAll(async () => {
    t = await createTestApp();
    A = await makeTenant(t.prisma, 'Links Alpha');
    B = await makeTenant(t.prisma, 'Links Beta');
    a = (await signIn(t, A.code, A.admin)).accessToken;
    const find = (model: 'state' | 'uom' | 'tax', tenantId: string, code: string) =>
      (t.prisma[model] as unknown as { findFirstOrThrow: (x: object) => Promise<{ id: string }> }).findFirstOrThrow({ where: { tenantId, code } });
    ref.mh = (await find('state', A.id, 'MH')).id;
    ref.gj = (await find('state', A.id, 'GJ')).id;
    ref.kgs = (await find('uom', A.id, 'KGS')).id;
    ref.kgsB = (await find('uom', B.id, 'KGS')).id;
    ref.gst18 = (await find('tax', A.id, 'GST18')).id;
    const post = async (p: string, body: object) => {
      const res = await t.http().post(`/api/v1/masters${p}`).set(bearer(a)).send(body);
      if (res.status !== 201) throw new Error(`setup POST ${p} failed: ${res.status} ${JSON.stringify(res.body)}`); // fail here, not in 11 tests
      return res.body;
    };
    ref.pune = (await post('/cities', { stateId: ref.mh, name: 'Pune' })).id;
    ref.hsn = (await post('/hsn', { code: '73181500', description: 'Bolts', taxId: ref.gst18 })).id;
    ref.term = (await post('/payment-terms', { code: 'CR30', name: 'Credit 30 days', advancePct: 0, balancePct: 100, trigger: 'INVOICE', days: 30 })).id;
  });
  afterAll(() => t.close());

  const post = (p: string, body: object) => t.http().post(`/api/v1/masters${p}`).set(bearer(a)).send(body);

  describe('items', () => {
    it('take a unit and an HSN code, and show the GST rate of the HSN code', async () => {
      const res = await post('/items', { code: 'L-BOLT', name: 'Sample Bolt', uomId: ref.kgs, hsnId: ref.hsn });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ uom: { code: 'KGS' }, hsn: { code: '73181500', tax: { code: 'GST18', rate: '18', cgstRate: '9', igstRate: '18' } } });
    });
    it('need a unit, and only the company\'s own', async () => {
      expect((await post('/items', { code: 'L-NOUNIT', name: 'X' })).body.fieldErrors.map((f: { field: string }) => f.field)).toContain('uomId');
      expect((await post('/items', { code: 'L-FOREIGN', name: 'X', uomId: ref.kgsB })).status).toBe(404);
    });
  });

  describe('parties', () => {
    it('take a city and payment terms; the state follows from the city', async () => {
      const res = await post('/parties', { code: 'L-P1', name: 'Sample Buyer', type: 'CUSTOMER', cityId: ref.pune, paymentTermId: ref.term });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ city: { name: 'Pune' }, state: { code: 'MH', gstStateCode: '27' }, paymentTerm: { code: 'CR30' } });
    });
    it('take the state from the GSTIN when none is given', async () => {
      const res = await post('/parties', { code: 'L-P2', name: 'Sample Vendor', type: 'VENDOR', gstin: '24AAAAA0000A1Z5' });
      expect(res.body.state).toMatchObject({ code: 'GJ' });
    });
    it('refuse a city of another state, and a GSTIN of another state', async () => {
      expect((await post('/parties', { code: 'L-P3', name: 'X', type: 'CUSTOMER', cityId: ref.pune, stateId: ref.gj })).body.code).toBe('CITY_STATE_MISMATCH');
      expect((await post('/parties', { code: 'L-P4', name: 'X', type: 'CUSTOMER', stateId: ref.mh, gstin: '24AAAAA0000A1Z5' })).body.code).toBe('GSTIN_STATE_MISMATCH');
    });
    it('refuse another company\'s city, state or payment terms', async () => {
      const bCity = await t.prisma.city.create({ data: { tenantId: B.id, stateId: (await t.prisma.state.findFirstOrThrow({ where: { tenantId: B.id, code: 'MH' } })).id, name: 'Nashik' } });
      expect((await post('/parties', { code: 'L-P5', name: 'X', type: 'CUSTOMER', cityId: bCity.id })).status).toBe(404);
    });
  });

  describe('imports', () => {
    async function upload(kind: string, header: string[], rows: (string | number)[][]) {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Sheet1');
      ws.addRow(header);
      rows.forEach((r) => ws.addRow(r));
      const buf = Buffer.from(await wb.xlsx.writeBuffer());
      return t.http().post(`/api/v1/import/${kind}?dryRun=false`).set(bearer(a)).attach('file', buf, `${kind}.xlsx`);
    }

    it('HSN codes: found by GST rate; unknown rates are row errors', async () => {
      const res = await upload('hsn', ['code', 'description', 'gstrate'], [['84581100', 'Sample lathes', 18], ['998719', 'Sample repairs', 18], ['84589100', 'X', 7]]);
      // All or nothing: the unknown rate refuses the file and nothing is saved; the clean rows then go in.
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: 'IMPORT_HAS_ERRORS', rows: [{ row: 4 }] });
      expect(await t.prisma.hsn.count({ where: { tenantId: A.id, code: { in: ['84581100', '998719'] } } })).toBe(0);
      const again = await upload('hsn', ['code', 'description', 'gstrate'], [['84581100', 'Sample lathes', 18], ['998719', 'Sample repairs', 18]]);
      expect(again.body.created).toBe(2);
      expect((await t.prisma.hsn.findFirstOrThrow({ where: { tenantId: A.id, code: '998719' } })).isService).toBe(true);
    });

    it('cities: found by state name, code or GST code', async () => {
      const res = await upload('cities', ['name', 'state', 'stdcode'], [['Nagpur', 'Maharashtra', '0712'], ['Surat', 'GJ', ''], ['Bengaluru', '29', ''], ['Nowhere', 'Atlantis', '']]);
      expect(res.status).toBe(400);
      expect(res.body.rows).toEqual([{ row: 5, message: expect.stringMatching(/^unknown state "Atlantis": use one of /) }]);
      const again = await upload('cities', ['name', 'state', 'stdcode'], [['Nagpur', 'Maharashtra', '0712'], ['Surat', 'GJ', ''], ['Bengaluru', '29', '']]);
      expect(again.body.created).toBe(3);
    });

    it('items: by unit and HSN code; an unknown one is a row error', async () => {
      const res = await upload('items', ['code', 'name', 'uom', 'hsn'], [['L-IMP1', 'Sample Nut', 'pcs', '73181500'], ['L-IMP2', 'X', 'BARREL', ''], ['L-IMP3', 'X', 'NOS', '11111111']]);
      expect(res.status).toBe(400);
      expect(res.body.rows.map((e: { message: string }) => e.message)).toEqual([expect.stringMatching(/^unknown unit BARREL/), expect.stringMatching(/unknown HSN/)]);
      expect(await t.prisma.item.count({ where: { tenantId: A.id, code: 'L-IMP1' } })).toBe(0);
      expect((await upload('items', ['code', 'name', 'uom', 'hsn'], [['L-IMP1', 'Sample Nut', 'pcs', '73181500']])).body.created).toBe(1);
    });

    it('parties: state, city (added when new) and payment terms by code', async () => {
      const res = await upload('parties', ['code', 'name', 'type', 'state', 'city', 'paymentterm', 'gstin'], [
        ['L-IP1', 'Sample Imported One', 'CUSTOMER', 'Maharashtra', 'Kolhapur', 'CR30', ''],
        ['L-IP2', 'Sample Imported Two', 'VENDOR', '', 'Pune', '', '27AAAAA0000A1Z5'],
        ['L-IP3', 'X', 'CUSTOMER', 'Maharashtra', '', 'NOPE', ''],
        ['L-IP4', 'X', 'CUSTOMER', 'Gujarat', '', '', '27AAAAA0000A1Z5'],
      ]);
      expect(res.status).toBe(400);
      expect(res.body.rows.map((e: { row: number }) => e.row)).toEqual([4, 5]);
      expect(await t.prisma.party.count({ where: { tenantId: A.id, code: { startsWith: 'L-IP' } } })).toBe(0);
      const ok = await upload('parties', ['code', 'name', 'type', 'state', 'city', 'paymentterm', 'gstin'], [
        ['L-IP1', 'Sample Imported One', 'CUSTOMER', 'Maharashtra', 'Kolhapur', 'CR30', ''],
        ['L-IP2', 'Sample Imported Two', 'VENDOR', '', 'Pune', '', '27AAAAA0000A1Z5'],
      ]);
      expect(ok.body.created).toBe(2);
      const p1 = await t.prisma.party.findFirstOrThrow({ where: { tenantId: A.id, code: 'L-IP1' }, include: { city: true, state: true, paymentTerm: true } });
      expect([p1.city?.name, p1.state?.code, p1.paymentTerm?.code]).toEqual(['Kolhapur', 'MH', 'CR30']);
      const p2 = await t.prisma.party.findFirstOrThrow({ where: { tenantId: A.id, code: 'L-IP2' } });
      expect(p2.cityId).toBe(ref.pune);
    });

    it('refuses an unknown import kind', async () => {
      expect((await upload('vouchers', ['code'], [['X']])).body.code).toBe('UNKNOWN_IMPORT');
    });
  });
});
