import { allowDispatchWithoutStock, bearer, createTestApp, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

/**
 * Phase 4 "done when" (14_BUILD_PLAN): one run through the whole money chain, through the API only, with sample data.
 * Sales: quotation, order, Order Clearance (gate 1), Invoice Clearance (gate 2, a credit client), invoice, e-invoice
 * from the FAKE GSP, receipt with an allocation. Purchase: indent (from the Min/Max shortage), purchase order, GRN on QC
 * hold, QC accept and reject, vendor bill with the three-way match and TDS, debit note, vendor payment with an
 * allocation. Then the ledgers, open items, Trial Balance, Profit and Loss, Balance Sheet, Cash and Bank Book, GST
 * summary, TDS report and the books check must all agree, with figures worked out by hand from the sample amounts.
 * Maker-checker on every posting step (one user enters, another approves); another company sees none of the chain.
 *
 * Sample amounts (all in August 2026 for the books, HO branch, year 2627, Gujarat to Gujarat so CGST and SGST at 9 %):
 *   invoice     2 pumps x 5000 = 10000 + CGST 900 + SGST 900 = 11800 (Dr customer; Cr SALES, CGST-OUT, SGST-OUT)
 *   receipt     8000 into BANK, allocated to the invoice: the customer owes 3800
 *   vendor bill 18 accepted gears x 100 = 1800 + CGST 162 + SGST 162 = 2124, TDS 194C 1 % on 1800 = 18, payable 2106
 *   debit note  1 gear x 100 = 100 + CGST 9 + SGST 9 = 118, adjusted on the bill: the bill owes 1988
 *   payment     1500 from BANK, allocated to the bill: the bill owes 488
 */
describe('Phase 4 close-out: quotation to receipt, indent to payment, books agree (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let maker: string;
  let checker: string;
  let customer: string;
  let vendor: string;
  let pump: string;
  let gear: string;
  let godown: string;
  let rej: string;
  let bank: string;
  let term30: string;
  const ids: Record<string, string> = {};

  type Doc = { id: string; rowVersion: number; [k: string]: any };
  const H = (token: string) => ({ ...bearer(token), 'X-Branch': 'HO', 'X-FY': '2627' });
  const get = async (p: string, token = maker) => { const r = await t.http().get(`/api/v1${p}`).set(H(token)); expect([p, r.status]).toEqual([p, 200]); return r.body; };
  const send = async (method: 'post' | 'put', p: string, b: object, token = maker, status = [200, 201]) => {
    const r = await t.http()[method](`/api/v1${p}`).set(H(token)).send(b);
    if (!status.includes(r.status)) throw new Error(`${method.toUpperCase()} ${p}: ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  };
  const post = (p: string, b: object, token = maker, status = [200, 201]) => send('post', p, b, token, status);
  /** Submit as the maker, approve as the checker (maker-checker), until authorised. */
  const authorise = async (path: string, d: Doc): Promise<Doc> => {
    let cur = await post(`${path}/${d.id}/submit`, { rowVersion: d.rowVersion });
    for (let i = 0; i < 3 && cur.status === 'SB'; i++) cur = await post(`${path}/${d.id}/approve`, { rowVersion: cur.rowVersion }, checker);
    expect([path, cur.status]).toEqual([path, 'AU']);
    return cur;
  };
  const until = async (check: () => Promise<boolean>, ms = 15_000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) { if (await check()) return; await new Promise((r) => setTimeout(r, 50)); }
    throw new Error('timed out waiting for the background job');
  };
  const partyLedger = async (partyId: string) => (await t.prisma.ledger.findFirstOrThrow({ where: { tenantId: co.id, partyId } })).id;
  const ledgerId = async (code: string) => (await t.prisma.ledger.findFirstOrThrow({ where: { tenantId: co.id, code } })).id;
  const owes = (i: { amount: unknown; settledAmount: unknown }) => Math.round((Number(i.amount) - Number(i.settledAmount)) * 100) / 100;

  beforeAll(async () => {
    t = await createTestApp();
    co = await makeTenant(t.prisma, 'Phase4 Closeout Co');
    const gujarat = (await t.prisma.state.findFirstOrThrow({ where: { tenantId: co.id, gstStateCode: '24' } })).id;
    await t.prisma.branch.update({ where: { id: co.branchId }, data: { stateId: gujarat, gstin: '24AAACS1234F1Z5' } });
    // The pump is sold without opening stock (stock rules have their own suites); the gears come in on the GRN.
    await allowDispatchWithoutStock(t.prisma, co.id);
    godown = (await t.prisma.godown.findFirstOrThrow({ where: { tenantId: co.id, branchId: co.branchId } })).id;
    await t.prisma.branch.update({ where: { id: co.branchId }, data: { godownDefaultId: godown } });
    const bin = (await t.prisma.locationType.findFirstOrThrow({ where: { tenantId: co.id, code: 'BIN' } })).id;
    rej = (await t.prisma.location.create({ data: { tenantId: co.id, godownId: godown, locationTypeId: bin, code: 'REJ', name: 'Sample Rejected Bay', isRejected: true } })).id;

    maker = (await signIn(t, co.code, co.admin)).accessToken;
    checker = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.adminRoleId], 'checker'))).accessToken;

    term30 = (await t.prisma.paymentTerm.create({ data: { tenantId: co.id, code: 'CR30', name: 'Sample 30 days credit', advancePct: 0, balancePct: 100, trigger: 'INVOICE', days: 30 } })).id;
    // A registered customer (GSTIN), so its invoice needs an IRN from the GSP.
    customer = (await t.prisma.party.create({ data: { tenantId: co.id, code: 'C-P4', name: 'Sample Phase4 Buyer', type: 'CUSTOMER', stateId: gujarat, gstin: '24AABCS9999K1Z1', paymentTermId: term30 } })).id;
    const v = await post('/masters/parties', { code: 'V-P4', name: 'Sample Phase4 Supplier', type: 'VENDOR', stateId: gujarat, pan: 'AAAPS4444D' });
    vendor = v.id;
    const tax18 = await t.prisma.tax.findFirstOrThrow({ where: { tenantId: co.id, rate: 18 } });
    const hsn = await t.prisma.hsn.create({ data: { tenantId: co.id, code: '84137010', description: 'Sample pumps and parts', taxId: tax18.id } });
    await t.prisma.hsnRate.create({ data: { tenantId: co.id, hsnId: hsn.id, taxId: tax18.id, effectiveFrom: new Date('2025-01-01') } });
    pump = (await t.prisma.item.create({ data: { tenantId: co.id, code: 'P4-PUMP', name: 'Sample Phase4 Pump', uomId: co.uomId, hsnId: hsn.id, salesRate: 5000, purchaseRate: 3000 } })).id;
    gear = (await t.prisma.item.create({ data: { tenantId: co.id, code: 'P4-GEAR', name: 'Sample Phase4 Gear', uomId: co.uomId, hsnId: hsn.id, purchaseRate: 100, itemGroup: 'P4CLOSE' } })).id;
    bank = await ledgerId('BANK');
  });
  afterAll(() => t.close());

  it('runs the sales and purchase chains and every ledger, open item and report agrees', async () => {
    // ---------------------------------------------------------------- Sales: quotation to receipt
    // 1. Quotation, approved by another user, accepted: a draft order.
    const q = await post('/sales/quotations', { docDate: '2026-07-01', partyId: customer, paymentTermId: term30, lines: [{ itemId: pump, qty: 2, deliveryDays: 20 }] });
    const qs = await post(`/sales/quotations/${q.id}/submit`, { rowVersion: q.rowVersion });
    const own = await t.http().post(`/api/v1/sales/quotations/${q.id}/approve`).set(H(maker)).send({ rowVersion: qs.rowVersion });
    expect([own.status, own.body.code]).toEqual([403, 'MAKER_CHECKER']);
    const qa = await post(`/sales/quotations/${q.id}/approve`, { rowVersion: qs.rowVersion }, checker);
    await post(`/sales/quotations/${q.id}/accept`, { rowVersion: qa.rowVersion });

    // 2. The order: PO details entered, booked by the maker, approved by the checker.
    const row = await t.prisma.order.findFirstOrThrow({ where: { tenantId: co.id, quotationId: q.id } });
    let o = await get(`/orders/${row.id}`);
    o = await send('put', `/orders/${o.id}`, {
      // The draft from the accepted quotation is dated today; the order is booked on the chain's date.
      docDate: '2026-07-02', deliveryDate: '2026-07-22', partyId: customer, poNo: 'PO-SAMPLE-P4', poDate: '2026-07-01', orderType: 'PR_STD',
      paymentTermId: term30, creditDays: 30, terms: o.terms, lines: [{ itemId: pump, qty: 2 }], rowVersion: o.rowVersion,
    });
    o = await post(`/orders/${o.id}/book`, { rowVersion: o.rowVersion });
    o = await post(`/orders/${o.id}/approve`, { rowVersion: o.rowVersion }, checker);
    expect(o.status).toBe('A');
    expect(Number(o.grandTotal)).toBe(11800);

    // 3. Order Clearance (gate 1) by another user than the order's maker.
    const cleared = await post(`/orders/${o.id}/clear`, { rowVersion: o.rowVersion, paymentTermsConfirmed: true, advanceReceived: 0, confirmedAmount: 11800 }, checker);
    expect(cleared.clearedAt).toBeTruthy();

    // 4. Invoice Clearance (gate 2): a credit client with no overdue bill and no limit is released.
    const ic = await t.prisma.invoiceClearance.findUniqueOrThrow({ where: { orderId: o.id } });
    expect((await get(`/orders/invoice-clearance/${ic.id}`, checker)).basis).toBe('CREDIT');
    await post(`/orders/invoice-clearance/${ic.id}/release`, { rowVersion: ic.rowVersion }, checker);
    expect((await t.prisma.invoiceClearance.findUniqueOrThrow({ where: { id: ic.id } })).status).toBe('RELEASED');

    // 5. The FAKE GSP on; the invoice issued by the checker; the IRN comes back in the background.
    const s = await get('/settings');
    await send('put', '/settings', { rowVersion: s.rowVersion, gsp: { provider: 'FAKE', username: 'sample-gsp-user', enabled: true, maxAttempts: 2, irnCancelHours: 24 } });
    await send('put', '/settings/gsp-credentials', { rowVersion: 0, password: 'Sample-Pass-P4', clientId: 'sample-client', clientSecret: 'Sample-Secret-P4' });
    const lines = await t.prisma.orderLine.findMany({ where: { docId: o.id }, orderBy: { seq: 'asc' } });
    const draftInv = await post('/dispatch/invoices', { orderId: o.id, invoiceType: 'GST_TAX', docDate: '2026-08-01', lines: lines.map((l) => ({ orderLineId: l.id, qty: Number(l.qty) })) });
    const inv = await authorise('/dispatch/invoices', draftInv);
    expect(Number(inv.invoiceTotal)).toBe(11800);
    ids.invoice = inv.id;
    await until(async () => (await t.prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } })).einvoiceStatus === 'GENERATED');
    const withIrn = await get(`/dispatch/invoices/${inv.id}`);
    expect(withIrn.irn).toMatch(/^[0-9a-f]{64}$/);
    expect((await get(`/dispatch/invoices/${inv.id}/einvoice`))[0]).toMatchObject({ operation: 'GENERATE', provider: 'FAKE', status: 'SUCCESS' });
    // invoice.issued posted the sales voucher and the open item, due by the 30-day term.
    const invItem = await t.prisma.openItem.findFirstOrThrow({ where: { tenantId: co.id, docType: 'dis.invoice', docId: inv.id } });
    expect([invItem.side, Number(invItem.amount), invItem.status, invItem.dueDate.toISOString().slice(0, 10)]).toEqual(['R', 11800, 'OPEN', '2026-08-31']);

    // 6. Receipt of 8000 allocated to the invoice; the maker cannot post their own receipt.
    const rd = await post('/accounts/receipts', {
      docDate: '2026-08-20', partyId: customer, ledgerId: bank, amount: 8000, mode: 'NEFT', bankDetails: { instrumentNo: 'UTR-SAMPLE-P4', bankName: 'Sample Bank' },
      allocations: [{ openItemId: invItem.id, amount: 8000 }],
    });
    const rs = await post(`/accounts/receipts/${rd.id}/submit`, { rowVersion: rd.rowVersion });
    const selfPost = await t.http().post(`/api/v1/accounts/receipts/${rd.id}/approve`).set(H(maker)).send({ rowVersion: rs.rowVersion });
    expect([selfPost.status, selfPost.body.code]).toEqual([403, 'MAKER_CHECKER']);
    const receipt = await post(`/accounts/receipts/${rd.id}/approve`, { rowVersion: rs.rowVersion }, checker);
    expect(receipt).toMatchObject({ status: 'AU', advance: '0.00' });
    ids.receipt = receipt.id;
    const invAfter = await t.prisma.openItem.findUniqueOrThrow({ where: { id: invItem.id } });
    expect([invAfter.status, owes(invAfter)]).toEqual(['OPEN', 3800]);

    // ---------------------------------------------------------------- Purchase: indent to payment
    // 7. Minimum stock level; the Min/Max report raises the indent of 20 gears.
    await post('/purchase/stock-levels', { itemId: gear, godownId: godown, minQty: 10, maxQty: 20 });
    const mm = await get(`/stores/stock/min-max?itemId=${gear}`);
    expect(mm.items[0]).toMatchObject({ status: 'BELOW_MIN', suggestedQty: 20, indentKey: `MIN:${gear}` });
    const raised = await post('/purchase/shortage/indents', { lines: [{ key: mm.items[0].indentKey }] });
    const indent = await authorise('/purchase/indents', await get(`/purchase/indents/${raised.indents[0].id}`));

    // 8. Purchase order from the indent at the approved vendor price of 100.
    const price = await post('/masters/vendor-prices', { vendorId: vendor, itemId: gear, rate: 100, validFrom: '2026-04-01' });
    if (price.approvalStatus !== 'APPROVED') await post(`/masters/vendor-prices/${price.id}/approve`, { rowVersion: price.rowVersion }, checker);
    const made = await post('/purchase/orders/from-indents', { docDate: '2026-07-05', lines: [{ indentLineId: indent.lines[0].id }] });
    const po = await authorise('/purchase/orders', await get(`/purchase/orders/${made.orders[0].id}`));
    expect(po.lines[0]).toMatchObject({ itemId: gear, qty: '20', rate: '100' });

    // 9. GRN of 20 on QC hold; QC accepts 18 and rejects 2.
    const grn = await authorise('/stores/grn', await post('/stores/grn', {
      docDate: '2026-07-10', voucher: 'GRN', vendorId: vendor, godownId: godown, refNo: 'SAMPLE-DC-P4', lines: [{ itemId: gear, receivedQty: 20, poLineId: po.lines[0].id }],
    }));
    const reason = await post('/quality/rejection-reasons', { code: 'P4RJ', name: 'Sample: tooth profile out of tolerance' });
    await authorise('/quality/inward', await post('/quality/inward', {
      docDate: '2026-07-11', grnId: grn.id, rejectedLocationId: rej, lines: [{ grnLineId: grn.lines[0].id, acceptedQty: 18, rejectedQty: 2, rejectionReasonId: reason.id }],
    }));

    // 10. TDS section 194C at 1 %, approved by another user.
    const sec = await post('/accounts/tds-sections', { code: '194C', name: 'Sample contractors', ratePct: 1, effectiveFrom: '2026-04-01' });
    const ownSec = await t.http().post(`/api/v1/accounts/tds-sections/${sec.id}/approve`).set(H(maker)).send({ rowVersion: sec.rowVersion });
    expect(ownSec.body.code).toBe('MAKER_CHECKER');
    const section = await post(`/accounts/tds-sections/${sec.id}/approve`, { rowVersion: sec.rowVersion }, checker);
    expect(section.approvalStatus).toBe('APPROVED');

    // 11. Vendor bill: the three-way match takes the QC accepted 18 at the PO rate; TDS on the basic.
    const billable = await get(`/accounts/vendor-bills/billable?vendorId=${vendor}&poId=${po.id}`);
    expect(billable.items.find((x: Doc) => x.grnLineId === grn.lines[0].id)).toMatchObject({ toBill: 18, poRate: 100 });
    const over = await post('/accounts/vendor-bills', { docDate: '2026-08-05', vendorId: vendor, poId: po.id, billNo: 'SMP-P4-OVER', billDate: '2026-08-03', lines: [{ grnLineId: grn.lines[0].id, qty: 20 }] });
    expect(over.matchStatus).toBe('MISMATCH'); // above the QC accepted quantity
    await post(`/accounts/vendor-bills/${over.id}/cancel`, { rowVersion: over.rowVersion, reason: 'Sample: entered above the accepted quantity' }, checker);
    const bd = await post('/accounts/vendor-bills', {
      docDate: '2026-08-05', vendorId: vendor, poId: po.id, billNo: 'SMP-P4-001', billDate: '2026-08-03', tdsSectionId: section.id, lines: [{ grnLineId: grn.lines[0].id, qty: 18 }],
    });
    expect(bd).toMatchObject({ matchStatus: 'MATCHED', status: 'DR' });
    const bs = await post(`/accounts/vendor-bills/${bd.id}/submit`, { rowVersion: bd.rowVersion });
    const ownBill = await t.http().post(`/api/v1/accounts/vendor-bills/${bd.id}/approve`).set(H(maker)).send({ rowVersion: bs.rowVersion });
    expect([ownBill.status, ownBill.body.code]).toEqual([403, 'MAKER_CHECKER']);
    const bill = await post(`/accounts/vendor-bills/${bd.id}/approve`, { rowVersion: bs.rowVersion }, checker);
    expect(bill).toMatchObject({ status: 'AU', basic: '1800', cgstTotal: '162', sgstTotal: '162', billTotal: '2124', tdsRatePct: '1', tdsBase: '1800', tdsAmount: '18', netPayable: '2106' });
    expect(bill.openItem).toMatchObject({ amount: '2106', outstanding: '2106.00', status: 'OPEN' });
    ids.bill = bill.id;

    // 12. Debit note for 1 gear against the bill: adjusted on what the bill owes.
    const src = await get(`/accounts/notes/sources/DEBIT/${bill.id}`);
    const nd = await post('/accounts/notes', { kind: 'DEBIT', docDate: '2026-08-10', sourceId: bill.id, noteReason: 'SHORT_SUPPLY', lines: [{ sourceLineId: src.lines[0].id, qty: 1 }] });
    expect(nd).toMatchObject({ basic: '100', taxTotal: '18', total: '118' });
    const note = await authorise('/accounts/notes', nd);
    expect(note).toMatchObject({ adjustedAmount: '118', unadjusted: '0.00' });
    ids.note = note.id;

    // 13. Vendor payment of 1500 from the bank, allocated to the bill.
    const billItem = await t.prisma.openItem.findFirstOrThrow({ where: { tenantId: co.id, docType: 'acc.vendor_bill', docId: bill.id } });
    expect(owes(billItem)).toBe(1988);
    const payment = await authorise('/accounts/payments', await post('/accounts/payments', {
      docDate: '2026-08-25', partyId: vendor, ledgerId: bank, amount: 1500, mode: 'CHEQUE', bankDetails: { instrumentNo: 'CHQ-SAMPLE-P4', bankName: 'Sample Bank' },
      allocations: [{ openItemId: billItem.id, amount: 1500 }],
    }));
    expect(payment).toMatchObject({ allocatedAmount: '1500', advance: '0.00' });
    ids.payment = payment.id;

    // ---------------------------------------------------------------- Everything agrees
    const custLedger = await partyLedger(customer);
    const vendLedger = await partyLedger(vendor);

    // Open items: the customer owes 3800, the bill 488 (2106 - 118 - 1500).
    const billAfter = await t.prisma.openItem.findUniqueOrThrow({ where: { id: billItem.id } });
    expect([billAfter.status, Number(billAfter.settledAmount), owes(billAfter)]).toEqual(['OPEN', 1618, 488]);
    expect((await get(`/accounts/receivables?partyId=${customer}`)).items[0]).toMatchObject({ outstanding: 3800 });
    expect((await get(`/accounts/vendor-outstanding?partyId=${vendor}`)).items[0]).toMatchObject({ outstanding: 488, advance: 0 });

    // Ledger statements equal the open items.
    expect((await get(`/accounts/ledger?ledgerId=${custLedger}`)).summary).toMatchObject({ totalDebit: 11800, totalCredit: 8000, closingBalance: 3800 });
    expect((await get(`/accounts/ledger?ledgerId=${vendLedger}`)).summary).toMatchObject({ totalDebit: 1618, totalCredit: 2106 });

    // Trial Balance: every posting above, debits equal credits.
    const tb = await get('/accounts/books/trial-balance');
    const tbRow = (id: string) => tb.rows.find((r: Doc) => r.ledgerId === id);
    expect(tbRow(custLedger)).toMatchObject({ debit: 11800, credit: 8000, closing: 3800 });
    expect(tbRow(vendLedger)).toMatchObject({ debit: 1618, credit: 2106, closing: -488 });
    expect(tbRow(bank)).toMatchObject({ debit: 8000, credit: 1500, closing: 6500 });
    expect(tbRow(await ledgerId('SALES'))).toMatchObject({ credit: 10000, closing: -10000 });
    expect(tbRow(await ledgerId('PURCHASE'))).toMatchObject({ debit: 1800, credit: 100, closing: 1700 });
    expect(tbRow(await ledgerId('CGST-IN'))).toMatchObject({ debit: 162, credit: 9, closing: 153 });
    expect(tbRow(await ledgerId('SGST-IN'))).toMatchObject({ debit: 162, credit: 9, closing: 153 });
    expect(tbRow(await ledgerId('CGST-OUT'))).toMatchObject({ credit: 900, closing: -900 });
    expect(tbRow(await ledgerId('TDS-PAYABLE'))).toMatchObject({ credit: 18, closing: -18 });
    expect(tb.summary.totals).toMatchObject({ debit: 23542, credit: 23542, closingDr: 12306, closingCr: 12306 });
    expect(tb.summary.check).toMatchObject({ key: 'TB_BALANCED', pass: true, difference: 0 });

    // Profit and Loss: sales 10000 less purchases 1700 (1800 less the 100 debit note).
    expect(await get('/accounts/books/profit-loss')).toMatchObject({ totalIncome: 10000, totalExpense: 1700, result: 8300, resultLabel: 'Net profit' });
    // Balance Sheet: customer 3800 + bank 6500 + input GST 306 = 10606; vendor 488 + TDS 18 + output GST 1800 = 2306; profit 8300.
    const bsheet = await get('/accounts/books/balance-sheet');
    expect(bsheet).toMatchObject({ totalAssets: 10606, totalLiabilities: 2306, currentPnl: 8300, difference: 0 });
    // Cash and Bank Book: the receipt in, the payment out.
    expect((await get('/accounts/books/cash-bank')).rows.find((r: Doc) => r.code === 'BANK')).toMatchObject({ receipts: 8000, payments: 1500, closing: 6500 });
    // The day book of August holds every posting.
    expect((await get('/accounts/books/day-book?from=2026-08-01&to=2026-08-31')).summary).toMatchObject({ totalDebit: 23542, totalCredit: 23542 });

    // GST summary: output 1800 on a taxable 10000; input 324 less the debit note's 18 = 306 on a taxable 1800 less 100 = 1700;
    // net payable 1494. The taxable value is from the invoice, bill and note lines, the tax from the GST ledgers.
    const gst = await get('/accounts/books/gst-summary');
    expect(gst.rows).toEqual([expect.objectContaining({
      month: '2026-08', gstin: '24AAACS1234F1Z5', taxableOut: 10000, cgstOut: 900, sgstOut: 900, output: 1800, taxableIn: 1700, cgstIn: 153, sgstIn: 153, input: 306, net: 1494,
    })]);
    expect(gst.summary.totals).toMatchObject({ taxableOut: 10000, output: 1800, taxableIn: 1700, input: 306, net: 1494 });

    // TDS report: the bill's 18 under 194C on a base of 1800.
    const tds = await get('/accounts/tds-report');
    expect(tds.summary).toMatchObject({ base: 1800, tds: 18, bySection: [{ sectionCode: '194C', base: 1800, tds: 18, count: 1 }] });
    expect(tds.items).toEqual([expect.objectContaining({ docType: 'BILL', docId: bill.id, pan: 'AAAPS4444D', base: 1800, tds: 18 })]);

    // The books check: TB balanced, BS balanced, party ledgers (3800 - 488) equal their open items.
    const check = await get('/accounts/books/check');
    expect(check.checks.map((c: Doc) => [c.key, c.pass, c.difference])).toEqual([['TB_BALANCED', true, 0], ['BS_BALANCED', true, 0], ['PARTY_OPEN_ITEMS', true, 0]]);
    expect(check.checks[0]).toMatchObject({ left: 12306, right: 12306 });
    expect(check.checks[1]).toMatchObject({ left: 10606, right: 10606 });
    expect(check.checks[2]).toMatchObject({ left: 3312, right: 3312 });
    expect(check.pass).toBe(true);

    // Every voucher of the chain balances on its own.
    const vouchers = await t.prisma.accVoucher.findMany({ where: { tenantId: co.id }, select: { id: true } });
    expect(vouchers).toHaveLength(5); // invoice, receipt, bill, debit note, payment
    for (const vch of vouchers) {
      const sum = await t.prisma.ledgerEntry.aggregate({ where: { voucherId: vch.id }, _sum: { debit: true, credit: true } });
      expect(Number(sum._sum.debit)).toBe(Number(sum._sum.credit));
    }
  }, 180_000);

  it('another company sees none of the chain', async () => {
    const other = await makeTenant(t.prisma, 'Other Phase4 Co');
    const stranger = (await signIn(t, other.code, other.admin)).accessToken;
    const as = (p: string) => t.http().get(`/api/v1${p}`).set(H(stranger));
    for (const p of [
      `/dispatch/invoices/${ids.invoice}`, `/accounts/receipts/${ids.receipt}`, `/accounts/vendor-bills/${ids.bill}`, `/accounts/notes/${ids.note}`, `/accounts/payments/${ids.payment}`,
    ]) expect([p, (await as(p)).status]).toEqual([p, 404]);
    expect((await as('/accounts/books/trial-balance')).body.rows).toEqual([]);
    expect((await as('/accounts/books/gst-summary')).body.rows).toEqual([]);
    expect((await as('/accounts/tds-report')).body.items).toEqual([]);
    expect((await as('/accounts/vendor-outstanding')).body.items).toEqual([]);
    expect((await as('/accounts/books/check')).body.checks[2]).toMatchObject({ pass: true, left: 0 });
    // Nor can it raise a note against the chain's bill.
    const src = await t.http().get(`/api/v1/accounts/notes/sources/DEBIT/${ids.bill}`).set(H(stranger));
    expect([src.status, src.body.code]).toEqual([400, 'NOTE_SOURCE']);
  });
});
