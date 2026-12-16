import { bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

/**
 * Phase 4b: TDS sections (approved, dated), vendor bills with the three-way match (QC accepted quantity, PO rate,
 * tolerance, hard stop, Admin override in sys_override_log), duplicate vendor invoice numbers, posting and the payable
 * open item, vendor payments (allocation, TDS, cancel reversal), debit notes, opening balances (suspense, open items,
 * lock), credit-client clearance from overdue open items and the credit limit, payables reports, My work; tenant
 * isolation, branch scope, stale rowVersion and maker-checker. The PO, GRN and QC acceptance are set up directly (their
 * own flows have their own suites). Sample data only.
 */
describe('Accounts 4b: bills, payments, notes, opening balances (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let admin: string;
  let admin2: string;
  let accounts: string;
  let approver: string;
  let self: string; // may create and approve bills: maker-checker
  let vendor: string;
  let vendor2: string;
  let customer: string;
  let item: string;
  let bank: string;
  let po: { id: string; lineId: string };
  let grnLine: string;
  let grnLine2: string;
  let section194c: string;

  type Doc = { id: string; rowVersion: number; [k: string]: any };
  const H = (token: string, branch = 'HO') => ({ ...bearer(token), 'X-Branch': branch, 'X-FY': '2627' });
  const api = (token: string, branch?: string) => ({
    get: (p: string) => t.http().get(`/api/v1${p}`).set(H(token, branch)),
    post: (p: string, b: object = {}) => t.http().post(`/api/v1${p}`).set(H(token, branch)).send(b),
    put: (p: string, b: object) => t.http().put(`/api/v1${p}`).set(H(token, branch)).send(b),
  });
  const act = (token: string, path: string, d: Doc, action: string, body: Record<string, unknown> = {}) => api(token).post(`${path}/${d.id}/${action}`, { rowVersion: d.rowVersion, ...body });
  const balanced = async (voucherId: string) => {
    const s = await t.prisma.ledgerEntry.aggregate({ where: { voucherId }, _sum: { debit: true, credit: true } });
    return Number(s._sum.debit) === Number(s._sum.credit) && Number(s._sum.debit) > 0;
  };
  const billBody = (billNo: string, lines: { grnLineId: string; qty: number; rate?: number }[], over: Record<string, unknown> = {}) => ({
    docDate: '2026-07-10', vendorId: vendor, poId: po.id, billNo, billDate: '2026-07-08', lines, ...over,
  });
  /** A bill entered and submitted by accounts, approved (posted) by the approver. */
  const postBill = async (body: object): Promise<Doc> => {
    const d = await api(accounts).post('/accounts/vendor-bills', body);
    expect(d.status).toBe(201);
    const s = await act(accounts, '/accounts/vendor-bills', d.body, 'submit');
    expect(s.status).toBe(200);
    const a = await act(approver, '/accounts/vendor-bills', s.body, 'approve');
    expect(a.status).toBe(200);
    expect(a.body.status).toBe('AU');
    return a.body;
  };

  beforeAll(async () => {
    t = await createTestApp();
    co = await makeTenant(t.prisma, 'Payables Co');
    const gujarat = (await t.prisma.state.findFirstOrThrow({ where: { tenantId: co.id, gstStateCode: '24' } })).id;
    await t.prisma.branch.update({ where: { id: co.branchId }, data: { stateId: gujarat, gstin: '24AAACS1234F1Z5' } });
    await t.prisma.branch.create({ data: { tenantId: co.id, code: 'B2', name: 'Second Branch', stateId: gujarat } });
    admin = (await signIn(t, co.code, co.admin)).accessToken;
    admin2 = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.adminRoleId], 'admintwo'))).accessToken;
    accounts = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.accounts], 'accounts'))).accessToken;
    const head = await makeRole(t.prisma, co.id, [
      'acc.vendor_bill.view', 'acc.vendor_bill.approve', 'acc.vendor_bill.cancel', 'acc.payment.view', 'acc.payment.approve', 'acc.payment.cancel', 'acc.note.view', 'acc.note.approve', 'acc.note.cancel',
      'acc.opening_balance.view', 'acc.opening_balance.approve', 'acc.tds_section.view', 'acc.tds_section.approve',
    ], { name: 'Accounts head' });
    approver = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [head], 'approver'))).accessToken;
    const both = await makeRole(t.prisma, co.id, ['acc.vendor_bill.view', 'acc.vendor_bill.create', 'acc.vendor_bill.edit', 'acc.vendor_bill.approve'], { name: 'Bills both' });
    self = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [both], 'self'))).accessToken;

    const tax18 = await t.prisma.tax.findFirstOrThrow({ where: { tenantId: co.id, rate: 18 } });
    const hsn = await t.prisma.hsn.create({ data: { tenantId: co.id, code: '73181500', description: 'Sample bolts', taxId: tax18.id } });
    await t.prisma.hsnRate.create({ data: { tenantId: co.id, hsnId: hsn.id, taxId: tax18.id, effectiveFrom: new Date('2025-01-01') } });
    item = (await t.prisma.item.create({ data: { tenantId: co.id, code: 'PAY-BOLT', name: 'Sample Bolt', uomId: co.uomId, hsnId: hsn.id, purchaseRate: 100 } })).id;
    const v = await api(admin).post('/masters/parties', { code: 'V-PAY', name: 'Sample Supplier', type: 'VENDOR', stateId: gujarat, pan: 'AAAPS1234C' });
    expect(v.status).toBe(201);
    vendor = v.body.id;
    expect(v.body.ledger).toMatchObject({ code: 'V-PAY' });
    expect((await t.prisma.ledger.findFirstOrThrow({ where: { tenantId: co.id, partyId: vendor } })).group).toBe('LIABILITY');
    vendor2 = (await api(admin).post('/masters/parties', { code: 'V-TWO', name: 'Sample Second Supplier', type: 'VENDOR', stateId: gujarat })).body.id;
    customer = (await api(admin).post('/masters/parties', { code: 'C-PAY', name: 'Sample Credit Customer', type: 'CUSTOMER', stateId: gujarat })).body.id;
    bank = (await t.prisma.ledger.findFirstOrThrow({ where: { tenantId: co.id, code: 'BANK' } })).id;

    // A PO of 16 at 100 (18% GST), a GRN of 10 of which QC accepted 8; a second GRN line of 6, all accepted.
    const godown = await t.prisma.godown.create({ data: { tenantId: co.id, branchId: co.branchId, code: 'MAIN', name: 'Main store' } });
    const p = await t.prisma.purchaseOrder.create({
      data: {
        tenantId: co.id, branchId: co.branchId, fyCode: '2627', docNo: 'PO/SAMPLE/1', docDate: new Date('2026-06-01'), vendorId: vendor, status: 'AU',
        lines: { create: [{ tenantId: co.id, seq: 1, itemId: item, uomId: co.uomId, hsnId: hsn.id, qty: 16, grnQty: 16, rate: 100, netRate: 100, amount: 1600, gstRate: 18 }] },
      },
      include: { lines: true },
    });
    po = { id: p.id, lineId: p.lines[0].id };
    const grnVt = await t.prisma.voucherType.findFirstOrThrow({ where: { tenantId: co.id, code: 'GRN' } });
    const g = await t.prisma.grn.create({
      data: {
        tenantId: co.id, branchId: co.branchId, fyCode: '2627', docNo: 'GRN/SAMPLE/1', docDate: new Date('2026-06-20'), voucherTypeId: grnVt.id, vendorId: vendor, godownId: godown.id, poId: p.id, status: 'AU',
        lines: { create: [
          { tenantId: co.id, seq: 1, itemId: item, uomId: co.uomId, receivedQty: 10, qty: 10, rate: 100, amount: 1000, poLineId: p.lines[0].id, qcAcceptedQty: 8, qcRejectedQty: 2 },
          { tenantId: co.id, seq: 2, itemId: item, uomId: co.uomId, receivedQty: 6, qty: 6, rate: 100, amount: 600, poLineId: p.lines[0].id, qcAcceptedQty: 6 },
        ] },
      },
      include: { lines: { orderBy: { seq: 'asc' } } },
    });
    [grnLine, grnLine2] = [g.lines[0].id, g.lines[1].id];
  });
  afterAll(() => t.close());

  describe('TDS sections', () => {
    it('are approved by another user, dated, and never overlap', async () => {
      const d = await api(accounts).post('/accounts/tds-sections', { code: '194c', name: 'Sample contractors', ratePct: 1, effectiveFrom: '2026-04-01' });
      expect(d.status).toBe(201);
      expect(d.body).toMatchObject({ code: '194C', approvalStatus: 'SUBMITTED', onBasic: true });
      expect((await act(accounts, '/accounts/tds-sections', d.body, 'approve')).status).toBe(403);
      const own = (await api(admin).post('/accounts/tds-sections', { code: '194J', name: 'Sample professional', ratePct: 10, effectiveFrom: '2026-04-01' })).body;
      expect((await act(admin, '/accounts/tds-sections', own, 'approve')).body.code).toBe('MAKER_CHECKER');
      const ok = await act(approver, '/accounts/tds-sections', d.body, 'approve');
      expect(ok.body.approvalStatus).toBe('APPROVED');
      section194c = ok.body.id;
      expect((await api(accounts).post('/accounts/tds-sections', { code: '194C', name: 'Sample', ratePct: 2, effectiveFrom: '2026-10-01' })).body.code).toBe('TDS_PERIOD_OVERLAP');
      expect((await api(accounts).get('/accounts/tds-sections?on=2026-07-01')).body.items.map((x: Doc) => x.code)).toEqual(['194C']);
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, entityId: section194c, action: 'APPROVE' } })).toBe(1);
    });
  });

  describe('vendor bill: three-way match', () => {
    let bill: Doc;

    it('lists what QC accepted and is not billed yet', async () => {
      const r = await api(accounts).get(`/accounts/vendor-bills/billable?vendorId=${vendor}&poId=${po.id}`);
      expect(r.status).toBe(200);
      expect(r.body.items.find((x: Doc) => x.grnLineId === grnLine)).toMatchObject({ acceptedQty: '8', toBill: 8, poRate: 100 });
    });

    it('a quantity above the QC accepted quantity is a mismatch and a hard stop at submit', async () => {
      const d = await api(accounts).post('/accounts/vendor-bills', billBody('INV-901', [{ grnLineId: grnLine, qty: 10 }]));
      expect(d.status).toBe(201);
      expect(d.body).toMatchObject({ matchStatus: 'MISMATCH', status: 'DR', billTotal: '1180', netPayable: '1180' });
      expect(d.body.lines[0]).toMatchObject({ matchStatus: 'QTY', maxQty: 8 });
      expect(d.body.lines[0].matchReasons[0]).toContain('QC accepted');
      const s = await act(accounts, '/accounts/vendor-bills', d.body, 'submit');
      expect(s.body.code).toBe('MATCH_FAILED');
      bill = (await api(accounts).get(`/accounts/vendor-bills/${d.body.id}`)).body;
    });

    it('only an Admin overrides a mismatch, with a reason, written to sys_override_log; an edit matches again', async () => {
      expect((await act(accounts, '/accounts/vendor-bills', bill, 'override-match', { reason: 'Sample' })).status).toBe(403);
      expect((await act(admin, '/accounts/vendor-bills', bill, 'override-match')).body.code).toBe('REASON_REQUIRED');
      const o = await act(admin, '/accounts/vendor-bills', bill, 'override-match', { reason: 'Sample: vendor billed the rejected two, debit note to follow' });
      expect(o.status).toBe(200);
      expect(o.body).toMatchObject({ matchStatus: 'OVERRIDDEN', overrideLogged: true });
      expect(await t.prisma.overrideLog.count({ where: { tenantId: co.id, rule: 'three_way_match', entityId: bill.id } })).toBe(1);
      // Stale rowVersion.
      expect((await api(accounts).put(`/accounts/vendor-bills/${bill.id}`, { ...billBody('INV-901', [{ grnLineId: grnLine, qty: 8 }]), rowVersion: bill.rowVersion })).status).toBe(409);
      const e = await api(accounts).put(`/accounts/vendor-bills/${bill.id}`, { ...billBody('INV-901', [{ grnLineId: grnLine, qty: 8 }]), rowVersion: o.body.rowVersion });
      expect(e.status).toBe(200);
      expect(e.body).toMatchObject({ matchStatus: 'MATCHED', overrideReason: null });
      bill = e.body;
    });

    it('a rate above the PO rate is a mismatch unless within the rate tolerance in Settings', async () => {
      const d = await api(accounts).post('/accounts/vendor-bills', billBody('INV-902', [{ grnLineId: grnLine2, qty: 5, rate: 102 }]));
      expect(d.body.matchStatus).toBe('MISMATCH');
      const settings = (await t.prisma.tenant.findUniqueOrThrow({ where: { id: co.id } })).settings as object;
      await t.prisma.tenant.update({ where: { id: co.id }, data: { settings: { ...settings, billRateTolerancePct: 2 } } });
      try {
        const e = await api(accounts).put(`/accounts/vendor-bills/${d.body.id}`, { ...billBody('INV-902', [{ grnLineId: grnLine2, qty: 5, rate: 102 }]), rowVersion: d.body.rowVersion });
        expect(e.body.matchStatus).toBe('MATCHED');
      } finally {
        await t.prisma.tenant.update({ where: { id: co.id }, data: { settings } });
      }
      const c = await act(approver, '/accounts/vendor-bills', (await api(accounts).get(`/accounts/vendor-bills/${d.body.id}`)).body, 'cancel', { reason: 'Sample: entered for the rate test' });
      expect(c.body.status).toBe('CN');
    });

    it('the vendor invoice number is entered once per vendor and year', async () => {
      const dup = await api(accounts).post('/accounts/vendor-bills', billBody(' inv-901 ', [{ grnLineId: grnLine2, qty: 1 }]));
      expect(dup.body.code).toBe('DUPLICATE_BILL');
      // Another vendor may use the same number (its own GRN lines only).
      const other = await api(accounts).post('/accounts/vendor-bills', billBody('INV-901', [{ grnLineId: grnLine2, qty: 1 }], { vendorId: vendor2, poId: undefined }));
      expect(other.body.code).toBe('GRN_LINE_NOT_FOUND');
    });

    it('the maker cannot approve their own bill', async () => {
      const d = await api(self).post('/accounts/vendor-bills', billBody('INV-903', [{ grnLineId: grnLine2, qty: 1 }]));
      const s = await act(self, '/accounts/vendor-bills', d.body, 'submit');
      expect((await act(self, '/accounts/vendor-bills', s.body, 'approve')).status).toBe(403);
      expect((await act(admin, '/accounts/vendor-bills', (await api(admin).get(`/accounts/vendor-bills/${d.body.id}`)).body, 'cancel', { reason: 'Sample: maker-checker test' })).body.status).toBe('CN');
    });

    it('approval posts the purchase voucher with TDS, the payable open item and the billed quantity', async () => {
      const s = await act(accounts, '/accounts/vendor-bills', bill, 'submit');
      expect(s.status).toBe(200);
      // The approver sees it in My work.
      const mw = (await api(approver).get('/my-work')).body.groups.find((g: Doc) => g.type === 'acc.vendor_bill');
      expect(mw.items.map((i: Doc) => i.id)).toContain(bill.id);
      const a = await act(approver, '/accounts/vendor-bills', s.body, 'approve');
      expect(a.status).toBe(200);
      expect(a.body).toMatchObject({ status: 'AU', basic: '800', cgstTotal: '72', sgstTotal: '72', billTotal: '944', tdsAmount: '0', netPayable: '944' });
      expect(a.body.docNo).toMatch(/PB/);
      expect(await balanced(a.body.voucherId)).toBe(true);
      expect(a.body.openItem).toMatchObject({ amount: '944', outstanding: '944.00', status: 'OPEN' });
      expect(Number((await t.prisma.grnLine.findUniqueOrThrow({ where: { id: grnLine } })).billedQty)).toBe(8);
      bill = a.body;
    });

    it('a bill of a vendor with a TDS section deducts it on the basic amount', async () => {
      const p = await t.prisma.party.findUniqueOrThrow({ where: { id: vendor } });
      expect((await api(admin).put(`/masters/parties/${vendor}`, { code: p.code, name: p.name, type: p.type, stateId: p.stateId, pan: p.pan, tdsSectionId: section194c, rowVersion: p.rowVersion })).status).toBe(200);
      const b = await postBill(billBody('INV-904', [{ grnLineId: grnLine2, qty: 5 }]));
      expect(b).toMatchObject({ basic: '500', billTotal: '590', tdsRatePct: '1', tdsBase: '500', tdsAmount: '5', netPayable: '585' });
      const tdsLedger = await t.prisma.ledger.findFirstOrThrow({ where: { tenantId: co.id, code: 'TDS-PAYABLE' } });
      expect(Number((await t.prisma.ledgerEntry.findFirstOrThrow({ where: { voucherId: b.voucherId, ledgerId: tdsLedger.id } })).credit)).toBe(5);
      const r = await api(accounts).get('/accounts/tds-report');
      expect(r.status).toBe(200);
      expect(r.body.summary).toMatchObject({ tds: 5, bySection: [{ sectionCode: '194C', tds: 5, count: 1 }] });
      expect(r.body.items[0]).toMatchObject({ docType: 'BILL', pan: 'AAAPS1234C', base: 500 });
      expect((await api(accounts).get('/accounts/tds-report/export')).status).toBe(200);
    });
  });

  describe('vendor payment: allocation, cancel reversal', () => {
    let payment: Doc;

    it('pays the oldest bill first, part payment leaves a balance, the rest is an advance', async () => {
      const open = await api(accounts).get(`/accounts/payments/open-items?partyId=${vendor}&amount=1000`);
      expect(open.body.items.map((i: Doc) => i.billNo)).toEqual(['INV-901', 'INV-904']);
      expect(open.body.suggestion).toHaveLength(2);
      const d = await api(accounts).post('/accounts/payments', { docDate: '2026-07-20', partyId: vendor, ledgerId: bank, amount: 1000, mode: 'CHEQUE', bankDetails: { instrumentNo: 'CHQ-0001', bankName: 'Sample Bank' }, printName: 'Sample Supplier' });
      expect(d.status).toBe(201);
      expect(d.body).toMatchObject({ allocatedAmount: '1000', advance: '0.00' });
      expect((await api(accounts).post('/accounts/payments', { docDate: '2026-07-20', partyId: vendor, ledgerId: bank, amount: 100, allocations: [{ openItemId: open.body.items[0].id, amount: 101 }] })).body.code).toBe('OVER_ALLOCATED');
      const s = await act(accounts, '/accounts/payments', d.body, 'submit');
      const a = await act(approver, '/accounts/payments', s.body, 'approve');
      expect(a.status).toBe(200);
      expect(a.body.status).toBe('AU');
      expect(await balanced(a.body.voucherId)).toBe(true);
      const items = await t.prisma.openItem.findMany({ where: { tenantId: co.id, side: 'P', partyId: vendor }, orderBy: { createdAt: 'asc' } });
      expect(items.map((i) => [i.status, Number(i.settledAmount)])).toEqual([['SETTLED', 944], ['OPEN', 56]]);
      payment = a.body;
    });

    it('a stale rowVersion is refused and cancel needs a reason; cancel reverses the posting and the bills owe again', async () => {
      expect((await api(approver).post(`/accounts/payments/${payment.id}/cancel`, { rowVersion: payment.rowVersion - 1, reason: 'x' })).status).toBe(409);
      expect((await act(approver, '/accounts/payments', payment, 'cancel')).body.code).toBe('REASON_REQUIRED');
      const c = await act(approver, '/accounts/payments', payment, 'cancel', { reason: 'Sample: cheque returned' });
      expect(c.status).toBe(200);
      expect(c.body.status).toBe('CN');
      expect(await t.prisma.ledgerEntry.count({ where: { voucherId: payment.voucherId, reversesId: { not: null } } })).toBe(2);
      // Every ledger the payment touched nets to zero once reversed.
      const byLedger = await t.prisma.ledgerEntry.groupBy({ by: ['ledgerId'], where: { voucherId: payment.voucherId }, _sum: { debit: true, credit: true } });
      expect(byLedger.every((l) => Number(l._sum.debit) === Number(l._sum.credit))).toBe(true);
      const items = await t.prisma.openItem.findMany({ where: { tenantId: co.id, side: 'P', partyId: vendor }, orderBy: { createdAt: 'asc' } });
      expect(items.map((i) => [i.status, Number(i.settledAmount)])).toEqual([['OPEN', 0], ['OPEN', 0]]);
      expect(await t.prisma.allocation.count({ where: { paymentId: payment.id, status: 'RELEASED' } })).toBe(2);
    });

    it('a payment with TDS pays the net and leaves an advance allocated later', async () => {
      const d = await api(accounts).post('/accounts/payments', { docDate: '2026-07-22', partyId: vendor, ledgerId: bank, amount: 2000, tdsSectionId: section194c, allocations: [] });
      expect(d.body).toMatchObject({ tdsAmount: '20', netAmount: '1980', advance: '2000.00' });
      const a = await act(approver, '/accounts/payments', (await act(accounts, '/accounts/payments', d.body, 'submit')).body, 'approve');
      expect(a.body.status).toBe('AU');
      const al = await act(accounts, '/accounts/payments', a.body, 'allocate');
      expect(al.status).toBe(200);
      expect(al.body).toMatchObject({ allocatedAmount: '1529', advance: '471.00' });
      const o = await api(accounts).get(`/accounts/vendor-outstanding?partyId=${vendor}`);
      expect(o.body.items[0]).toMatchObject({ outstanding: 0, advance: 471, net: -471 });
    });
  });

  describe('debit note', () => {
    it('against a bill: reverses purchase and input GST, settles what the bill owes, cancel gives it back', async () => {
      const b = await postBill(billBody('INV-905', [{ grnLineId: grnLine2, qty: 0.5 }], { tdsSectionId: null }));
      expect(b.netPayable).toBe('59');
      const src = await api(accounts).get(`/accounts/notes/sources/DEBIT/${b.id}`);
      expect(src.body.lines[0]).toMatchObject({ room: 0.5 });
      expect((await api(accounts).post('/accounts/notes', { kind: 'DEBIT', docDate: '2026-07-25', sourceId: b.id, lines: [{ sourceLineId: src.body.lines[0].id, qty: 1 }] })).body.code).toBe('NOTE_QTY_ABOVE_SOURCE');
      const d = await api(accounts).post('/accounts/notes', { kind: 'DEBIT', docDate: '2026-07-25', sourceId: b.id, noteReason: 'SHORT_SUPPLY', lines: [{ sourceLineId: src.body.lines[0].id, qty: 0.25 }] });
      expect(d.status).toBe(201);
      expect(d.body).toMatchObject({ basic: '25', taxTotal: '4.5', total: '29.5' });
      const a = await act(approver, '/accounts/notes', (await act(accounts, '/accounts/notes', d.body, 'submit')).body, 'approve');
      expect(a.body).toMatchObject({ status: 'AU', adjustedAmount: '29.5', unadjusted: '0.00' });
      expect(a.body.docNo).toMatch(/DN/);
      expect(await balanced(a.body.voucherId)).toBe(true);
      const item = await t.prisma.openItem.findFirstOrThrow({ where: { tenantId: co.id, docType: 'acc.vendor_bill', docId: b.id } });
      expect(Number(item.settledAmount)).toBe(29.5);
      // The bill cannot be cancelled while the note adjusts it.
      expect((await act(approver, '/accounts/vendor-bills', b, 'cancel', { reason: 'Sample' })).body.code).toBe('BILL_SETTLED');
      const c = await act(approver, '/accounts/notes', a.body, 'cancel', { reason: 'Sample: raised in error' });
      expect(c.body.status).toBe('CN');
      expect(Number((await t.prisma.openItem.findUniqueOrThrow({ where: { id: item.id } })).settledAmount)).toBe(0);
      const s = await api(accounts).get(`/accounts/bill-settlement?partyId=${vendor}`);
      expect(s.status).toBe(200);
      expect(s.body.items.find((r: Doc) => r.billNo === 'INV-905')).toMatchObject({ amount: 59, noted: 0, outstanding: 59 });
    });
  });

  describe('opening balances', () => {
    let ob: Doc;

    it('ledger balances and open bills balance against the suspense ledger; approval posts them and locks the entry', async () => {
      const cash = (await t.prisma.ledger.findFirstOrThrow({ where: { tenantId: co.id, code: 'CASH' } })).id;
      const d = await api(accounts).post('/accounts/opening-balances', {
        lines: [
          { ledgerId: cash, debit: 5000, credit: 0 },
          { ledgerId: cash, partyId: customer, refNo: 'OLD-INV-1', refDate: '2026-02-01', dueDate: '2026-03-01', debit: 1200, credit: 0 },
          { ledgerId: cash, partyId: vendor2, refNo: 'OLD-BILL-1', refDate: '2026-02-10', dueDate: '2026-03-10', debit: 0, credit: 700 },
        ],
      });
      expect(d.status).toBe(201);
      expect(d.body).toMatchObject({ totalDebit: '6200', totalCredit: '700', suspense: '5500', docDate: '2026-04-01T00:00:00.000Z' });
      expect((await api(accounts).post('/accounts/opening-balances', { lines: [{ ledgerId: cash, debit: 1, credit: 0 }] })).body.code).toBe('OPENING_EXISTS');
      expect((await api(accounts).put(`/accounts/opening-balances/${d.body.id}`, { lines: [{ ledgerId: cash, partyId: customer, refNo: 'X', debit: 0, credit: 5 }], rowVersion: d.body.rowVersion })).body.code).toBe('OPENING_PARTY_SIDE');
      const a = await act(approver, '/accounts/opening-balances', (await act(accounts, '/accounts/opening-balances', d.body, 'submit')).body, 'approve');
      expect(a.status).toBe(200);
      expect(a.body).toMatchObject({ status: 'AU', locked: true });
      expect(await balanced(a.body.voucherId)).toBe(true);
      const items = await t.prisma.openItem.findMany({ where: { tenantId: co.id, docType: 'acc.opening_balance' }, orderBy: { side: 'asc' } });
      expect(items.map((i) => [i.side, i.docNo, Number(i.amount)])).toEqual([['P', 'OLD-BILL-1', 700], ['R', 'OLD-INV-1', 1200]]);
      ob = a.body;
    });

    it('is locked: no edit or cancel, and the database refuses a change', async () => {
      const cash = (await t.prisma.ledger.findFirstOrThrow({ where: { tenantId: co.id, code: 'CASH' } })).id;
      expect((await api(accounts).put(`/accounts/opening-balances/${ob.id}`, { lines: [{ ledgerId: cash, debit: 1, credit: 0 }], rowVersion: ob.rowVersion })).body.code).toBe('INVALID_STATUS');
      expect((await act(accounts, '/accounts/opening-balances', ob, 'cancel', { reason: 'Sample' })).body.code).toBe('INVALID_STATUS');
      await expect(t.prisma.openingBalance.update({ where: { id: ob.id }, data: { remarks: 'changed' } })).rejects.toThrow(/locked/);
      await expect(t.prisma.openingBalanceLine.deleteMany({ where: { openingId: ob.id } })).rejects.toThrow(/locked/);
    });

    it('a vendor\'s opening bill is paid like any bill', async () => {
      const open = await api(accounts).get(`/accounts/payments/open-items?partyId=${vendor2}`);
      expect(open.body.items).toHaveLength(1);
      expect(open.body.items[0]).toMatchObject({ docNo: 'OLD-BILL-1', outstanding: '700.00' });
      const ag = await api(accounts).get(`/accounts/payables-ageing?asOf=2026-07-01&partyId=${vendor2}`);
      expect(ag.body.items[0]).toMatchObject({ outstanding: 700, overdue: 700 });
      expect((await api(accounts).get('/accounts/payables-ageing/export')).status).toBe(200);
      const led = await api(accounts).get(`/accounts/vendor-ledger?partyId=${vendor2}`);
      expect(led.status).toBe(200);
      // 4c-2: the opening balance voucher is the ledger's opening (as in the Trial Balance), not a credit of the period.
      expect(led.body.summary).toMatchObject({ openingBalance: -700, totalDebit: 0, totalCredit: 0, closingBalance: -700 });
    });
  });

  describe('credit clients at Invoice Clearance', () => {
    it('an overdue open bill is a hard stop; only the override passes it', async () => {
      // The customer's opening bill was due 2026-03-01: overdue.
      const pump = (await t.prisma.item.create({ data: { tenantId: co.id, code: 'PAY-PUMP', name: 'Sample Pump', uomId: co.uomId, hsnId: (await t.prisma.item.findUniqueOrThrow({ where: { id: item } })).hsnId, salesRate: 1000 } })).id;
      const ordHead = await makeRole(t.prisma, co.id, ['ord.order.view', 'ord.order.approve'], { name: 'Order approver' });
      const ordApprover = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [ordHead], 'ordapprover'))).accessToken;
      const control = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.order_control], 'control'))).accessToken;
      const rel = await makeRole(t.prisma, co.id, ['ord.order.view', 'ord.invoice_clearance.view', 'ord.invoice_clearance.approve'], { name: 'Release' });
      const releaser = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [rel], 'releaser'))).accessToken;
      const o = await api(admin).post('/orders', { docDate: '2026-07-01', deliveryDate: '2026-09-15', partyId: customer, poNo: 'PO-CR-1', poDate: '2026-06-28', orderType: 'PR_STD', creditDays: 30, lines: [{ itemId: pump, qty: 1, listRate: 1000 }] });
      expect(o.status).toBe(201);
      const a = (await api(ordApprover).post(`/orders/${o.body.id}/approve`, { rowVersion: o.body.rowVersion })).body;
      expect((await api(control).post(`/orders/${a.id}/clear`, { rowVersion: a.rowVersion, paymentTermsConfirmed: true, advanceReceived: 0, confirmedAmount: Number(a.grandTotal) })).status).toBe(200);
      const r = await t.prisma.invoiceClearance.findUniqueOrThrow({ where: { orderId: o.body.id } });
      const refused = await api(releaser).post(`/orders/invoice-clearance/${r.id}/release`, { rowVersion: r.rowVersion });
      expect(refused.body.code).toBe('CREDIT_OVERDUE');
      const row = (await api(releaser).get(`/orders/invoice-clearance/${r.id}`)).body;
      expect(row.credit).toMatchObject({ overdueBills: 1, overdue: 1200, outstanding: 1200, creditLimit: null });
      // Over the credit limit too, once set.
      await t.prisma.party.update({ where: { id: customer }, data: { creditLimit: 1500 } });
      expect((await api(releaser).get(`/orders/invoice-clearance/${r.id}`)).body.credit).toMatchObject({ creditLimit: 1500, orderPending: 1180 });
      const ov = await api(admin2).post(`/orders/invoice-clearance/${r.id}/override`, { rowVersion: r.rowVersion, reason: 'Sample: owner cleared the old bill by phone' });
      expect(ov.status).toBe(200);
      expect(ov.body).toMatchObject({ status: 'OVERRIDDEN', override: true });
      expect(await t.prisma.overrideLog.count({ where: { tenantId: co.id, rule: 'invoice_clearance', entityId: o.body.id } })).toBe(1);
    });
  });

  describe('scope and isolation', () => {
    it('another branch, another company and a role without the key see nothing', async () => {
      const b = await t.prisma.vendorBill.findFirstOrThrow({ where: { tenantId: co.id, status: 'AU' } });
      expect((await api(accounts).get(`/accounts/vendor-bills/${b.id}`)).status).toBe(200);
      expect((await api(accounts, 'B2').get(`/accounts/vendor-bills/${b.id}`)).status).toBe(404);
      expect((await api(accounts, 'B2').get('/accounts/vendor-bills')).body.total).toBe(0);
      const other = await makeTenant(t.prisma, 'Other Co');
      const stranger = (await signIn(t, other.code, other.admin)).accessToken;
      for (const p of [`/accounts/vendor-bills/${b.id}`, `/accounts/payments/${(await t.prisma.payment.findFirstOrThrow({ where: { tenantId: co.id } })).id}`, `/accounts/opening-balances/${(await t.prisma.openingBalance.findFirstOrThrow({ where: { tenantId: co.id } })).id}`]) {
        expect((await api(stranger).get(p)).status).toBe(404);
      }
      expect((await api(stranger).get('/accounts/vendor-outstanding')).body.items).toEqual([]);
      expect((await api(stranger).post('/accounts/vendor-bills', billBody('INV-X', [{ grnLineId: grnLine, qty: 1 }]))).status).toBeGreaterThanOrEqual(400);
      const billing = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.billing], 'billing'))).accessToken;
      for (const p of ['/accounts/vendor-bills', '/accounts/payments', '/accounts/notes', '/accounts/opening-balances', '/accounts/vendor-outstanding', '/accounts/tds-sections']) expect((await api(billing).get(p)).status).toBe(403);
    });
  });

  /**
   * Maker-checker on reject (same rule as approve): the user who entered and submitted a document cannot reject it
   * (403 MAKER_CHECKER, audited REJECT_REFUSED outside the transaction); they can still cancel it with a reason.
   * admin2 holds every key and works in both branches, so the permission guard never answers for the rule.
   */
  describe('maker cannot reject', () => {
    const makerCannotReject = async (path: string, d: Doc, opts: { branch?: string; submit?: boolean; cancel?: boolean } = {}) => {
      const a = api(admin2, opts.branch);
      const s: Doc = opts.submit === false ? d : (await a.post(`${path}/${d.id}/submit`, { rowVersion: d.rowVersion })).body;
      const r = await a.post(`${path}/${s.id}/reject`, { rowVersion: s.rowVersion, reason: 'Sample: own entry' });
      expect(r.status).toBe(403);
      expect(r.body).toMatchObject({ code: 'MAKER_CHECKER', message: expect.stringMatching(/^You entered this .+, so another user must reject it$/) });
      expect(await t.prisma.auditLog.count({ where: { entityId: s.id, action: 'REJECT_REFUSED' } })).toBe(1);
      if (opts.cancel !== false) expect((await a.post(`${path}/${s.id}/cancel`, { rowVersion: s.rowVersion, reason: 'Sample: entered in error' })).body.status).toBe('CN');
    };

    it('vendor bill', async () => {
      const d = await api(admin2).post('/accounts/vendor-bills', billBody('INV-990', [{ grnLineId: grnLine2, qty: 0.1 }]));
      expect(d.status).toBe(201);
      await makerCannotReject('/accounts/vendor-bills', d.body);
    });

    it('vendor payment', async () => {
      const d = await api(admin2).post('/accounts/payments', { docDate: '2026-07-20', partyId: vendor, ledgerId: bank, amount: 10, allocations: [] });
      expect(d.status).toBe(201);
      await makerCannotReject('/accounts/payments', d.body);
    });

    it('debit note', async () => {
      const b = await postBill(billBody('INV-991', [{ grnLineId: grnLine2, qty: 0.1 }], { tdsSectionId: null }));
      const src = await api(admin2).get(`/accounts/notes/sources/DEBIT/${b.id}`);
      const d = await api(admin2).post('/accounts/notes', { kind: 'DEBIT', docDate: '2026-07-25', sourceId: b.id, noteReason: 'SHORT_SUPPLY', lines: [{ sourceLineId: src.body.lines[0].id, qty: 0.05 }] });
      expect(d.status).toBe(201);
      await makerCannotReject('/accounts/notes', d.body);
    });

    it('opening balance entry (second branch: one live entry per branch and year)', async () => {
      const cash = (await t.prisma.ledger.findFirstOrThrow({ where: { tenantId: co.id, code: 'CASH' } })).id;
      const d = await api(admin2, 'B2').post('/accounts/opening-balances', { lines: [{ ledgerId: cash, debit: 100, credit: 0 }] });
      expect(d.status).toBe(201);
      await makerCannotReject('/accounts/opening-balances', d.body, { branch: 'B2' });
    });

    it('TDS rate (submitted on saving; no cancel step)', async () => {
      const d = await api(admin2).post('/accounts/tds-sections', { code: '194H', name: 'Sample commission', ratePct: 5, effectiveFrom: '2026-04-01' });
      expect(d.status).toBe(201);
      await makerCannotReject('/accounts/tds-sections', d.body, { submit: false, cancel: false });
    });
  });
});
