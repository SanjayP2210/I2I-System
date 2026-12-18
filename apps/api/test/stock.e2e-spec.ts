import * as ExcelJS from 'exceljs';
import { bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

/**
 * Phase 3a, the stock foundation: voucher types as data, the location tree, Opening Stock (approval, numbering,
 * posting, Excel import with dry run), the append-only stock ledger, stock types (QC hold and rejected-location stock
 * not usable), Order Stock Block against real stock, dispatch refused beyond usable stock, the Stock Statement with the
 * hidden purchase rate, tenant isolation and stale rowVersion. Sample data only.
 */
describe('Stock foundation (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let admin: string;
  let stores: string;
  let approver: string;
  let control: string;
  let blind: string; // a role that hides the purchase rate
  let party: string;
  let pump: string;
  let valve: string;
  let main: string; // godown in HO
  let bin: string;
  let reject: string;

  const H = (token: string) => ({ ...bearer(token), 'X-Branch': 'HO', 'X-FY': '2627' });
  const api = (token: string) => ({
    get: (p: string) => t.http().get(`/api/v1${p}`).set(H(token)),
    post: (p: string, b: object = {}) => t.http().post(`/api/v1${p}`).set(H(token)).send(b),
    put: (p: string, b: object) => t.http().put(`/api/v1${p}`).set(H(token)).send(b),
  });
  type Doc = { id: string; rowVersion: number; [k: string]: any };
  const act = (token: string, d: Doc, action: string, body: Record<string, unknown> = {}) => api(token).post(`/stores/opening-stock/${d.id}/${action}`, { rowVersion: d.rowVersion, ...body });

  /** Opening stock entered by Stores, submitted, and posted by the approver. */
  const posted = async (lines: object[]): Promise<Doc> => {
    const d = await api(stores).post('/stores/opening-stock', { docDate: '2026-04-01', lines });
    expect(d.status).toBe(201);
    const s = (await act(stores, d.body, 'submit')).body;
    const a = await act(approver, s, 'approve');
    expect(a.body.status).toBe('AU');
    return a.body;
  };
  const usable = async (itemId: string) => (await api(admin).get(`/stores/stock-statement?itemId=${itemId}&usableOnly=true`)).body.summary.usableQty;

  beforeAll(async () => {
    t = await createTestApp();
    co = await makeTenant(t.prisma, 'Stock Co');
    admin = (await signIn(t, co.code, co.admin)).accessToken;
    stores = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.stores], 'stores'))).accessToken;
    const head = await makeRole(t.prisma, co.id, ['sto.opening_stock.view', 'sto.opening_stock.approve', 'sto.opening_stock.cancel', 'ord.order.view', 'ord.order.approve', 'dis.challan.view', 'dis.challan.approve'], { name: 'Approver' });
    approver = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [head], 'approver'))).accessToken;
    control = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.order_control], 'control'))).accessToken;
    const hidden = await makeRole(t.prisma, co.id, ['sto.stock.view', 'sto.stock.export', 'sto.opening_stock.view'], { name: 'No cost', hidden: ['purchase_rate'] });
    blind = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [hidden], 'blind'))).accessToken;

    const gujarat = (await t.prisma.state.findFirstOrThrow({ where: { tenantId: co.id, gstStateCode: '24' } })).id;
    await t.prisma.branch.update({ where: { id: co.branchId }, data: { stateId: gujarat, gstin: '24AAACS1234F1Z5' } });
    party = (await t.prisma.party.create({ data: { tenantId: co.id, code: 'C-STK', name: 'Sample Stock Buyer', type: 'CUSTOMER', stateId: gujarat } })).id;
    const tax18 = await t.prisma.tax.findFirstOrThrow({ where: { tenantId: co.id, rate: 18 } });
    const hsn = await t.prisma.hsn.create({ data: { tenantId: co.id, code: '84137010', description: 'Sample pumps', taxId: tax18.id } });
    await t.prisma.hsnRate.create({ data: { tenantId: co.id, hsnId: hsn.id, taxId: tax18.id, effectiveFrom: new Date('2025-01-01') } });
    pump = (await t.prisma.item.create({ data: { tenantId: co.id, code: 'STK-PUMP', name: 'Sample Pump', uomId: co.uomId, hsnId: hsn.id, salesRate: 1000, purchaseRate: 600 } })).id;
    valve = (await t.prisma.item.create({ data: { tenantId: co.id, code: 'STK-VALVE', name: 'Sample Valve', uomId: co.uomId, hsnId: hsn.id, salesRate: 250, purchaseRate: 100 } })).id;
  });
  afterAll(() => t.close());

  describe('masters', () => {
    it('voucher types are seeded as data; a code is fixed, the stock effect may change', async () => {
      const list = (await api(admin).get('/masters/voucher-types?pageSize=50')).body.items as Doc[];
      expect(list.map((v) => `${v.code}:${v.stockEffect}`)).toEqual(expect.arrayContaining(['GRN:1', 'OS:1', 'DC:-1', 'ISP:-1', 'AD:ADJ', 'RJC:0']));
      const rjc = list.find((v) => v.code === 'RJC')!;
      const body = { code: 'RJC', name: rjc.name, seriesCode: 'RJC', stockEffect: '0', rowVersion: rjc.rowVersion };
      expect((await api(admin).put(`/masters/voucher-types/${rjc.id}`, { ...body, code: 'RJX' })).body.code).toBe('CODE_FIXED');
      expect((await api(admin).put(`/masters/voucher-types/${rjc.id}`, { ...body, seriesCode: 'NOPE' })).body.code).toBe('UNKNOWN_SERIES');
      const ok = await api(admin).put(`/masters/voucher-types/${rjc.id}`, { ...body, name: 'Repair job card (chargeable)' });
      expect(ok.status).toBe(200);
      // Stores looks voucher types up but does not change them.
      expect((await api(stores).get('/masters/voucher-types')).status).toBe(200);
      expect((await api(stores).put(`/masters/voucher-types/${rjc.id}`, { ...body, rowVersion: ok.body.rowVersion })).status).toBe(403);
    });

    it('locations form a tree inside a godown, with a rejected-stock location', async () => {
      main = (await api(admin).post('/masters/godowns', { branchId: co.branchId, code: 'MAIN', name: 'Sample Main Store' })).body.id;
      const other = (await api(admin).post('/masters/godowns', { branchId: co.branchId, code: 'YARD', name: 'Sample Yard' })).body.id;
      const types = (await api(stores).get('/masters/location-types')).body.items as Doc[];
      const type = (c: string) => types.find((x) => x.code === c)!.id;
      const rack = await api(stores).post('/masters/locations', { godownId: main, locationTypeId: type('RACK'), code: 'R1', name: 'Rack 1' });
      expect(rack.status).toBe(201);
      const b = await api(stores).post('/masters/locations', { godownId: main, parentId: rack.body.id, locationTypeId: type('BIN'), code: 'R1-B1', name: 'Bin 1 of rack 1' });
      bin = b.body.id;
      reject = (await api(stores).post('/masters/locations', { godownId: main, locationTypeId: type('OPEN'), code: 'REJ', name: 'Rejected goods area', isRejected: true })).body.id;
      expect((await api(stores).post('/masters/locations', { godownId: other, parentId: rack.body.id, locationTypeId: type('BIN'), code: 'Y1', name: 'Wrong parent' })).body.code).toBe('LOCATION_PARENT');
      // A rack cannot sit inside its own bin.
      const loop = await api(stores).put(`/masters/locations/${rack.body.id}`, { godownId: main, parentId: bin, locationTypeId: type('RACK'), code: 'R1', name: 'Rack 1', rowVersion: rack.body.rowVersion });
      expect(loop.body.code).toBe('LOCATION_PARENT');
      const g = (await api(admin).get(`/masters/godowns/${main}`)).body;
      expect(g.locations.map((l: Doc) => l.code)).toEqual(['R1', 'R1-B1', 'REJ']);
    });
  });

  describe('opening stock and the ledger', () => {
    let first: Doc;

    it('draft, stale rowVersion, maker-checker (maker cannot approve or reject, may cancel), numbered and posted on approval', async () => {
      const d = await api(stores).post('/stores/opening-stock', {
        docDate: '2026-04-01',
        lines: [
          { itemId: pump, godownId: main, locationId: bin, qty: 10, rate: 100 },
          { itemId: pump, godownId: main, locationId: reject, qty: 5, rate: 100 },
          { itemId: pump, godownId: main, stockType: 'QC_HOLD', qty: 4 }, // rate blank: the item's purchase rate
        ],
      });
      expect(d.status).toBe(201);
      expect(d.body).toMatchObject({ status: 'DR', docNo: null, totalQty: '19', totalValue: '3900' });
      const edited = await api(stores).put(`/stores/opening-stock/${d.body.id}`, { docDate: '2026-04-01', remarks: 'Go-live count', lines: d.body.lines.map((l: Doc) => ({ itemId: l.itemId, godownId: l.godownId, locationId: l.locationId, stockType: l.stockType, qty: Number(l.qty), rate: Number(l.rate) })), rowVersion: d.body.rowVersion });
      expect(edited.status).toBe(200);
      const stale = await api(stores).put(`/stores/opening-stock/${d.body.id}`, { docDate: '2026-04-01', lines: [{ itemId: pump, godownId: main, qty: 1 }], rowVersion: d.body.rowVersion });
      expect(stale.status).toBe(409);
      expect(stale.body.code).toBe('VERSION_CONFLICT');

      const s = (await act(stores, edited.body, 'submit')).body;
      expect(s.status).toBe('SB');
      expect((await act(stores, s, 'approve')).status).toBe(403); // Stores cannot approve, and is the maker
      const self = await makeUser(t.prisma, co.id, [co.adminRoleId], 'adminmaker');
      const selfToken = (await signIn(t, co.code, self)).accessToken;
      const mine = (await api(selfToken).post('/stores/opening-stock', { docDate: '2026-04-01', lines: [{ itemId: valve, godownId: main, qty: 1 }] })).body;
      const mineSb = (await act(selfToken, mine, 'submit')).body;
      expect((await act(selfToken, mineSb, 'approve')).body.code).toBe('MAKER_CHECKER');
      // Maker-checker on reject: the same rule as approve, audited outside the transaction.
      const rj = await act(selfToken, mineSb, 'reject', { reason: 'Sample: own entry' });
      expect(rj.status).toBe(403);
      expect(rj.body).toMatchObject({ code: 'MAKER_CHECKER', message: 'You entered this document, so another user must reject it' });
      expect(await t.prisma.auditLog.count({ where: { entityId: mineSb.id, action: 'REJECT_REFUSED' } })).toBe(1);
      expect((await act(selfToken, mineSb, 'cancel', { reason: 'Test entry' })).body.status).toBe('CN');

      first = (await act(approver, s, 'approve')).body;
      expect(first.status).toBe('AU');
      expect(first.docNo).toMatch(new RegExp(`^${co.code}/HO/OS/00001/2627$`));
      const rows = await t.prisma.stockLedger.findMany({ where: { tenantId: co.id, docId: first.id } });
      expect(rows).toHaveLength(3);
      expect(rows.every((r) => Number(r.qtyIn) > 0 && Number(r.qtyOut) === 0)).toBe(true);
      const audit = await t.prisma.auditLog.findMany({ where: { tenantId: co.id, entityId: first.id }, select: { action: true } });
      expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(['CREATE', 'UPDATE', 'SUBMIT', 'POST']));
    });

    it('QC hold and rejected-location stock are not usable; the statement shows all with value', async () => {
      expect(await usable(pump)).toBe(10);
      const st = (await api(admin).get(`/stores/stock-statement?itemId=${pump}`)).body;
      expect(st.total).toBe(3);
      expect(st.summary).toEqual({ totalQty: 19, usableQty: 10, totalValue: 3900 });
      const byLoc = (code: string | null, type = 'FRESH') => st.items.find((r: Doc) => r.locationCode === code && r.stockType === type);
      expect(byLoc('R1-B1')).toMatchObject({ qty: 10, usable: true, godownCode: 'MAIN' });
      expect(byLoc('REJ')).toMatchObject({ qty: 5, usable: false, rejectedLocation: true });
      expect(byLoc(null, 'QC_HOLD')).toMatchObject({ qty: 4, usable: false, stockTypeLabel: 'QC hold' });
      // Weighted average over 10 at 100, 5 at 100 and 4 at 600: (1000 + 500 + 2400) / 19.
      expect(byLoc('R1-B1').rate).toBeCloseTo(3900 / 19, 3);
    });

    it('a role that hides the purchase rate sees quantities only', async () => {
      const st = (await api(blind).get(`/stores/stock-statement?itemId=${pump}`)).body;
      expect(st.items[0].qty).toBeDefined();
      expect(st.items[0]).not.toHaveProperty('rate');
      expect(st.items[0]).not.toHaveProperty('value');
      expect(st.summary).not.toHaveProperty('totalValue');
      const doc = (await api(blind).get(`/stores/opening-stock/${first.id}`)).body;
      expect(doc).not.toHaveProperty('totalValue');
      expect(doc.lines[0]).not.toHaveProperty('rate');
      const xls = await api(blind).get(`/stores/stock-statement/export?itemId=${pump}`).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (x: Buffer) => c.push(x)); res.on('end', () => cb(null, Buffer.concat(c))); });
      expect(xls.status).toBe(200);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(xls.body);
      const header = (wb.worksheets[0].getRow(1).values as string[]).filter(Boolean);
      expect(header).toContain('Quantity');
      expect(header).not.toContain('Rate');
      expect(header).not.toContain('Value');
    });

    it('saved filters on the statement', async () => {
      const saved = await api(stores).post('/stores/stock-statement/saved-filters', { name: 'Usable pumps', params: { itemId: pump, usableOnly: 'true' } });
      expect(saved.status).toBe(201);
      expect((await api(stores).get('/stores/stock-statement/saved-filters')).body.map((f: Doc) => f.name)).toEqual(['Usable pumps']);
    });

    it('the ledger is append-only: rows cannot be updated or deleted', async () => {
      const row = await t.prisma.stockLedger.findFirstOrThrow({ where: { tenantId: co.id } });
      await expect(t.prisma.$executeRawUnsafe(`UPDATE "sto_stock_ledger" SET "qty_in" = 1 WHERE "id" = '${row.id}'`)).rejects.toThrow(/append-only/);
      await expect(t.prisma.$executeRawUnsafe(`DELETE FROM "sto_stock_ledger" WHERE "id" = '${row.id}'`)).rejects.toThrow(/append-only/);
      await expect(t.prisma.stockLedger.update({ where: { id: row.id }, data: { remarks: 'x' } })).rejects.toThrow(/append-only/);
    });
  });

  describe('stock block and dispatch against real stock', () => {
    const order = async (qty: number): Promise<Doc> => {
      const o = await api(admin).post('/orders', {
        docDate: '2026-07-01', deliveryDate: '2026-09-15', partyId: party, poNo: 'PO-STK', poDate: '2026-06-28', orderType: 'PR_STD',
        lines: [{ itemId: pump, qty, listRate: 1000 }],
      });
      expect(o.status).toBe(201);
      const a = await api(approver).post(`/orders/${o.body.id}/approve`, { rowVersion: o.body.rowVersion });
      expect(a.body.status).toBe('A');
      return a.body;
    };
    const block = (o: Doc, qty: number) => api(control).post(`/orders/${o.id}/stock-blocks`, { rowVersion: o.rowVersion, lines: [{ lineId: o.lines[0].id, qty }] });

    it('a block is made only up to the usable stock; release frees it', async () => {
      const o1 = await order(20);
      expect(o1.lines[0].available).toBe(10);
      expect((await block(o1, 11)).body.code).toBe('STOCK_NOT_AVAILABLE'); // 10 usable: QC hold and rejected stock do not count
      const b1 = await block(o1, 8);
      expect(b1.status).toBe(200);
      const o2 = await order(5);
      expect((await block(o2, 3)).body.code).toBe('STOCK_NOT_AVAILABLE');
      expect((await block(o2, 2)).status).toBe(200);
      const held = b1.body.stockBlocks.find((x: Doc) => x.status === 'ACTIVE');
      expect((await api(control).post(`/orders/stock-blocks/${held.id}/release`, { rowVersion: held.rowVersion, reason: 'Needed elsewhere' })).body.status).toBe('RELEASED');
      const o3 = await order(8);
      expect((await block(o3, 8)).status).toBe(200);
    });

    it('a challan is refused beyond usable stock, posts through its voucher type, and its cancel reverses', async () => {
      const challan = async (qty: number) => {
        const d = await api(admin).post('/dispatch/challans', { challanType: 'SAMPLE', partyId: party, docDate: '2026-07-10', lines: [{ itemId: valve, qty }] });
        expect(d.status).toBe(201);
        return (await api(admin).post(`/dispatch/challans/${d.body.id}/submit`, { rowVersion: d.body.rowVersion })).body;
      };
      const none = await challan(2);
      const refused = await api(approver).post(`/dispatch/challans/${none.id}/approve`, { rowVersion: none.rowVersion });
      expect(refused.body.code).toBe('STOCK_NOT_AVAILABLE');
      expect(await t.prisma.challan.findUniqueOrThrow({ where: { id: none.id } })).toMatchObject({ status: 'SB', docNo: null });

      const os = await posted([{ itemId: valve, godownId: main, locationId: bin, qty: 3, rate: 100 }]);
      const ok = await api(approver).post(`/dispatch/challans/${none.id}/approve`, { rowVersion: none.rowVersion });
      expect(ok.body.status).toBe('AU');
      expect(await usable(valve)).toBe(1);
      const out = await t.prisma.stockLedger.findFirstOrThrow({ where: { tenantId: co.id, docId: none.id } });
      expect(out).toMatchObject({ docType: 'dis.challan', locationId: bin });
      expect(Number(out.qtyOut)).toBe(2);
      expect(Number(out.rate)).toBe(100);

      // The opening stock is used: it cannot be taken back while the goods are out.
      expect((await act(approver, os, 'cancel', { reason: 'Counted twice' })).body.code).toBe('STOCK_IN_USE');

      const cancelled = await api(admin).post(`/dispatch/challans/${none.id}/cancel`, { rowVersion: ok.body.rowVersion, reason: 'Sample not sent' });
      expect(cancelled.body.status).toBe('CN');
      expect(await usable(valve)).toBe(3);
      const rev = await t.prisma.stockLedger.findFirstOrThrow({ where: { tenantId: co.id, docId: none.id, reversesId: out.id } });
      expect(Number(rev.qtyIn)).toBe(2);

      // With negative stock allowed (a company setting, off by default) the dispatch goes through.
      const s = (await api(admin).get('/settings')).body;
      expect(s.allowNegativeStock).toBe(false);
      await api(admin).put('/settings', { rowVersion: s.rowVersion, allowNegativeStock: true });
      const big = await challan(5);
      expect((await api(approver).post(`/dispatch/challans/${big.id}/approve`, { rowVersion: big.rowVersion })).body.status).toBe('AU');
      expect(await usable(valve)).toBe(-2);
      const s2 = (await api(admin).get('/settings')).body;
      await api(admin).put('/settings', { rowVersion: s2.rowVersion, allowNegativeStock: false });
    });
  });

  describe('Excel import with dry run', () => {
    const sheet = async (rows: (string | number)[][]) => {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Opening');
      ws.addRow(['Item', 'Godown', 'Location', 'Stock type', 'Qty', 'Rate']);
      for (const r of rows) ws.addRow(r);
      return Buffer.from(await wb.xlsx.writeBuffer());
    };
    const upload = (file: Buffer, dryRun: boolean) => t.http().post(`/api/v1/stores/opening-stock/import?dryRun=${dryRun}&docDate=2026-04-01`).set(H(stores)).attach('file', file, 'opening.xlsx');

    it('the dry run reports each row; the import saves the clean rows as a draft', async () => {
      const file = await sheet([['STK-PUMP', 'MAIN', 'R1-B1', 'FRESH', 2, 110], ['NO-SUCH', 'MAIN', '', '', 1, 1], ['STK-VALVE', 'MAIN', 'NOPE', '', 1, 1], ['STK-VALVE', 'MAIN', '', 'QC HOLD', 0, 1]]);
      const dry = await upload(file, true);
      expect(dry.status).toBe(200);
      expect(dry.body).toMatchObject({ dryRun: true, total: 4, valid: 1, created: 0, docId: null });
      expect(dry.body.errors.map((e: { row: number }) => e.row)).toEqual([3, 4, 5]);
      // All or nothing: the file with errors saves nothing.
      const refused = await upload(file, false);
      expect(refused.status).toBe(400);
      expect(refused.body).toMatchObject({ code: 'IMPORT_HAS_ERRORS' });
      expect(refused.body.rows.map((e: { row: number }) => e.row)).toEqual([3, 4, 5]);
      const real = await upload(await sheet([['STK-PUMP', 'MAIN', 'R1-B1', 'FRESH', 2, 110]]), false);
      expect(real.body).toMatchObject({ dryRun: false, valid: 1, created: 1 });
      const doc = (await api(stores).get(`/stores/opening-stock/${real.body.docId}`)).body;
      expect(doc).toMatchObject({ status: 'DR' });
      expect(doc.lines).toEqual([expect.objectContaining({ qty: '2', rate: '110', location: expect.objectContaining({ code: 'R1-B1' }) })]);
    });
  });

  describe('isolation', () => {
    it('another company sees and changes nothing', async () => {
      const other = await makeTenant(t.prisma, 'Other Stock Co');
      const o = (await signIn(t, other.code, other.admin)).accessToken;
      const doc = await t.prisma.openingStock.findFirstOrThrow({ where: { tenantId: co.id } });
      const loc = await t.prisma.location.findFirstOrThrow({ where: { tenantId: co.id } });
      expect((await api(o).get(`/stores/opening-stock/${doc.id}`)).status).toBe(404);
      expect((await api(o).post(`/stores/opening-stock/${doc.id}/cancel`, { rowVersion: doc.rowVersion, reason: 'x' })).status).toBe(404);
      expect((await api(o).get('/stores/opening-stock')).body.items).toEqual([]);
      expect((await api(o).get('/stores/stock-statement')).body.items).toEqual([]);
      expect((await api(o).get(`/masters/locations/${loc.id}`)).status).toBe(404);
      expect((await api(o).post('/stores/opening-stock', { docDate: '2026-04-01', lines: [{ itemId: pump, godownId: main, qty: 1 }] })).status).toBe(404);
      // Its own standard voucher types, not ours.
      const vts = (await api(o).get('/masters/voucher-types?pageSize=50')).body.items as Doc[];
      expect(vts.find((v) => v.code === 'RJC')!.name).toBe('Repair job card');
    });
  });
});
