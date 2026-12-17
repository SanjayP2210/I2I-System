import { bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

type Doc = Record<string, any>;

/**
 * Phase 6a "done when": a year is closed, the next year opens with exactly the old closing (ledgers, open items, stock
 * with FIFO layers), and nothing can post into the hard-closed year. Sample books of 2526 (HO): cash 5000 and an open
 * bill of 1200 as opening; a cash purchase of 300 and a cash sale of 1000; 500 received against the bill. Stock by FIFO:
 * 10 at 100 and 10 at 130, of which 4 were taken out, and 3 on QC hold: 2290. The soft close proposes it as closing stock,
 * so the year's profit (sales 1000, expenses 310) is 2980 and goes to reserves; the next year opens with it as opening stock.
 * A receipt of the closed year that the bank returns is reversed in the new year (Phase 6 follow-up).
 */
describe('Year-end closing (6a, e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let admin: string; let admin2: string; let accounts: string; let approver: string; let stranger: string; let sales: string;
  let customer: string; let pump: string; let godown: string; let billId: string;
  const L: Record<string, string> = {};
  let fy: Doc; let run: Doc;
  const OLD = '2526';
  const H = (token: string, year = OLD) => ({ ...bearer(token), 'X-Branch': 'HO', 'X-FY': year });
  const api = (token: string, year?: string) => ({
    get: (p: string) => t.http().get(`/api/v1${p}`).set(H(token, year)),
    post: (p: string, b: object = {}) => t.http().post(`/api/v1${p}`).set(H(token, year)).send(b),
    put: (p: string, b: object = {}) => t.http().put(`/api/v1${p}`).set(H(token, year)).send(b),
  });
  const act = (token: string, path: string, d: Doc, action: string, body: object = {}, year?: string) => api(token, year).post(`${path}/${d.id}/${action}`, { rowVersion: d.rowVersion, ...body });
  const post = async (path: string, body: object, year?: string): Promise<Doc> => {
    const d = await api(admin, year).post(path, body);
    expect([d.status, d.body.code]).toEqual([201, undefined]);
    const s = await act(admin, path, d.body, 'submit', {}, year);
    expect([s.status, s.body.code]).toEqual([200, undefined]);
    const a = await act(approver, path, s.body, 'approve', {}, year);
    expect([a.status, a.body.code]).toEqual([200, undefined]);
    return a.body;
  };
  const journal = (docDate: string) => ({ docDate, adjustReason: 'Sample adjustment', lines: [{ ledgerId: L.PURCHASE, debit: 10, credit: 0 }, { ledgerId: L.CASH, debit: 0, credit: 10 }] });
  /** The closing-stock journal of a soft-closed year: submitted by Accounts, approved by another user. */
  const approveStock = async (close: Doc): Promise<Doc> => {
    const d = (await api(accounts).get(`/accounts/journals/${close.closingStock[0].journal.id}`)).body;
    const s = await act(accounts, '/accounts/journals', d, 'submit');
    expect([s.status, s.body.code]).toEqual([200, undefined]);
    const a = await act(approver, '/accounts/journals', s.body, 'approve');
    expect([a.status, a.body.code]).toEqual([200, undefined]);
    return a.body;
  };
  const year = async () => (await api(accounts).get('/accounts/year-end')).body.items.find((y: Doc) => y.code === OLD) as Doc;
  const checkOf = async (code: string) => ((await api(accounts).get(`/accounts/year-end/checks?fyCode=${OLD}`)).body.checks as Doc[]).find((c) => c.code === code)!;

  beforeAll(async () => {
    t = await createTestApp();
    co = await makeTenant(t.prisma, 'Year Co');
    const old = await t.prisma.tenant.findUniqueOrThrow({ where: { id: co.id } });
    await t.prisma.tenant.update({ where: { id: co.id }, data: { settings: { ...(old.settings as object), stockValuation: 'FIFO' } } });
    await t.prisma.financialYear.create({ data: { tenantId: co.id, code: OLD, startDate: new Date('2025-04-01'), endDate: new Date('2026-03-31') } });
    const gujarat = (await t.prisma.state.findFirstOrThrow({ where: { tenantId: co.id, gstStateCode: '24' } })).id;
    admin = (await signIn(t, co.code, co.admin)).accessToken;
    admin2 = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.admin], 'admintwo'))).accessToken;
    approver = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.admin], 'approver'))).accessToken;
    accounts = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.accounts], 'accounts'))).accessToken;
    sales = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.sales], 'sales'))).accessToken;
    const other = await makeTenant(t.prisma, 'Other Year Co');
    stranger = (await signIn(t, other.code, other.admin)).accessToken;
    for (const code of ['CASH', 'BANK', 'SALES', 'PURCHASE', 'RESERVES']) L[code] = (await t.prisma.ledger.findFirstOrThrow({ where: { tenantId: co.id, code } })).id;
    customer = (await api(admin).post('/masters/parties', { code: 'C-YEAR', name: 'Sample Year Customer', type: 'CUSTOMER', stateId: gujarat })).body.id;
    pump = (await t.prisma.item.create({ data: { tenantId: co.id, code: 'PUMP-Y', name: 'Sample pump', uomId: co.uomId } })).id;
    godown = (await t.prisma.godown.create({ data: { tenantId: co.id, branchId: co.branchId, code: 'MAIN-Y', name: 'Sample main store' } })).id;

    await post('/accounts/opening-balances', { lines: [{ ledgerId: L.CASH, debit: 5000, credit: 0 }, { ledgerId: L.CASH, partyId: customer, refNo: 'OLD-Y-1', refDate: '2025-02-01', dueDate: '2025-03-03', debit: 1200, credit: 0 }] });
    billId = (await t.prisma.openItem.findFirstOrThrow({ where: { tenantId: co.id } })).id;
    await post('/accounts/journals', { docDate: '2025-08-01', adjustReason: 'Sample cash purchase', lines: [{ ledgerId: L.PURCHASE, debit: 300, credit: 0 }, { ledgerId: L.CASH, debit: 0, credit: 300 }] });
    await post('/accounts/journals', { docDate: '2025-08-05', adjustReason: 'Sample cash sale', lines: [{ ledgerId: L.CASH, debit: 1000, credit: 0 }, { ledgerId: L.SALES, debit: 0, credit: 1000 }] });
    await post('/accounts/receipts', { docDate: '2025-09-10', partyId: customer, ledgerId: L.BANK, amount: 500, mode: 'NEFT', bankDetails: { instrumentNo: 'UTR-SAMPLE-1', bankName: 'Sample Bank' }, allocations: [{ openItemId: billId, amount: 500 }] });
    await post('/stores/opening-stock', { docDate: '2025-04-01', lines: [{ itemId: pump, godownId: godown, qty: 10, rate: 100 }, { itemId: pump, godownId: godown, qty: 10, rate: 130 }, { itemId: pump, godownId: godown, qty: 3, rate: 130, stockType: 'QC_HOLD' }] });
    await post('/stores/stock-journal', { docDate: '2025-10-01', adjustReason: 'Sample count difference', lines: [{ itemId: pump, godownId: godown, direction: -1, qty: 4 }] });
    // An authorised indent of the old year, still to be ordered; and a closed one.
    for (const [docNo, status] of [['IND-Y-OPEN', 'AU'], ['IND-Y-DONE', 'CL']] as const) {
      await t.prisma.indent.create({ data: { tenantId: co.id, branchId: co.branchId, fyCode: OLD, docNo, docDate: new Date('2026-03-01'), department: 'PURCHASE', status } });
    }
  });
  afterAll(() => t.close());

  it('permissions, tenant isolation and the pre-close checks', async () => {
    expect((await api(sales).get('/accounts/year-end')).status).toBe(403);
    expect((await api(stranger, '2627').get(`/accounts/year-end/checks?fyCode=${OLD}`)).status).toBe(404);
    fy = await year();
    expect(fy).toMatchObject({ closeState: 'OPEN', isOpen: true, runs: [] });
    // A draft of the year blocks the close; cancelled, it does not.
    const draft = (await api(accounts).post('/accounts/journals', journal('2026-03-30'))).body;
    expect(await checkOf('OPEN_DRAFTS')).toMatchObject({ level: 'BLOCK', pass: false, count: 1 });
    const blocked = await api(accounts).post('/accounts/year-end/soft-close', { fyCode: OLD, rowVersion: fy.rowVersion, acknowledgeWarnings: true });
    expect([blocked.status, blocked.body.code]).toEqual([400, 'CLOSE_BLOCKED']);
    expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, entity: 'acc.year_close', action: 'CLOSE_REFUSED' } })).toBe(1);
    await act(admin, '/accounts/journals', draft, 'cancel', { reason: 'Sample: not needed' });
    const all = (await api(accounts).get(`/accounts/year-end/checks?fyCode=${OLD}`)).body;
    expect(all).toMatchObject({ canClose: true, needsAcknowledge: true });
    expect((all.checks as Doc[]).filter((c) => !c.pass).map((c) => c.code)).toEqual(['PENDING_QC']);
    expect((all.checks as Doc[]).find((c) => c.code === 'CLOSING_STOCK')).toMatchObject({ level: 'BLOCK', pass: true, details: [{ label: 'HO', amount: 2290 }] });
    expect((all.checks as Doc[]).find((c) => c.code === 'CARRIED_DOCUMENTS')!.details).toEqual([expect.objectContaining({ label: 'Indents', count: 1 })]);
    // The current year has not ended.
    expect(((await api(accounts).get('/accounts/year-end/checks?fyCode=2627')).body.checks as Doc[]).find((c) => c.code === 'EARLIER_YEARS')!.pass).toBe(false);
  });

  it('soft close: warnings acknowledged, stale rowVersion refused; then only adjustments, with approval', async () => {
    const body = { fyCode: OLD, rowVersion: fy.rowVersion, remarks: 'Sample soft close' };
    expect((await api(accounts).post('/accounts/year-end/soft-close', body)).body.code).toBe('WARNINGS_NOT_ACKNOWLEDGED');
    expect((await api(accounts).post('/accounts/year-end/soft-close', { ...body, rowVersion: 99, acknowledgeWarnings: true })).status).toBe(409);
    const r = await api(accounts).post('/accounts/year-end/soft-close', { ...body, acknowledgeWarnings: true });
    expect([r.status, r.body.status, r.body.closeState]).toEqual([200, 'SOFT', 'SOFT']);
    run = r.body;
    const receipt = { docDate: '2026-03-30', partyId: customer, ledgerId: L.BANK, amount: 10, mode: 'NEFT', bankDetails: { instrumentNo: 'UTR-SAMPLE-1', bankName: 'Sample Bank' }, allocations: [] };
    expect((await api(accounts).post('/accounts/receipts', receipt)).body.code).toBe('YEAR_SOFT_CLOSED');
    // An adjustment journal still goes in, approved by another user: expenses 310 in all.
    expect((await post('/accounts/journals', journal('2026-03-31'))).status).toBe('AU');
  });

  it('closing stock: proposed from the Stock Valuation, approved by another user, reversed on the first day of the next year', async () => {
    expect(run.closingStock).toEqual([expect.objectContaining({ branchCode: 'HO', value: 2290, booked: 0, reversalNo: null, journal: expect.objectContaining({ status: 'DR', amount: 2290 }) })]);
    expect((await api(admin).get('/stores/stock/valuation?asOf=2026-03-31')).body.summary.totalValue).toBe(2290);
    // Without its approval the year is not hard closed.
    const hard = await api(admin2).post(`/accounts/year-end/${run.id}/hard-close`, { rowVersion: run.rowVersion, reason: 'Sample', acknowledgeWarnings: true });
    expect([hard.status, hard.body.code]).toEqual([400, 'CLOSE_BLOCKED']);
    expect((await checkOf('CLOSING_STOCK')).pass).toBe(false);
    // Its amounts are not typed; one that no longer fits the stock is not approved, and is proposed again.
    const path = '/accounts/journals';
    const id = run.closingStock[0].journal.id;
    let j = (await api(accounts).get(`${path}/${id}`)).body as Doc;
    expect(j).toMatchObject({ purpose: 'CLOSING_STOCK', docDate: expect.stringContaining('2026-03-31'), totalDebit: '2290' });
    expect((await api(accounts).put(`${path}/${id}`, { ...journal('2026-03-31'), rowVersion: j.rowVersion })).body.code).toBe('JOURNAL_PROPOSED');
    await t.prisma.accVoucher.update({ where: { id }, data: { totalDebit: 2000, totalCredit: 2000 } });
    j = (await act(accounts, path, j, 'submit')).body;
    expect((await act(approver, path, j, 'approve')).body.code).toBe('CLOSING_STOCK_CHANGED');
    expect((await api(sales).post(`/accounts/year-end/${run.id}/closing-stock`)).status).toBe(403);
    expect((await api(stranger, '2627').post(`/accounts/year-end/${run.id}/closing-stock`)).status).toBe(404);
    const again = await api(accounts).post(`/accounts/year-end/${run.id}/closing-stock`);
    expect([again.status, again.body.closingStock[0].journal]).toEqual([200, expect.objectContaining({ id, status: 'DR', amount: 2290 })]);
    const posted = await approveStock(again.body);
    expect(posted.docNo).toBeTruthy();
    expect(posted.reversals).toEqual([expect.objectContaining({ fyCode: '2627', docDate: expect.stringContaining('2026-04-01') })]);
    const reversal = (await api(admin, '2627').get(`${path}/${posted.reversals[0].id}`)).body;
    expect(reversal).toMatchObject({ purpose: 'CLOSING_STOCK_REVERSAL', status: 'AU', totalDebit: '2290' });
    expect((await act(admin, path, reversal, 'cancel', { reason: 'Sample' }, '2627')).body.code).toBe('REVERSAL_OF_CLOSING_STOCK');
    expect((await checkOf('CLOSING_STOCK')).pass).toBe(true);
    // Profit and Loss and Balance Sheet use it: closing stock of this year, opening stock of the next.
    expect((await api(accounts).get('/accounts/books/profit-loss')).body).toMatchObject({ openingStock: 0, closingStock: 2290, totalIncome: 3290, totalExpense: 310, result: 2980 });
    const bs = (await api(accounts).get('/accounts/books/balance-sheet')).body;
    expect((bs.assets as Doc[]).find((r) => r.code === 'CLOSING-STOCK')).toMatchObject({ amount: 2290 });
    expect(bs).toMatchObject({ currentPnl: 2980, difference: 0 });
    expect((await api(accounts, '2627').get('/accounts/books/profit-loss')).body).toMatchObject({ openingStock: 2290, closingStock: 0, totalExpense: 2290 });
  });

  it('hard close: Admin only, another user, a reason; posts the profit to reserves and locks the year', async () => {
    const path = `/accounts/year-end/${run.id}/hard-close`;
    const go = { rowVersion: run.rowVersion, reason: 'Sample: audited', acknowledgeWarnings: true };
    expect((await api(accounts).post(path, go)).status).toBe(403);
    const notAdmin = await makeRole(t.prisma, co.id, ['acc.year_close.view', 'acc.year_close.approve', 'acc.year_close.cancel']);
    const head = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [notAdmin], 'head'))).accessToken;
    expect((await api(head).post(path, go)).body.code).toBe('ADMIN_ONLY');
    expect((await api(admin2).post(path, { ...go, reason: ' ' })).body.code).toBe('REASON_REQUIRED');
    expect((await api(admin2).post(path, { ...go, rowVersion: 99 })).status).toBe(409);
    expect((await api(stranger, '2627').post(path, go)).status).toBe(404);
    const r = await api(admin2).post(path, go);
    expect([r.status, r.body.code]).toEqual([200, undefined]);
    run = r.body;
    expect(run).toMatchObject({ status: 'HARD', closeState: 'HARD' });
    expect(run.branches).toHaveLength(1);
    expect([Number(run.branches[0].income), Number(run.branches[0].expense), Number(run.branches[0].result)]).toEqual([3290, 310, 2980]);
    expect(run.branches[0].voucherNo).toBeTruthy();
    expect(run.proof).toMatchObject({ pass: true });
    expect((await t.prisma.financialYear.findFirstOrThrow({ where: { tenantId: co.id, code: OLD } }))).toMatchObject({ closeState: 'HARD', isOpen: false });
    expect((await t.prisma.ledgerMapping.findFirstOrThrow({ where: { tenantId: co.id } })).lockedUntil?.toISOString().slice(0, 10)).toBe('2026-03-31');
  });

  it('the next year opens with the old closing: ledgers, open items with their dates, stock with FIFO layers', async () => {
    const tb = (await api(accounts, '2627').get('/accounts/books/trial-balance')).body;
    const row = (code: string) => (tb.rows as Doc[]).find((r) => r.code === code);
    expect(row('CASH')).toMatchObject({ opening: 5690, debit: 0, credit: 0 });
    expect(row('C-YEAR')).toMatchObject({ opening: 700 });
    expect(row('RESERVES')).toMatchObject({ opening: -2980 });
    expect(row('CLOSING-STOCK')).toMatchObject({ opening: 2290, credit: 2290, closing: 0 });
    expect(row('SALES')).toBeUndefined();
    expect(tb.summary.check.pass).toBe(true);
    expect((await api(accounts, '2627').get('/accounts/books/balance-sheet')).body).toMatchObject({ earlierPnl: 0, difference: 0 });
    // The old year's Profit and Loss still shows the year, before the closing journal.
    expect((await api(accounts).get('/accounts/books/profit-loss')).body).toMatchObject({ totalIncome: 3290, totalExpense: 310, result: 2980 });

    const proof = async (section: string) => (await api(accounts).get(`/accounts/year-end/${run.id}/proof?section=${section}`)).body;
    const ledgers = await proof('ledgers');
    expect(ledgers.summary).toMatchObject({ pass: true, differences: 0, nextFyCode: '2627' });
    for (const r of ledgers.items as Doc[]) expect(r.opening).toBe(row(r.code)!.opening);
    const items = (await proof('items')).items as Doc[];
    expect(items).toEqual([expect.objectContaining({ docNo: 'OLD-Y-1', docDate: '2025-02-01', dueDate: '2025-03-03', closing: 700, opening: 700, match: true })]);
    const stock = (await proof('stock')).items as Doc[];
    expect(stock.map((s) => [s.stockType, s.closingQty, s.openingQty, s.match])).toEqual(expect.arrayContaining([['Fresh', 16, 16, true], ['QC hold', 3, 3, true]]));
    const layers = (await proof('layers')).items as Doc[];
    expect(layers.map((l) => [l.closingQty, l.closing])).toEqual([[6, 600], [10, 1300], [3, 390]]);
    // The next issue of the new year goes out at the oldest layer's cost.
    const out = await post('/stores/stock-journal', { docDate: '2026-05-01', adjustReason: 'Sample count', lines: [{ itemId: pump, godownId: godown, direction: -1, qty: 2 }] }, '2627');
    expect(Number((await t.prisma.stockLedger.findFirstOrThrow({ where: { docId: out.id } })).rate)).toBe(100);
    // Settling the old bill in the new year does not change what was carried forward.
    await post('/accounts/receipts', { docDate: '2026-05-02', partyId: customer, ledgerId: L.BANK, amount: 700, mode: 'NEFT', bankDetails: { instrumentNo: 'UTR-SAMPLE-1', bankName: 'Sample Bank' }, allocations: [{ openItemId: billId, amount: 700 }] }, '2627');
    expect((await api(accounts).get(`/accounts/year-end/${run.id}`)).body.proof.pass).toBe(true);
    const file = await api(accounts).get(`/accounts/year-end/${run.id}/proof/export`);
    expect(file.status).toBe(200);
    // Nothing is typed as an opening again.
    expect((await api(accounts, '2627').post('/accounts/opening-balances', { lines: [{ ledgerId: L.CASH, debit: 1, credit: 0 }] })).body.code).toBe('OPENING_DERIVED');
    expect((await api(admin, '2627').post('/stores/opening-stock', { docDate: '2026-04-01', lines: [{ itemId: pump, godownId: godown, qty: 1, rate: 1 }] })).body.code).toBe('OPENING_DERIVED');
  });

  it('pending documents of the closed year are worked in the next one; finished ones stay behind', async () => {
    const list = (await api(admin, '2627').get('/purchase/indents')).body.items as Doc[];
    expect(list.map((i) => i.docNo)).toEqual(['IND-Y-OPEN']);
    expect((await api(admin, '2627').get(`/purchase/indents/${list[0].id}`)).status).toBe(200);
  });

  it('nothing posts into the hard-closed year: not a journal, a number, a stock row or a direct database insert', async () => {
    expect((await api(accounts).post('/accounts/journals', journal('2026-03-31'))).body.code).toBe('YEAR_HARD_CLOSED');
    expect((await api(admin).post('/purchase/indents', { docDate: '2026-03-31', department: 'PRODUCTION', manualReason: 'Sample', lines: [{ itemId: pump, qty: 1 }] })).status).toBe(400);
    const rcpt = await t.prisma.receipt.findFirstOrThrow({ where: { tenantId: co.id, fyCode: OLD } });
    expect((await act(admin, '/accounts/receipts', rcpt, 'cancel', { reason: 'Sample: too late' })).body.code).toBe('YEAR_HARD_CLOSED');
    const before = await t.prisma.ledgerEntry.count({ where: { tenantId: co.id, fyCode: OLD } });
    const { id: _i, seq: _s, createdAt: _c, updatedAt: _u, ...entry } = await t.prisma.ledgerEntry.findFirstOrThrow({ where: { tenantId: co.id, fyCode: OLD, reversesId: null } });
    await expect(t.prisma.ledgerEntry.create({ data: entry })).rejects.toThrow(/YEAR_HARD_CLOSED/);
    const { id: _j, seq: _q, createdAt: _d, updatedAt: _v, ...stock } = await t.prisma.stockLedger.findFirstOrThrow({ where: { tenantId: co.id, fyCode: OLD } });
    await expect(t.prisma.stockLedger.create({ data: { ...stock, fyCode: '2627' } })).rejects.toThrow(/YEAR_HARD_CLOSED/); // by its date
    expect(await t.prisma.ledgerEntry.count({ where: { tenantId: co.id, fyCode: OLD } })).toBe(before);
    // The other doors stay shut too: the Financial Years page and the books lock date.
    const y = await t.prisma.financialYear.findFirstOrThrow({ where: { tenantId: co.id, code: OLD } });
    expect((await api(admin).put(`/financial-years/${y.id}`, { isOpen: true, rowVersion: y.rowVersion })).body.code).toBe('YEAR_CLOSED');
    const m = (await api(admin).get('/accounts/ledger-mapping')).body;
    expect((await api(admin).put('/accounts/ledger-mapping', { rowVersion: m.rowVersion, bankLedgerIds: m.bankLedgerIds, cashLedgerIds: m.cashLedgerIds, lockedUntil: null })).body.code).toBe('YEAR_HARD_CLOSED');
  });

  it('a receipt of the closed year that bounces is reversed by a cheque return of this year, and its bill is open again', async () => {
    const path = '/accounts/cheque-returns';
    const old = await t.prisma.receipt.findFirstOrThrow({ where: { tenantId: co.id, fyCode: OLD } });
    const found = (await api(accounts, '2627').get(`${path}/receipts?q=${encodeURIComponent(old.docNo!)}`)).body.items as Doc[];
    expect(found).toEqual([expect.objectContaining({ id: old.id, fyCode: OLD, allocations: [expect.objectContaining({ amount: '500' })] })]);
    const body = { docDate: '2026-05-10', receiptId: old.id, returnReason: 'Sample: funds insufficient' };
    expect((await api(sales, '2627').post(path, body)).status).toBe(403);
    expect((await api(stranger, '2627').post(path, body)).body.code).toBe('RECEIPT_NOT_FOUND');
    expect((await api(accounts).post(path, { ...body, docDate: '2026-03-31' })).body.code).toBe('YEAR_HARD_CLOSED');
    const rowsBefore = await t.prisma.ledgerEntry.count({ where: { tenantId: co.id, fyCode: OLD } });
    const d = await api(accounts, '2627').post(path, body);
    expect([d.status, d.body.code]).toEqual([201, undefined]);
    expect((await api(accounts, '2627').post(path, body)).body.code).toBe('ALREADY_RETURNED');
    const s = await act(admin, path, d.body, 'submit', {}, '2627');
    expect((await act(admin, path, s.body, 'approve', {}, '2627')).body.code).toBe('MAKER_CHECKER');
    expect((await act(approver, path, { ...s.body, rowVersion: 99 }, 'approve', {}, '2627')).status).toBe(409);
    const a = await act(approver, path, s.body, 'approve', {}, '2627');
    expect([a.status, a.body.status, a.body.bills.length]).toEqual([200, 'AU', 1]);
    expect(a.body.docNo).toContain('/CQR/');
    expect((await api(accounts, '2627').get(`/print/cheque-returns/${a.body.id}`)).status).toBe(200);
    expect(a.body.postings.map((p: Doc) => [p.ledgerCode, Number(p.debit), Number(p.credit), p.txnDate.slice(0, 10)])).toEqual([['C-YEAR', 500, 0, '2026-05-10'], ['BANK', 0, 500, '2026-05-10']]);
    // Nothing was written into the closed year; the bill owes the 500 again with its own dates.
    expect(await t.prisma.ledgerEntry.count({ where: { tenantId: co.id, fyCode: OLD } })).toBe(rowsBefore);
    expect(await t.prisma.openItem.findUniqueOrThrow({ where: { id: billId } })).toMatchObject({ status: 'OPEN', docDate: new Date('2025-02-01') });
    expect(Number((await t.prisma.openItem.findUniqueOrThrow({ where: { id: billId } })).settledAmount)).toBe(700);
    expect(await t.prisma.receipt.findUniqueOrThrow({ where: { id: old.id } })).toMatchObject({ status: 'RT' });
    expect(await t.prisma.auditLog.count({ where: { entityId: old.id, action: 'RETURNED' } })).toBe(1);
    // The books agree, and what was carried forward at the close did not change.
    expect((await api(accounts, '2627').get('/accounts/books/check')).body.pass).toBe(true);
    expect((await api(accounts).get(`/accounts/year-end/${run.id}`)).body.proof.pass).toBe(true);
    // Cancelled, the receipt is money on account again.
    const c = await act(admin, path, a.body, 'cancel', { reason: 'Sample: the bank credited it after all' }, '2627');
    expect([c.status, c.body.status]).toEqual([200, 'CN']);
    const back = await t.prisma.receipt.findUniqueOrThrow({ where: { id: old.id } });
    expect([back.status, back.returnedAt, Number(back.allocatedAmount)]).toEqual(['AU', null, 0]);
    expect((await api(accounts, '2627').get('/accounts/books/check')).body.pass).toBe(true);
  });

  it('re-open: Admin with a reason; the closing journal is reversed, the year takes postings and can be closed again', async () => {
    const path = `/accounts/year-end/${run.id}/reopen`;
    expect((await api(accounts).post(path, { rowVersion: run.rowVersion, reason: 'x' })).status).toBe(403);
    expect((await api(admin).post(path, { rowVersion: run.rowVersion })).body.code).toBe('REASON_REQUIRED');
    expect((await api(admin).post(path, { rowVersion: 1, reason: 'Sample: late bill' })).status).toBe(409);
    const r = await api(admin).post(path, { rowVersion: run.rowVersion, reason: 'Sample: late bill' });
    expect([r.status, r.body.status, r.body.closeState]).toEqual([200, 'REOPENED', 'OPEN']);
    expect(await t.prisma.auditLog.count({ where: { entityId: run.id, action: 'REOPEN', reason: 'Sample: late bill' } })).toBe(1);
    const tb = (await api(accounts).get('/accounts/books/trial-balance')).body;
    expect((tb.rows as Doc[]).find((x) => x.code === 'SALES')).toMatchObject({ closingCr: 1000 });
    expect((tb.rows as Doc[]).find((x) => x.code === 'RESERVES')?.closing ?? 0).toBe(0);
    // The closing stock is undone in both years: the stock may change before the next close.
    expect((tb.rows as Doc[]).find((x) => x.code === 'CLOSING-STOCK')?.closing ?? 0).toBe(0);
    expect((await api(accounts, '2627').get('/accounts/books/profit-loss')).body.openingStock).toBe(0);
    expect((await post('/accounts/journals', journal('2026-03-31'))).status).toBe('AU');

    // Maker-checker: the Admin who soft closes neither hard closes nor sends it back; another one does.
    const y = await year();
    const again = await api(admin).post('/accounts/year-end/soft-close', { fyCode: OLD, rowVersion: y.rowVersion, acknowledgeWarnings: true });
    expect(again.status).toBe(200);
    await approveStock(again.body);
    const act2 = (token: string, what: string, d: Doc) => api(token).post(`/accounts/year-end/${d.id}/${what}`, { rowVersion: d.rowVersion, reason: 'Sample', acknowledgeWarnings: true });
    expect((await act2(admin, 'hard-close', again.body)).body.code).toBe('MAKER_CHECKER');
    expect((await act2(admin, 'reject', again.body)).body.code).toBe('MAKER_CHECKER');
    expect((await act2(admin2, 'reject', again.body)).body).toMatchObject({ status: 'REJECTED', closeState: 'OPEN' });
    const last = await api(accounts).post('/accounts/year-end/soft-close', { fyCode: OLD, rowVersion: (await year()).rowVersion, acknowledgeWarnings: true });
    await approveStock(last.body);
    const closed = await act2(admin, 'hard-close', last.body);
    expect([closed.status, closed.body.proof?.pass, Number(closed.body.branches?.[0].result)]).toEqual([200, true, 2970]);
  });
});
