import * as ExcelJS from 'exceljs';
import { toErrorBody } from '../src/common/errors';
import { allowDispatchWithoutStock, bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

/**
 * Phase 4a: the accounting voucher engine and receivables. invoice.issued posts the sales voucher and the open item
 * (due by the payment terms); a cancelled invoice is reversed; receipts allocate oldest first or as chosen, part
 * payments, advances allocated later, over-allocation refused; receipts are Invoice Clearance's source (the manual
 * marker a labelled fallback); journals balance and need a reason; the ledger is append-only and every voucher
 * balances (database triggers); receivables ageing, party balance, ledger view with hidden fields; party ledgers made
 * on approval; maker-checker, stale rowVersion, period lock, tenant isolation. Sample data only.
 */
describe('Accounts: vouchers, open items, receipts and clearance (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let admin: string;
  let approver: string;
  let control: string;
  let releaser: string;
  let accounts: string;
  let billing: string;
  let blind: string; // accounts work, opening balance hidden
  let buyer: string; // advance client
  let creditor: string; // credit client, 30 days
  let pump: string;
  let bank: string;
  let cash: string;
  let sales: string;

  type Doc = { id: string; rowVersion: number; [k: string]: any };
  const H = (token: string, branch = 'HO') => ({ ...bearer(token), 'X-Branch': branch, 'X-FY': '2627' });
  const api = (token: string, branch?: string) => ({
    get: (p: string) => t.http().get(`/api/v1${p}`).set(H(token, branch)),
    post: (p: string, b: object = {}) => t.http().post(`/api/v1${p}`).set(H(token, branch)).send(b),
    put: (p: string, b: object) => t.http().put(`/api/v1${p}`).set(H(token, branch)).send(b),
  });

  /** An order authorised and cleared at gate 1 (pump x qty at 1000 + 18% GST). */
  const confirmed = async (partyId: string, over: Record<string, unknown> = {}, qty = 2): Promise<Doc> => {
    const o = await api(admin).post('/orders', {
      docDate: '2026-07-01', deliveryDate: '2026-09-15', partyId, poNo: 'PO-ACC-1', poDate: '2026-06-28', orderType: 'PR_STD', lines: [{ itemId: pump, qty, listRate: 1000 }], ...over,
    });
    expect(o.status).toBe(201);
    const a = (await api(approver).post(`/orders/${o.body.id}/approve`, { rowVersion: o.body.rowVersion })).body;
    const c = await api(control).post(`/orders/${a.id}/clear`, { rowVersion: a.rowVersion, paymentTermsConfirmed: true, advanceReceived: 0, confirmedAmount: Number(a.grandTotal) });
    expect(c.status).toBe(200);
    return c.body;
  };
  const request = (orderId: string) => t.prisma.invoiceClearance.findUniqueOrThrow({ where: { orderId } });
  const release = async (orderId: string) => {
    const r = await request(orderId);
    return api(releaser).post(`/orders/invoice-clearance/${r.id}/release`, { rowVersion: r.rowVersion });
  };
  const markReceived = async (orderId: string, paymentStatus = 'RECEIVED') => {
    const o = await t.prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    expect((await api(accounts).put(`/orders/${orderId}/payment-status`, { rowVersion: o.rowVersion, paymentStatus })).status).toBe(200);
  };
  /** Issues an invoice for the whole order: billing makes and submits it, the approver issues it. */
  const issue = async (orderId: string, docDate = '2026-07-20'): Promise<Doc> => {
    const order = await t.prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { lines: true } });
    const d = await api(billing).post('/dispatch/invoices', { orderId, invoiceType: 'GST_TAX', docDate, lines: order.lines.map((l) => ({ orderLineId: l.id, qty: Number(l.qty) })) });
    expect(d.status).toBe(201);
    const s = (await api(billing).post(`/dispatch/invoices/${d.body.id}/submit`, { rowVersion: d.body.rowVersion })).body;
    const a = await api(approver).post(`/dispatch/invoices/${s.id}/approve`, { rowVersion: s.rowVersion });
    expect(a.body.status).toBe('AU');
    return a.body;
  };
  const openItemOf = (invoiceId: string) => t.prisma.openItem.findFirstOrThrow({ where: { tenantId: co.id, docType: 'dis.invoice', docId: invoiceId } });
  const receiptBody = (partyId: string, amount: number, over: Record<string, unknown> = {}) => ({
    docDate: '2026-07-25', partyId, ledgerId: bank, amount, mode: 'NEFT', bankDetails: { instrumentNo: 'UTR-SAMPLE-1', bankName: 'Sample Bank' }, ...over,
  });
  const act = (token: string, path: string, d: Doc, action: string, body: Record<string, unknown> = {}) => api(token).post(`${path}/${d.id}/${action}`, { rowVersion: d.rowVersion, ...body });
  /** Draft by accounts, submitted, approved (posted) by the approver. */
  const postReceipt = async (body: object): Promise<Doc> => {
    const d = await api(accounts).post('/accounts/receipts', body);
    expect(d.status).toBe(201);
    const s = (await act(accounts, '/accounts/receipts', d.body, 'submit')).body;
    const a = await act(approver, '/accounts/receipts', s, 'approve');
    expect(a.status).toBe(200);
    expect(a.body.status).toBe('AU');
    return a.body;
  };
  const sums = async (where: object) => {
    const s = await t.prisma.ledgerEntry.aggregate({ where: { tenantId: co.id, ...where }, _sum: { debit: true, credit: true } });
    return { debit: Number(s._sum.debit ?? 0), credit: Number(s._sum.credit ?? 0) };
  };

  beforeAll(async () => {
    t = await createTestApp();
    co = await makeTenant(t.prisma, 'Accounts Co');
    const gujarat = (await t.prisma.state.findFirstOrThrow({ where: { tenantId: co.id, gstStateCode: '24' } })).id;
    await t.prisma.branch.update({ where: { id: co.branchId }, data: { stateId: gujarat, gstin: '24AAACS1234F1Z5' } });
    await allowDispatchWithoutStock(t.prisma, co.id);
    admin = (await signIn(t, co.code, co.admin)).accessToken;

    const term30 = await t.prisma.paymentTerm.create({ data: { tenantId: co.id, code: 'CR30', name: 'Sample 30 days', advancePct: 0, balancePct: 100, trigger: 'INVOICE', days: 30 } });
    buyer = (await t.prisma.party.create({ data: { tenantId: co.id, code: 'C-ADV', name: 'Sample Advance Buyer', type: 'CUSTOMER', stateId: gujarat } })).id;
    creditor = (await t.prisma.party.create({ data: { tenantId: co.id, code: 'C-CR', name: 'Sample Credit Buyer', type: 'CUSTOMER', stateId: gujarat, paymentTermId: term30.id } })).id;
    const tax18 = await t.prisma.tax.findFirstOrThrow({ where: { tenantId: co.id, rate: 18 } });
    const hsn = await t.prisma.hsn.create({ data: { tenantId: co.id, code: '84137010', description: 'Sample pumps', taxId: tax18.id } });
    await t.prisma.hsnRate.create({ data: { tenantId: co.id, hsnId: hsn.id, taxId: tax18.id, effectiveFrom: new Date('2025-01-01') } });
    pump = (await t.prisma.item.create({ data: { tenantId: co.id, code: 'ACC-PUMP', name: 'Sample Pump', uomId: co.uomId, hsnId: hsn.id, salesRate: 1000, purchaseRate: 600 } })).id;
    const ledger = async (code: string) => (await t.prisma.ledger.findFirstOrThrow({ where: { tenantId: co.id, code } })).id;
    [bank, cash, sales] = [await ledger('BANK'), await ledger('CASH'), await ledger('SALES')];

    const head = await makeRole(t.prisma, co.id, ['ord.order.view', 'ord.order.approve', 'dis.invoice.view', 'dis.invoice.approve', 'acc.receipt.view', 'acc.receipt.approve', 'acc.receipt.cancel', 'acc.journal.view', 'acc.journal.approve', 'acc.journal.cancel'], { name: 'Approver' });
    approver = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [head], 'approver'))).accessToken;
    control = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.order_control], 'control'))).accessToken;
    const rel = await makeRole(t.prisma, co.id, ['ord.order.view', 'ord.invoice_clearance.view', 'ord.invoice_clearance.approve'], { name: 'Clearance release' });
    releaser = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [rel], 'releaser'))).accessToken;
    accounts = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.accounts], 'accounts'))).accessToken;
    billing = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.billing], 'billing'))).accessToken;
    const hidden = await makeRole(t.prisma, co.id, ['acc.ledger_entry.view', 'acc.ledger_entry.export', 'acc.open_item.view'], { name: 'No openings', hidden: ['opening_balance'] });
    blind = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [hidden], 'blind'))).accessToken;
  });
  afterAll(() => t.close());

  describe('ledger mapping and party ledgers', () => {
    it('every company starts with the standard posting ledgers, bank and cash; the Accounts role reads and edits it', async () => {
      const m = await api(accounts).get('/accounts/ledger-mapping');
      expect(m.status).toBe(200);
      expect(m.body).toMatchObject({ salesLedger: { code: 'SALES' }, cgstLedger: { code: 'CGST-OUT' }, sgstLedger: { code: 'SGST-OUT' }, igstLedger: { code: 'IGST-OUT' }, roundOffLedger: { code: 'ROUND-OFF' }, receivableLedger: { code: 'DEBTORS' } });
      expect(m.body.bankLedgers.map((l: Doc) => l.code)).toEqual(['BANK']);
      expect((await api(billing).get('/accounts/ledger-mapping')).status).toBe(403);
      const vts = (await api(admin).get('/masters/voucher-types?pageSize=50')).body.items as Doc[];
      expect(vts.filter((v) => ['SV', 'RCT', 'JV'].includes(v.code)).map((v) => `${v.code}:${v.seriesCode}`).sort()).toEqual(['JV:JV', 'RCT:RCT', 'SV:null']);
    });

    it('an approved customer gets its own ledger at once; with master approval on, when it is approved', async () => {
      const p = await api(admin).post('/masters/parties', { code: 'C-NEW', name: 'Sample New Buyer', type: 'CUSTOMER' });
      expect(p.status).toBe(201);
      expect(p.body.ledger).toMatchObject({ code: 'C-NEW' });
      expect(await t.prisma.ledger.count({ where: { tenantId: co.id, partyId: p.body.id } })).toBe(1);
      const settings = (await t.prisma.tenant.findUniqueOrThrow({ where: { id: co.id } })).settings as object;
      await t.prisma.tenant.update({ where: { id: co.id }, data: { settings: { ...settings, masterApprovalRequired: true } } });
      try {
        const q = await api(admin).post('/masters/parties', { code: 'C-LATER', name: 'Sample Later Buyer', type: 'CUSTOMER' });
        expect(q.body.approvalStatus).toBe('SUBMITTED');
        expect(await t.prisma.ledger.count({ where: { tenantId: co.id, partyId: q.body.id } })).toBe(0);
        const admin2 = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.adminRoleId], 'admintwo'))).accessToken;
        const ok = await api(admin2).post(`/masters/parties/${q.body.id}/approve`, { rowVersion: q.body.rowVersion });
        expect(ok.status).toBeLessThan(300);
        expect(await t.prisma.ledger.findFirst({ where: { tenantId: co.id, partyId: q.body.id } })).toMatchObject({ code: 'C-LATER', group: 'ASSET', approvalStatus: 'APPROVED' });
      } finally {
        await t.prisma.tenant.update({ where: { id: co.id }, data: { settings } });
      }
    });

    it('a receipt must go to a mapped bank or cash ledger, from a customer', async () => {
      expect((await api(accounts).post('/accounts/receipts', receiptBody(buyer, 100, { ledgerId: sales }))).body.code).toBe('NOT_BANK_OR_CASH');
      const vendor = (await t.prisma.party.create({ data: { tenantId: co.id, code: 'V-1', name: 'Sample Vendor', type: 'VENDOR' } })).id;
      expect((await api(accounts).post('/accounts/receipts', receiptBody(vendor, 100))).body.code).toBe('PARTY_NOT_CUSTOMER');
    });
  });

  describe('invoice to open item to receipt to clearance', () => {
    let order: Doc;
    let receipt: Doc;

    it('an advance client is stopped until posted receipts cover the order; a draft receipt does not count', async () => {
      order = await confirmed(buyer);
      const before = await api(control).get(`/orders/invoice-clearance/${(await request(order.id)).id}`);
      expect(before.body).toMatchObject({ basis: 'ADVANCE', stop: { code: 'PAYMENT_NOT_RECEIVED' }, payment: { required: '2360.00', covered: '0.00' } });
      const part = await postReceipt(receiptBody(buyer, 1000, { orderId: order.id, allocations: [] }));
      expect(part).toMatchObject({ advance: '1000.00', allocatedAmount: '0' });
      expect((await t.prisma.order.findUniqueOrThrow({ where: { id: order.id } })).receiptsCovered.toFixed(2)).toBe('1000.00');
      const refused = await release(order.id);
      expect(refused.body.code).toBe('PAYMENT_NOT_RECEIVED');
      expect(refused.body.message).toContain('1000.00 of the 2360.00');
      const draft = await api(accounts).post('/accounts/receipts', receiptBody(buyer, 1360, { orderId: order.id, allocations: [] }));
      expect((await release(order.id)).body.code).toBe('PAYMENT_NOT_RECEIVED');
      const s = (await act(accounts, '/accounts/receipts', draft.body, 'submit')).body;
      receipt = (await act(approver, '/accounts/receipts', s, 'approve')).body;
      expect(receipt.docNo).toBe(`${co.code}/HO/RCT/00002/2627`);
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, entityId: order.id, action: 'RECEIPTS_COVERED' } })).toBe(2);
      const ok = await release(order.id);
      expect(ok.status).toBe(200);
      expect((await request(order.id)).paymentBasis).toBe('RECEIPTS');
    });

    it('a receipt posts Dr bank, Cr the party ledger, and the voucher balances', async () => {
      const r = (await api(accounts).get(`/accounts/receipts/${receipt.id}`)).body;
      expect(r.bankDetails).toMatchObject({ instrumentNo: 'UTR-SAMPLE-1', bankName: 'Sample Bank' });
      const partyLedger = (await t.prisma.ledger.findFirstOrThrow({ where: { tenantId: co.id, partyId: buyer } })).id;
      expect(r.postings.map((p: Doc) => [p.ledgerId, Number(p.debit), Number(p.credit)])).toEqual([[bank, 1360, 0], [partyLedger, 0, 1360]]);
      expect(await sums({ voucherId: r.voucherId })).toEqual({ debit: 1360, credit: 1360 });
    });

    it('invoice.issued posts the sales voucher and the open item; the order\'s advances settle it', async () => {
      const inv = await issue(order.id);
      const v = await t.prisma.accVoucher.findFirstOrThrow({ where: { tenantId: co.id, sourceType: 'dis.invoice', sourceId: inv.id }, include: { lines: true, voucherType: true } });
      expect(v).toMatchObject({ status: 'AU', docNo: inv.docNo, voucherType: { code: 'SV' } });
      expect(Number(v.totalDebit)).toBe(2360);
      expect(v.lines.map((l) => Number(l.credit)).sort((a, b) => a - b)).toEqual([0, 180, 180, 2000]);
      expect(await sums({ voucherId: v.id })).toEqual({ debit: 2360, credit: 2360 });
      const item = await openItemOf(inv.id);
      expect(item).toMatchObject({ partyId: buyer, orderId: order.id, docNo: inv.docNo, status: 'SETTLED' });
      expect(Number(item.settledAmount)).toBe(2360);
      expect((await t.prisma.receipt.findMany({ where: { orderId: order.id } })).every((x) => Number(x.allocatedAmount) === Number(x.amount))).toBe(true);
      // Moving the advance onto the bill keeps the order covered.
      expect((await t.prisma.order.findUniqueOrThrow({ where: { id: order.id } })).receiptsCovered.toFixed(2)).toBe('2360.00');
    });

    it('the manual marker is kept as a labelled, audited fallback', async () => {
      const o = await confirmed(buyer);
      await markReceived(o.id);
      const audit = await t.prisma.auditLog.findFirstOrThrow({ where: { tenantId: co.id, entityId: o.id, action: 'PAYMENT_STATUS' } });
      expect(audit.reason).toMatch(/Manual marker \(fallback\)/);
      expect((await release(o.id)).status).toBe(200);
      expect((await request(o.id)).paymentBasis).toBe('MANUAL_MARKER');
    });
  });

  describe('receivables: allocation, part payment, advance, cancellation', () => {
    let inv1: Doc;
    let inv2: Doc;
    let item1: string;
    let item2: string;

    beforeAll(async () => {
      // Credit client (30 days): released on credit terms, two invoices of 2360 due 30 days after their dates. Both are
      // released before either is issued: since 4b an overdue bill stops the client's next release (CREDIT_OVERDUE).
      const orders = [];
      for (let k = 0; k < 2; k++) {
        const o = await confirmed(creditor, { docDate: '2026-04-15', poDate: '2026-04-10', creditDays: 30, paymentTermId: (await t.prisma.paymentTerm.findFirstOrThrow({ where: { tenantId: co.id, code: 'CR30' } })).id });
        await markReceived(o.id, 'CREDIT_OK');
        expect((await release(o.id)).status).toBe(200);
        orders.push(o);
      }
      inv1 = await issue(orders[0].id, '2026-05-10');
      inv2 = await issue(orders[1].id, '2026-06-15');
      item1 = (await openItemOf(inv1.id)).id;
      item2 = (await openItemOf(inv2.id)).id;
    });

    it('each issued invoice is an open item due by the payment terms', async () => {
      const it1 = await openItemOf(inv1.id);
      expect(it1).toMatchObject({ status: 'OPEN', partyId: creditor });
      expect(it1.dueDate.toISOString().slice(0, 10)).toBe('2026-06-09');
      expect(Number(it1.amount)).toBe(2360);
    });

    it('the form suggests the oldest bill first; a part payment leaves a balance', async () => {
      const s = await api(accounts).get(`/accounts/receipts/open-items?partyId=${creditor}&amount=3000`);
      expect(s.body.suggestion).toEqual([{ openItemId: item1, amount: 2360 }, { openItemId: item2, amount: 640 }]);
      const r = await postReceipt(receiptBody(creditor, 3000));
      expect(r.allocations.map((a: Doc) => [a.openItemId, Number(a.amount), a.status])).toEqual([[item1, 2360, 'ACTIVE'], [item2, 640, 'ACTIVE']]);
      expect((await openItemOf(inv1.id)).status).toBe('SETTLED');
      const it2 = await openItemOf(inv2.id);
      expect([it2.status, Number(it2.settledAmount)]).toEqual(['OPEN', 640]);
    });

    it('over-allocation is refused: beyond the receipt, beyond what a bill owes', async () => {
      expect((await api(accounts).post('/accounts/receipts', receiptBody(creditor, 500, { allocations: [{ openItemId: item2, amount: 600 }] }))).body.code).toBe('OVER_ALLOCATED');
      expect((await api(accounts).post('/accounts/receipts', receiptBody(creditor, 5000, { allocations: [{ openItemId: item2, amount: 1800 }] }))).body.code).toBe('ABOVE_OUTSTANDING');
      expect((await api(accounts).post('/accounts/receipts', receiptBody(creditor, 100, { allocations: [{ openItemId: item1, amount: 50 }] }))).body.code).toBe('OPEN_ITEM_NOT_FOUND');
    });

    it('an unmatched amount stays an advance and is allocated later; a bill another receipt settled meanwhile is refused', async () => {
      const r = await postReceipt(receiptBody(creditor, 2000, { allocations: [] }));
      expect(r.advance).toBe('2000.00');
      // Two drafts plan the same balance; the second to post is refused.
      const a = await api(accounts).post('/accounts/receipts', receiptBody(creditor, 1720, { allocations: [{ openItemId: item2, amount: 1720 }] }));
      const b = await api(accounts).post('/accounts/receipts', receiptBody(creditor, 1720, { allocations: [{ openItemId: item2, amount: 1720 }] }));
      const as = (await act(accounts, '/accounts/receipts', a.body, 'submit')).body;
      const bs = (await act(accounts, '/accounts/receipts', b.body, 'submit')).body;
      expect((await act(approver, '/accounts/receipts', as, 'approve')).body.status).toBe('AU');
      expect((await act(approver, '/accounts/receipts', bs, 'approve')).body.code).toBe('ABOVE_OUTSTANDING');
      expect((await openItemOf(inv2.id)).status).toBe('SETTLED');
      // Nothing open is left to allocate the advance to.
      const stale = await api(accounts).get(`/accounts/receipts/${r.id}`);
      expect((await api(accounts).post(`/accounts/receipts/${r.id}/allocate`, { rowVersion: stale.body.rowVersion })).body.code).toBe('NOTHING_TO_ALLOCATE');
      expect((await api(accounts).get(`/accounts/receivables?partyId=${creditor}`)).body.items[0]).toMatchObject({ outstanding: 0, advance: 2000, net: -2000 });
    });

    it('a cancelled invoice is reversed: its allocations become advances again, the open item is cancelled', async () => {
      const inv = (await api(billing).get(`/dispatch/invoices/${inv2.id}`)).body;
      // A whole-order invoice executes the order, and an executed order's invoice is reversed by a credit note; this
      // test is about the reversal of a cancellable invoice, so the order is set back to part executed.
      await t.prisma.order.update({ where: { id: inv.orderId }, data: { status: 'PE' } });
      const c = await api(admin).post(`/dispatch/invoices/${inv2.id}/cancel`, { rowVersion: inv.rowVersion, reason: 'Sample: billed in error' });
      expect(c.status).toBe(200);
      const item = await openItemOf(inv2.id);
      expect([item.status, Number(item.settledAmount)]).toEqual(['CANCELLED', 0]);
      expect(await t.prisma.allocation.count({ where: { openItemId: item2, status: 'ACTIVE' } })).toBe(0);
      const v = await t.prisma.accVoucher.findFirstOrThrow({ where: { tenantId: co.id, sourceType: 'dis.invoice', sourceId: inv2.id } });
      expect(v.status).toBe('CN');
      expect(await t.prisma.ledgerEntry.count({ where: { voucherId: v.id, reversesId: { not: null } } })).toBe(4);
      expect(await sums({ voucherId: v.id })).toEqual({ debit: 4720, credit: 4720 });
      // 640 + 1720 settled the bill; both are advances on the party again.
      expect((await api(accounts).get(`/accounts/receivables?partyId=${creditor}`)).body.items[0]).toMatchObject({ outstanding: 0, advance: 4360 });
    });

    it('a receipt\'s advance is allocated later to a new bill, oldest first by default', async () => {
      const o = await confirmed(creditor, { creditDays: 30 }, 1);
      await markReceived(o.id, 'CREDIT_OK');
      expect((await release(o.id)).status).toBe(200);
      const inv = await issue(o.id, '2026-07-01');
      const item = await openItemOf(inv.id);
      const r = (await api(accounts).get('/accounts/receipts?partyId=' + creditor + '&status=AU')).body.items.find((x: Doc) => Number(x.advance) >= 1180) as Doc;
      const res = await api(accounts).post(`/accounts/receipts/${r.id}/allocate`, { rowVersion: r.rowVersion });
      expect(res.status).toBe(200);
      expect(res.body.allocations.some((a: Doc) => a.openItemId === item.id && a.status === 'ACTIVE')).toBe(true);
      expect((await openItemOf(inv.id)).status).toBe('SETTLED');
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, entityId: r.id, action: 'ALLOCATE' } })).toBe(1);
    });

    it('receivables age open bills by party as on a date', async () => {
      const o = await confirmed(creditor, { docDate: '2026-04-15', poDate: '2026-04-10', creditDays: 30 }, 1);
      await markReceived(o.id, 'CREDIT_OK');
      await release(o.id);
      const inv = await issue(o.id, '2026-06-01'); // due 2026-07-01 (the party's 30-day term)
      const list = await api(accounts).get(`/accounts/receivables?asOf=2026-08-15&partyId=${creditor}`);
      expect(list.status).toBe(200);
      const row = list.body.items[0];
      expect(row).toMatchObject({ partyId: creditor, bills: 1, outstanding: 1180, overdue: 1180 });
      expect(row.buckets).toMatchObject({ D31_60: 1180, NOT_DUE: 0 });
      expect(list.body.summary.buckets.map((b: Doc) => b.key)).toEqual(['NOT_DUE', 'D1_30', 'D31_60', 'D61_90', 'D91_PLUS']);
      const items = await api(accounts).get(`/accounts/receivables/items?partyId=${creditor}&asOf=2026-08-15`);
      expect(items.body.items[0]).toMatchObject({ docId: inv.id, daysPastDue: 45, bucket: 'D31_60' });
      expect((await api(accounts).get('/accounts/receivables?buckets=60,30')).body.code).toBe('INVALID_BUCKETS');
      const bal = await api(accounts).get(`/accounts/party-balance?partyId=${creditor}`);
      expect(bal.body.items[0]).toMatchObject({ partyId: creditor, outstanding: 1180 });
    });

    it('cancelling a posted receipt reverses it and takes its advance away', async () => {
      const r = (await api(accounts).get(`/accounts/receipts?partyId=${creditor}&status=AU`)).body.items.find((x: Doc) => Number(x.amount) === 2000) as Doc;
      expect((await act(approver, '/accounts/receipts', r, 'cancel')).body.code).toBe('REASON_REQUIRED');
      const c = await act(approver, '/accounts/receipts', r, 'cancel', { reason: 'Sample: cheque returned' });
      expect(c.body.status).toBe('CN');
      const before = (await api(accounts).get(`/accounts/party-balance?partyId=${creditor}`)).body.items[0];
      expect(await sums({ voucherId: c.body.voucherId })).toEqual({ debit: 4000, credit: 4000 });
      expect(c.body.postings.filter((p: Doc) => p.reversal)).toHaveLength(2);
      expect(before.advance).toBeLessThan(3180);
    });
  });

  describe('ledger view', () => {
    it('rows of a ledger with running balance, from the working year; a role hiding opening_balance gets none', async () => {
      const v = await api(accounts).get(`/accounts/ledger?ledgerId=${bank}`);
      expect(v.status).toBe(200);
      expect(v.body.summary).toMatchObject({ ledger: { code: 'BANK' }, from: '2026-04-01', to: '2027-03-31', openingBalance: 0 });
      let running = 0;
      for (const r of v.body.items as Doc[]) { running = Math.round((running + r.debit - r.credit) * 100) / 100; expect(r.balance).toBe(running); }
      expect(v.body.summary.closingBalance).toBe(running);
      const later = await api(blind).get(`/accounts/ledger?ledgerId=${bank}&from=2026-07-26`);
      expect(later.body.summary.openingBalance).toBeUndefined();
      const seen = await api(accounts).get(`/accounts/ledger?ledgerId=${bank}&from=2026-07-26`);
      expect(seen.body.summary.openingBalance).toBeGreaterThan(0);
      expect((await api(accounts).get(`/accounts/ledger/export?ledgerId=${bank}`)).status).toBe(200);
      expect((await api(blind).get(`/accounts/receivables`)).status).toBe(200);
      expect((await api(blind).get(`/accounts/receivables/export`)).status).toBe(403);
    });
  });

  describe('journals', () => {
    const lines = () => [{ ledgerId: cash, debit: 250, credit: 0, remarks: 'Sample float' }, { ledgerId: bank, debit: 0, credit: 250 }];

    it('lines must balance and a reason is required', async () => {
      expect((await api(accounts).post('/accounts/journals', { docDate: '2026-08-01', adjustReason: 'Sample', lines: [{ ledgerId: cash, debit: 250, credit: 0 }, { ledgerId: bank, debit: 0, credit: 200 }] })).body.code).toBe('VOUCHER_NOT_BALANCED');
      expect((await api(accounts).post('/accounts/journals', { docDate: '2026-08-01', adjustReason: '  ', lines: lines() })).body.code).toBe('ADJUST_REASON_REQUIRED');
      expect((await api(accounts).post('/accounts/journals', { docDate: '2027-05-01', adjustReason: 'Sample', lines: lines() })).body.code).toBe('DATE_OUTSIDE_YEAR');
    });

    it('maker-checker, numbering on posting, stale rowVersion, cancel reverses', async () => {
      const d = await api(accounts).post('/accounts/journals', { docDate: '2026-08-01', adjustReason: 'Sample: cash float from bank', lines: lines() });
      expect(d.status).toBe(201);
      expect(d.body).toMatchObject({ status: 'DR', docNo: null });
      const s = (await act(accounts, '/accounts/journals', d.body, 'submit')).body;
      expect((await act(accounts, '/accounts/journals', d.body, 'submit')).body.code).toBe('INVALID_STATUS');
      expect((await act(approver, '/accounts/journals', { ...s, rowVersion: s.rowVersion - 1 }, 'approve')).status).toBe(409);
      // Accounts entered it: approving it themselves is refused (and they lack the key anyway); a self-approver is refused too.
      const selfRole = await makeRole(t.prisma, co.id, ['acc.journal.view', 'acc.journal.create', 'acc.journal.edit', 'acc.journal.approve'], { name: 'Self approver' });
      const self = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [selfRole], 'self'))).accessToken;
      const own = await api(self).post('/accounts/journals', { docDate: '2026-08-01', adjustReason: 'Sample', lines: lines() });
      const ownS = (await act(self, '/accounts/journals', own.body, 'submit')).body;
      expect((await act(self, '/accounts/journals', ownS, 'approve')).body.code).toBe('MAKER_CHECKER');
      const p = await act(approver, '/accounts/journals', s, 'approve');
      expect(p.body).toMatchObject({ status: 'AU', docNo: `${co.code}/HO/JV/00001/2627` });
      expect(p.body.postings).toHaveLength(2);
      expect((await api(accounts).put(`/accounts/journals/${p.body.id}`, { docDate: '2026-08-01', adjustReason: 'Sample', lines: lines(), rowVersion: p.body.rowVersion })).body.code).toBe('INVALID_STATUS');
      const c = await act(approver, '/accounts/journals', p.body, 'cancel', { reason: 'Sample: wrong ledger' });
      expect(c.body.status).toBe('CN');
      expect(await sums({ voucherId: d.body.id, ledgerId: cash })).toEqual({ debit: 250, credit: 250 });
    });
  });

  describe('database rules', () => {
    it('ledger rows are append-only: no update, no delete', async () => {
      const row = await t.prisma.ledgerEntry.findFirstOrThrow({ where: { tenantId: co.id } });
      await expect(t.prisma.$executeRawUnsafe(`UPDATE "acc_ledger_entry" SET "narration" = 'changed' WHERE "id" = '${row.id}'`)).rejects.toThrow(/append-only/);
      await expect(t.prisma.$executeRawUnsafe(`DELETE FROM "acc_ledger_entry" WHERE "id" = '${row.id}'`)).rejects.toThrow(/append-only/);
      await expect(t.prisma.ledgerEntry.update({ where: { id: row.id }, data: { debit: 1 } })).rejects.toThrow();
    });

    it('a voucher whose rows do not balance is refused at commit', async () => {
      const v = await t.prisma.accVoucher.findFirstOrThrow({ where: { tenantId: co.id, status: 'AU' } });
      const before = await t.prisma.ledgerEntry.count({ where: { voucherId: v.id } });
      // One unbalanced row, written with plain SQL inside a transaction.
      const insert = (tx: { $executeRawUnsafe: (q: string) => Promise<number> }) => tx.$executeRawUnsafe(
        `INSERT INTO "acc_ledger_entry" ("id", "tenant_id", "branch_id", "fy_code", "txn_date", "voucher_id", "voucher_type_id", "doc_type", "doc_id", "ledger_id", "debit", "credit")
         VALUES (gen_random_uuid(), '${co.id}', '${v.branchId}', '${v.fyCode}', '${v.docDate.toISOString().slice(0, 10)}', '${v.id}', '${v.voucherTypeId}', 'test', '${v.id}', '${cash}', 5, 0)`,
      );
      // The deferred check, run before commit as the posting service does: the database refuses the voucher.
      const err = await t.prisma.$transaction(async (tx) => {
        await insert(tx);
        await tx.$executeRawUnsafe('SET CONSTRAINTS "acc_ledger_entry_balance" IMMEDIATE');
      }).then(() => null, (e: unknown) => e);
      expect(String((err as Error)?.message)).toMatch(/does not balance/);
      // The API answers it in the standard error shape: 422 with a code and the correlation id, never a 500.
      expect(toErrorBody(err, 'corr-balance-1')).toMatchObject({ statusCode: 422, code: 'VOUCHER_NOT_BALANCED', correlationId: 'corr-balance-1' });
      expect(await t.prisma.ledgerEntry.count({ where: { voucherId: v.id } })).toBe(before);
      // Left deferred to commit, the database still refuses it: nothing is kept. (Prisma 5 may not pass a commit-time
      // error back to the caller; whatever it reports must be the balance refusal.)
      const atCommit = await t.prisma.$transaction(async (tx) => { await insert(tx); }).then(() => null, (e: unknown) => e);
      if (atCommit) expect(String((atCommit as Error).message)).toMatch(/does not balance/);
      expect(await t.prisma.ledgerEntry.count({ where: { voucherId: v.id } })).toBe(before);
      await expect(t.prisma.accVoucher.update({ where: { id: v.id }, data: { totalDebit: 1 } })).rejects.toThrow();
    });
  });

  describe('scope and control', () => {
    it('stale rowVersion on a receipt is refused and changes nothing', async () => {
      const d = (await api(accounts).post('/accounts/receipts', receiptBody(buyer, 50, { allocations: [] }))).body;
      const ok = await api(accounts).put(`/accounts/receipts/${d.id}`, { ...receiptBody(buyer, 60, { allocations: [] }), rowVersion: d.rowVersion });
      expect(ok.status).toBe(200);
      const stale = await api(accounts).put(`/accounts/receipts/${d.id}`, { ...receiptBody(buyer, 70, { allocations: [] }), rowVersion: d.rowVersion });
      expect(stale.status).toBe(409);
      expect(stale.body.code).toBe('VERSION_CONFLICT');
      expect(Number((await t.prisma.receipt.findUniqueOrThrow({ where: { id: d.id } })).amount)).toBe(60);
    });

    it('the maker cannot approve their own receipt', async () => {
      const role = await makeRole(t.prisma, co.id, ['acc.receipt.view', 'acc.receipt.create', 'acc.receipt.edit', 'acc.receipt.approve'], { name: 'Receipt self' });
      const self = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [role], 'rself'))).accessToken;
      const d = (await api(self).post('/accounts/receipts', receiptBody(buyer, 10, { allocations: [] }))).body;
      const s = (await act(self, '/accounts/receipts', d, 'submit')).body;
      const res = await act(self, '/accounts/receipts', s, 'approve');
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('MAKER_CHECKER');
      expect((await t.prisma.receipt.findUniqueOrThrow({ where: { id: d.id } })).status).toBe('SB');
    });

    /** Maker-checker on reject: the same rule as approve; the maker may still cancel with a reason. */
    const makerCannotReject = async (path: string, key: string, body: object) => {
      const role = await makeRole(t.prisma, co.id, ['view', 'create', 'edit', 'approve', 'cancel'].map((a) => `${key}.${a}`), { name: `Self ${key}` });
      const self = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [role], 'mself'))).accessToken;
      const d = await api(self).post(path, body);
      expect(d.status).toBe(201);
      const s = (await act(self, path, d.body, 'submit')).body;
      const r = await act(self, path, s, 'reject', { reason: 'Sample: own entry' });
      expect(r.status).toBe(403);
      expect(r.body).toMatchObject({ code: 'MAKER_CHECKER', message: 'You entered this document, so another user must reject it' });
      expect(await t.prisma.auditLog.count({ where: { entityId: s.id, action: 'REJECT_REFUSED' } })).toBe(1);
      expect((await act(self, path, s, 'cancel', { reason: 'Sample: entered in error' })).body.status).toBe('CN');
    };

    it('the maker cannot reject their own receipt', async () => {
      await makerCannotReject('/accounts/receipts', 'acc.receipt', receiptBody(buyer, 10, { allocations: [] }));
    });

    it('the maker cannot reject their own journal', async () => {
      await makerCannotReject('/accounts/journals', 'acc.journal', { docDate: '2026-08-01', adjustReason: 'Sample: own journal', lines: [{ ledgerId: cash, debit: 250, credit: 0 }, { ledgerId: bank, debit: 0, credit: 250 }] });
    });

    it('a locked period takes no postings', async () => {
      const m = (await api(accounts).get('/accounts/ledger-mapping')).body;
      const body = { rowVersion: m.rowVersion, salesLedgerId: m.salesLedgerId, cgstLedgerId: m.cgstLedgerId, sgstLedgerId: m.sgstLedgerId, igstLedgerId: m.igstLedgerId, roundOffLedgerId: m.roundOffLedgerId, receivableLedgerId: m.receivableLedgerId, bankLedgerIds: m.bankLedgerIds, cashLedgerIds: m.cashLedgerIds };
      const locked = await api(accounts).put('/accounts/ledger-mapping', { ...body, lockedUntil: '2026-06-30' });
      expect(locked.status).toBe(200);
      expect((await api(accounts).put('/accounts/ledger-mapping', { ...body, lockedUntil: null })).status).toBe(409);
      expect((await api(accounts).post('/accounts/receipts', receiptBody(buyer, 10, { docDate: '2026-06-30', allocations: [] }))).body.code).toBe('PERIOD_LOCKED');
      expect((await api(accounts).put('/accounts/ledger-mapping', { ...body, rowVersion: locked.body.rowVersion, lockedUntil: null })).status).toBe(200);
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, entity: 'acc.ledger_mapping', action: 'UPDATE' } })).toBe(2);
    });

    it('another company sees none of it and cannot use our party or ledgers', async () => {
      const other = await makeTenant(t.prisma, 'Other Accounts Co');
      const o = (await signIn(t, other.code, other.admin)).accessToken;
      const mine = await t.prisma.receipt.findFirstOrThrow({ where: { tenantId: co.id } });
      expect((await api(o).get(`/accounts/receipts/${mine.id}`)).status).toBe(404);
      expect((await api(o).get('/accounts/receipts')).body.items).toEqual([]);
      expect((await api(o).get('/accounts/receivables')).body.items).toEqual([]);
      expect((await api(o).get(`/accounts/ledger?ledgerId=${bank}`)).status).toBe(404);
      const theirBank = (await t.prisma.ledger.findFirstOrThrow({ where: { tenantId: other.id, code: 'BANK' } })).id;
      expect((await api(o).post('/accounts/receipts', receiptBody(buyer, 10, { ledgerId: theirBank, allocations: [] }))).status).toBe(404);
      const journal = await t.prisma.accVoucher.findFirstOrThrow({ where: { tenantId: co.id, sourceType: null } });
      expect((await api(o).get(`/accounts/journals/${journal.id}`)).status).toBe(404);
    });

    it('receipts and journals export with the Export key; a role hiding bank_details gets no instrument columns', async () => {
      const header = async (path: string, token: string) => {
        const res = await api(token).get(path).buffer(true).parse((r, cb) => { const c: Buffer[] = []; r.on('data', (x: Buffer) => c.push(x)); r.on('end', () => cb(null, Buffer.concat(c))); });
        expect(res.status).toBe(200);
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(res.body);
        return { cols: (wb.worksheets[0].getRow(1).values as string[]).filter(Boolean), rows: wb.worksheets[0].rowCount - 1 };
      };
      const r = await header('/accounts/receipts/export?status=AU', accounts);
      expect(r.cols).toEqual(expect.arrayContaining(['Number', 'Party', 'Amount', 'Advance', 'Instrument number', 'Bank']));
      expect(r.rows).toBeGreaterThan(0);
      expect((await header('/accounts/journals/export', accounts)).cols).toEqual(expect.arrayContaining(['Number', 'Reason', 'Debit', 'Credit']));
      const noBank = await makeRole(t.prisma, co.id, ['acc.receipt.view', 'acc.receipt.export'], { name: 'No bank details', hidden: ['bank_details'] });
      const nb = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [noBank], 'nobank'))).accessToken;
      const hidden = await header('/accounts/receipts/export', nb);
      expect(hidden.cols).not.toContain('Instrument number');
      expect(hidden.cols).not.toContain('Bank');
      const viewOnly = await makeRole(t.prisma, co.id, ['acc.receipt.view', 'acc.journal.view'], { name: 'View only' });
      const vo = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [viewOnly], 'viewonly'))).accessToken;
      expect((await api(vo).get('/accounts/receipts/export')).status).toBe(403);
      expect((await api(vo).get('/accounts/journals/export')).status).toBe(403);
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, action: 'EXPORT', entity: 'receipts' } })).toBe(2);
    });

    it('the receipt party picker lists customers only', async () => {
      const list = (await api(admin).get('/masters/parties?usable=true&customer=true&pageSize=100')).body.items as Doc[];
      expect(list.length).toBeGreaterThan(0);
      expect(list.every((p) => p.type === 'CUSTOMER' || p.type === 'BOTH')).toBe(true);
      expect(list.some((p) => p.code === 'V-1')).toBe(false);
    });

    it('receipts follow the branch and year', async () => {
      const wk = await t.prisma.branch.create({ data: { tenantId: co.id, code: 'WK2', name: 'Sample Works Two' } });
      await t.prisma.userBranch.create({ data: { tenantId: co.id, userId: co.admin.id, branchId: wk.id } });
      const token = (await signIn(t, co.code, co.admin)).accessToken;
      expect((await api(token, 'WK2').get('/accounts/receipts')).body.items).toEqual([]);
      const r = await t.prisma.receipt.findFirstOrThrow({ where: { tenantId: co.id, branchId: co.branchId } });
      expect((await api(token, 'WK2').get(`/accounts/receipts/${r.id}`)).status).toBe(404);
    });
  });
});
