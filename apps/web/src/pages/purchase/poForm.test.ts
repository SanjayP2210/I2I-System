import { describe, expect, it } from 'vitest';
import {
  addPendingLines, emptyPoForm, emptyPoLine, emptyVendorPriceForm, fromIndentsBody, fromIndentsProblem, PendingLine, poActions, poBody, poFormProblem, vendorPriceBody, vendorPriceProblem,
} from './poForm';

const pending = (over: Partial<PendingLine> = {}): PendingLine => ({
  indentLineId: 'il1', indentId: 'i1', indentNo: 'SMP/HO/IND/00001/2627', indentDate: '2026-07-20', orderId: null, orderNo: null, itemId: 'oil', itemCode: 'PO-OIL',
  itemName: 'Sample Hydraulic Oil', uom: 'NOS', source: 'MIN_STOCK', qty: 20, poQty: 8, pending: 12, requiredDate: null, suggestedVendorId: 'v1', suggestedVendorName: 'Sample Castings', ...over,
});

describe('purchase order form', () => {
  it('sends complete lines; a blank rate or a hidden rate is left for the server (vendor price, else purchase rate)', () => {
    const f = { ...emptyPoForm('2026-07-25'), vendorId: 'v1', refNo: ' BY MAIL ', lines: [
      { ...emptyPoLine(), itemId: 'oil', qty: '8', rate: '45', discPct: '5', deliveryDays: '10' },
      { ...emptyPoLine(), itemId: 'seal', qty: '2' },
      { ...emptyPoLine(), itemId: '', qty: '3' },
    ] };
    const b = poBody(f, { rowVersion: 3 });
    expect(b).toMatchObject({ docDate: '2026-07-25', vendorId: 'v1', refNo: 'BY MAIL', currencyId: null, orderId: null, rowVersion: 3 });
    expect(b.lines).toEqual([{ itemId: 'oil', qty: 8, rate: 45, discPct: 5, deliveryDays: 10 }, { itemId: 'seal', qty: 2 }]);
    expect(poBody(f, { hideRates: true }).lines[0]).not.toHaveProperty('rate');
  });

  it('needs a vendor and a line, and never more than is left on an indent line', () => {
    expect(poFormProblem(emptyPoForm())).toMatch(/vendor/);
    expect(poFormProblem({ ...emptyPoForm(), vendorId: 'v1' })).toMatch(/at least one line/);
    const f = addPendingLines({ ...emptyPoForm(), vendorId: 'v1' }, [{ line: pending(), qty: '' }]);
    expect(f.lines).toHaveLength(1);
    expect(f.lines[0]).toMatchObject({ itemId: 'oil', indentLineId: 'il1', qty: '12', pending: 12 });
    expect(poFormProblem(f)).toBeNull();
    expect(poFormProblem({ ...f, lines: [{ ...f.lines[0], qty: '12.5' }] })).toMatch(/at most 12/);
    expect(poFormProblem({ ...f, lines: [{ ...f.lines[0], qty: '6' }, { ...f.lines[0], qty: '7' }] })).toMatch(/take 13, but only 12/);
    expect(poFormProblem({ ...f, lines: [{ ...f.lines[0], discPct: '120' }] })).toMatch(/discount/);
  });

  it('pending lines picked again replace the quantity; the vendor\'s own rate fills the line; one order fills the header', () => {
    let f = addPendingLines({ ...emptyPoForm(), vendorId: 'v1' }, [{ line: pending({ vendorRate: 44, orderId: 'o1', orderNo: 'SMP/HO/OP/00001/2627' }), qty: '5' }]);
    expect(f).toMatchObject({ orderId: 'o1', lines: [{ qty: '5', rate: '44' }] });
    f = addPendingLines(f, [{ line: pending(), qty: '9' }]);
    expect(f.lines.map((l) => l.qty)).toEqual(['9']);
  });

  it('makes draft POs from picked indent lines: a typed quantity and vendor, else what is left and the suggested vendor', () => {
    const picked = [{ line: pending(), qty: '', vendorId: '' }, { line: pending({ indentLineId: 'il2', suggestedVendorId: null }), qty: '3', vendorId: 'v2' }];
    expect(fromIndentsBody(picked, '2026-07-25')).toEqual({ docDate: '2026-07-25', lines: [{ indentLineId: 'il1' }, { indentLineId: 'il2', qty: 3, vendorId: 'v2' }] });
    expect(fromIndentsProblem(picked)).toBeNull();
    expect(fromIndentsProblem([])).toMatch(/Tick/);
    expect(fromIndentsProblem([{ line: pending(), qty: '13', vendorId: '' }])).toMatch(/at most 12/);
    expect(fromIndentsProblem([{ line: pending({ suggestedVendorId: null }), qty: '', vendorId: '' }])).toMatch(/choose the vendor/);
  });

  it('offers only the actions the status and the user\'s keys allow', () => {
    const user = { permissions: ['pur.po.view', 'pur.po.edit', 'pur.po.approve', 'pur.po.cancel'], hiddenFields: [] } as never;
    expect(poActions(user, 'DR')).toEqual(['submit', 'cancel']);
    expect(poActions(user, 'SB')).toEqual(['approve', 'reject', 'cancel']);
    expect(poActions(user, 'AU')).toEqual(['cancel']);
    expect(poActions(user, 'AU', true)).toEqual([]);
    expect(poActions({ permissions: ['pur.po.view', 'pur.po.edit'], hiddenFields: [] } as never, 'SB')).toEqual([]);
  });
});

describe('vendor price form', () => {
  it('checks the price and sends it', () => {
    const f = { ...emptyVendorPriceForm('2026-04-01'), vendorId: 'v1', itemId: 'oil', rate: '45', validTo: '2027-03-31' };
    expect(vendorPriceProblem(f)).toBeNull();
    expect(vendorPriceBody(f, 2)).toEqual({ vendorId: 'v1', itemId: 'oil', currencyId: null, rate: 45, validFrom: '2026-04-01', validTo: '2027-03-31', isActive: true, draft: false, rowVersion: 2 });
    expect(vendorPriceProblem({ ...f, rate: '' })).toMatch(/rate/);
    expect(vendorPriceProblem({ ...f, validTo: '2026-03-31' })).toMatch(/Valid to/);
  });
});
