import { aftersalesWorld, Doc, otherCompany, World } from './aftersales-setup';
import { makeRole, makeUser, signIn } from './helpers';

/**
 * Phase 5 slice 5f: inquiries and visit reports. Customer or prospect, INQ and VR numbering, hand-off of product lines
 * to a quotation and a service request, My work (follow-ups, quotations and service asked for), close and cancel,
 * stale rowVersion, Sales scope, branch, year and tenant scope, permissions. No approval step. Sample data only.
 */
describe('Sales Activity (e2e)', () => {
  let w: World;
  const INQ = '/sales/inquiries';
  const VIS = '/sales/visits';
  const inquiry = (over: object = {}) => ({
    docDate: '2026-08-01', partyId: w.customer, source: 'EMAIL', contactPerson: 'Sample Buyer Head', contactPhone: '9000000002', introRemarks: 'Wants a pump and a check of the old one', nextAction: 'Call back', nextActionOn: '2026-08-05',
    lines: [{ itemId: w.pump, qty: 2, quotationRequired: true }, { itemId: w.valve, serviceRequired: true }, { itemId: w.valve, qty: 3 }], ...over,
  });
  const group = async (token: string, type: string): Promise<Doc[]> => (await w.api(token).get('/my-work')).body.groups.find((g: Doc) => g.type === type)?.items ?? [];

  beforeAll(async () => { w = await aftersalesWorld('Sales Activity Co'); });
  afterAll(() => w.t.close());

  it('saved as active with its own number; checks the party, source, next action and people', async () => {
    const a = await w.api(w.maker).post(INQ, inquiry());
    expect(a.status).toBe(201);
    expect(a.body).toMatchObject({ status: 'OP', docNo: expect.stringMatching(/\/INQ\/\d{4}\/2627$/), toQuote: 1, toService: 1 });
    expect((await w.api(w.maker).post(INQ, inquiry({ source: undefined }))).body.code).toBe('SOURCE_REQUIRED');
    expect((await w.api(w.maker).post(INQ, inquiry({ nextActionOn: null }))).body.code).toBe('NEXT_ACTION_INVALID');
    expect((await w.api(w.maker).post(INQ, inquiry({ partyId: null }))).body.code).toBe('PARTY_REQUIRED');
    expect((await w.api(w.maker).post(INQ, inquiry({ partyId: null, prospectName: 'sample aftersales buyer' }))).body.code).toBe('PARTY_EXISTS');
    const b = await w.api(w.maker).post(INQ, inquiry());
    const no = (x: string) => Number(/INQ\/(\d{4})\//.exec(x)![1]);
    expect(no(b.body.docNo)).toBe(no(a.body.docNo) + 1);
    expect((await w.api(w.maker).get(`${INQ}?due=true`)).body.items.map((x: Doc) => x.id)).toContain(a.body.id);
    expect((await w.api(w.maker).get(`${INQ}/export`)).status).toBe(200);
  });

  it('hands off: one quotation for the lines that ask for it, a service request per line; My work follows', async () => {
    const d = (await w.api(w.maker).post(INQ, inquiry())).body as Doc;
    expect((await group(w.maker, 'sal.follow_up')).map((x) => x.id)).toContain(d.id);
    expect((await group(w.maker, 'sal.to_quote')).map((x) => x.id)).toContain(d.id);
    const service = await w.seeded('service');
    expect((await group(service, 'ser.to_request')).map((x) => x.id)).toContain(d.id);
    expect((await w.api(w.maker).post(`${INQ}/${d.id}/close`, { rowVersion: d.rowVersion, closeRemarks: 'Done' })).body.code).toBe('CLOSE_REFUSED');

    const q = await w.act(w.maker, INQ, d, 'quotation');
    const quote = (await w.api(w.maker).get(`/sales/quotations/${q.lines[0].quotation.id}`)).body;
    expect(quote).toMatchObject({ status: 'DR', contactName: 'Sample Buyer Head', lines: [expect.objectContaining({ itemId: w.pump, qty: '2', listRate: '1000' })] });
    expect((await w.api(w.maker).post(`${INQ}/${d.id}/quotation`, { rowVersion: q.rowVersion })).body.code).toBe('HANDOFF_REFUSED');
    expect((await w.api(w.maker).post(`${INQ}/${d.id}/quotation`, { rowVersion: d.rowVersion })).status).toBeGreaterThanOrEqual(400);

    const body = { lineId: q.lines[1].id, serviceById: w.makerId, serviceType: 'CHARGEABLE', serviceNature: 'BREAKDOWN', complaint: 'Sample: check the old valve' };
    const s = await w.act(service, INQ, q, 'service-request', body);
    const req = (await w.api(service).get(`/service/requests/${s.lines[1].serviceRequest.id}`)).body;
    expect(req).toMatchObject({ status: 'DR', itemId: w.valve, complaintBy: 'Sample Buyer Head' });

    // The lines that handed off stay; the rest may change; then it closes.
    const keep = s.lines.map((l: Doc) => ({ id: l.id, itemId: l.item.id, qty: Number(l.qty), quotationRequired: l.quotationRequired, serviceRequired: l.serviceRequired }));
    expect((await w.api(w.maker).put(`${INQ}/${d.id}`, { ...inquiry({ lines: keep.slice(1) }), rowVersion: s.rowVersion })).body.code).toBe('LINE_HANDED_OFF');
    const u = await w.api(w.maker).put(`${INQ}/${d.id}`, { ...inquiry({ lines: keep.slice(0, 2), conclusion: 'Quoted' }), rowVersion: s.rowVersion });
    expect(u.body.lines.map((l: Doc) => [!!l.quotation, !!l.serviceRequest])).toEqual([[true, false], [false, true]]);
    const c = await w.act(w.maker, INQ, u.body, 'close', { closeRemarks: 'Quotation sent' });
    expect(c.status).toBe('CL');
    expect((await w.api(w.maker).put(`${INQ}/${d.id}`, { ...inquiry(), rowVersion: c.rowVersion })).body.code).toBe('INVALID_STATUS');
  });

  it('a prospect becomes a customer before a quotation; a visit follows the inquiry up', async () => {
    const d = (await w.api(w.maker).post(INQ, inquiry({ partyId: null, prospectName: 'Sample New Lead' }))).body as Doc;
    expect((await w.api(w.maker).post(`${INQ}/${d.id}/quotation`, { rowVersion: d.rowVersion })).body.code).toBe('HANDOFF_REFUSED');
    const v = await w.api(w.maker).post(VIS, { docDate: '2026-08-10', prospectName: 'Sample New Lead', visitType: 'SALES', inquiryId: d.id, conclusion: 'Good fit' });
    expect(v.body.docNo).toMatch(/\/VR\/\d{4}\/2627$/);
    expect((await w.api(w.maker).get(`${INQ}/${d.id}`)).body.visits.map((x: Doc) => x.id)).toEqual([v.body.id]);
    expect((await w.api(w.maker).get(`${INQ}/${v.body.id}`)).status).toBe(404); // a visit is not an inquiry
    expect((await w.api(w.maker).post(`${VIS}/${v.body.id}/cancel`, { rowVersion: v.body.rowVersion })).body.code).toBe('REASON_REQUIRED');
    expect((await w.act(w.maker, VIS, v.body, 'cancel', { reason: 'Sample: entered twice' })).status).toBe('CN');
  });

  it('stale rowVersion, branch, year and tenant scope', async () => {
    const d = (await w.api(w.maker).post(INQ, inquiry())).body as Doc;
    expect((await w.api(w.maker).put(`${INQ}/${d.id}`, { ...inquiry(), rowVersion: d.rowVersion + 5 })).status).toBe(409);
    expect((await w.api(w.maker).post(`${INQ}/${d.id}/quotation`, { rowVersion: d.rowVersion + 5 })).status).toBe(409);
    expect((await w.api(w.checker, 'WK').get(`${INQ}/${d.id}`)).status).toBe(404);
    expect((await w.api(w.checker, 'HO', '2526').get(`${INQ}/${d.id}`)).status).toBe(404);
    const foreign = await otherCompany(w, 'Other Activity Co');
    expect((await w.api(foreign).get(`${INQ}/${d.id}`)).status).toBe(404);
    expect((await w.api(foreign).get(INQ)).body.total).toBe(0);
    expect((await w.api(foreign).post(INQ, inquiry())).status).toBe(404);
  });

  it('Sales scope: own parties and own prospects only; permissions per kind', async () => {
    const role = await makeRole(w.t.prisma, w.co.id, ['sal.inquiry.view', 'sal.inquiry.create'], { name: 'Own sales' });
    await w.t.prisma.role.update({ where: { id: role }, data: { ownPartiesOnly: true } });
    const person = await makeUser(w.t.prisma, w.co.id, [role], 'ownsales');
    const own = (await signIn(w.t, w.co.code, person)).accessToken;
    expect((await w.api(own).get(INQ)).body.total).toBe(0);
    const mine = await w.api(own).post(INQ, inquiry({ partyId: null, prospectName: 'Sample Own Lead', lines: [] }));
    expect(mine.status).toBe(201);
    expect((await w.api(own).get(INQ)).body.items.map((x: Doc) => x.id)).toEqual([mine.body.id]);
    expect((await w.api(own).get(VIS)).status).toBe(403);
    expect((await w.api(await w.seeded('sales')).post(INQ, inquiry())).status).toBe(404); // a customer that is not theirs
    const sales = await w.salesOfCustomer();
    const d = (await w.api(sales).post(INQ, inquiry())).body as Doc;
    expect(d.status).toBe('OP');
    expect((await w.api(sales).post(`${INQ}/${d.id}/service-request`, { rowVersion: d.rowVersion, lineId: d.lines[1].id, serviceById: w.makerId, serviceType: 'ONLINE', serviceNature: 'OTHER', complaint: 'x' })).status).toBe(403);
    expect((await w.api(sales).post(`${INQ}/${d.id}/cancel`, { rowVersion: d.rowVersion, reason: 'x' })).status).toBe(403);
    expect((await w.api(await w.seeded('stores')).get(INQ)).status).toBe(403);
  });
});
