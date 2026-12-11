import { EventEmitter2 } from '@nestjs/event-emitter';
import { QUOTATION_ACCEPTED, QuotationAcceptedEvent } from '../src/sales/sales-docs.service';
import { bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

/**
 * Phase 2a: quotation and proforma. Numbering, GST rate in force on the document date, totals, only approved masters,
 * hidden cost price, maker-checker through ApprovalService, status rules with reasons, stale rowVersion, the
 * quotation.accepted event, proforma from an accepted quotation, tenant isolation, branch scope and Sales scope.
 * Sample data only.
 */
describe('Quotation and proforma (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let admin: string;
  let approver: string;
  let gujarat: string;
  let localParty: string;
  let otherStateParty: string;
  let item: string;
  let worksId: string;

  const H = (token: string, branch = 'HO') => ({ ...bearer(token), 'X-Branch': branch, 'X-FY': '2627' });
  const api = (token: string, branch?: string) => ({
    get: (p: string) => t.http().get(`/api/v1/sales${p}`).set(H(token, branch)),
    post: (p: string, b: object = {}) => t.http().post(`/api/v1/sales${p}`).set(H(token, branch)).send(b),
    put: (p: string, b: object) => t.http().put(`/api/v1/sales${p}`).set(H(token, branch)).send(b),
  });
  const quote = (over: Record<string, unknown> = {}) => ({
    docDate: '2026-07-01', partyId: localParty, contactName: 'Sample Buyer', validUntil: '2026-07-31',
    terms: [{ term: 'Delivery', text: 'Four weeks from order' }], lines: [{ itemId: item, qty: 3, discPct: 10 }], ...over,
  });
  const newQuote = async (token = admin, over: Record<string, unknown> = {}) => {
    const res = await api(token).post('/quotations', quote(over));
    expect(res.status).toBe(201);
    return res.body;
  };
  const act = (token: string, kind: string, doc: { id: string; rowVersion: number }, action: string, reason?: string) =>
    api(token).post(`/${kind}/${doc.id}/${action}`, { rowVersion: doc.rowVersion, ...(reason ? { reason } : {}) });

  beforeAll(async () => {
    t = await createTestApp();
    co = await makeTenant(t.prisma, 'Sales Co');
    admin = (await signIn(t, co.code, co.admin)).accessToken;
    const states = await t.prisma.state.findMany({ where: { tenantId: co.id, gstStateCode: { in: ['24', '27'] } } });
    gujarat = states.find((s) => s.gstStateCode === '24')!.id;
    const maharashtra = states.find((s) => s.gstStateCode === '27')!.id;
    await t.prisma.branch.update({ where: { id: co.branchId }, data: { stateId: gujarat } });
    worksId = (await t.prisma.branch.create({ data: { tenantId: co.id, code: 'WK', name: 'Sample Works', stateId: gujarat } })).id;
    await t.prisma.userBranch.create({ data: { tenantId: co.id, userId: co.admin.id, branchId: worksId } });
    admin = (await signIn(t, co.code, co.admin)).accessToken;

    localParty = (await t.prisma.party.create({ data: { tenantId: co.id, code: 'C-LOCAL', name: 'Sample Local Buyer', type: 'CUSTOMER', stateId: gujarat } })).id;
    otherStateParty = (await t.prisma.party.create({ data: { tenantId: co.id, code: 'C-OUT', name: 'Sample Outstation Buyer', type: 'BOTH', stateId: maharashtra } })).id;
    const tax5 = await t.prisma.tax.findFirstOrThrow({ where: { tenantId: co.id, rate: 5 } });
    const tax18 = await t.prisma.tax.findFirstOrThrow({ where: { tenantId: co.id, rate: 18 } });
    const hsn = await t.prisma.hsn.create({ data: { tenantId: co.id, code: '84137010', description: 'Sample pumps', taxId: tax18.id } });
    await t.prisma.hsnRate.createMany({ data: [
      { tenantId: co.id, hsnId: hsn.id, taxId: tax5.id, effectiveFrom: new Date('2025-01-01') },
      { tenantId: co.id, hsnId: hsn.id, taxId: tax18.id, effectiveFrom: new Date('2026-06-01') },
    ] });
    item = (await t.prisma.item.create({ data: { tenantId: co.id, code: 'PMP-1', name: 'Sample Pump 1 HP', uomId: co.uomId, hsnId: hsn.id, salesRate: 1000, purchaseRate: 600 } })).id;

    const role = await makeRole(t.prisma, co.id, ['sal.quotation.view', 'sal.quotation.approve', 'sal.proforma.view', 'sal.proforma.approve'], { name: 'Sales Head' });
    approver = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [role], 'approver'))).accessToken;
  });
  afterAll(() => t.close());

  describe('quotation', () => {
    it('is numbered from the QT series, starts as a draft, and works out lines and totals with the GST rate of its date', async () => {
      const q = await newQuote();
      expect(q).toMatchObject({ docNo: `${co.code}/HO/QT/00001/2627`, status: 'DR', revision: 0, intraState: true });
      expect(q.lines[0]).toMatchObject({ seq: 1, gstRate: '18', listRate: '1000', rate: '900', amount: '2700', cgstAmount: '243', sgstAmount: '243', costPrice: '600', margin: 900 });
      expect(q).toMatchObject({ subTotal: '3000', discountTotal: '300', taxableTotal: '2700', taxTotal: '486', grandTotal: '3186' });
      const before = await newQuote(admin, { docDate: '2026-05-15', validUntil: '2026-05-31' });
      expect(before.lines[0].gstRate).toBe('5');
      expect(before.docNo).toBe(`${co.code}/HO/QT/00002/2627`);
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, entity: 'sal.quotation', entityId: q.id, action: 'CREATE' } })).toBe(1);
    });

    it('charges IGST to a party in another state', async () => {
      const q = await newQuote(admin, { partyId: otherStateParty });
      expect(q).toMatchObject({ intraState: false, igstTotal: '486', cgstTotal: '0', taxTotal: '486' });
    });

    it('takes only approved, active masters', async () => {
      const draftParty = await t.prisma.party.create({ data: { tenantId: co.id, code: 'C-DRAFT', name: 'Sample Pending Buyer', type: 'CUSTOMER', stateId: gujarat, approvalStatus: 'SUBMITTED' } });
      const res = await api(admin).post('/quotations', quote({ partyId: draftParty.id }));
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('MASTER_NOT_APPROVED');
      const oldItem = await t.prisma.item.create({ data: { tenantId: co.id, code: 'OLD-1', name: 'Sample Old Part', uomId: co.uomId, isActive: false } });
      expect((await api(admin).post('/quotations', quote({ lines: [{ itemId: oldItem.id, qty: 1 }] }))).body.code).toBe('MASTER_NOT_APPROVED');
    });

    it('refuses a vendor-only party, a party without a state and a date after its validity', async () => {
      const vendor = await t.prisma.party.create({ data: { tenantId: co.id, code: 'V-1', name: 'Sample Vendor', type: 'VENDOR', stateId: gujarat } });
      expect((await api(admin).post('/quotations', quote({ partyId: vendor.id }))).body.code).toBe('PARTY_NOT_CUSTOMER');
      const noState = await t.prisma.party.create({ data: { tenantId: co.id, code: 'C-NOST', name: 'Sample Stateless', type: 'CUSTOMER' } });
      expect((await api(admin).post('/quotations', quote({ partyId: noState.id }))).body.code).toBe('PARTY_STATE_REQUIRED');
      expect((await api(admin).post('/quotations', quote({ validUntil: '2026-06-01' }))).body.code).toBe('VALIDITY_BEFORE_DATE');
      expect((await api(admin).post('/quotations', quote({ lines: [] }))).status).toBe(400);
    });

    it('hides the cost price and margin from a role that hides them, and ignores a cost price it sends', async () => {
      const role = await makeRole(t.prisma, co.id, ['sal.quotation.view', 'sal.quotation.create', 'mst.party.view'], { hidden: ['cost_price', 'margin'] });
      const token = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [role], 'quoter'))).accessToken;
      const res = await api(token).post('/quotations', quote({ lines: [{ itemId: item, qty: 1, costPrice: 1 }] }));
      expect(res.status).toBe(201);
      expect(res.body.lines[0]).not.toHaveProperty('costPrice');
      expect(res.body.lines[0]).not.toHaveProperty('margin');
      expect(Number((await t.prisma.quotationLine.findFirstOrThrow({ where: { docId: res.body.id } })).costPrice)).toBe(600);
      expect((await api(admin).get(`/quotations/${res.body.id}`)).body.lines[0].costPrice).toBe('600');
    });

    it('maker-checker: the maker cannot approve or reject; another user approves; a reject needs a reason', async () => {
      let q = await newQuote();
      q = (await act(admin, 'quotations', q, 'submit')).body;
      expect(q).toMatchObject({ status: 'SB' });
      const own = await act(admin, 'quotations', q, 'approve');
      expect(own.status).toBe(403);
      expect(own.body.code).toBe('MAKER_CHECKER');
      expect((await act(admin, 'quotations', q, 'reject', 'Too low')).body.code).toBe('MAKER_CHECKER');
      expect((await act(approver, 'quotations', q, 'reject')).body.code).toBe('REASON_REQUIRED');
      const ok = await act(approver, 'quotations', q, 'approve');
      expect(ok.status).toBe(200);
      expect(ok.body).toMatchObject({ status: 'AU', authByName: 'Sample approver' });
      expect(await t.prisma.auditLog.count({ where: { entityId: q.id, action: 'APPROVE' } })).toBe(1);
    });

    it('rejected with a reason, changed (back to draft) and submitted again', async () => {
      let q = await newQuote();
      q = (await act(admin, 'quotations', q, 'submit')).body;
      q = (await act(approver, 'quotations', q, 'reject', 'Discount too high')).body;
      expect(q).toMatchObject({ status: 'RJ', reason: 'Discount too high' });
      const edited = await api(admin).put(`/quotations/${q.id}`, { ...quote({ lines: [{ itemId: item, qty: 3, discPct: 5 }] }), rowVersion: q.rowVersion });
      expect(edited.body).toMatchObject({ status: 'DR', reason: null, taxableTotal: '2850' });
      expect((await act(admin, 'quotations', edited.body, 'submit')).body.status).toBe('SB');
    });

    it('an approval above the approver\'s limit is refused', async () => {
      const role = await makeRole(t.prisma, co.id, ['sal.quotation.view', 'sal.quotation.approve'], { limits: { 'sal.quotation.approve': 1000 } });
      const small = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [role], 'small'))).accessToken;
      let q = await newQuote();
      q = (await act(admin, 'quotations', q, 'submit')).body;
      const res = await act(small, 'quotations', q, 'approve');
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('ABOVE_LIMIT');
    });

    it('a stale rowVersion gets 409 on edit and on every action, and changes nothing', async () => {
      const q = await newQuote();
      expect((await api(admin).put(`/quotations/${q.id}`, { ...quote(), rowVersion: q.rowVersion + 5 })).status).toBe(409);
      expect((await act(admin, 'quotations', { ...q, rowVersion: q.rowVersion + 5 }, 'submit')).status).toBe(409);
      expect((await api(admin).get(`/quotations/${q.id}`)).body).toMatchObject({ status: 'DR', rowVersion: q.rowVersion });
    });

    it('cancel needs a reason; a cancelled quotation cannot be changed or submitted', async () => {
      const q = await newQuote();
      expect((await act(admin, 'quotations', q, 'cancel')).body.code).toBe('REASON_REQUIRED');
      const c = (await act(admin, 'quotations', q, 'cancel', 'Customer bought elsewhere')).body;
      expect(c).toMatchObject({ status: 'CN', reason: 'Customer bought elsewhere' });
      expect((await api(admin).put(`/quotations/${q.id}`, { ...quote(), rowVersion: c.rowVersion })).body.code).toBe('INVALID_STATUS');
      expect((await act(admin, 'quotations', c, 'submit')).body.code).toBe('INVALID_STATUS');
    });

    it('revise keeps the number, raises the revision and goes back to draft; acceptance raises quotation.accepted once', async () => {
      const seen: QuotationAcceptedEvent[] = [];
      t.app.get(EventEmitter2).on(QUOTATION_ACCEPTED, (e: QuotationAcceptedEvent) => { seen.push(e); });
      let q = await newQuote();
      q = (await act(admin, 'quotations', q, 'submit')).body;
      q = (await act(approver, 'quotations', q, 'approve')).body;
      const r = (await act(admin, 'quotations', q, 'revise')).body;
      expect(r).toMatchObject({ docNo: q.docNo, revision: 1, status: 'DR', displayNo: `${q.docNo} R1` });
      expect(r.revisions).toHaveLength(1);
      q = (await act(admin, 'quotations', r, 'submit')).body;
      q = (await act(approver, 'quotations', q, 'approve')).body;
      const acc = await act(admin, 'quotations', q, 'accept');
      expect(acc.body.acceptedAt).toBeTruthy();
      expect(seen).toEqual([expect.objectContaining({ quotationId: q.id, docNo: q.docNo, tenantId: co.id, grandTotal: '3186' })]);
      expect((await act(admin, 'quotations', acc.body, 'accept')).body.code).toBe('INVALID_STATUS');
      expect((await act(admin, 'quotations', acc.body, 'revise')).body.code).toBe('INVALID_STATUS');
      expect((await act(admin, 'quotations', acc.body, 'cancel', 'x')).body.code).toBe('INVALID_STATUS');
    });
  });

  describe('proforma', () => {
    let accepted: { id: string; rowVersion: number; docNo: string };
    beforeAll(async () => {
      let q = await newQuote();
      q = (await act(admin, 'quotations', q, 'submit')).body;
      q = (await act(approver, 'quotations', q, 'approve')).body;
      accepted = (await act(admin, 'quotations', q, 'accept')).body;
    });

    it('is raised only from an accepted quotation, with its own PRO number, copying lines, terms and prices', async () => {
      const notAccepted = await newQuote();
      expect((await api(admin).post(`/proformas/from-quotation/${notAccepted.id}`, {})).body.code).toBe('QUOTATION_NOT_ACCEPTED');
      const res = await api(admin).post(`/proformas/from-quotation/${accepted.id}`, { docDate: '2026-07-02' });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ docNo: `${co.code}/HO/PRO/0001/2627`, status: 'DR', quotationId: accepted.id, partyId: localParty, grandTotal: '3186', terms: [{ term: 'Delivery', text: 'Four weeks from order' }] });
      expect(res.body.quotation.docNo).toBe(accepted.docNo);
      expect((await api(admin).get(`/quotations/${accepted.id}`)).body.proformas).toEqual([expect.objectContaining({ id: res.body.id })]);
    });

    it('01 #39: is also raised from an order of an advance-payment customer, with the same PRO numbering and approval', async () => {
      const newOrder = async (over: Record<string, unknown> = {}) => {
        const r = await t.http().post('/api/v1/orders').set(H(admin)).send({
          docDate: '2026-07-01', deliveryDate: '2026-08-15', partyId: localParty, poNo: 'PO-PRO-1', poDate: '2026-06-28', orderType: 'PR_STD',
          lines: [{ itemId: item, qty: 2, discPct: 10 }], ...over,
        });
        expect(r.status).toBe(201);
        return r.body;
      };
      const advance = await newOrder();
      const res = await api(admin).post(`/proformas/from-order/${advance.id}`, { docDate: '2026-07-02' });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ status: 'DR', orderId: advance.id, quotationId: null, partyId: localParty, poNo: 'PO-PRO-1', grandTotal: advance.grandTotal });
      expect(res.body.docNo).toMatch(new RegExp(`^${co.code}/HO/PRO/\\d{4}/2627$`));
      expect(res.body.order.docNo).toBe(advance.docNo);
      let p = (await act(admin, 'proformas', res.body, 'submit')).body;
      expect((await act(admin, 'proformas', p, 'approve')).body.code).toBe('MAKER_CHECKER');
      p = (await act(approver, 'proformas', p, 'approve')).body;
      expect(p.status).toBe('AU');
      // A credit customer with no advance gets no proforma; an unknown or other-branch order is not found.
      const credit = await newOrder({ creditDays: 30 });
      expect((await api(admin).post(`/proformas/from-order/${credit.id}`, {})).body.code).toBe('NOT_ADVANCE_CUSTOMER');
      expect((await api(admin, 'WK').post(`/proformas/from-order/${advance.id}`, {})).status).toBe(404);
    });

    it('goes through its own maker-checker approval', async () => {
      let p = (await api(admin).post(`/proformas/from-quotation/${accepted.id}`, {})).body;
      p = (await act(admin, 'proformas', p, 'submit')).body;
      expect((await act(admin, 'proformas', p, 'approve')).body.code).toBe('MAKER_CHECKER');
      expect((await act(approver, 'proformas', p, 'approve')).body.status).toBe('AU');
      expect((await act(admin, 'proformas', p, 'accept')).status).toBe(404); // no accept route for a proforma
    });

    it('keeps the party of its quotation', async () => {
      const p = (await api(admin).post(`/proformas/from-quotation/${accepted.id}`, {})).body;
      const res = await api(admin).put(`/proformas/${p.id}`, { docDate: '2026-07-02', partyId: otherStateParty, lines: [{ itemId: item, qty: 1 }], rowVersion: p.rowVersion });
      expect(res.body.code).toBe('PARTY_FIXED');
    });
  });

  describe('isolation and scope', () => {
    it('another company sees nothing and cannot open or act on a document (tenant isolation)', async () => {
      const q = await newQuote();
      const other = await makeTenant(t.prisma, 'Other Co');
      const theirs = (await signIn(t, other.code, other.admin)).accessToken;
      expect((await api(theirs).get('/quotations')).body.total).toBe(0);
      expect((await api(theirs).get(`/quotations/${q.id}`)).status).toBe(404);
      expect((await act(theirs, 'quotations', q, 'cancel', 'x')).status).toBe(404);
      expect((await api(theirs).post('/quotations', quote())).status).toBe(404); // our party is not theirs
    });

    it('documents belong to their branch and year: another branch does not list or open them; a branch the user lacks is refused', async () => {
      const q = await newQuote();
      expect((await api(admin, 'WK').get(`/quotations/${q.id}`)).status).toBe(404);
      expect((await api(admin, 'WK').get('/quotations')).body.items.map((x: { id: string }) => x.id)).not.toContain(q.id);
      const wk = await api(admin, 'WK').post('/quotations', quote());
      expect(wk.body).toMatchObject({ docNo: expect.any(String) });
      expect(wk.body.docNo).toBe(`${co.code}/WK/QT/00001/2627`); // its own series per branch, with the branch code
      const hoRole = await makeRole(t.prisma, co.id, ['sal.quotation.view']);
      const hoOnly = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [hoRole], 'hoonly', [co.branchId]))).accessToken;
      const refused = await api(hoOnly, 'WK').get('/quotations');
      expect([refused.status, refused.body.code]).toEqual([403, 'BRANCH_NOT_ALLOWED']);
      expect((await t.http().get('/api/v1/sales/quotations').set(bearer(admin))).body.code).toBe('CONTEXT_REQUIRED');
    });

    it('Sales scope: a Sales user sees parties and documents of themselves and their reports only', async () => {
      const head = await makeUser(t.prisma, co.id, [co.roles.sales], 'head');
      const rep = await makeUser(t.prisma, co.id, [co.roles.sales], 'rep');
      const stranger = await makeUser(t.prisma, co.id, [co.roles.sales], 'stranger');
      await t.prisma.user.update({ where: { id: rep.id }, data: { reportsToId: head.id } });
      const pRep = await t.prisma.party.create({ data: { tenantId: co.id, code: 'S-REP', name: 'Sample Rep Buyer', type: 'CUSTOMER', stateId: gujarat, marketingUserId: rep.id } });
      const pStr = await t.prisma.party.create({ data: { tenantId: co.id, code: 'S-STR', name: 'Sample Stranger Buyer', type: 'CUSTOMER', stateId: gujarat, marketingUserId: stranger.id } });
      const [hTok, rTok, sTok] = await Promise.all([head, rep, stranger].map(async (u) => (await signIn(t, co.code, u)).accessToken));
      const parties = async (tok: string) => (await t.http().get('/api/v1/masters/parties?q=S-').set(bearer(tok))).body.items.map((x: { code: string }) => x.code).sort();
      expect(await parties(hTok)).toEqual(['S-REP']);
      expect(await parties(rTok)).toEqual(['S-REP']);
      expect(await parties(sTok)).toEqual(['S-STR']);
      expect((await t.http().get(`/api/v1/masters/parties/${pStr.id}`).set(bearer(hTok))).status).toBe(404);

      const qRep = (await api(rTok).post('/quotations', quote({ partyId: pRep.id }))).body;
      const qStr = (await api(sTok).post('/quotations', quote({ partyId: pStr.id }))).body;
      expect(qRep.docNo).toBeTruthy();
      expect((await api(hTok).get('/quotations?q=QT')).body.items.map((x: { id: string }) => x.id)).toContain(qRep.id);
      expect((await api(hTok).get('/quotations')).body.items.map((x: { id: string }) => x.id)).not.toContain(qStr.id);
      expect((await api(hTok).get(`/quotations/${qStr.id}`)).status).toBe(404);
      expect((await api(rTok).post('/quotations', quote({ partyId: pStr.id }))).status).toBe(404);
      expect((await api(admin).get('/quotations?pageSize=100')).body.items.map((x: { id: string }) => x.id)).toEqual(expect.arrayContaining([qRep.id, qStr.id]));

      // A Sales user's new party is their own; they cannot hand it to someone outside their tree.
      const own = await t.http().post('/api/v1/masters/parties').set(bearer(rTok)).send({ code: 'S-NEW', name: 'Sample New Buyer', type: 'CUSTOMER' });
      expect(own.body.marketingUserId).toBe(rep.id);
      const out = await t.http().post('/api/v1/masters/parties').set(bearer(rTok)).send({ code: 'S-OUT', name: 'Sample Out', type: 'CUSTOMER', marketingUserId: stranger.id });
      expect(out.body.code).toBe('OUT_OF_SCOPE');
    });

    it('a reporting loop is refused', async () => {
      const a = await makeUser(t.prisma, co.id, [co.roles.sales], 'loopa');
      const b = await makeUser(t.prisma, co.id, [co.roles.sales], 'loopb');
      await t.prisma.user.update({ where: { id: b.id }, data: { reportsToId: a.id } });
      const ua = (await t.http().get(`/api/v1/users/${a.id}`).set(bearer(admin))).body;
      const res = await t.http().put(`/api/v1/users/${a.id}`).set(bearer(admin)).send({ rowVersion: ua.rowVersion, reportsToId: b.id });
      expect(res.body.code).toBe('REPORTING_LOOP');
    });
  });

  describe('My work', () => {
    it('lists what waits for this user to approve, grouped by type with age; never the maker\'s own', async () => {
      let q = await newQuote();
      q = (await act(admin, 'quotations', q, 'submit')).body;
      await t.prisma.quotation.update({ where: { id: q.id }, data: { submittedAt: new Date(Date.now() - 3 * 86_400_000) } });
      const mine = (await t.http().get('/api/v1/my-work').set(bearer(approver))).body;
      const group = mine.groups.find((g: { type: string }) => g.type === 'sal.quotation');
      expect(group.label).toBe('Quotations');
      expect(group.items).toEqual(expect.arrayContaining([expect.objectContaining({ id: q.id, ageDays: 3, link: `/sales/quotations/${q.id}`, branch: 'HO' })]));
      const makers = (await t.http().get('/api/v1/my-work').set(bearer(admin))).body;
      expect(makers.groups.flatMap((g: { items: { id: string }[] }) => g.items.map((i) => i.id))).not.toContain(q.id);
      const none = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.stores], 'store'))).accessToken;
      expect((await t.http().get('/api/v1/my-work').set(bearer(none))).body).toEqual({ groups: [], total: 0 });
    });
  });
});
