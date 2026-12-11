import {
  ALL_PERMISSIONS, computeShortage, DEFAULT_SERIES, defaultRolePermissions, formatDocNo, groupByVendor, indentLinePending, lineTaxTotals, openPoSupply, poActionRefusal,
  poIndentQtyRefusal, poLineDueDate, poLineTax, poTaxSummary, poTotals, vendorPriceOn, vendorPriceRefusal, vendorPricesOverlap, VendorPriceRow,
} from '@erp/shared';

/** Phase 3c rules: PO totals and tax, the indent-to-PO quantity rule, the open PO quantity, vendor prices, statuses, numbering, grants. Invented sample data. */
describe('purchase order totals and tax', () => {
  const lines = [
    { qty: 10, rate: 120.5, discPct: 5, gstRate: 18 },
    { qty: 3, rate: 999.99, gstRate: 12 },
    { qty: 2, rate: 50, gstRate: 18, taxCategory: 'EXEMPT' },
  ];

  it('works out each line with the sales documents\' shared line tax (net rate, amount, CGST and SGST within the state)', () => {
    expect(poLineTax(lines[0], true)).toMatchObject({ rate: 114.475, amount: 1144.75, cgstAmount: 103.03, sgstAmount: 103.03, igstAmount: 0, gstRate: 18 });
    expect(poLineTax(lines[0], false)).toMatchObject({ cgstAmount: 0, sgstAmount: 0, igstAmount: 206.06 });
  });

  it('totals match lineTaxTotals; a non-taxable line has no GST and its value stays apart', () => {
    const t = poTotals(lines, true);
    const same = lineTaxTotals(lines.map((l) => ({ qty: l.qty, listRate: l.rate, discPct: l.discPct ?? 0, gstRate: l.gstRate, taxCategory: l.taxCategory })), true);
    expect(t).toMatchObject(same);
    expect(t).toMatchObject({ totalQty: 15, nonTaxableTotal: 100, taxableTotal: 4144.72, grandTotal: t.grandTotal, baseTotal: t.grandTotal });
    expect(t.taxTotal).toBe(round2(t.cgstTotal + t.sgstTotal + t.igstTotal));
  });

  it('a No GST purchase order (import, outside GST) carries every line without tax', () => {
    const t = poTotals(lines, true, 'NO_GST');
    expect(t).toMatchObject({ taxTotal: 0, taxableTotal: 0, nonTaxableTotal: t.grandTotal });
    expect(poLineTax(lines[0], true, 'NO_GST')).toMatchObject({ taxCategory: 'NON_GST', gstRate: 0 });
  });

  it('the grand total in INR (the Approval Rules amount) uses the currency rate', () => {
    const usd = poTotals([{ qty: 4, rate: 25.5, gstRate: 0, taxCategory: 'NON_GST' }], false, 'NO_GST', 83.25);
    expect(usd).toMatchObject({ grandTotal: 102, baseTotal: 8491.5 });
    expect(poTotals([{ qty: 1, rate: 10, gstRate: 0 }], true, 'GST', 0).baseTotal).toBe(10); // a missing rate counts as 1
  });

  it('the tax summary has one row per tax and rate', () => {
    expect(poTaxSummary(lines, true)).toEqual([
      { title: 'CGST', ratePct: 6, amount: 180 }, { title: 'SGST', ratePct: 6, amount: 180 },
      { title: 'CGST', ratePct: 9, amount: 103.03 }, { title: 'SGST', ratePct: 9, amount: 103.03 },
    ]);
    expect(poTaxSummary(lines, false)).toEqual([{ title: 'IGST', ratePct: 12, amount: 360 }, { title: 'IGST', ratePct: 18, amount: 206.06 }]);
    expect(poTaxSummary(lines, true, 'NO_GST')).toEqual([]);
  });

  it('a line is due on the PO date plus its delivery days, else the PO\'s delivery or required date', () => {
    expect(poLineDueDate('2026-07-25', 10)).toBe('2026-08-04');
    expect(poLineDueDate('2026-07-25', 0)).toBe('2026-07-25');
    expect(poLineDueDate('2026-07-25', null, '2026-08-15', '2026-08-01')).toBe('2026-08-15');
    expect(poLineDueDate('2026-07-25', undefined, null, '2026-08-01')).toBe('2026-08-01');
    expect(poLineDueDate('2026-07-25', undefined)).toBeNull();
  });
});

const round2 = (n: number) => Math.round(n * 100) / 100;

describe('indent to PO quantity', () => {
  const ok = { indentQty: 100, onOtherPos: 0, indentStatus: 'AU', sameItem: true };

  it('allows part of an approved indent line, and the rest on another PO', () => {
    expect(poIndentQtyRefusal({ ...ok, requested: 40 })).toBeNull();
    expect(poIndentQtyRefusal({ ...ok, requested: 60, onOtherPos: 40 })).toBeNull();
    expect(indentLinePending(100, 40)).toBe(60);
    expect(indentLinePending(100, 100)).toBe(0);
  });

  it('refuses more than other live POs leave (it would order it twice)', () => {
    expect(poIndentQtyRefusal({ ...ok, requested: 60.0001, onOtherPos: 40 })).toMatch(/Only 60 .* would order it twice/);
    expect(poIndentQtyRefusal({ ...ok, requested: 1, onOtherPos: 100 })).toMatch(/Only 0/);
  });

  it('only authorised indents, the same item and a quantity above zero', () => {
    for (const s of ['DR', 'SB', 'RJ', 'CN', 'CL']) expect(poIndentQtyRefusal({ ...ok, requested: 1, indentStatus: s })).toMatch(/authorised indent/);
    expect(poIndentQtyRefusal({ ...ok, requested: 1, sameItem: false })).toMatch(/item differs/);
    expect(poIndentQtyRefusal({ ...ok, requested: 0 })).toMatch(/more than zero/);
  });
});

describe('open PO quantity for the shortage list', () => {
  it('counts authorised POs not yet received, by item and order', () => {
    const supply = openPoSupply([
      { itemId: 'bolt', orderId: 'O1', qty: 50, grnQty: 20, status: 'AU' },
      { itemId: 'bolt', orderId: 'O1', qty: 10, grnQty: 0, status: 'AU' },
      { itemId: 'bolt', orderId: null, qty: 5, grnQty: 0, status: 'AU' },
      { itemId: 'bolt', orderId: 'O1', qty: 99, grnQty: 0, status: 'DR' },
      { itemId: 'bolt', orderId: 'O1', qty: 99, grnQty: 0, status: 'SB' },
      { itemId: 'bolt', orderId: 'O1', qty: 99, grnQty: 0, status: 'RJ' },
      { itemId: 'bolt', orderId: 'O1', qty: 99, grnQty: 0, status: 'CN' },
      { itemId: 'bolt', orderId: 'O1', qty: 99, grnQty: 99, status: 'CL' },
      { itemId: 'nut', orderId: null, qty: 8, grnQty: 8, status: 'AU' },
    ]);
    expect(supply).toEqual([{ itemId: 'bolt', orderId: 'O1', qty: 40 }, { itemId: 'bolt', orderId: null, qty: 5 }]);
  });

  it('the shortage list counts them as on order, the order\'s own first', () => {
    const rows = computeShortage({
      demands: [{ key: 'L1', itemId: 'bolt', orderId: 'O1', required: 100 }], stock: {},
      openPos: openPoSupply([{ itemId: 'bolt', orderId: 'O1', qty: 60, grnQty: 0, status: 'AU' }, { itemId: 'bolt', orderId: null, qty: 10, grnQty: 0, status: 'AU' }]),
      openIndents: [{ itemId: 'bolt', orderId: 'O1', qty: 20 }],
    });
    expect(rows[0]).toMatchObject({ onOrder: 70, onIndent: 20, shortage: 10, status: 'SHORT' });
  });

  it('a cancelled PO gives its quantity back to the list', () => {
    const before = openPoSupply([{ itemId: 'oil', orderId: null, qty: 20, grnQty: 0, status: 'AU' }]);
    const after = openPoSupply([{ itemId: 'oil', orderId: null, qty: 20, grnQty: 0, status: 'CN' }]);
    const level = [{ itemId: 'oil', minQty: 10, maxQty: 20, batchQty: 0 }];
    expect(computeShortage({ demands: [], stock: {}, openPos: before, openIndents: [], levels: level })).toEqual([]);
    expect(computeShortage({ demands: [], stock: {}, openPos: after, openIndents: [], levels: level })[0]).toMatchObject({ shortage: 20, status: 'SHORT' });
  });
});

describe('vendor price master', () => {
  const p = (over: Partial<VendorPriceRow>): VendorPriceRow => ({
    id: 'p', vendorId: 'V1', itemId: 'bolt', rate: 10, minQty: 0, validFrom: '2026-04-01', validTo: null, approvalStatus: 'APPROVED', isActive: true, currencyId: null, ...over,
  });

  it('takes the lowest approved, active price valid on the date whose minimum quantity the line reaches', () => {
    const prices = [
      p({ id: 'base', rate: 10 }), p({ id: 'bulk', rate: 9, minQty: 100 }), p({ id: 'other', vendorId: 'V2', rate: 9.5 }),
      p({ id: 'draft', rate: 1, approvalStatus: 'SUBMITTED' }), p({ id: 'off', rate: 1, isActive: false }), p({ id: 'old', rate: 1, validTo: '2026-06-30' }),
      p({ id: 'later', rate: 1, validFrom: '2026-09-01' }), p({ id: 'usd', rate: 0.1, currencyId: 'USD' }),
    ];
    expect(vendorPriceOn(prices, { itemId: 'bolt', on: '2026-07-15', qty: 10 })?.id).toBe('other');
    expect(vendorPriceOn(prices, { itemId: 'bolt', on: '2026-07-15', qty: 150 })?.id).toBe('bulk');
    expect(vendorPriceOn(prices, { itemId: 'bolt', vendorId: 'V1', on: '2026-07-15', qty: 10 })?.id).toBe('base');
    expect(vendorPriceOn(prices, { itemId: 'bolt', on: '2026-07-15', qty: 10, currencyId: 'USD' })?.id).toBe('usd');
    expect(vendorPriceOn(prices, { itemId: 'nut', on: '2026-07-15' })).toBeNull();
  });

  it('refuses a negative rate or minimum and dates the wrong way round', () => {
    expect(vendorPriceRefusal({ rate: 1, minQty: 0, validFrom: '2026-04-01', validTo: '2027-03-31' })).toBeNull();
    expect(vendorPriceRefusal({ rate: -1, minQty: 0, validFrom: '2026-04-01' })?.code).toBe('INVALID_PRICE');
    expect(vendorPriceRefusal({ rate: 1, minQty: 0, validFrom: '2026-04-01', validTo: '2026-03-31' })?.code).toBe('INVALID_DATES');
  });

  it('two prices of one vendor, item, currency and minimum quantity may not overlap in time', () => {
    const a = p({ validFrom: '2026-04-01', validTo: '2026-09-30' });
    expect(vendorPricesOverlap(a, p({ validFrom: '2026-09-30' }))).toBe(true);
    expect(vendorPricesOverlap(a, p({ validFrom: '2026-10-01' }))).toBe(false);
    expect(vendorPricesOverlap(a, p({ minQty: 100 }))).toBe(false);
    expect(vendorPricesOverlap(a, p({ vendorId: 'V2' }))).toBe(false);
    expect(vendorPricesOverlap(a, p({ currencyId: 'USD' }))).toBe(false);
  });

  it('groups picked indent lines by the chosen vendor, else the suggested one', () => {
    const { groups, missing } = groupByVendor([
      { id: 1, chosenVendorId: 'V2', suggestedVendorId: 'V1' }, { id: 2, suggestedVendorId: 'V1' }, { id: 3, chosenVendorId: null, suggestedVendorId: 'V1' }, { id: 4 },
    ]);
    expect([...groups.entries()].map(([v, ls]) => [v, ls.map((l) => l.id)])).toEqual([['V2', [1]], ['V1', [2, 3]]]);
    expect(missing.map((m) => m.id)).toEqual([4]);
  });
});

describe('purchase order statuses, numbering and grants', () => {
  it('draft or rejected: edit and submit; submitted: approve or reject; cancel until received', () => {
    expect(poActionRefusal('DR', 'edit')).toBeNull();
    expect(poActionRefusal('RJ', 'submit')).toBeNull();
    expect(poActionRefusal('SB', 'edit')).toMatch(/only a draft or a rejected/);
    expect(poActionRefusal('SB', 'approve')).toBeNull();
    expect(poActionRefusal('AU', 'approve')).toMatch(/only a submitted/);
    for (const s of ['DR', 'SB', 'AU', 'RJ'] as const) expect(poActionRefusal(s, 'cancel')).toBeNull();
    expect(poActionRefusal('AU', 'cancel', { received: true })).toMatch(/goods have been received/);
    expect(poActionRefusal('CN', 'cancel')).toMatch(/no longer be cancelled/);
    expect(poActionRefusal('CL', 'cancel')).toMatch(/no longer be cancelled/);
  });

  it('numbers POs per branch {T}/{B}/G/POI/{FY}/nnnn', () => {
    expect(formatDocNo(DEFAULT_SERIES.POI, { tenant: 'SMP', fy: '2627', no: 12, branch: 'WK' })).toBe('SMP/WK/G/POI/2627/0012');
  });

  it('Admin holds the new keys; Purchase works on POs and vendor prices but does not approve or cancel', () => {
    for (const k of ['mst.vendor_price.view', 'mst.vendor_price.approve', 'pur.po.approve', 'pur.po.cancel']) expect(ALL_PERMISSIONS).toContain(k);
    const purchase = defaultRolePermissions('purchase');
    for (const k of ['pur.po.create', 'pur.po.edit', 'pur.po.export', 'mst.vendor_price.create', 'mst.party.view', 'ord.order.view']) expect(purchase).toContain(k);
    for (const k of ['pur.po.approve', 'pur.po.cancel', 'mst.vendor_price.approve', 'mst.party.create']) expect(purchase).not.toContain(k);
  });
});
