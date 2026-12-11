import { bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

/**
 * Global search (/search and Ctrl+K): finds documents by number or party and masters by code or name. Each type only
 * with its view permission; documents only in the request's branch and year and the user's Sales scope; never another
 * company's records. Sample data only.
 */
describe('Global search (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let other: TestTenant;
  let admin: string;
  let ownParty: string;
  let otherParty: string;
  let item: string;
  let salesUser: { id: string; token: string };
  const quotes: Record<string, { id: string; docNo: string }> = {};

  const H = (token: string, branch = 'HO', fy = '2627') => ({ ...bearer(token), 'X-Branch': branch, 'X-FY': fy });
  const search = (token: string, q: string, extra = '', branch?: string, fy?: string) =>
    t.http().get(`/api/v1/search?q=${encodeURIComponent(q)}${extra}`).set(H(token, branch, fy));
  const quote = async (token: string, partyId: string, branch = 'HO') => {
    const res = await t.http().post('/api/v1/sales/quotations').set(H(token, branch))
      .send({ docDate: '2026-07-01', partyId, validUntil: '2026-07-31', lines: [{ itemId: item, qty: 1 }] });
    expect(res.status).toBe(201);
    return res.body as { id: string; docNo: string };
  };

  beforeAll(async () => {
    t = await createTestApp();
    co = await makeTenant(t.prisma, 'Search Co');
    other = await makeTenant(t.prisma, 'Other Co');
    const gujarat = (await t.prisma.state.findFirstOrThrow({ where: { tenantId: co.id, gstStateCode: '24' } })).id;
    await t.prisma.branch.update({ where: { id: co.branchId }, data: { stateId: gujarat } });
    const works = await t.prisma.branch.create({ data: { tenantId: co.id, code: 'WK', name: 'Sample Works', stateId: gujarat } });
    await t.prisma.userBranch.create({ data: { tenantId: co.id, userId: co.admin.id, branchId: works.id } });
    await t.prisma.financialYear.create({ data: { tenantId: co.id, code: '2526', startDate: new Date('2025-04-01'), endDate: new Date('2026-03-31') } });
    admin = (await signIn(t, co.code, co.admin)).accessToken;

    const tax = await t.prisma.tax.findFirstOrThrow({ where: { tenantId: co.id, rate: 18 } });
    const hsn = await t.prisma.hsn.create({ data: { tenantId: co.id, code: '84137010', description: 'Sample pumps', taxId: tax.id } });
    await t.prisma.hsnRate.create({ data: { tenantId: co.id, hsnId: hsn.id, taxId: tax.id, effectiveFrom: new Date('2025-01-01') } });
    item = (await t.prisma.item.create({ data: { tenantId: co.id, code: 'SRCH-PUMP', name: 'Sample Search Pump', uomId: co.uomId, hsnId: hsn.id, salesRate: 1000 } })).id;

    const salesRole = await makeRole(t.prisma, co.id, ['sal.quotation.view', 'mst.party.view'], { name: 'Own parties' });
    await t.prisma.role.update({ where: { id: salesRole }, data: { ownPartiesOnly: true } });
    const su = await makeUser(t.prisma, co.id, [salesRole], 'sales');
    salesUser = { id: su.id, token: (await signIn(t, co.code, su)).accessToken };

    ownParty = (await t.prisma.party.create({ data: { tenantId: co.id, code: 'C-FINDME', name: 'Sample Findme Traders', type: 'CUSTOMER', stateId: gujarat, gstin: '24AAACF1234A1Z5', marketingUserId: su.id } })).id;
    otherParty = (await t.prisma.party.create({ data: { tenantId: co.id, code: 'C-HIDDEN', name: 'Sample Findme Hidden Works', type: 'CUSTOMER', stateId: gujarat } })).id;
    await t.prisma.party.create({ data: { tenantId: other.id, code: 'C-FINDME', name: 'Sample Findme Elsewhere', type: 'CUSTOMER' } });

    quotes.own = await quote(admin, ownParty);
    quotes.other = await quote(admin, otherParty);
    quotes.works = await quote(admin, ownParty, 'WK');
  });
  afterAll(() => t.close());

  it('finds a document by its number and by its party, with a link to its page, in the list envelope', async () => {
    const byNo = await search(admin, quotes.own.docNo);
    expect(byNo.status).toBe(200);
    expect(Object.keys(byNo.body).sort()).toEqual(['items', 'page', 'pageSize', 'total']);
    expect(byNo.body.items).toEqual([expect.objectContaining({
      type: 'quotation', typeLabel: 'Quotations', id: quotes.own.id, number: quotes.own.docNo, party: 'Sample Findme Traders', status: 'DR', link: `/sales/quotations/${quotes.own.id}`,
    })]);
    const byParty = await search(admin, 'findme traders');
    expect(byParty.body.items.map((h: { type: string; id: string }) => `${h.type}:${h.id}`).sort()).toEqual([`party:${ownParty}`, `quotation:${quotes.own.id}`].sort());
  });

  it('finds masters by code, name or GSTIN, company-wide', async () => {
    const items = (await search(admin, 'srch-pu')).body.items;
    expect(items).toEqual([expect.objectContaining({ type: 'item', number: 'SRCH-PUMP', link: `/masters/items/${item}` })]);
    const gstin = (await search(admin, '24AAACF1234', '&type=party')).body.items;
    expect(gstin.map((h: { id: string }) => h.id)).toEqual([ownParty]);
  });

  it('keeps documents to the branch and the financial year of the request', async () => {
    const ho = (await search(admin, 'Findme', '&type=quotation')).body.items.map((h: { id: string }) => h.id);
    expect(ho.sort()).toEqual([quotes.own.id, quotes.other.id].sort());
    const wk = (await search(admin, 'Findme', '&type=quotation', 'WK')).body.items.map((h: { id: string }) => h.id);
    expect(wk).toEqual([quotes.works.id]);
    expect((await search(admin, 'Findme', '&type=quotation', 'HO', '2526')).body.items).toEqual([]);
  });

  it('searches a type only with its view permission', async () => {
    const role = await makeRole(t.prisma, co.id, ['mst.item.view'], { name: 'Items only' });
    const token = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [role], 'items'))).accessToken;
    expect((await search(token, quotes.own.docNo)).body.items).toEqual([]);
    expect((await search(token, 'Findme')).body.items).toEqual([]);
    expect((await search(token, 'SRCH')).body.items.map((h: { type: string }) => h.type)).toEqual(['item']);
    // A type it may not view, asked by name, returns nothing rather than an error.
    expect((await search(token, 'Findme', '&type=party')).body.items).toEqual([]);
  });

  it('applies the Sales scope: own parties and their documents only', async () => {
    const hits = (await search(salesUser.token, 'Findme')).body.items;
    expect(hits.map((h: { type: string; id: string }) => `${h.type}:${h.id}`).sort()).toEqual([`party:${ownParty}`, `quotation:${quotes.own.id}`].sort());
    expect((await search(salesUser.token, quotes.other.docNo)).body.items).toEqual([]);
  });

  it('never returns another company\'s records', async () => {
    const theirs = (await signIn(t, other.code, other.admin)).accessToken;
    const hits = (await search(theirs, 'Findme')).body.items;
    expect(hits.map((h: { party: string }) => h.party)).toEqual(['Sample Findme Elsewhere']);
    expect((await search(theirs, quotes.own.docNo)).body.items).toEqual([]);
  });

  it('ignores a query shorter than two characters, caps the limit per type and refuses bad input', async () => {
    expect((await search(admin, ' F ')).body).toEqual({ items: [], total: 0, page: 1, pageSize: 5 });
    const one = await search(admin, 'Findme', '&type=quotation&limit=1');
    expect(one.body.items).toHaveLength(1);
    expect(one.body.pageSize).toBe(1);
    expect((await search(admin, 'Findme', '&limit=51')).status).toBe(400);
    expect((await search(admin, 'Findme', '&type=nothing')).status).toBe(400);
    expect((await t.http().get('/api/v1/search?q=Findme').set(bearer(admin))).status).toBe(400); // no branch and year
  });

  it('writes nothing to the audit log', async () => {
    const before = await t.prisma.auditLog.count({ where: { tenantId: co.id } });
    await search(admin, 'Findme');
    expect(await t.prisma.auditLog.count({ where: { tenantId: co.id } })).toBe(before);
  });
});
