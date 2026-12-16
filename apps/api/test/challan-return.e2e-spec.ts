import { aftersalesWorld, Doc, otherCompany, World } from './aftersales-setup';

/**
 * Phase 5 slice 5e: goods back against returnable and sample challans. The expected return date, the Challan Returns
 * list (still out, overdue, returned; any year), the return GRN on QC hold at the cost the goods left at, serial
 * numbers back in, over-return refused, scope, permissions and maker-checker. Sample data only.
 */
describe('Challan returns (e2e)', () => {
  let w: World;
  const CH = '/dispatch/challans';
  const today = new Date().toISOString().slice(0, 10);
  const body = (over: object = {}) => ({ challanType: 'RETURNABLE', partyId: w.customer, docDate: '2026-08-01', expectedReturnDate: '2026-08-31', lines: [{ itemId: w.valve, qty: 5 }], ...over });
  const issued = async (over: object = {}, serials?: string[]): Promise<Doc> => {
    const r = await w.api(w.maker).post(CH, body(over));
    if (r.status !== 201) throw new Error(JSON.stringify(r.body));
    let d = r.body as Doc;
    if (serials) d = (await w.api(w.maker).put(`${CH}/${d.id}/serials`, { rowVersion: d.rowVersion, lines: [{ lineId: d.lines[0].id, serials }] })).body;
    return w.approve(CH, d);
  };
  const back = (d: Doc, qty: number, serialNos?: string[], token = w.maker) => w.api(token).post(`${CH}/${d.id}/receive`, { godownId: w.godownId, lines: [{ challanLineId: d.lines[0].id, qty, ...(serialNos ? { serialNos } : {}) }] });
  const grn = async (id: string): Promise<Doc> => (await w.api(w.maker).get(`/stores/grn/${id}`)).body;
  const row = async (d: Doc, state = '') => (await w.api(w.maker).get(`${CH}/returns${state ? `?state=${state}` : ''}`)).body.items.find((x: Doc) => x.challanId === d.id);

  beforeAll(async () => { w = await aftersalesWorld('Challan Return Co'); });
  afterAll(() => w.t.close());

  it('a returnable challan names its return date; a sample may; a repair return may not', async () => {
    expect((await w.api(w.maker).post(CH, body({ expectedReturnDate: undefined }))).body.code).toBe('EXPECTED_RETURN_DATE');
    expect((await w.api(w.maker).post(CH, body({ expectedReturnDate: '2026-07-01' }))).body.code).toBe('EXPECTED_RETURN_DATE');
    expect((await w.api(w.maker).post(CH, body({ challanType: 'REPAIR_RETURN' }))).body.code).toBe('EXPECTED_RETURN_DATE');
    expect((await w.api(w.maker).post(CH, body({ challanType: 'SAMPLE', expectedReturnDate: undefined }))).status).toBe(201);
  });

  it('part of the goods come back on a return GRN at the cost they left at; the list shows what is out; the rest closes it', async () => {
    const d = await issued();
    expect(await row(d, 'OVERDUE')).toMatchObject({ out: 5, state: 'OVERDUE', daysLate: expect.any(Number) });
    expect((await back(d, 6)).body.code).toBe('RETURN_ABOVE_PENDING');
    const r = await back(d, 2);
    expect(r.status).toBe(200);
    const g = await grn(r.body.grnId);
    expect(g.voucherType.code).toBe('CHR');
    // A draft GRN holds its quantity, and nothing is in stock yet.
    expect((await back(d, 4)).body.code).toBe('RETURN_ABOVE_PENDING');
    const s = await w.act(w.maker, '/stores/grn', g, 'submit');
    expect((await w.api(w.maker).post(`/stores/grn/${s.id}/approve`, { rowVersion: s.rowVersion })).body.code).toBe('MAKER_CHECKER');
    expect((await w.api(w.maker).post(`/stores/grn/${s.id}/reject`, { rowVersion: s.rowVersion, reason: 'x' })).body.code).toBe('MAKER_CHECKER');
    await w.act(w.checker, '/stores/grn', s, 'approve');
    const out = await w.t.prisma.stockLedger.findFirstOrThrow({ where: { tenantId: w.co.id, docId: d.id } });
    const inn = await w.t.prisma.stockLedger.findFirstOrThrow({ where: { tenantId: w.co.id, docId: g.id } });
    expect([Number(inn.qtyIn), inn.stockType, Number(inn.rate)]).toEqual([2, 'QC_HOLD', Number(out.rate)]);
    expect(await row(d)).toMatchObject({ returned: 2, out: 3 });
    const ch = (await w.api(w.maker).get(`${CH}/${d.id}`)).body;
    expect((await w.api(w.maker).post(`${CH}/${d.id}/cancel`, { rowVersion: ch.rowVersion, reason: 'x' })).body.code).toBe('CHALLAN_RETURNED');

    const rest = await back(d, 3);
    await w.approve('/stores/grn', await grn(rest.body.grnId));
    expect(await row(d, 'RETURNED')).toMatchObject({ returned: 5, out: 0 });
    expect(await row(d, 'PENDING')).toBeUndefined();
  });

  it('serial numbers that come back are named and leave the register; cancelling the GRN puts them out again', async () => {
    const d = await issued({ challanType: 'SAMPLE', expectedReturnDate: undefined, lines: [{ itemId: w.pump, qty: 2 }] }, ['CRT-1', 'CRT-2']);
    expect((await back(d, 1)).body.code).toBe('RETURN_SERIALS');
    expect((await back(d, 1, ['CRT-9'])).body.code).toBe('SERIAL_NOT_OUT');
    const r = await back(d, 1, ['crt-1']);
    const g = await w.approve('/stores/grn', await grn(r.body.grnId));
    const status = async (serialNo: string) => (await w.t.prisma.dispatchSerial.findFirstOrThrow({ where: { tenantId: w.co.id, serialNo } })).status;
    expect([await status('CRT-1'), await status('CRT-2')]).toEqual(['RELEASED', 'LIVE']);
    expect((await back(d, 1, ['CRT-1'])).body.code).toBe('SERIAL_NOT_OUT');
    await w.act(w.maker, '/stores/grn', g, 'cancel', { reason: 'Sample: counted wrong' });
    expect(await status('CRT-1')).toBe('LIVE');
  });

  it('scope and permissions: the branch and company of the challan; Stores receives, Sales does not', async () => {
    const d = await issued();
    expect((await w.api(w.checker, 'WK').get(`${CH}/returns`)).body.total).toBe(0);
    expect((await w.api(w.checker, 'WK').post(`${CH}/${d.id}/receive`, { godownId: w.godownId, lines: [{ challanLineId: d.lines[0].id, qty: 1 }] })).status).toBe(404);
    const foreign = await otherCompany(w, 'Other Challan Co');
    expect((await w.api(foreign).get(`${CH}/returns`)).body.total).toBe(0);
    expect((await back(d, 1, undefined, foreign)).status).toBe(404);
    expect((await back(d, 1, undefined, await w.seeded('billing'))).status).toBe(403);
    expect((await back(d, 1, undefined, await w.seeded('stores'))).status).toBe(200);
    expect((await w.api(await w.seeded('stores')).get(`${CH}/returns/export?state=OVERDUE`)).status).toBe(200);
    expect(today > '2026-08-31').toBe(true);
  });
});
