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
  });
  afterAll(() => t.close());

  it('numbers new orders {T}/OP/nnnnn/{FY}', async () => {
    expect(await numbers.next(co.id, 'OP', '2627')).toBe(`${co.code}/OP/00001/2627`);
    expect(await numbers.next(co.id, 'OP', '2627')).toBe(`${co.code}/OP/00002/2627`);
  });

  it('refuses a document type that has no series (OB is a status, not a series)', async () => {
    await expect(numbers.next(co.id, 'OB', '2627')).rejects.toThrow(/Unknown document type/);
  });

  it('gives 25 simultaneous saves 25 different, consecutive numbers', async () => {
    const issued = await Promise.all(Array.from({ length: 25 }, () => numbers.next(co.id, 'QT', '2627')));
    const serials = issued.map((n) => Number(n.split('/')[2])).sort((a, b) => a - b);
    expect(serials).toEqual(Array.from({ length: 25 }, (_, i) => i + 1));
  });

  it('restarts every financial year and keeps each company separate', async () => {
    const other = await makeTenant(t.prisma, 'Other Numbering Co');
    expect(await numbers.next(co.id, 'IND', '2627')).toBe(`${co.code}/IND/00001/2627`);
    expect(await numbers.next(co.id, 'IND', '2728')).toBe(`${co.code}/IND/00001/2728`);
    expect(await numbers.next(other.id, 'IND', '2627')).toBe(`${other.code}/IND/00001/2627`);
  });

  it('uses neutral defaults for invoices and gate passes until the company sets its own in Settings', async () => {
    const admin = (await signIn(t, co.code, co.admin)).accessToken;
    expect(await numbers.next(co.id, 'INV', '2627')).toBe('INV/2627/0001');
    expect(await numbers.next(co.id, 'RGP', '2627')).toBe('RGP/2627/00001');

    const { rowVersion } = (await t.http().get('/api/v1/settings').set(bearer(admin))).body;
    const res = await t.http().put('/api/v1/settings').set(bearer(admin))
      .send({ rowVersion, numberPatterns: { INV: 'GI-{FY}-{N:4}', RGP: '{T}/RET/{FY}/{N:3}', NGP: '' } });
    expect(res.status).toBe(200);
    expect(res.body.numberPatterns).toEqual({ INV: 'GI-{FY}-{N:4}', RGP: '{T}/RET/{FY}/{N:3}' });

    // The running number continues; only the look changes.
    expect(await numbers.next(co.id, 'INV', '2627')).toBe('GI-2627-0002');
    expect(await numbers.next(co.id, 'RGP', '2627')).toBe(`${co.code}/RET/2627/002`);
    expect(await numbers.next(co.id, 'NGP', '2627')).toBe('NGP/2627/00001');
  });

  it('refuses patterns that break the numbering or GST rules, naming the series', async () => {
    const admin = (await signIn(t, co.code, co.admin)).accessToken;
    const settings = async () => (await t.http().get('/api/v1/settings').set(bearer(admin))).body;
    for (const [numberPatterns, why] of [
      [{ INV: 'LONG-INVOICE/{FY}/{N:6}' }, /16 characters/],
      [{ SINV: 'SI/{N:4}' }, /\{FY\}/],
      [{ FOC: 'FOC/{FY}' }, /running number/],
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
});
