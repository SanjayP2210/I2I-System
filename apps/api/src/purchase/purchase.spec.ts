import {
  ALL_PERMISSIONS, computeShortage, DEFAULT_SERIES, defaultRolePermissions, formatDocNo, indentActionRefusal, indentQtyRefusal, manualIndentRefusal,
  OPEN_INDENT_STATUSES, requisitionActionRefusal, ShortageDemand, stockLevelRefusal, toBatch,
} from '@erp/shared';

/** Phase 3b rules: the shortage calculation, the no-duplicate and manual indent rules, statuses, numbering, grants. Invented sample data. */
describe('material shortage', () => {
  const d = (key: string, itemId: string, orderId: string, required: number, needBy?: string): ShortageDemand => ({ key, itemId, orderId, required, needBy });
  const line = (rows: ReturnType<typeof computeShortage>, key: string) => rows.find((r) => r.key === key)!;

  it('shortage = required - usable stock - open POs - open indents', () => {
    const rows = computeShortage({
      demands: [d('L1', 'bolt', 'O1', 100)], stock: { bolt: 30 },
      openPos: [{ itemId: 'bolt', orderId: 'O1', qty: 20 }], openIndents: [{ itemId: 'bolt', orderId: 'O1', qty: 15 }],
    });
    expect(line(rows, 'L1')).toMatchObject({ required: 100, stock: 30, onOrder: 20, onIndent: 15, shortage: 35, status: 'SHORT' });
  });

  it('with no open POs (before 3c) only stock and indents count', () => {
    const rows = computeShortage({ demands: [d('L1', 'bolt', 'O1', 10)], stock: { bolt: 4 }, openPos: [], openIndents: [] });
    expect(line(rows, 'L1')).toMatchObject({ stock: 4, onOrder: 0, onIndent: 0, shortage: 6 });
  });

  it('stock is shared across orders, earliest need first; negative stock counts as none', () => {
    const rows = computeShortage({
      demands: [d('late', 'shaft', 'O2', 5, '2026-09-30'), d('early', 'shaft', 'O1', 5, '2026-08-01'), d('x', 'seal', 'O1', 2)],
      stock: { shaft: 7, seal: -3 }, openPos: [], openIndents: [],
    });
    expect(line(rows, 'early')).toMatchObject({ stock: 5, shortage: 0, status: 'IN_STOCK' });
    expect(line(rows, 'late')).toMatchObject({ stock: 2, shortage: 3 });
    expect(line(rows, 'x')).toMatchObject({ stock: 0, shortage: 2 });
  });

  it('an indent or PO for one order covers that order, not another', () => {
    const rows = computeShortage({
      demands: [d('a', 'bolt', 'O1', 10, '2026-08-01'), d('b', 'bolt', 'O2', 10, '2026-09-01')], stock: {},
      openPos: [{ itemId: 'bolt', orderId: 'O2', qty: 4 }], openIndents: [{ itemId: 'bolt', orderId: 'O2', qty: 6 }],
    });
    expect(line(rows, 'a')).toMatchObject({ onOrder: 0, onIndent: 0, shortage: 10 });
    expect(line(rows, 'b')).toMatchObject({ onOrder: 4, onIndent: 6, shortage: 0, status: 'INDENTED' });
  });

  it('a covered line says what covers it', () => {
    const rows = computeShortage({ demands: [d('a', 'bolt', 'O1', 5)], stock: {}, openPos: [{ itemId: 'bolt', orderId: null, qty: 5 }], openIndents: [] });
    expect(line(rows, 'a')).toMatchObject({ onOrder: 5, shortage: 0, status: 'ON_ORDER' });
  });

  it('a rejected or cancelled indent is not open, so its quantity returns to the list', () => {
    expect(OPEN_INDENT_STATUSES).toEqual(['DR', 'SB', 'AU']);
    expect(OPEN_INDENT_STATUSES).not.toContain('RJ');
    expect(OPEN_INDENT_STATUSES).not.toContain('CN');
    const open = computeShortage({ demands: [d('a', 'bolt', 'O1', 8)], stock: {}, openPos: [], openIndents: [{ itemId: 'bolt', orderId: 'O1', qty: 8 }] });
    expect(line(open, 'a').shortage).toBe(0);
    // The same indent rejected: the service leaves it out of openIndents and the shortage is back.
    const rejected = computeShortage({ demands: [d('a', 'bolt', 'O1', 8)], stock: {}, openPos: [], openIndents: [] });
    expect(line(rejected, 'a')).toMatchObject({ shortage: 8, status: 'SHORT' });
  });

  describe('minimum stock', () => {
    it('an item below its minimum asks for enough to reach the maximum, in whole batches', () => {
      const rows = computeShortage({ demands: [], stock: { oil: 3 }, openPos: [], openIndents: [], levels: [{ itemId: 'oil', minQty: 10, maxQty: 25, batchQty: 5 }] });
      expect(line(rows, 'MIN:oil')).toMatchObject({ source: 'MIN_STOCK', orderId: null, required: 25, stock: 3, shortage: 25, minQty: 10 }); // 22 rounded up to 25
    });

    it('no maximum: up to the minimum; at or above the minimum: no line', () => {
      expect(line(computeShortage({ demands: [], stock: { oil: 4 }, openPos: [], openIndents: [], levels: [{ itemId: 'oil', minQty: 10, maxQty: 0, batchQty: 0 }] }), 'MIN:oil').shortage).toBe(6);
      expect(computeShortage({ demands: [], stock: { oil: 10 }, openPos: [], openIndents: [], levels: [{ itemId: 'oil', minQty: 10, maxQty: 20, batchQty: 0 }] })).toEqual([]);
    });

    it('sees only what the orders leave, plus POs and indents not tied to an order', () => {
      const rows = computeShortage({
        demands: [d('a', 'oil', 'O1', 6)], stock: { oil: 12 }, openPos: [{ itemId: 'oil', orderId: null, qty: 2 }],
        openIndents: [{ itemId: 'oil', orderId: null, qty: 1 }, { itemId: 'oil', orderId: 'O9', qty: 50 }],
        levels: [{ itemId: 'oil', minQty: 10, maxQty: 0, batchQty: 0 }],
      });
      expect(line(rows, 'a')).toMatchObject({ stock: 6, shortage: 0 });
      // 6 stock left + 2 on order + 1 on indent = 9 < 10: one more (the O9 indent belongs to another order).
      expect(line(rows, 'MIN:oil')).toMatchObject({ stock: 6, onOrder: 2, onIndent: 1, shortage: 1 });
    });

    it('a minimum-stock indent already raised covers the level: no duplicate line', () => {
      expect(computeShortage({ demands: [], stock: { oil: 3 }, openPos: [], openIndents: [{ itemId: 'oil', orderId: null, qty: 7 }], levels: [{ itemId: 'oil', minQty: 10, maxQty: 0, batchQty: 0 }] })).toEqual([]);
    });

    it('batches round up and levels are checked', () => {
      expect(toBatch(22, 5)).toBe(25);
      expect(toBatch(20, 5)).toBe(20);
      expect(toBatch(2.5, 0)).toBe(2.5);
      expect(stockLevelRefusal({ minQty: 10, maxQty: 5, batchQty: 0 })).toMatch(/maximum/);
      expect(stockLevelRefusal({ minQty: -1, maxQty: 0, batchQty: 0 })).toMatch(/negative/);
      expect(stockLevelRefusal({ minQty: 10, maxQty: 0, batchQty: 0 })).toBeNull();
    });
  });
});

describe('indent rules', () => {
  it('no duplicate: an indent asks for at most what is still short after open indents', () => {
    expect(indentQtyRefusal(5, { shortage: 5, onIndent: 0 })).toBeNull();
    expect(indentQtyRefusal(6, { shortage: 5, onIndent: 3 })).toMatch(/twice/);
    expect(indentQtyRefusal(1, { shortage: 0, onIndent: 8 })).toMatch(/already covered/);
    expect(indentQtyRefusal(1, undefined)).toMatch(/already covered/);
    expect(indentQtyRefusal(0, { shortage: 5, onIndent: 0 })).toMatch(/more than zero/);
  });

  it('manual indents: a reason, an order and customised parts or new part codes only', () => {
    const lines = [{ seq: 1, customised: true, newPart: false }, { seq: 2, customised: false, newPart: true }];
    expect(manualIndentRefusal({ reason: 'Special flange', orderId: 'O1', lines })).toBeNull();
    expect(manualIndentRefusal({ reason: ' ', orderId: 'O1', lines })?.code).toBe('MANUAL_REASON_REQUIRED');
    expect(manualIndentRefusal({ reason: 'x', orderId: null, lines })?.code).toBe('MANUAL_NEEDS_ORDER');
    expect(manualIndentRefusal({ reason: 'x', orderId: 'O1', lines: [{ seq: 3, customised: false, newPart: false }] })?.code).toBe('NOT_CUSTOMISED_PART');
    expect(manualIndentRefusal({ reason: null, orderId: null, lines: [] })).toBeNull();
  });

  it('status rules', () => {
    expect(indentActionRefusal('DR', 'edit')).toBeNull();
    expect(indentActionRefusal('RJ', 'submit')).toBeNull();
    expect(indentActionRefusal('SB', 'edit')).toMatch(/draft or a rejected/);
    expect(indentActionRefusal('SB', 'approve')).toBeNull();
    expect(indentActionRefusal('AU', 'revise')).toBeNull();
    expect(indentActionRefusal('DR', 'revise')).toMatch(/authorised/);
    expect(indentActionRefusal('CN', 'cancel')).toMatch(/no longer/);
    expect(indentActionRefusal('CL', 'cancel')).toMatch(/no longer/);
  });

  it('requisition status rules', () => {
    expect(requisitionActionRefusal('DR', 'submit')).toBeNull();
    expect(requisitionActionRefusal('DR', 'issue')).toMatch(/open/);
    expect(requisitionActionRefusal('OP', 'indent')).toBeNull();
    expect(requisitionActionRefusal('OP', 'edit')).toMatch(/draft/);
    expect(requisitionActionRefusal('CL', 'cancel')).toMatch(/no longer/);
  });

  it('indents and requisitions are numbered per branch', () => {
    expect(formatDocNo(DEFAULT_SERIES.IND, { tenant: 'DEMO', branch: 'HO', fy: '2627', no: 7 })).toBe('DEMO/HO/IND/00007/2627');
    expect(formatDocNo(DEFAULT_SERIES.REQ, { tenant: 'DEMO', branch: 'WK', fy: '2627', no: 1 })).toBe('DEMO/WK/REQ/00001/2627');
  });

  it('grants: Admin has every new key; Purchase and Production work on indents; Production and Stores on requisitions', () => {
    for (const k of ['pur.indent.approve', 'pur.stock_level.edit', 'sto.requisition.cancel', 'pur.shortage.export']) expect(ALL_PERMISSIONS).toContain(k);
    expect(defaultRolePermissions('purchase')).toEqual(expect.arrayContaining(['pur.shortage.view', 'pur.indent.create', 'pur.stock_level.edit', 'sto.requisition.view']));
    expect(defaultRolePermissions('production')).toEqual(expect.arrayContaining(['pur.indent.create', 'pur.shortage.view', 'sto.requisition.create']));
    expect(defaultRolePermissions('stores')).toEqual(expect.arrayContaining(['sto.requisition.edit', 'pur.stock_level.edit']));
    expect(defaultRolePermissions('production')).not.toContain('pur.indent.approve');
  });
});
