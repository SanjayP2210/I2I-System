import { aftersalesWorld, Doc, expectDocumentRules, otherCompany, World } from './aftersales-setup';
import { makeRole, makeUser, signIn } from './helpers';

/**
 * Phase 5 slice 5h: staff expense claims. The four kinds and their money, numbering, expense head rules, the reporting
 * head's approval (and nobody else's), the booking (voucher, payable open item), payment through Accounts with its
 * allocation, tour advance and T.A. bill, visibility, cancel, scope and permissions. Sample data only.
 */
describe('Staff Expenses (e2e)', () => {
  let w: World;
  let travel: string;
  let payee: string;
  let head: { id: string; token: string };
  let clerk: { id: string; token: string };
  const CV = '/expenses/cash-vouchers';
  const PB = '/expenses/petrol-bills';
  const TA = '/expenses/ta-bills';
  const TAD = '/expenses/tour-advances';
  const line = (over: object = {}) => ({ lineDate: '2026-08-01', description: 'Taxi to the customer', ledgerId: travel, amount: 600.5, ...over });
  const claim = (over: object = {}) => ({ docDate: '2026-08-05', payeePartyId: payee, purpose: 'Sample customer visit', lines: [line(), line({ description: 'Lunch', amount: 399.5 })], ...over });
  const group = async (token: string, type: string): Promise<Doc[]> => (await w.api(token).get('/my-work')).body.groups.find((g: Doc) => g.type === type)?.items ?? [];
  const user = async (name: string, keys: string[], reportsToId?: string) => {
    const u = await makeUser(w.t.prisma, w.co.id, [await makeRole(w.t.prisma, w.co.id, keys, { name })], name.toLowerCase());
    if (reportsToId) await w.t.prisma.user.update({ where: { id: u.id }, data: { reportsToId } });
    return { id: u.id, token: (await signIn(w.t, w.co.code, u)).accessToken };
  };
  const view = ['view', 'create', 'edit', 'export', 'print'];
  const keysOf = (kinds: string[], actions: string[]) => kinds.flatMap((k) => actions.map((a) => `exp.${k}.${a}`));
  const ALL = ['cash_voucher', 'petrol_bill', 'ta_bill', 'tour_advance'];

  beforeAll(async () => {
    w = await aftersalesWorld('Staff Expense Co');
    travel = (await w.t.prisma.ledger.create({ data: { tenantId: w.co.id, code: 'TRAVEL', name: 'Sample Travel Expense', group: 'EXPENSE' } })).id;
    payee = w.vendor;
    head = await user('Head', keysOf(ALL, [...view, 'approve', 'cancel']));
    clerk = await user('Clerk', keysOf(ALL, view), head.id);
  });
  afterAll(() => w.t.close());

  it('the kinds and their money: a cash voucher totals its lines, a petrol bill is km times rate; numbers run without gaps', async () => {
    const a = await w.api(clerk.token).post(CV, claim());
    expect(a.status).toBe(201);
    expect(a.body).toMatchObject({ status: 'DR', total: '1000', docNo: expect.stringMatching(/\/EXP\/\d{5}\/2627$/), userId: clerk.id });
    const p = await w.api(clerk.token).post(PB, claim({ vehicleNo: 'gj01ab1234', lines: [{ lineDate: '2026-08-02', description: 'Round trip', ledgerId: travel, km: 120.5, ratePerKm: 8.25 }] }));
    expect(p.body).toMatchObject({ total: '994.13', vehicleNo: 'GJ01AB1234', lines: [{ qty: '120.5', rate: '8.25', amount: '994.13' }] });
    expect((await w.api(clerk.token).post(PB, claim({ lines: [{ lineDate: '2026-08-02', description: 'x', ledgerId: travel, km: 10 }] }))).body.code).toBe('RATE_REQUIRED');
    const b = await w.api(clerk.token).post(CV, claim());
    const no = (x: string) => Number(/EXP\/(\d{5})\//.exec(x)![1]);
    expect(no(b.body.docNo)).toBe(no(p.body.docNo) + 1);
  });

  it('refuses: a customer as payee, a party\'s or control ledger as the head, a line dated after the claim, a vehicle on a cash voucher', async () => {
    expect((await w.api(clerk.token).post(CV, claim({ payeePartyId: w.customer }))).body.code).toBe('PAYEE_NOT_VENDOR');
    const bank = (await w.t.prisma.ledger.findFirstOrThrow({ where: { tenantId: w.co.id, code: 'BANK' } })).id;
    expect((await w.api(clerk.token).post(CV, claim({ lines: [line({ ledgerId: bank })] }))).body.code).toBe('EXPENSE_LEDGER');
    const partyLedger = await w.t.prisma.ledger.create({ data: { tenantId: w.co.id, code: 'PL', name: 'Sample party ledger', group: 'EXPENSE', partyId: w.customer } });
    expect((await w.api(clerk.token).post(CV, claim({ lines: [line({ ledgerId: partyLedger.id })] }))).body.code).toBe('EXPENSE_LEDGER');
    expect((await w.api(clerk.token).post(CV, claim({ lines: [line({ lineDate: '2026-08-06' })] }))).body.code).toBe('LINE_DATE_AFTER_CLAIM');
    expect((await w.api(clerk.token).post(CV, claim({ vehicleNo: 'GJ01' }))).body.code).toBe('VEHICLE_NOT_ALLOWED');
    expect((await w.api(clerk.token).post(CV, claim({ docDate: '2027-04-01' }))).body.code).toBe('DATE_OUTSIDE_YEAR');
    expect((await w.api(clerk.token).post(TAD, claim({ lines: [{ description: 'Advance', amount: 5000 }] }))).body.code).toBe('TOUR_INVALID');
  });

  it('keeps the document rules: maker-checker on approve and reject, stale rowVersion, branch, year and tenant scope', async () => {
    const b = claim();
    const d = await w.api(w.maker).post(CV, b);
    const rejected = await expectDocumentRules(w, CV, d.body, b);
    await w.act(w.maker, CV, rejected, 'cancel', { reason: 'Sample: not needed' });
  });

  it('only the claimant edits and submits; only the reporting head approves or rejects (refusals audited); the claimant never does', async () => {
    const d = (await w.api(clerk.token).post(CV, claim())).body as Doc;
    expect((await w.api(head.token).put(`${CV}/${d.id}`, { ...claim(), rowVersion: d.rowVersion })).body.code).toBe('NOT_YOUR_CLAIM');
    expect((await w.api(head.token).post(`${CV}/${d.id}/submit`, { rowVersion: d.rowVersion })).body.code).toBe('NOT_YOUR_CLAIM');
    const s = await w.act(clerk.token, CV, d, 'submit');
    expect(s.waitingFor).toMatch(/Sample Head|head/i);
    // The checker holds every key but is not the clerk's reporting head.
    for (const [action, body] of [['approve', {}], ['reject', { reason: 'Not mine' }]] as const) {
      const r = await w.api(w.checker).post(`${CV}/${s.id}/${action}`, { rowVersion: s.rowVersion, ...body });
      expect([r.status, r.body.code]).toEqual([403, 'NOT_REPORTING_HEAD']);
    }
    expect(await w.t.prisma.auditLog.count({ where: { entityId: s.id, action: { in: ['APPROVE_REFUSED', 'REJECT_REFUSED'] } } })).toBe(2);
    const own = await user('Boss', keysOf(ALL, [...view, 'approve']));
    await w.t.prisma.user.update({ where: { id: clerk.id }, data: { reportsToId: own.id } });
    expect((await w.api(clerk.token).post(`${CV}/${s.id}/approve`, { rowVersion: s.rowVersion })).status).toBe(403);
    await w.t.prisma.user.update({ where: { id: clerk.id }, data: { reportsToId: head.id } });
    // My work lists it for the head only.
    expect((await group(head.token, 'exp.cash_voucher')).map((x) => x.id)).toContain(s.id);
    expect((await group(w.checker, 'exp.cash_voucher')).map((x) => x.id)).not.toContain(s.id);
    const r = await w.act(head.token, CV, s, 'reject', { reason: 'Sample: add the receipt' });
    expect(r.status).toBe('RJ');
    const back = await w.api(clerk.token).put(`${CV}/${r.id}`, { ...claim(), rowVersion: r.rowVersion });
    expect(back.body.status).toBe('DR');
  });

  it('approval books the claim: Dr the expense head, Cr the employee; it is owed as a payable that Accounts pays with allocation; it is then final', async () => {
    const d = (await w.api(clerk.token).post(CV, claim())).body as Doc;
    const a = await w.act(head.token, CV, await w.act(clerk.token, CV, d, 'submit'), 'approve');
    expect(a).toMatchObject({ status: 'AU', authByName: 'Sample head', owed: { amount: 1000, paid: 0, state: 'UNPAID' } });
    expect(a.postings.map((p: Doc) => [p.ledgerCode, Number(p.debit), Number(p.credit)])).toEqual([['TRAVEL', 1000, 0], [expect.any(String), 0, 1000]]);
    const open = await w.t.prisma.openItem.findFirstOrThrow({ where: { tenantId: w.co.id, docType: 'exp.claim', docId: a.id } });
    expect([open.side, open.partyId, Number(open.amount)]).toEqual(['P', payee, 1000]);

    // Accounts pays it: the vendor payment settles the open item (oldest first).
    const bank = (await w.t.prisma.ledger.findFirstOrThrow({ where: { tenantId: w.co.id, code: 'BANK' } })).id;
    const items = (await w.api(w.maker).get(`/accounts/payments/open-items?partyId=${payee}&amount=1000`)).body;
    expect(items.items.map((i: Doc) => i.docNo)).toContain(a.docNo);
    const pay = await w.api(w.maker).post('/accounts/payments', { docDate: '2026-08-10', partyId: payee, ledgerId: bank, amount: 400, mode: 'NEFT', allocations: [{ openItemId: open.id, amount: 400 }] });
    expect(pay.status).toBe(201);
    await w.approve('/accounts/payments', pay.body);
    const part = (await w.api(clerk.token).get(`${CV}/${a.id}`)).body;
    expect(part.owed).toMatchObject({ paid: 400, state: 'PART' });
    expect((await w.api(w.checker).post(`${CV}/${a.id}/cancel`, { rowVersion: part.rowVersion, reason: 'x' })).body.code).toBe('CLAIM_PAID');
    expect((await w.api(clerk.token).get(`${CV}?status=AU`)).body.items.find((x: Doc) => x.id === a.id).paymentState).toBe('PART');
    const rows = await w.t.prisma.ledgerEntry.aggregate({ where: { tenantId: w.co.id }, _sum: { debit: true, credit: true } });
    expect(Number(rows._sum.debit)).toBe(Number(rows._sum.credit));
  });

  it('cancelling an approved, unpaid claim reverses its voucher and cancels what is owed; refused with no cancel right', async () => {
    const d = (await w.api(clerk.token).post(CV, claim())).body as Doc;
    const a = await w.act(head.token, CV, await w.act(clerk.token, CV, d, 'submit'), 'approve');
    expect((await w.api(clerk.token).post(`${CV}/${a.id}/cancel`, { rowVersion: a.rowVersion, reason: 'x' })).status).toBe(403);
    const c = await w.act(head.token, CV, a, 'cancel', { reason: 'Sample: claimed twice' });
    expect(c.status).toBe('CN');
    expect((await w.t.prisma.openItem.findFirstOrThrow({ where: { tenantId: w.co.id, docId: a.id } })).status).toBe('CANCELLED');
    const rows = await w.t.prisma.ledgerEntry.findMany({ where: { tenantId: w.co.id, voucherId: a.voucherId } });
    expect(rows.reduce((s, r) => s + Number(r.debit) - Number(r.credit), 0)).toBe(0);
    expect(rows).toHaveLength(4);
  });

  it('a tour advance books nothing; a T.A. bill settles it once; the advance paid is allocated to the bill in Accounts', async () => {
    const adv = (await w.api(clerk.token).post(TAD, { docDate: '2026-08-05', payeePartyId: payee, purpose: 'Sample tour', tourFrom: '2026-08-10', tourTo: '2026-08-12', lines: [{ description: 'Advance', amount: 5000 }] })).body as Doc;
    expect(adv).toMatchObject({ total: '5000', claimType: 'TOUR_ADVANCE' });
    const ta = (body: object) => w.api(clerk.token).post(TA, claim({ lines: [line({ amount: 3000 }), line({ description: 'Hotel', amount: 1500 })], tourAdvanceId: adv.id, ...body }));
    expect((await ta({})).body.code).toBe('ADVANCE_NOT_FOUND'); // not approved yet
    const ok = await w.act(head.token, TAD, await w.act(clerk.token, TAD, adv, 'submit'), 'approve');
    expect(ok.status).toBe('AU');
    expect(ok.voucherId).toBeNull();
    expect(await w.t.prisma.openItem.count({ where: { tenantId: w.co.id, docId: adv.id } })).toBe(0);
    expect((await w.api(clerk.token).get(`${TAD}/open-advances`)).body.items.map((x: Doc) => x.id)).toEqual([ok.id]);
    const bill = await ta({});
    expect(bill.body).toMatchObject({ total: '4500', tourAdvance: { id: adv.id } });
    expect((await ta({})).body.code).toBe('ADVANCE_SETTLED');
    expect((await w.api(clerk.token).get(`${TAD}/open-advances`)).body.items).toEqual([]);
    const other = await user('Other', keysOf(ALL, view));
    const mine = await w.api(other.token).post(TA, claim({ tourAdvanceId: adv.id }));
    expect(mine.body.code).toBe('ADVANCE_NOT_FOUND');
    expect((await w.api(w.checker).post(`${TAD}/${ok.id}/cancel`, { rowVersion: ok.rowVersion, reason: 'x' })).body.code).toBe('ADVANCE_SETTLED');

    const approved = await w.act(head.token, TA, await w.act(clerk.token, TA, bill.body, 'submit'), 'approve');
    // Accounts pays the advance (no bill to allocate to yet is not needed: it is an advance), then allocates it.
    const bank = (await w.t.prisma.ledger.findFirstOrThrow({ where: { tenantId: w.co.id, code: 'BANK' } })).id;
    const pay = await w.api(w.maker).post('/accounts/payments', { docDate: '2026-08-09', partyId: payee, ledgerId: bank, amount: 5000, allocations: [] });
    const posted = await w.approve('/accounts/payments', pay.body);
    expect(Number(posted.advance)).toBe(5000);
    const open = await w.t.prisma.openItem.findFirstOrThrow({ where: { tenantId: w.co.id, docId: approved.id } });
    const alloc = await w.api(w.maker).post(`/accounts/payments/${posted.id}/allocate`, { rowVersion: posted.rowVersion, allocations: [{ openItemId: open.id, amount: 4500 }] });
    expect(alloc.status).toBe(200);
    expect((await w.api(clerk.token).get(`${TA}/${approved.id}`)).body.owed).toMatchObject({ paid: 4500, state: 'PAID' });
  });

  it('visibility: your own claims, your reports\' and, with the approve key, everyone\'s; scope and permissions', async () => {
    const d = (await w.api(clerk.token).post(CV, claim())).body as Doc;
    const peer = await user('Peer', keysOf(ALL, view));
    expect((await w.api(peer.token).get(`${CV}/${d.id}`)).status).toBe(404);
    expect((await w.api(peer.token).get(CV)).body.items.map((x: Doc) => x.id)).not.toContain(d.id);
    expect((await w.api(clerk.token).get(`${CV}/${d.id}`)).status).toBe(200);
    expect((await w.api(head.token).get(`${CV}/${d.id}`)).status).toBe(200);
    expect((await w.api(w.checker).get(`${CV}/${d.id}`)).status).toBe(200);
    expect((await w.api(head.token).get(`${CV}?toApprove=true`)).body.total).toBe(0); // still a draft
    expect((await w.api(w.checker, 'WK').get(`${CV}/${d.id}`)).status).toBe(404);
    const foreign = await otherCompany(w, 'Other Expense Co');
    expect((await w.api(foreign).get(`${CV}/${d.id}`)).status).toBe(404);
    expect((await w.api(foreign).get(CV)).body.total).toBe(0);
    // Every seeded role has the working actions (base access) but approves nothing.
    const stores = await w.seeded('stores');
    expect((await w.api(stores).post(CV, claim())).status).toBe(201);
    expect((await w.api(stores).post(`${CV}/${d.id}/approve`, { rowVersion: d.rowVersion })).status).toBe(403);
    expect((await w.api(stores).get(`${CV}/export`)).status).toBe(200);
  });
});
