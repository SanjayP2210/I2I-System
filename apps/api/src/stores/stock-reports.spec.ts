import {
  ALL_PERMISSIONS, AgeMove, consumption, DEFAULT_SERIES, defaultRolePermissions, inspectionActionRefusal, inspectionLineRefusal, inspectionResult, inspectionSubjectRefusal, isNonMoving,
  lastMovement, minMaxPosition, netByDocument, parseStockAgeBuckets, returnAllLines, scrapMaterialRefusal, stockAgeBucket, stockAgeBuckets, stockAgeing, valuate, valuationTotals, wipQty,
} from '@erp/shared';

/** Phase 3f-2 rules: valuation, ageing buckets, non-moving, consumption, min/max, the scrap WIP fix, Issue Return All, daily inspection, grants. Invented sample data. */
const mv = (id: string, docId: string, txnDate: string, qtyIn: number, qtyOut: number, rate: number, reversesId: string | null = null): AgeMove => ({ id, docId, txnDate, qtyIn, qtyOut, rate, reversesId });

describe('stock valuation report', () => {
  const moves = [mv('a', 'd1', '2026-04-01', 10, 0, 100), mv('b', 'd2', '2026-05-01', 10, 0, 120), mv('c', 'd3', '2026-06-01', 0, 15, 0)];
  it('FIFO values what is left at the latest layers', () => {
    expect(valuate('FIFO', moves)).toEqual({ qty: 5, value: 600, rate: 120 });
  });
  it('weighted average values it at the running average', () => {
    expect(valuate('WEIGHTED_AVG', moves)).toEqual({ qty: 5, value: 550, rate: 110 });
  });
  it('totals add quantity and value (value absent when hidden)', () => {
    expect(valuationTotals([{ qty: 5, value: 600 }, { qty: 2.5, value: 100.255 }])).toEqual({ totalQty: 7.5, totalValue: 700.26 });
    expect(valuationTotals([{ qty: 5 }, { qty: 1 }])).toEqual({ totalQty: 6, totalValue: 0 });
  });
});

describe('stock ageing', () => {
  it('default buckets run 0-30, 31-60, 61-90, 91-180 and over 180', () => {
    expect(stockAgeBuckets().map((b) => b.key)).toEqual(['D0_30', 'D31_60', 'D61_90', 'D91_180', 'D181_PLUS']);
    expect(stockAgeBucket(0)).toBe('D0_30');
    expect(stockAgeBucket(30)).toBe('D0_30');
    expect(stockAgeBucket(31)).toBe('D31_60');
    expect(stockAgeBucket(400)).toBe('D181_PLUS');
  });
  it('parses bucket edges, refusing bad ones', () => {
    expect(parseStockAgeBuckets(undefined)).toEqual([30, 60, 90, 180]);
    expect(parseStockAgeBuckets('15,45')).toEqual([15, 45]);
    expect(parseStockAgeBuckets('60,30')).toBeNull();
    expect(parseStockAgeBuckets('a')).toBeNull();
    expect(parseStockAgeBuckets('1,2,3,4,5,6,7')).toBeNull();
  });
  it('issues take the oldest receipts first; what is left is aged from its receipt', () => {
    const a = stockAgeing([mv('a', 'd1', '2026-01-01', 10, 0, 100), mv('b', 'd2', '2026-05-20', 10, 0, 120), mv('c', 'd3', '2026-06-01', 0, 12, 0)], '2026-06-10');
    // 8 left from the May receipt (21 days old); the January layer is used up.
    expect(a.qty).toBe(8);
    expect(a.value).toBe(960);
    expect(a.buckets.D0_30).toEqual({ qty: 8, value: 960 });
    expect(a.buckets.D181_PLUS).toEqual({ qty: 0, value: 0 });
    expect(a.oldestDays).toBe(21);
  });
  it('rows after the as-on date and reversed rows do not count', () => {
    const a = stockAgeing([mv('a', 'd1', '2026-01-01', 5, 0, 10), mv('b', 'd2', '2026-02-01', 5, 0, 10), mv('r', 'd2', '2026-02-02', 0, 5, 10, 'b'), mv('c', 'd3', '2026-09-01', 7, 0, 10)], '2026-08-01');
    expect(a.qty).toBe(5);
    expect(a.buckets.D181_PLUS.qty).toBe(5);
  });
  it('a move within one document (QC hold to fresh) keeps the age of the receipt', () => {
    const moves = [mv('g', 'grn', '2026-01-10', 10, 0, 50), mv('q1', 'gam', '2026-03-01', 0, 10, 50), mv('q2', 'gam', '2026-03-01', 10, 0, 50)];
    expect(netByDocument(moves)).toHaveLength(1);
    expect(stockAgeing(moves, '2026-03-31').oldestDays).toBe(80);
  });
});

describe('non-moving stock', () => {
  const moves = [mv('a', 'd1', '2026-01-01', 10, 0, 10), mv('b', 'd2', '2026-02-15', 0, 3, 10)];
  it('the last movement is the latest real row on or before the date', () => {
    expect(lastMovement(moves, '2026-06-30')).toEqual({ date: '2026-02-15', lastIn: '2026-01-01', lastOut: '2026-02-15' });
    expect(lastMovement(moves, '2026-01-31').date).toBe('2026-01-01');
  });
  it('an item with stock and no movement for N days is non-moving; no stock never is', () => {
    expect(isNonMoving(7, '2026-02-15', '2026-06-30', 90)).toBe(true);
    expect(isNonMoving(7, '2026-05-15', '2026-06-30', 90)).toBe(false);
    expect(isNonMoving(0, '2025-01-01', '2026-06-30', 90)).toBe(false);
    expect(isNonMoving(3, null, '2026-06-30', 90)).toBe(true);
  });
});

describe('item consumption', () => {
  it('is what was issued less what came back unused, at the cost it went out at', () => {
    expect(consumption({ qty: 10, value: 1000 }, { qty: 2, value: 200 })).toEqual({ qty: 8, value: 800, rate: 100 });
    expect(consumption({ qty: 3, value: 30 }, { qty: 3, value: 30 })).toEqual({ qty: 0, value: 0, rate: 0 });
  });
});

describe('min and max', () => {
  it('below minimum: order up to the maximum, net of open POs and indents, in whole batches', () => {
    expect(minMaxPosition({ minQty: 10, maxQty: 50, batchQty: 0, stock: 4, onOrder: 0, onIndent: 0 })).toMatchObject({ status: 'BELOW_MIN', suggested: 46 });
    expect(minMaxPosition({ minQty: 10, maxQty: 50, batchQty: 20, stock: 4, onOrder: 3, onIndent: 0 })).toMatchObject({ status: 'BELOW_MIN', suggested: 60 });
    // Already covered by a PO: nothing more to order, though stock is still below the minimum.
    expect(minMaxPosition({ minQty: 10, maxQty: 50, batchQty: 0, stock: 4, onOrder: 10, onIndent: 0 })).toMatchObject({ status: 'BELOW_MIN', suggested: 0 });
  });
  it('no maximum: up to the minimum; above maximum shows the excess', () => {
    expect(minMaxPosition({ minQty: 10, maxQty: 0, batchQty: 0, stock: 6, onOrder: 0, onIndent: 1 })).toMatchObject({ suggested: 3 });
    expect(minMaxPosition({ minQty: 10, maxQty: 50, batchQty: 0, stock: 70, onOrder: 0, onIndent: 0 })).toMatchObject({ status: 'ABOVE_MAX', suggested: 0, excess: 20 });
    expect(minMaxPosition({ minQty: 10, maxQty: 50, batchQty: 0, stock: 20, onOrder: 0, onIndent: 0 })).toMatchObject({ status: 'OK', suggested: 0 });
  });
});

describe('scrap takes material out of WIP (3f-1 carry-over)', () => {
  it('recorded scrap reduces WIP before anything is produced', () => {
    expect(wipQty({ issued: 10, returned: 0, perUnit: 2, produced: 0, scrapped: 3 })).toEqual({ net: 10, consumed: 3, wip: 7 });
  });
  it('recorded scrap replaces the BOM allowance, not added to it', () => {
    // 2 per unit x 3 produced = 6, allowance 10% = 0.6; recorded scrap 1 is larger, so 7 used.
    expect(wipQty({ issued: 10, returned: 0, perUnit: 2, scrapPct: 10, produced: 3, scrapped: 1 })).toMatchObject({ consumed: 7, wip: 3 });
    // Recorded scrap below the allowance: the allowance stands.
    expect(wipQty({ issued: 10, returned: 0, perUnit: 2, scrapPct: 10, produced: 3, scrapped: 0.2 })).toMatchObject({ consumed: 6.6, wip: 3.4 });
  });
  it('never takes out more than is on the floor', () => {
    expect(wipQty({ issued: 5, returned: 1, perUnit: 1, produced: 0, scrapped: 9 })).toEqual({ net: 4, consumed: 4, wip: 0 });
  });
  it('a scrap line may not scrap more of the material than is out', () => {
    expect(scrapMaterialRefusal(2, 5)).toBeNull();
    expect(scrapMaterialRefusal(6, 5)).toMatch(/Only 5/);
    expect(scrapMaterialRefusal(0, 5)).toMatch(/more than zero/);
  });
});

describe('Issue Return All', () => {
  it('spreads each material still in WIP over the issue lines, newest issue first, within what each can take back', () => {
    const plan = returnAllLines({ M1: 5, M2: 2, M3: 0 }, [
      { issueId: 'new', issueLineId: 'n1', itemId: 'M1', left: 3 },
      { issueId: 'new', issueLineId: 'n2', itemId: 'M3', left: 4 },
      { issueId: 'old', issueLineId: 'o1', itemId: 'M1', left: 10 },
      { issueId: 'old', issueLineId: 'o2', itemId: 'M2', left: 2 },
    ]);
    expect(plan).toEqual([
      { issueId: 'new', lines: [{ issueLineId: 'n1', itemId: 'M1', qty: 3 }] },
      { issueId: 'old', lines: [{ issueLineId: 'o1', itemId: 'M1', qty: 2 }, { issueLineId: 'o2', itemId: 'M2', qty: 2 }] },
    ]);
  });
  it('nothing in WIP gives nothing to return', () => {
    expect(returnAllLines({}, [{ issueId: 'a', issueLineId: 'l', itemId: 'M1', left: 3 }])).toEqual([]);
  });
});

describe('daily inspection', () => {
  it('fails when any parameter fails; a failed parameter needs its value', () => {
    expect(inspectionResult([{ result: 'PASS' }, { result: 'FAIL' }])).toBe('FAIL');
    expect(inspectionResult([{ result: 'PASS' }])).toBe('PASS');
    expect(inspectionLineRefusal({ parameter: 'Bore diameter', result: 'FAIL', value: '' })).toMatch(/value measured/);
    expect(inspectionLineRefusal({ parameter: 'Bore diameter', result: 'FAIL', value: '25.08' })).toBeNull();
    expect(inspectionLineRefusal({ parameter: ' ', result: 'PASS' })).toMatch(/Name the parameter/);
  });
  it('names its subject', () => {
    expect(inspectionSubjectRefusal({ subject: 'ITEM' })).toMatch(/item/);
    expect(inspectionSubjectRefusal({ subject: 'PROCESS', process: 'Welding' })).toBeNull();
    expect(inspectionSubjectRefusal({ subject: 'MACHINE' })).toMatch(/machine/);
  });
  it('moves through draft, submitted and authorised like other quality documents', () => {
    expect(inspectionActionRefusal('DR', 'submit')).toBeNull();
    expect(inspectionActionRefusal('DR', 'approve')).toMatch(/only a submitted/);
    expect(inspectionActionRefusal('AU', 'edit')).toMatch(/only a draft/);
    expect(inspectionActionRefusal('CN', 'cancel')).toMatch(/no longer/);
  });
});

describe('numbering and grants', () => {
  it('daily inspections run per branch', () => {
    expect(DEFAULT_SERIES.DI).toBe('{T}/{B}/DI/{N:5}/{FY}');
  });
  it('Stores works the stock reports, Purchase, Production and Quality read them; Quality and Production enter inspections, approve stays a control action', () => {
    for (const k of ['sto.stock_report.view', 'sto.stock_report.export', 'qc.inspection.approve']) expect(ALL_PERMISSIONS).toContain(k);
    expect(defaultRolePermissions('stores')).toEqual(expect.arrayContaining(['sto.stock_report.view', 'sto.stock_report.export']));
    for (const r of ['purchase', 'production', 'quality'] as const) {
      expect(defaultRolePermissions(r)).toContain('sto.stock_report.view');
      expect(defaultRolePermissions(r)).not.toContain('sto.stock_report.export');
    }
    for (const r of ['quality', 'production'] as const) {
      expect(defaultRolePermissions(r)).toEqual(expect.arrayContaining(['qc.inspection.create', 'qc.inspection.edit']));
      expect(defaultRolePermissions(r)).not.toContain('qc.inspection.approve');
    }
  });
});
