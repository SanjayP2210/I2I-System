import {
  BOM_ACTIONS, BOM_STATUSES, bomActionRefusal, bomLinesRefusal, copyMasterBoms, MasterBomForCopy, nextPartCode, orderBomDiff, orderBomEditRefusal,
  orderBomLinesRefusal, orderBomStatus, OrderStatus, partCodePatternRefusal, partCodePrefix, planDatesRefusal, PROD_STATUSES, prodActionRefusal,
  productionGateRefusal, progressRefusal, requiredQty, DEFAULT_SERIES, ALL_PERMISSIONS, defaultRolePermissions,
} from '@erp/shared';

const master = (bomId: string, revision: number, items: [string, number, number?][]): MasterBomForCopy => ({
  bomId, revision, lines: items.map(([itemId, qty, scrapPct = 0]) => ({ itemId, qty, uomId: 'nos', scrapPct, remarks: null })),
});

describe('master BOM status rules', () => {
  const allowed = (a: (typeof BOM_ACTIONS)[number]) => BOM_STATUSES.filter((s) => bomActionRefusal(s, a) === null);
  it('edit and submit a draft or rejected BOM; approve or reject a submitted one; revise only an authorised one', () => {
    expect(allowed('edit')).toEqual(['DR', 'RJ']);
    expect(allowed('submit')).toEqual(['DR', 'RJ']);
    expect(allowed('approve')).toEqual(['SB']);
    expect(allowed('reject')).toEqual(['SB']);
    expect(allowed('revise')).toEqual(['AU']);
  });
  it('an authorised BOM is never edited in place', () => {
    expect(bomActionRefusal('AU', 'edit')).toMatch(/revise/);
  });
});

describe('BOM lines', () => {
  it('needs a line, a positive quantity, scrap below 100 %, no self-reference and no repeated item', () => {
    expect(bomLinesRefusal('P', [])).toMatch(/at least one/);
    expect(bomLinesRefusal('P', [], { allowEmpty: true })).toBeNull();
    expect(bomLinesRefusal('P', [{ itemId: 'A', qty: 0 }])).toMatch(/more than zero/);
    expect(bomLinesRefusal('P', [{ itemId: 'A', qty: 1, scrapPct: 100 }])).toMatch(/scrap/);
    expect(bomLinesRefusal('P', [{ itemId: 'A', qty: 1, scrapPct: -1 }])).toMatch(/scrap/);
    expect(bomLinesRefusal('P', [{ itemId: 'P', qty: 1 }])).toMatch(/part of itself/);
    expect(bomLinesRefusal('P', [{ itemId: 'A', qty: 1 }, { itemId: 'A', qty: 2 }])).toMatch(/already/);
    expect(bomLinesRefusal('P', [{ itemId: 'A', qty: 1.5, scrapPct: 5 }, { itemId: 'B', qty: 2 }])).toBeNull();
  });
  it('required quantity: per unit times ordered quantity plus scrap', () => {
    expect(requiredQty(2, 0, 3)).toBe(6);
    expect(requiredQty(2, 5, 3)).toBe(6.3);
    expect(requiredQty(0.333, 10, 3)).toBe(1.0989);
  });
});

describe('order BOM copy (06 Hybrid BOM model)', () => {
  const masters = new Map([['PUMP', master('b1', 2, [['SHAFT', 1], ['BOLT', 8, 5]])], ['VALVE', master('b2', 0, [['SEAT', 1]])]]);

  it('copies each product\'s authorised master lines with per-unit quantity, scrap and the revision they came from', () => {
    const out = copyMasterBoms(['PUMP', 'VALVE'], masters, new Set());
    expect(out).toEqual([
      { productItemId: 'PUMP', itemId: 'SHAFT', qty: 1, uomId: 'nos', scrapPct: 0, remarks: null, origin: 'MASTER', masterBomId: 'b1', masterRevision: 2 },
      { productItemId: 'PUMP', itemId: 'BOLT', qty: 8, uomId: 'nos', scrapPct: 5, remarks: null, origin: 'MASTER', masterBomId: 'b1', masterRevision: 2 },
      { productItemId: 'VALVE', itemId: 'SEAT', qty: 1, uomId: 'nos', scrapPct: 0, remarks: null, origin: 'MASTER', masterBomId: 'b2', masterRevision: 0 },
    ]);
  });
  it('a product on two order lines is copied once', () => {
    expect(copyMasterBoms(['PUMP', 'PUMP'], masters, new Set())).toHaveLength(2);
  });
  it('keeps Design\'s changes: products already in the order BOM get nothing again', () => {
    expect(copyMasterBoms(['PUMP', 'VALVE'], masters, new Set(['PUMP'])).map((l) => l.productItemId)).toEqual(['VALVE']);
  });
  it('a fully custom machine (no master BOM) adds nothing: the order BOM starts empty', () => {
    expect(copyMasterBoms(['CUSTOM-MACHINE'], masters, new Set())).toEqual([]);
  });
  it('copying never changes the master', () => {
    const before = JSON.stringify([...masters]);
    const out = copyMasterBoms(['PUMP'], masters, new Set());
    out[0].qty = 99;
    expect(JSON.stringify([...masters])).toBe(before);
  });
});

describe('order BOM status indicator', () => {
  it('red (NONE) when no BOM lines exist, amber (PARTIAL) when some products lack one, FULL when all have one', () => {
    expect(orderBomStatus(['P', 'Q'], [])).toBe('NONE');
    expect(orderBomStatus(['P', 'Q'], ['P', 'P'])).toBe('PARTIAL');
    expect(orderBomStatus(['P', 'Q'], ['P', 'Q'])).toBe('FULL');
  });
});

describe('order BOM edit rules', () => {
  const existing = [
    { id: 'l1', productItemId: 'P', itemId: 'A', qty: 2, scrapPct: 0, origin: 'MASTER' as const, changed: false },
    { id: 'l2', productItemId: 'P', itemId: 'B', qty: 1, scrapPct: 0, origin: 'MASTER' as const, changed: false },
  ];
  it('Design changes it only while the order is authorised, held or in production', () => {
    const ok = (['B', 'A', 'H', 'PE', 'E', 'F', 'X', 'D', 'OB'] as OrderStatus[]).filter((s) => orderBomEditRefusal(s) === null);
    expect(ok).toEqual(['A', 'H', 'PE']);
  });
  it('lines must build a product on the order, and a line id must be this order BOM\'s own', () => {
    expect(orderBomLinesRefusal(['P'], [{ productItemId: 'Z', itemId: 'A', qty: 1 }], existing)).toMatch(/not on this order/);
    expect(orderBomLinesRefusal(['P'], [{ id: 'other', productItemId: 'P', itemId: 'A', qty: 1 }], existing)).toMatch(/not a line/);
    expect(orderBomLinesRefusal(['P'], [{ productItemId: 'P', itemId: 'A', qty: 1 }, { productItemId: 'P', itemId: 'A', qty: 1 }], existing)).toMatch(/already/);
    expect(orderBomLinesRefusal(['P'], [], existing)).toBeNull(); // every line removed: allowed, shows red again
  });
  it('a kept line keeps its origin and is marked changed when its quantity, item or scrap change; a new line is ADDED; others are removed', () => {
    const { kept, removed } = orderBomDiff([
      { id: 'l1', productItemId: 'P', itemId: 'A', qty: 3 },
      { productItemId: 'P', itemId: 'C', qty: 1 },
    ], existing);
    expect(kept.map((k) => [k.line.itemId, k.origin, k.changed])).toEqual([['A', 'MASTER', true], ['C', 'ADDED', false]]);
    expect(removed.map((r) => r.id)).toEqual(['l2']);
    const same = orderBomDiff([{ id: 'l2', productItemId: 'P', itemId: 'B', qty: 1 }], existing);
    expect(same.kept[0]).toMatchObject({ origin: 'MASTER', changed: false });
    const was = orderBomDiff([{ id: 'l1', productItemId: 'P', itemId: 'A', qty: 2 }], [{ ...existing[0], changed: true }]);
    expect(was.kept[0].changed).toBe(true); // once changed, stays marked
  });
});

describe('production gate and production order rules', () => {
  const gate = { orderStatus: 'A' as OrderStatus, clearedAt: '2026-07-02', planningReleasedAt: '2026-07-03', bomLines: 3, qty: 2, pendingQty: 2 };
  it('no production order for an order not authorised, not cleared or not in planning', () => {
    expect(productionGateRefusal({ ...gate, orderStatus: 'B' })?.code).toBe('ORDER_NOT_AUTHORISED');
    expect(productionGateRefusal({ ...gate, orderStatus: 'H' })?.code).toBe('ORDER_NOT_AUTHORISED');
    expect(productionGateRefusal({ ...gate, clearedAt: null })?.code).toBe('ORDER_NOT_CLEARED');
    expect(productionGateRefusal({ ...gate, planningReleasedAt: null })?.code).toBe('ORDER_NOT_PLANNED');
  });
  it('needs order BOM lines for the product and a quantity within what is left', () => {
    expect(productionGateRefusal({ ...gate, bomLines: 0 })?.code).toBe('BOM_REQUIRED');
    expect(productionGateRefusal({ ...gate, qty: 3 })?.code).toBe('QTY_ABOVE_PENDING');
    expect(productionGateRefusal({ ...gate, qty: 0 })?.code).toBe('QTY_REQUIRED');
    expect(productionGateRefusal(gate)).toBeNull();
    expect(productionGateRefusal({ ...gate, orderStatus: 'PE' })).toBeNull();
  });
  it('status: edit and submit draft or rejected; approve or reject submitted; progress authorised; cancel until something is produced', () => {
    const ok = (a: Parameters<typeof prodActionRefusal>[1], completedQty = 0) => PROD_STATUSES.filter((s) => prodActionRefusal({ status: s, completedQty }, a) === null);
    expect(ok('edit')).toEqual(['DR', 'RJ']);
    expect(ok('approve')).toEqual(['SB']);
    expect(ok('progress')).toEqual(['AU']);
    expect(ok('cancel')).toEqual(['DR', 'SB', 'AU', 'RJ']);
    expect(ok('cancel', 1)).toEqual([]);
  });
  it('progress: positive and within what is left', () => {
    expect(progressRefusal(0, 0, 5)).toMatch(/more than zero/);
    expect(progressRefusal(3, 3, 5)).toMatch(/Only 2/);
    expect(progressRefusal(2, 3, 5)).toBeNull();
  });
  it('planning dates: each end on or after its start', () => {
    expect(planDatesRefusal({ designStart: '2026-07-10', designEnd: '2026-07-09' })?.field).toBe('designEnd');
    expect(planDatesRefusal({ productionStart: '2026-07-10', productionEnd: '2026-07-10', purchaseEnd: '2026-07-01' })).toBeNull();
  });
  it('production order numbers carry the branch code', () => {
    expect(DEFAULT_SERIES.PROD).toBe('{T}/{B}/PROD/{N:5}/{FY}');
  });
});

describe('part codes (Design creates them before the BOM)', () => {
  const date = new Date('2026-07-15T00:00:00Z');
  it('builds the code from group, type, year and the next serial of that prefix', () => {
    const p = partCodePrefix('{G}{T}{YY}{N:4}', { group: '03', type: 'tp', date });
    expect(p).toEqual({ prefix: '03TP26', width: 4 });
    expect(nextPartCode('03TP26', 4, [])).toBe('03TP260001');
    expect(nextPartCode('03TP26', 4, ['03TP260007', '03TP260012', '03TP25009', '03TP26X1'])).toBe('03TP260013');
    expect(partCodePrefix('RM-{YYYY}{MM}-{N:3}', { date })).toEqual({ prefix: 'RM-202607-', width: 3 });
  });
  it('names a missing group or type the rule needs', () => {
    expect(partCodePrefix('{G}{T}{N:4}', { type: 'TP', date })).toEqual({ error: expect.stringMatching(/group/) });
    expect(partCodePrefix('{G}{T}{N:4}', { group: '03', date })).toEqual({ error: expect.stringMatching(/type/) });
  });
  it('a rule needs one serial at the end and only known tokens', () => {
    expect(partCodePatternRefusal('')).toBeNull();
    expect(partCodePatternRefusal('{G}{T}{YY}{N:4}')).toBeNull();
    expect(partCodePatternRefusal('{G}{T}{YY}')).toMatch(/serial/);
    expect(partCodePatternRefusal('{N:4}{G}')).toMatch(/serial/);
    expect(partCodePatternRefusal('{X}{N:4}')).toMatch(/tokens/);
    expect(partCodePatternRefusal('A B{N:4}')).toMatch(/letters/);
  });
});

describe('permissions', () => {
  it('Order BOM is a new screen in the catalog, held by Admin and the Design role', () => {
    expect(ALL_PERMISSIONS).toEqual(expect.arrayContaining(['prd.order_bom.view', 'prd.order_bom.edit', 'prd.order_bom.export', 'prd.order_bom.print']));
    expect(defaultRolePermissions('design')).toEqual(expect.arrayContaining(['prd.bom.create', 'prd.bom.edit', 'prd.order_bom.edit']));
    expect(defaultRolePermissions('production')).not.toContain('prd.bom.edit');
  });
});
