import { bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';
import { tds26qFields } from '@erp/shared';

/**
 * Phase 4c-1: expense and service vendor bills without a GRN (expense head, SAC tax, TDS, posting to the expense
 * ledger, payable open item; the three-way match stays for GRN lines on the same bill), a debit note's leftover applied
 * to another bill (allocation rows, rowVersion, audit, released on cancel), TDS challans (entered with a BSR code,
 * unique, rowVersion, deactivated with a reason) and the TDS return (deductions matched to challans, totals agree
 * with the TDS report, export). Tenant isolation, branch scope, stale rowVersion and maker-checker. The credit note
 * e-invoice is in dispatch-einvoice.e2e-spec.ts (it needs the GSP set-up there). Sample data only.
 */
describe('Accounts 4c-1: expense bills, note leftovers, TDS challans and return (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let admin: string;
  let accounts: string;
  let approver: string;
  let self: string;
  let sales: string;
  let vendor: string;
  let freight: string;
  let rent: string;
  let sac: string;
  let bank: string;
  let po: { id: string };
  let grnLine: string;
  let section194c: string;
  let expenseBill: Doc;
  let goodsBill: Doc;
  let note: Doc;
  let challan: Doc;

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
  const posted = async (path: string, d: Doc): Promise<Doc> => {
    const s = await act(accounts, path, d, 'submit');
    expect(s.status).toBe(200);
    const a = await act(approver, path, s.body, 'approve');
    expect(a.status).toBe(200);
    expect(a.body.status).toBe('AU');
    return a.body;
  };
  const freightLine = (over: Record<string, unknown> = {}) => ({ kind: 'EXPENSE', ledgerId: freight, description: 'Sample freight inward', hsnId: sac, qty: 1, rate: 2000, ...over });
  const expenseBody = (billNo: string, lines: object[], over: Record<string, unknown> = {}) => ({ docDate: '2026-07-10', vendorId: vendor, billNo, billDate: '2026-07-08', lines, ...over });

  beforeAll(async () => {
    t = await createTestApp();
    co = await makeTenant(t.prisma, 'Expense Bills Co');
    const gujarat = (await t.prisma.state.findFirstOrThrow({ where: { tenantId: co.id, gstStateCode: '24' } })).id;
    await t.prisma.branch.update({ where: { id: co.branchId }, data: { stateId: gujarat, gstin: '24AAACS1234F1Z5' } });
    await t.prisma.branch.create({ data: { tenantId: co.id, code: 'B2', name: 'Second Branch', stateId: gujarat } });
    admin = (await signIn(t, co.code, co.admin)).accessToken;
    accounts = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.accounts], 'accounts'))).accessToken;
    sales = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.sales], 'sales'))).accessToken;
    const head = await makeRole(t.prisma, co.id, [
      'acc.vendor_bill.view', 'acc.vendor_bill.approve', 'acc.vendor_bill.cancel', 'acc.payment.view', 'acc.payment.approve', 'acc.note.view', 'acc.note.approve', 'acc.note.cancel',
      'acc.tds_section.view', 'acc.tds_section.approve',
    ], { name: 'Accounts head' });
    approver = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [head], 'approver'))).accessToken;
    const both = await makeRole(t.prisma, co.id, ['acc.vendor_bill.view', 'acc.vendor_bill.create', 'acc.vendor_bill.edit', 'acc.vendor_bill.approve'], { name: 'Bills both' });
    self = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [both], 'self'))).accessToken;

    const tax18 = await t.prisma.tax.findFirstOrThrow({ where: { tenantId: co.id, rate: 18 } });
    const hsn = await t.prisma.hsn.create({ data: { tenantId: co.id, code: '73181500', description: 'Sample bolts', taxId: tax18.id } });
    await t.prisma.hsnRate.create({ data: { tenantId: co.id, hsnId: hsn.id, taxId: tax18.id, effectiveFrom: new Date('2025-01-01') } });
    sac = (await t.prisma.hsn.create({ data: { tenantId: co.id, code: '996511', description: 'Sample road freight service', taxId: tax18.id } })).id;
    await t.prisma.hsnRate.create({ data: { tenantId: co.id, hsnId: sac, taxId: tax18.id, effectiveFrom: new Date('2025-01-01') } });
    const item = (await t.prisma.item.create({ data: { tenantId: co.id, code: 'EXP-BOLT', name: 'Sample Bolt', uomId: co.uomId, hsnId: hsn.id, purchaseRate: 100 } })).id;
    freight = (await t.prisma.ledger.create({ data: { tenantId: co.id, code: 'FREIGHT-IN', name: 'Sample freight inward', group: 'EXPENSE' } })).id;
    rent = (await t.prisma.ledger.create({ data: { tenantId: co.id, code: 'RENT', name: 'Sample rent', group: 'EXPENSE' } })).id;
    bank = (await t.prisma.ledger.findFirstOrThrow({ where: { tenantId: co.id, code: 'BANK' } })).id;
    const v = await api(admin).post('/masters/parties', { code: 'V-EXP', name: 'Sample Transporter', type: 'VENDOR', stateId: gujarat, pan: 'AAAPT1234C' });
    expect(v.status).toBe(201);
    vendor = v.body.id;

    const sec = await api(accounts).post('/accounts/tds-sections', { code: '194C', name: 'Sample contractors', ratePct: 1, effectiveFrom: '2026-04-01' });
    section194c = (await act(approver, '/accounts/tds-sections', sec.body, 'approve')).body.id;

    // A PO of 10 at 100 (18% GST) and a GRN of 10, of which QC accepted 8.
    const godown = await t.prisma.godown.create({ data: { tenantId: co.id, branchId: co.branchId, code: 'MAIN', name: 'Main store' } });
    const p = await t.prisma.purchaseOrder.create({
      data: {
        tenantId: co.id, branchId: co.branchId, fyCode: '2627', docNo: 'PO/SAMPLE/EXP', docDate: new Date('2026-06-01'), vendorId: vendor, status: 'AU',
        lines: { create: [{ tenantId: co.id, seq: 1, itemId: item, uomId: co.uomId, hsnId: hsn.id, qty: 10, grnQty: 10, rate: 100, netRate: 100, amount: 1000, gstRate: 18 }] },
      },
      include: { lines: true },
    });
    po = { id: p.id };
    const grnVt = await t.prisma.voucherType.findFirstOrThrow({ where: { tenantId: co.id, code: 'GRN' } });
    const g = await t.prisma.grn.create({
      data: {
        tenantId: co.id, branchId: co.branchId, fyCode: '2627', docNo: 'GRN/SAMPLE/EXP', docDate: new Date('2026-06-20'), voucherTypeId: grnVt.id, vendorId: vendor, godownId: godown.id, poId: p.id, status: 'AU',
        lines: { create: [{ tenantId: co.id, seq: 1, itemId: item, uomId: co.uomId, receivedQty: 10, qty: 10, rate: 100, amount: 1000, poLineId: p.lines[0].id, qcAcceptedQty: 8, qcRejectedQty: 2 }] },
      },
      include: { lines: true },
    });
    grnLine = g.lines[0].id;
  });
  afterAll(() => t.close());

  describe('expense and service bills', () => {
    it('books freight to its expense ledger with SAC tax and TDS, without a GRN; posted by another user', async () => {
      const d = await api(accounts).post('/accounts/vendor-bills', expenseBody('FRT-101', [freightLine()], { tdsSectionId: section194c }));
      expect(d.status).toBe(201);
      expect(d.body).toMatchObject({ kind: 'EXPENSE', matchStatus: 'MATCHED', grnId: null });
      expect([d.body.basic, d.body.taxTotal, d.body.billTotal, d.body.tdsAmount, d.body.netPayable].map(Number)).toEqual([2000, 360, 2360, 20, 2340]);
      expect(d.body.lines[0]).toMatchObject({ kind: 'EXPENSE', itemId: null, grnLineId: null, description: 'Sample freight inward', ledger: { code: 'FREIGHT-IN' } });
      expenseBill = await posted('/accounts/vendor-bills', d.body);
      expect(expenseBill.docNo).toMatch(/PB/);
      expect(await balanced(expenseBill.voucherId)).toBe(true);
      const entries = await t.prisma.ledgerEntry.findMany({ where: { voucherId: expenseBill.voucherId }, include: { ledger: { select: { code: true } } } });
      expect(Number(entries.find((e) => e.ledger.code === 'FREIGHT-IN')?.debit)).toBe(2000);
      expect(entries.some((e) => e.ledger.code === 'PURCHASE')).toBe(false);
      const item = await t.prisma.openItem.findFirstOrThrow({ where: { tenantId: co.id, docType: 'acc.vendor_bill', docId: expenseBill.id } });
      expect(item).toMatchObject({ side: 'P', status: 'OPEN' });
      expect(Number(item.amount)).toBe(2340);
      expect(Number((await t.prisma.grnLine.findUniqueOrThrow({ where: { id: grnLine } })).billedQty)).toBe(0);
      expect((await api(accounts).get('/accounts/vendor-bills?kind=EXPENSE')).body.items.map((b: Doc) => b.id)).toEqual([expenseBill.id]);
    });

    it('refuses an expense line with an item or GRN line, a control or party ledger as head, a taxable line without SAC and a missing rate', async () => {
      const code = async (lines: object[]) => (await api(accounts).post('/accounts/vendor-bills', expenseBody(`BAD-${Math.random().toString(36).slice(2, 8)}`, lines))).body.code;
      expect(await code([freightLine({ grnLineId: grnLine })])).toBe('EXPENSE_LINE_NO_ITEM');
      expect(await code([freightLine({ ledgerId: bank })])).toBe('EXPENSE_LEDGER');
      const vendorLedger = (await t.prisma.ledger.findFirstOrThrow({ where: { tenantId: co.id, partyId: vendor } })).id;
      expect(await code([freightLine({ ledgerId: vendorLedger })])).toBe('EXPENSE_LEDGER');
      expect(await code([{ kind: 'GRN', qty: 1 }])).toBe('GRN_LINE_REQUIRED');
      expect(await code([freightLine({ hsnId: undefined })])).toBe('HSN_REQUIRED');
      expect(await code([freightLine({ rate: undefined })])).toBe('RATE_REQUIRED');
      expect(await code([freightLine({ description: undefined })])).toBe('EXPENSE_DESCRIPTION_REQUIRED');
      // Rent outside GST: no SAC needed when the category says so.
      const r = await api(accounts).post('/accounts/vendor-bills', expenseBody('RENT-07', [{ kind: 'EXPENSE', ledgerId: rent, description: 'Sample godown rent July', taxCategory: 'NON_GST', qty: 1, rate: 15000 }]));
      expect(r.status).toBe(201);
      expect([r.body.taxTotal, r.body.billTotal].map(Number)).toEqual([0, 15000]);
    });

    it('a goods bill may carry freight; the three-way match still holds for its GRN line; a stale rowVersion is refused', async () => {
      const lines = (qty: number) => [{ grnLineId: grnLine, qty }, freightLine({ rate: 500 })];
      const d = await api(accounts).post('/accounts/vendor-bills', expenseBody('INV-G1', lines(10), { poId: po.id, tdsSectionId: null }));
      expect(d.status).toBe(201);
      expect(d.body).toMatchObject({ kind: 'GOODS', matchStatus: 'MISMATCH' });
      expect((await act(accounts, '/accounts/vendor-bills', d.body, 'submit')).body.code).toBe('MATCH_FAILED');
      const fresh = (await api(accounts).get(`/accounts/vendor-bills/${d.body.id}`)).body;
      expect((await api(accounts).put(`/accounts/vendor-bills/${d.body.id}`, { ...expenseBody('INV-G1', lines(8), { poId: po.id, tdsSectionId: null }), rowVersion: fresh.rowVersion - 1 })).status).toBe(409);
      const u = await api(accounts).put(`/accounts/vendor-bills/${d.body.id}`, { ...expenseBody('INV-G1', lines(8), { poId: po.id, tdsSectionId: null }), rowVersion: fresh.rowVersion });
      expect(u.status).toBe(200);
      expect(u.body.matchStatus).toBe('MATCHED');
      expect(Number(u.body.billTotal)).toBe(1534);
      goodsBill = await posted('/accounts/vendor-bills', u.body);
      const entries = await t.prisma.ledgerEntry.findMany({ where: { voucherId: goodsBill.voucherId }, include: { ledger: { select: { code: true } } } });
      expect(Number(entries.find((e) => e.ledger.code === 'PURCHASE')?.debit)).toBe(800);
      expect(Number(entries.find((e) => e.ledger.code === 'FREIGHT-IN')?.debit)).toBe(500);
      expect(await balanced(goodsBill.voucherId)).toBe(true);
      expect(Number((await t.prisma.grnLine.findUniqueOrThrow({ where: { id: grnLine } })).billedQty)).toBe(8);
    });

    it('maker-checker: the entry user cannot approve their own expense bill', async () => {
      const d = await api(self).post('/accounts/vendor-bills', expenseBody('FRT-SELF', [freightLine()]));
      expect(d.status).toBe(201);
      const s = await act(self, '/accounts/vendor-bills', d.body, 'submit');
      expect((await act(self, '/accounts/vendor-bills', s.body, 'approve')).body.code).toBe('MAKER_CHECKER');
    });

    it('branch and company scope', async () => {
      expect((await api(accounts, 'B2').get(`/accounts/vendor-bills/${expenseBill.id}`)).status).toBe(404);
      expect((await api(accounts, 'B2').get('/accounts/vendor-bills?kind=EXPENSE')).body.total).toBe(0);
      const other = await makeTenant(t.prisma, 'Other Expense Co');
      const o = (await signIn(t, other.code, other.admin)).accessToken;
      expect((await api(o).get(`/accounts/vendor-bills/${expenseBill.id}`)).status).toBe(404);
      expect((await api(o).post('/accounts/vendor-bills', expenseBody('X-1', [freightLine()]))).status).toBe(404); // the vendor is not theirs
    });
  });

  describe("a debit note's leftover applied to another bill", () => {
    it('a note on a paid bill stays unadjusted; only a posted note is applied', async () => {
      const open = await t.prisma.openItem.findFirstOrThrow({ where: { tenantId: co.id, docType: 'acc.vendor_bill', docId: goodsBill.id } });
      const pay = await api(accounts).post('/accounts/payments', { docDate: '2026-07-20', partyId: vendor, ledgerId: bank, amount: 1534, allocations: [{ openItemId: open.id, amount: 1534 }] });
      expect(pay.status).toBe(201);
      await posted('/accounts/payments', pay.body);
      const src = await api(accounts).get(`/accounts/notes/sources/DEBIT/${goodsBill.id}`);
      expect(src.body.lines).toHaveLength(1); // the freight line is not a note's source line
      const d = await api(accounts).post('/accounts/notes', { kind: 'DEBIT', docDate: '2026-07-25', sourceId: goodsBill.id, noteReason: 'SHORT_SUPPLY', lines: [{ sourceLineId: src.body.lines[0].id, qty: 2 }] });
      expect(d.status).toBe(201);
      expect(Number(d.body.total)).toBe(236);
      expect((await api(accounts).post(`/accounts/notes/${d.body.id}/apply`, { rowVersion: d.body.rowVersion })).body.code).toBe('INVALID_STATUS');
      note = await posted('/accounts/notes', d.body);
      expect(Number(note.adjustedAmount)).toBe(0);
      expect(note.unadjusted).toBe('236.00');
    });

    it('applies the leftover to the open expense bill: allocation rows, rowVersion, audit; never above what is left', async () => {
      const target = await t.prisma.openItem.findFirstOrThrow({ where: { tenantId: co.id, docType: 'acc.vendor_bill', docId: expenseBill.id } });
      const can = await api(accounts).get(`/accounts/notes/${note.id}/applicable`);
      expect(can.status).toBe(200);
      expect(can.body.items.map((i: Doc) => i.id)).toContain(target.id);
      expect(can.body.unadjusted).toBe('236.00');
      expect((await api(accounts).post(`/accounts/notes/${note.id}/apply`, { rowVersion: note.rowVersion - 1, allocations: [{ openItemId: target.id, amount: 100 }] })).status).toBe(409);
      expect((await api(accounts).post(`/accounts/notes/${note.id}/apply`, { rowVersion: note.rowVersion, allocations: [{ openItemId: target.id, amount: 300 }] })).body.code).toBe('OVER_ALLOCATED');
      expect((await api(accounts, 'B2').post(`/accounts/notes/${note.id}/apply`, { rowVersion: note.rowVersion, allocations: [{ openItemId: target.id, amount: 100 }] })).status).toBe(404);
      const a = await api(accounts).post(`/accounts/notes/${note.id}/apply`, { rowVersion: note.rowVersion, allocations: [{ openItemId: target.id, amount: 100 }] });
      expect(a.status).toBe(200);
      expect(Number(a.body.adjustedAmount)).toBe(100);
      expect(a.body.unadjusted).toBe('136.00');
      // Left out: the rest goes oldest bill first.
      const b = await api(accounts).post(`/accounts/notes/${note.id}/apply`, { rowVersion: a.body.rowVersion });
      expect(b.status).toBe(200);
      expect(b.body.unadjusted).toBe('0.00');
      expect((await api(accounts).post(`/accounts/notes/${note.id}/apply`, { rowVersion: b.body.rowVersion })).body.code).toBe('NOTHING_TO_ALLOCATE');
      expect(Number((await t.prisma.openItem.findUniqueOrThrow({ where: { id: target.id } })).settledAmount)).toBe(236);
      expect(await t.prisma.allocation.count({ where: { noteId: note.id, openItemId: target.id, status: 'ACTIVE' } })).toBe(2);
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, entityId: note.id, action: 'ALLOCATE' } })).toBe(2);
      // The bill-wise settlement shows the note against the expense bill; its totals agree with the open items.
      const s = await api(accounts).get(`/accounts/bill-settlement?partyId=${vendor}`);
      const row = s.body.items.find((r: Doc) => r.billNo === 'FRT-101');
      expect(row).toMatchObject({ amount: 2340, noted: 236, outstanding: 2104 });
      expect(s.body.summary.outstanding).toBe(s.body.items.reduce((x: number, r: Doc) => x + r.outstanding, 0));
      note = b.body;
    });

    it('cancelling the note releases what it settled on every bill', async () => {
      const c = await act(approver, '/accounts/notes', note, 'cancel', { reason: 'Sample: raised in error' });
      expect(c.status).toBe(200);
      const target = await t.prisma.openItem.findFirstOrThrow({ where: { tenantId: co.id, docType: 'acc.vendor_bill', docId: expenseBill.id } });
      expect(Number(target.settledAmount)).toBe(0);
      expect(await t.prisma.allocation.count({ where: { noteId: note.id, status: 'RELEASED' } })).toBe(2);
    });
  });

  describe('TDS challans and the TDS return', () => {
    const body = (over: Record<string, unknown> = {}) => ({
      sectionCode: '194c', periodFrom: '2026-07-01', periodTo: '2026-07-31', challanNo: '00051', challanDate: '2026-08-05', bsrCode: '0510308', paidOn: '2026-08-05', tdsAmount: 20, ...over,
    });

    it('a challan is entered with its BSR code, once, and changed with the current rowVersion', async () => {
      expect((await api(accounts).post('/accounts/tds-challans', body({ bsrCode: '05103' }))).body.code).toBe('BSR_CODE');
      expect((await api(accounts).post('/accounts/tds-challans', body({ sectionCode: '194Z' }))).body.code).toBe('TDS_SECTION_UNKNOWN');
      expect((await api(accounts).post('/accounts/tds-challans', body({ periodTo: '2026-06-30' }))).body.code).toBe('INVALID_DATES');
      const d = await api(accounts).post('/accounts/tds-challans', body());
      expect(d.status).toBe(201);
      expect(d.body).toMatchObject({ sectionCode: '194C', challanNo: '00051', bsrCode: '0510308', isActive: true });
      expect(Number(d.body.total)).toBe(20);
      expect((await api(accounts).post('/accounts/tds-challans', body())).body.code).toBe('DUPLICATE_CHALLAN');
      expect((await api(accounts).put(`/accounts/tds-challans/${d.body.id}`, { ...body({ interest: 1.5 }), rowVersion: d.body.rowVersion - 1 })).status).toBe(409);
      const u = await api(accounts).put(`/accounts/tds-challans/${d.body.id}`, { ...body({ interest: 1.5 }), rowVersion: d.body.rowVersion });
      expect(u.status).toBe(200);
      expect(Number(u.body.total)).toBe(21.5);
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, entityId: d.body.id, action: { in: ['CREATE', 'UPDATE'] } } })).toBe(2);
      challan = u.body;
    });

    it('the return matches each deduction to its challan; its totals agree with the TDS report; it exports', async () => {
      const q = 'from=2026-04-01&to=2027-03-31';
      const r = await api(accounts).get(`/accounts/tds-return?${q}`);
      expect(r.status).toBe(200);
      const report = await api(accounts).get(`/accounts/tds-report?${q}`);
      expect(r.body.summary.totals.deducted).toBe(report.body.summary.tds);
      expect(r.body.total).toBe(report.body.total);
      const row = r.body.items.find((x: Doc) => x.docId === expenseBill.id);
      expect(row).toMatchObject({ sectionCode: '194C', tds: 20, challanNo: '00051', bsrCode: '0510308', challanDate: '2026-08-05' });
      expect(r.body.summary.sections.find((s: Doc) => s.sectionCode === '194C')).toMatchObject({ deducted: 20, deposited: 20, difference: 0, challans: 1 });
      const x = await api(accounts).get(`/accounts/tds-return/export?${q}`);
      expect(x.status).toBe(200);
      expect(x.headers['content-type']).toMatch(/spreadsheetml/);
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, entity: 'tds-return', action: 'EXPORT' } })).toBe(1);
    });

    it('the 26Q text file: refused until the deductor is described, then a challan record and its deductee record; audited, scoped', async () => {
      const check = (token = accounts, branch?: string, quarter = 'Q2') => api(token, branch).get(`/accounts/tds-return/26q/check?quarter=${quarter}`);
      const before = await check();
      expect(before.status).toBe(200);
      expect(before.body).toMatchObject({ ready: false, counts: { challans: 0, deductees: 0 } });
      expect(before.body.problems.join(' ')).toMatch(/give the TAN of the deductor/);
      expect((await api(accounts).get('/accounts/tds-return/26q?quarter=Q2')).body.code).toBe('TDS_RETURN_NOT_READY');
      expect((await check(accounts, undefined, 'Q9')).status).toBe(400);

      const cur = (await api(admin).get('/settings')).body;
      const saved = await api(admin).put('/settings', {
        rowVersion: cur.rowVersion,
        tdsReturn: { tan: 'ahmd01234b', pan: 'AAACS1234F', deductorType: 'K', address1: 'FLAT 1', city: 'AHMEDABAD', stateCode: '11', pin: '380001', email: 'tax@sample.test', personName: 'SAMPLE PERSON', personDesignation: 'DIRECTOR' },
      });
      expect(saved.status).toBe(200);
      expect(saved.body.tdsReturn).toMatchObject({ tan: 'AHMD01234B', pan: 'AAACS1234F' }); // kept in capitals
      const ok = await check();
      expect(ok.body).toMatchObject({ ready: true, problems: [], warnings: [], counts: { challans: 1, deductees: 1 }, totals: { deducted: 20, deposited: 21.5 } });

      const file = await api(accounts).get('/accounts/tds-return/26q?quarter=Q2');
      expect(file.status).toBe(200);
      expect(file.headers['content-type']).toMatch(/text\/plain/);
      expect(file.headers['content-disposition']).toContain('26Q_AHMD01234B_2026-27_Q2.txt');
      const lines = (file.text as string).split('\r\n').filter(Boolean);
      expect(lines.map((l) => l.split('^')[1])).toEqual(['FH', 'BH', 'CD', 'DD']);
      expect(tds26qFields('BH', lines[1])).toMatchObject({ 'Form Number': '26Q', 'Financial Year': '202627', Period: 'Q2', 'TAN of Deductor': 'AHMD01234B', 'Total Deposit Amount as per Challan': '21.50' });
      expect(tds26qFields('CD', lines[2])).toMatchObject({ 'Bank Challan Number': '00051', 'Bank Branch Code (BSR)': '0510308', 'Date of Bank Challan / Transfer Voucher': '05082026', 'TDS Income Tax (as per Challan)': '20.00', 'Interest (as per Challan)': '1.50' });
      expect(tds26qFields('DD', lines[3])).toMatchObject({ 'Deductee PAN': 'AAAPT1234C', 'Deductee Code': '2', 'Amount of Payment or Credit': '2000.00', 'Date of Deduction': '10072026', 'Total Income Tax Deducted at Source': '20.00', 'Rate at which Tax Deducted': '1.0000', 'Section Code': '94C' });
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, entity: 'tds-return-26q', action: 'EXPORT' } })).toBe(1);

      // Another quarter, another branch and another company have none of this deduction; Sales has no access.
      expect((await check(accounts, undefined, 'Q1')).body).toMatchObject({ ready: false, counts: { deductees: 0 } });
      expect((await check(accounts, 'B2')).body).toMatchObject({ ready: false, counts: { deductees: 0 } });
      const other = await makeTenant(t.prisma, 'Other 26Q Co');
      expect((await check((await signIn(t, other.code, other.admin)).accessToken)).body).toMatchObject({ ready: false, counts: { deductees: 0 } });
      for (const path of ['/accounts/tds-return/26q?quarter=Q2', '/accounts/tds-return/26q/check?quarter=Q2']) expect((await api(sales).get(path)).status).toBe(403);
    });

    it('a deactivated challan needs a reason and leaves the return; branch, company and permission scope', async () => {
      expect((await act(accounts, '/accounts/tds-challans', challan, 'deactivate')).body.code).toBe('REASON_REQUIRED');
      const off = await act(accounts, '/accounts/tds-challans', challan, 'deactivate', { reason: 'Sample: entered twice' });
      expect(off.status).toBe(200);
      expect(off.body.isActive).toBe(false);
      const r = await api(accounts).get('/accounts/tds-return?from=2026-04-01&to=2027-03-31');
      expect(r.body.summary.sections.find((s: Doc) => s.sectionCode === '194C')).toMatchObject({ deposited: 0, difference: 20 });
      expect((await api(accounts, 'B2').get(`/accounts/tds-challans/${challan.id}`)).status).toBe(404);
      expect((await api(accounts, 'B2').get('/accounts/tds-challans?isActive=all')).body.total).toBe(0);
      const other = await makeTenant(t.prisma, 'Other Challan Co');
      const o = (await signIn(t, other.code, other.admin)).accessToken;
      expect((await api(o).get(`/accounts/tds-challans/${challan.id}`)).status).toBe(404);
      expect((await api(o).get('/accounts/tds-return')).body.total).toBe(0);
      for (const p of ['/accounts/tds-challans', '/accounts/tds-return', '/accounts/tds-return/export']) expect((await api(sales).get(p)).status).toBe(403);
    });
  });
});
