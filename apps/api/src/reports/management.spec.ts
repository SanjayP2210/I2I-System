import { addBuckets, defaultRolePermissions, isKnownPermission, managementRows, ManagementView, monthFigures, monthsBetween } from '@erp/shared';

/** Phase 6e: the Management View's small rules. Invented figures. */
const drill = { path: '/x', permission: 'dis.invoice.view' };
const view: ManagementView = {
  scope: { fyCode: '2627', from: '2026-04-01', to: '2026-05-31', asOf: '2026-12-17', allBranches: false, branches: ['HO'] },
  sales: { net: 100, tax: 18, total: 118, creditNotes: 0, invoices: 1, drill }, collections: { amount: 50, receipts: 1, drill }, months: [{ month: '2026-04', sales: 100, collections: 50 }],
  receivables: { outstanding: 68, overdue: 0, advance: 0, buckets: [{ key: 'NOT_DUE', label: 'Not due', amount: 68 }], drill }, payables: { outstanding: 0, overdue: 0, dueSoon: 0, drill }, stock: { value: 999, items: 1, drill },
  shortage: { items: 0, belowMinimum: 0, drill }, production: { orders: 0, pendingQty: 0, jobCards: 0, drill }, wip: { value: 5, lines: 1, drill }, approvals: { total: 2, types: [{ docType: 'dis.invoice', label: 'Invoices', count: 2, oldestDays: 3, drill }] },
  service: { open: 0, drill }, warranty: { claims: 0, freeReplacements: 0, drill },
};

describe('Management View (6e)', () => {
  it('months: every month of the period, across the new year, empty ones at zero, credit notes taken off', () => {
    expect(monthsBetween('2026-11-15', '2027-02-01')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
    expect(monthFigures('2026-04-01', '2026-06-30', [{ month: '2026-04', amount: 100 }, { month: '2026-04', amount: -30.5 }], [{ month: '2026-06', amount: 7 }])).toEqual([
      { month: '2026-04', sales: 69.5, collections: 0 }, { month: '2026-05', sales: 0, collections: 0 }, { month: '2026-06', sales: 0, collections: 7 },
    ]);
  });
  it('ageing adds up over branches', () => {
    expect(addBuckets([{ key: 'A', label: '1-30' }, { key: 'B', label: '31-60' }], [{ buckets: { A: 10.1 } }, { buckets: { A: 0.2, B: 5 } }])).toEqual([{ key: 'A', label: '1-30', amount: 10.3 }, { key: 'B', label: '31-60', amount: 5 }]);
  });
  it('the export lists every figure; hidden values are left out', () => {
    const has = (v: ManagementView, f: string) => managementRows(v).some((r) => r.figure === f);
    expect(managementRows(view).find((r) => r.section === 'Waiting for approval')).toEqual({ section: 'Waiting for approval', figure: 'Invoices', value: 2 });
    expect([has(view, 'WIP value'), has({ ...view, wip: { lines: 1, drill }, stock: { items: 1, drill } }, 'WIP value')]).toEqual([true, false]);
  });
  it('the Owner may open every report behind a tile, to read only', () => {
    const keys = defaultRolePermissions('owner');
    for (const r of ['rpt.management', 'dis.invoice', 'acc.receipt', 'acc.open_item', 'acc.payable', 'sto.stock_report', 'pur.shortage', 'prd.order', 'sto.stock', 'ser.service_request']) {
      expect(isKnownPermission(`${r}.view`)).toBe(true);
      expect([r, keys.includes(`${r}.view`)]).toEqual([r, true]);
    }
    for (const k of ['dis.invoice.create', 'acc.receipt.create', 'prd.order.edit']) expect(keys).not.toContain(k);
  });
});
