import * as ExcelJS from 'exceljs';
import { bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

/**
 * Phase 4c-2: books of account. Opening balances, journals and a receipt are posted through their own flows, then the
 * Trial Balance, Ledger, Day Book, Cash and Bank Book, Profit and Loss, Balance Sheet and GST summary are read: totals
 * agree with each other (TB balanced, BS balanced, party ledgers equal their open items), opening balances flow in and
 * carry into the next year, branch and year scope, tenant isolation, permission refusal and the opening_balance hidden
 * field on a report and its export. Sample data only.
 */
describe('Accounts 4c-2: books of account (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let admin: string;
  let accounts: string;
  let approver: string;
  let blind: string; // hides opening_balance
  let billing: string;
  let owner: string;
  let customer: string;
  let vendor: string;
  const L: Record<string, string> = {};

  type Doc = { id: string; rowVersion: number; [k: string]: any };
  const H = (token: string, branch = 'HO', fy = '2627') => ({ ...bearer(token), 'X-Branch': branch, 'X-FY': fy });
  const api = (token: string, branch?: string, fy?: string) => ({
    get: (p: string) => t.http().get(`/api/v1${p}`).set(H(token, branch, fy)),
    post: (p: string, b: object = {}) => t.http().post(`/api/v1${p}`).set(H(token, branch, fy)).send(b),
  });
  const act = (token: string, path: string, d: Doc, action: string, branch?: string) => api(token, branch).post(`${path}/${d.id}/${action}`, { rowVersion: d.rowVersion });
  /** Entered and submitted by accounts, approved (posted) by the approver. */
  const post = async (path: string, body: object, branch?: string): Promise<Doc> => {
    const d = await api(accounts, branch).post(path, body);
    expect(d.status).toBe(201);
    const s = await act(accounts, path, d.body, 'submit', branch);
    expect(s.status).toBe(200);
    const a = await act(approver, path, s.body, 'approve', branch);
    expect(a.status).toBe(200);
    expect(a.body.status).toBe('AU');
    return a.body;
  };
  const xlsxHeader = async (token: string, path: string) => {
    const res = await api(token).get(path).buffer(true).parse((r, cb) => { const c: Buffer[] = []; r.on('data', (x: Buffer) => c.push(x)); r.on('end', () => cb(null, Buffer.concat(c))); });
    expect(res.status).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body);
    return (wb.worksheets[0].getRow(1).values as string[]).filter(Boolean);
  };
  const tbRow = (body: { rows: Doc[] }, code: string) => body.rows.find((r) => r.code === code);

  beforeAll(async () => {
    t = await createTestApp();
    co = await makeTenant(t.prisma, 'Books Co');
    const gujarat = (await t.prisma.state.findFirstOrThrow({ where: { tenantId: co.id, gstStateCode: '24' } })).id;
    await t.prisma.branch.update({ where: { id: co.branchId }, data: { stateId: gujarat, gstin: '24AAACS1234F1Z5' } });
    await t.prisma.branch.create({ data: { tenantId: co.id, code: 'B2', name: 'Second Branch', stateId: gujarat } });
    await t.prisma.financialYear.create({ data: { tenantId: co.id, code: '2728', startDate: new Date('2027-04-01'), endDate: new Date('2028-03-31') } });
    admin = (await signIn(t, co.code, co.admin)).accessToken;
    accounts = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.accounts], 'accounts'))).accessToken;
    const head = await makeRole(t.prisma, co.id, ['acc.journal.view', 'acc.journal.approve', 'acc.receipt.view', 'acc.receipt.approve', 'acc.opening_balance.view', 'acc.opening_balance.approve'], { name: 'Books approver' });
    approver = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [head], 'approver'))).accessToken;
    const hidden = await makeRole(t.prisma, co.id, [
      'acc.trial_balance.view', 'acc.trial_balance.export', 'acc.cash_bank_book.view', 'acc.cash_bank_book.export', 'acc.balance_sheet.view', 'acc.books_check.view', 'acc.day_book.view',
    ], { name: 'Books without openings', hidden: ['opening_balance'] });
    blind = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [hidden], 'blind'))).accessToken;
    billing = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.billing], 'billing'))).accessToken;
    owner = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.owner], 'owner'))).accessToken;
    for (const code of ['CASH', 'BANK', 'SALES', 'PURCHASE', 'CGST-OUT', 'SGST-OUT', 'OPENING-SUSPENSE']) L[code] = (await t.prisma.ledger.findFirstOrThrow({ where: { tenantId: co.id, code } })).id;
    customer = (await api(admin).post('/masters/parties', { code: 'C-BOOK', name: 'Sample Books Customer', type: 'CUSTOMER', stateId: gujarat })).body.id;
    vendor = (await api(admin).post('/masters/parties', { code: 'V-BOOK', name: 'Sample Books Vendor', type: 'VENDOR', stateId: gujarat })).body.id;

    // Opening (HO): cash 5000; the customer owes an old bill of 1200; we owe the vendor 700; the rest to suspense (5500 Cr).
    await post('/accounts/opening-balances', {
      lines: [
        { ledgerId: L.CASH, debit: 5000, credit: 0 },
        { ledgerId: L.CASH, partyId: customer, refNo: 'OLD-SAMPLE-1', refDate: '2026-02-01', dueDate: '2026-03-01', debit: 1200, credit: 0 },
        { ledgerId: L.CASH, partyId: vendor, refNo: 'OLD-SAMPLE-2', refDate: '2026-02-10', dueDate: '2026-03-10', debit: 0, credit: 700 },
      ],
    });
    // The period (HO): purchases 300 paid in cash; a cash sale of 1000 + CGST 90 + SGST 90; 500 received against the old bill.
    await post('/accounts/journals', { docDate: '2026-08-01', adjustReason: 'Sample: cash purchase', lines: [{ ledgerId: L.PURCHASE, debit: 300, credit: 0 }, { ledgerId: L.CASH, debit: 0, credit: 300 }] });
    await post('/accounts/journals', {
      docDate: '2026-08-05', adjustReason: 'Sample: cash sale',
      lines: [{ ledgerId: L.CASH, debit: 1180, credit: 0 }, { ledgerId: L.SALES, debit: 0, credit: 1000 }, { ledgerId: L['CGST-OUT'], debit: 0, credit: 90 }, { ledgerId: L['SGST-OUT'], debit: 0, credit: 90 }],
    });
    const old = await t.prisma.openItem.findFirstOrThrow({ where: { tenantId: co.id, docType: 'acc.opening_balance', side: 'R' } });
    await post('/accounts/receipts', {
      docDate: '2026-08-10', partyId: customer, ledgerId: L.BANK, amount: 500, mode: 'NEFT', bankDetails: { instrumentNo: 'UTR-SAMPLE-9', bankName: 'Sample Bank' },
      allocations: [{ openItemId: old.id, amount: 500 }],
    });
    // Branch B2: a cash sale of 77.
    await post('/accounts/journals', { docDate: '2026-09-01', adjustReason: 'Sample: B2 cash sale', lines: [{ ledgerId: L.CASH, debit: 77, credit: 0 }, { ledgerId: L.SALES, debit: 0, credit: 77 }] }, 'B2');
  });
  afterAll(() => t.close());

  describe('trial balance', () => {
    it('opening balances flow in; debits equal credits; the check passes', async () => {
      const r = await api(accounts).get('/accounts/books/trial-balance');
      expect(r.status).toBe(200);
      expect(r.body.summary).toMatchObject({ fyCode: '2627', from: '2026-04-01', to: '2027-03-31', allBranches: false, withOpening: true });
      expect(tbRow(r.body, 'CASH')).toMatchObject({ opening: 5000, debit: 1180, credit: 300, closing: 5880 });
      expect(tbRow(r.body, 'OPENING-SUSPENSE')).toMatchObject({ opening: -5500, closingCr: 5500 });
      expect(tbRow(r.body, 'C-BOOK')).toMatchObject({ opening: 1200, credit: 500, closing: 700 });
      expect(tbRow(r.body, 'V-BOOK')).toMatchObject({ opening: -700, closing: -700 });
      expect(r.body.summary.totals).toEqual({ openingDr: 6200, openingCr: 6200, debit: 1980, credit: 1980, closingDr: 7380, closingCr: 7380 });
      expect(r.body.summary.check).toMatchObject({ key: 'TB_BALANCED', pass: true, difference: 0 });
    });

    it('filters by ledger group and date range; the whole report\'s totals stay', async () => {
      const r = await api(accounts).get('/accounts/books/trial-balance?ledgerGroup=INCOME&from=2026-08-02');
      expect(r.body.rows.map((x: Doc) => x.code)).toEqual(['SALES']);
      expect(r.body.summary.shown).toMatchObject({ credit: 1000 });
      expect(tbRow(r.body, 'SALES')).toMatchObject({ opening: 0, credit: 1000 });
      const cash = await api(accounts).get('/accounts/books/trial-balance?from=2026-08-02');
      expect(tbRow(cash.body, 'CASH')).toMatchObject({ opening: 4700, debit: 1180, closing: 5880 });
      expect(cash.body.summary.check.pass).toBe(true);
      expect((await api(accounts).get('/accounts/books/trial-balance?ledgerGroup=OTHER')).status).toBe(400);
    });

    it('branch scope: the working branch only, or every branch the user works in', async () => {
      expect(tbRow((await api(accounts, 'B2').get('/accounts/books/trial-balance')).body, 'CASH')).toMatchObject({ opening: 0, debit: 77, closing: 77 });
      const all = await api(accounts).get('/accounts/books/trial-balance?allBranches=true');
      expect(tbRow(all.body, 'CASH')).toMatchObject({ closing: 5957 });
      expect(all.body.summary.check.pass).toBe(true);
    });

    it('year scope: dates outside the year are refused; the next year opens with the closing and earlier profit on one line', async () => {
      expect((await api(accounts).get('/accounts/books/trial-balance?from=2027-05-01')).body.code).toBe('DATE_OUTSIDE_YEAR');
      expect((await api(accounts).get('/accounts/books/trial-balance?to=2026-03-31')).body.code).toBe('DATE_OUTSIDE_YEAR');
      const next = await api(accounts, 'HO', '2728').get('/accounts/books/trial-balance');
      expect(next.status).toBe(200);
      expect(tbRow(next.body, 'CASH')).toMatchObject({ opening: 5880, debit: 0, credit: 0 });
      expect(tbRow(next.body, 'SALES')).toBeUndefined();
      expect(next.body.rows.find((x: Doc) => x.ledgerId === null)).toMatchObject({ opening: -700 });
      expect(next.body.summary.check.pass).toBe(true);
    });
  });

  describe('statements', () => {
    it('profit and loss for the period', async () => {
      const r = await api(accounts).get('/accounts/books/profit-loss');
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ totalIncome: 1000, totalExpense: 300, result: 700, resultLabel: 'Net profit' });
    });

    it('the balance sheet carries the profit in and balances, as on a date', async () => {
      const r = await api(accounts).get('/accounts/books/balance-sheet');
      expect(r.body).toMatchObject({ totalAssets: 7080, totalLiabilities: 6380, currentPnl: 700, earlierPnl: 0, difference: 0 });
      expect(r.body.check.pass).toBe(true);
      const early = await api(accounts).get('/accounts/books/balance-sheet?to=2026-08-01');
      expect(early.body).toMatchObject({ totalAssets: 5900, totalLiabilities: 6200, currentPnl: -300, difference: 0 });
      const next = await api(accounts, 'HO', '2728').get('/accounts/books/balance-sheet');
      expect(next.body).toMatchObject({ totalAssets: 7080, currentPnl: 0, earlierPnl: 700, difference: 0 });
    });

    it('the ledger statement: opening from the opening balance voucher, running balance, closing', async () => {
      const r = await api(accounts).get(`/accounts/ledger?ledgerId=${L.CASH}`);
      expect(r.body.summary).toMatchObject({ openingBalance: 5000, closingBalance: 5880, totalDebit: 1180, totalCredit: 300 });
      expect(r.body.items.map((x: Doc) => x.balance)).toEqual([4700, 5880]);
    });

    it('the day book lists the period\'s rows in order with totals; a voucher type and ledger group filter it', async () => {
      const r = await api(accounts).get('/accounts/books/day-book?from=2026-08-01&to=2026-08-31');
      expect(r.status).toBe(200);
      expect(r.body.total).toBe(8);
      expect(r.body.summary).toMatchObject({ totalDebit: 1980, totalCredit: 1980 });
      const income = await api(accounts).get('/accounts/books/day-book?ledgerGroup=INCOME');
      expect(income.body.items.map((x: Doc) => [x.ledgerCode, x.credit])).toEqual([['SALES', 1000]]);
      expect((await api(accounts).get('/accounts/books/day-book')).body.items.some((x: Doc) => x.docType === 'acc.opening_balance')).toBe(true);
    });

    it('the cash and bank book: each mapped ledger\'s opening, receipts, payments and closing; a statement of one; others refused', async () => {
      const r = await api(accounts).get('/accounts/books/cash-bank');
      expect(r.body.rows.find((x: Doc) => x.code === 'CASH')).toMatchObject({ kind: 'CASH', opening: 5000, receipts: 1180, payments: 300, closing: 5880 });
      expect(r.body.rows.find((x: Doc) => x.code === 'BANK')).toMatchObject({ kind: 'BANK', opening: 0, receipts: 500, closing: 500 });
      expect((await api(accounts).get(`/accounts/books/cash-bank?ledgerId=${L.BANK}`)).body.summary).toMatchObject({ closingBalance: 500 });
      expect((await api(accounts).get(`/accounts/books/cash-bank?ledgerId=${L.SALES}`)).body.code).toBe('NOT_BANK_OR_CASH');
    });

    it('the GST summary by month and GSTIN, from the GST ledgers', async () => {
      const r = await api(accounts).get('/accounts/books/gst-summary');
      expect(r.status).toBe(200);
      expect(r.body.rows).toEqual([expect.objectContaining({ month: '2026-08', gstin: '24AAACS1234F1Z5', cgstOut: 90, sgstOut: 90, output: 180, input: 0, net: 180 })]);
      expect(r.body.summary.totals).toMatchObject({ output: 180, net: 180 });
    });
  });

  describe('books check', () => {
    it('TB balanced, BS balanced and every party ledger equal to its open items', async () => {
      const r = await api(accounts).get('/accounts/books/check');
      expect(r.status).toBe(200);
      expect(r.body.checks.map((c: Doc) => [c.key, c.pass, c.difference])).toEqual([['TB_BALANCED', true, 0], ['BS_BALANCED', true, 0], ['PARTY_OPEN_ITEMS', true, 0]]);
      expect(r.body.checks[2]).toMatchObject({ left: 0, right: 0 });
      expect(r.body.pass).toBe(true);
      expect((await api(accounts).get('/accounts/books/check?allBranches=true')).body.pass).toBe(true);
    });
  });

  describe('hidden fields, permissions and isolation', () => {
    it('a role hiding opening_balance gets no opening in the report or its export', async () => {
      const r = await api(blind).get('/accounts/books/trial-balance');
      expect(r.status).toBe(200);
      expect(r.body.summary.withOpening).toBe(false);
      expect(tbRow(r.body, 'CASH')).toMatchObject({ debit: 1180, credit: 300, closing: 880 });
      expect(r.body.rows.every((x: Doc) => !('opening' in x) && !('openingDr' in x))).toBe(true);
      expect(r.body.summary.totals.openingDr).toBeUndefined();
      expect(tbRow(r.body, 'OPENING-SUSPENSE')).toBeUndefined();
      expect(r.body.summary.check.pass).toBe(true);
      expect(await xlsxHeader(blind, '/accounts/books/trial-balance/export')).not.toContain('Opening Dr');
      expect(await xlsxHeader(accounts, '/accounts/books/trial-balance/export')).toEqual(expect.arrayContaining(['Opening Dr', 'Opening Cr', 'Closing Dr']));
      const cb = await api(blind).get('/accounts/books/cash-bank');
      expect(cb.body.rows.every((x: Doc) => !('opening' in x))).toBe(true);
      expect(await xlsxHeader(blind, '/accounts/books/cash-bank/export')).not.toContain('Opening');
      expect((await api(blind).get('/accounts/books/day-book')).body.items.some((x: Doc) => x.docType === 'acc.opening_balance')).toBe(false);
      expect((await api(blind).get('/accounts/books/balance-sheet')).body.difference).toBe(0);
      expect((await api(blind).get('/accounts/books/check')).body.pass).toBe(true);
    });

    it('exports are audited', async () => {
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, action: 'EXPORT', entity: 'trial-balance' } })).toBeGreaterThan(0);
    });

    it('needs the report\'s key: billing is refused, the owner reads the statements but not the day book', async () => {
      for (const p of ['trial-balance', 'day-book', 'cash-bank', 'profit-loss', 'balance-sheet', 'gst-summary', 'check', 'trial-balance/export']) {
        expect((await api(billing).get(`/accounts/books/${p}`)).status).toBe(403);
      }
      expect((await api(owner).get('/accounts/books/balance-sheet')).status).toBe(200);
      expect((await api(owner).get('/accounts/books/day-book')).status).toBe(403);
      expect((await api(blind).get('/accounts/books/profit-loss')).status).toBe(403);
    });

    it('another company sees none of it', async () => {
      const other = await makeTenant(t.prisma, 'Other Books Co');
      const o = (await signIn(t, other.code, other.admin)).accessToken;
      const r = await api(o).get('/accounts/books/trial-balance');
      expect(r.status).toBe(200);
      expect(r.body.rows).toEqual([]);
      expect((await api(o).get('/accounts/books/day-book')).body.total).toBe(0);
      expect((await api(o).get(`/accounts/books/cash-bank?ledgerId=${L.CASH}`)).body.code).toBe('NOT_BANK_OR_CASH');
      expect((await api(o).get('/accounts/books/check')).body.checks[2]).toMatchObject({ pass: true, left: 0 });
    });
  });
});
