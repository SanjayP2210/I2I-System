import {
  daysLate, defaultRolePermissions, groupRows, industryOf, INVOICE_REPORT_VIEWS, NOT_SET, ORDER_REPORT_VIEWS, pendingLine, regionOf, reportTotals,
} from '@erp/shared';

/** Order Report and Invoice Report (Phase 6): the math and the views. Invented amounts. */
describe('Order Report and Invoice Report', () => {
  it('a pending line keeps its share of the value; over-invoiced or empty lines have nothing left', () => {
    expect(pendingLine({ qty: 4, amount: 1000, invoicedQty: 1 })).toEqual({ pendingQty: 3, pendingValue: 750 });
    expect(pendingLine({ qty: 3, amount: 100, invoicedQty: 1 })).toEqual({ pendingQty: 2, pendingValue: 66.67 });
    expect(pendingLine({ qty: 2, amount: 500, invoicedQty: 2 })).toEqual({ pendingQty: 0, pendingValue: 0 });
    expect(pendingLine({ qty: 2, amount: 500, invoicedQty: 5 }).pendingQty).toBe(0);
  });

  it('the region is the party\'s, else its state; blanks are counted as Not set, never dropped', () => {
    expect(regionOf({ region: { name: 'West' }, state: { name: 'Goa' } })).toBe('West');
    expect(regionOf({ region: null, state: { name: 'Goa' } })).toBe('Goa');
    expect([regionOf({}), industryOf({ industry: null }), industryOf({ industry: { name: 'Foundry' } })]).toEqual([NOT_SET, NOT_SET, 'Foundry']);
  });

  it('days late: only after the delivery date', () => {
    expect([daysLate('2026-08-01', '2026-08-11'), daysLate('2026-08-11', '2026-08-11'), daysLate('2026-09-01', '2026-08-11'), daysLate(null, '2026-08-11')]).toEqual([10, 0, 0, 0]);
  });

  it('groups add up to the total of the list, to the paisa', () => {
    const rows = [{ region: 'West', qty: 1, value: 0.1 }, { region: 'West', qty: 2, value: 0.2 }, { region: 'North', qty: 3, value: 10 }];
    const g = groupRows(rows, (r) => r.region, 'orders', ['qty', 'value']);
    expect(g).toEqual([{ key: 'North', orders: 1, qty: 3, value: 10 }, { key: 'West', orders: 2, qty: 3, value: 0.3 }]);
    const cols = ORDER_REPORT_VIEWS.region.columns;
    expect(reportTotals(cols, g).value).toBe(10.3);
    expect(reportTotals(cols, g)).toMatchObject({ orders: 3, qty: 6 });
  });

  it('totals only what adds up: text, dates and days late have none', () => {
    const t = reportTotals(ORDER_REPORT_VIEWS['in-hand'].columns, [{ docNo: 'A', daysLate: 5, pendingQty: 2, pendingValue: 10, value: 10, invoiced: 0 }]);
    expect(Object.keys(t).sort()).toEqual(['invoiced', 'pendingQty', 'pendingValue', 'value']);
  });

  it('every view has columns, one of them opening its document or list, and no column twice', () => {
    for (const v of [...Object.values(ORDER_REPORT_VIEWS), ...Object.values(INVOICE_REPORT_VIEWS)]) {
      expect(v.columns.filter((c) => c.link)).toHaveLength(1);
      expect(new Set(v.columns.map((c) => c.field)).size).toBe(v.columns.length);
    }
  });

  it('Order Control reads the order report, Billing the invoice report, the Owner both', () => {
    const has = (role: 'owner' | 'billing' | 'order_control', key: string) => defaultRolePermissions(role).includes(key);
    expect([has('order_control', 'rpt.order.export'), has('order_control', 'rpt.invoice.view'), has('billing', 'rpt.invoice.export'), has('billing', 'rpt.order.view'), has('owner', 'rpt.order.view'), has('owner', 'rpt.invoice.view')]).toEqual([true, false, true, false, true, true]);
  });
});
