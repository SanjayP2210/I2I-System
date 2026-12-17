import { describe, expect, it } from 'vitest';
import { formatDate, formatINR } from './format';
import { CLUSTERS, landingPath, NAV, navItemFor, searchNav, visibleNav } from './nav';
import { can, isHidden } from './permissions';

const clerk = { isAdmin: false, permissions: ['mst.item.view', 'mst.item.create'], hiddenFields: ['purchase_rate'] };
/** Admin's rights are the keys of its role, like anyone's (it starts with the whole catalog). */
const admin = {
  isAdmin: true,
  permissions: ['mst.party.view', 'mst.item.view', 'mst.ledger.view', 'sys.role.view', 'sys.role.edit', 'sys.user.view', 'sys.user.edit', 'sys.setting.view', 'sys.import.create', 'sys.audit.view'],
  hiddenFields: [],
};

describe('permissions', () => {
  it('a user can do only what their roles hold', () => {
    expect(can(admin, 'sys.role.edit')).toBe(true);
    expect(can(clerk, 'mst.item.create')).toBe(true);
    expect(can(clerk, 'mst.item.edit')).toBe(false);
    expect(can(null, 'mst.item.view')).toBe(false);
  });
  it('Admin has no shortcut: a right taken off the Admin role is gone', () => {
    expect(can({ ...admin, permissions: [] }, 'sys.role.edit')).toBe(false);
  });
  it('hidden fields come from the roles, Admin included', () => {
    expect(isHidden(clerk, 'purchase_rate')).toBe(true);
    expect(isHidden(admin, 'purchase_rate')).toBe(false);
    expect(isHidden({ ...admin, hiddenFields: ['purchase_rate'] }, 'purchase_rate')).toBe(true);
  });
});

describe('navigation', () => {
  it('gives every page its own icon (the collapsed sidebar shows icons only)', () => {
    const icons = NAV.flatMap((g) => g.items.map((i) => i.icon));
    expect(icons.every(Boolean)).toBe(true);
    expect(new Set(icons).size).toBe(icons.length);
  });
  it('slice 2d-1: Invoice Clearance under Orders and Invoices under Dispatch, each behind its own view right', () => {
    const billing = { isAdmin: false, permissions: ['dis.invoice.view', 'dis.invoice.create'], hiddenFields: [] };
    expect(visibleNav(billing).map((g) => [g.label, g.items.map((i) => i.path)])).toEqual([['Dispatch', ['/dispatch/invoices']]]);
    const control = { isAdmin: false, permissions: ['ord.invoice_clearance.view'], hiddenFields: [] };
    expect(visibleNav(control).map((g) => [g.label, g.items.map((i) => i.path)])).toEqual([['Orders', ['/orders/invoice-clearance']]]);
    expect(navItemFor('/orders/invoice-clearance/abc')?.label).toBe('Invoice Clearance');
    expect(navItemFor('/dispatch/invoices/new')?.label).toBe('Invoices');
  });
  it('shows only permitted pages and drops empty groups', () => {
    const groups = visibleNav(clerk);
    expect(groups.map((g) => g.label)).toEqual(['Masters']);
    expect(groups[0].items.map((i) => i.path)).toEqual(['/masters/items']);
  });
  it('groups the sidebar by cluster, in the order of docs 07 and 13', () => {
    const order = NAV.map((g) => CLUSTERS.indexOf(g.label));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(NAV.map((g) => g.label)).toEqual(['Management', 'Sales', 'Orders', 'Purchase', 'Stores', 'Quality', 'Production', 'Dispatch', 'Accounts', 'After-sales', 'Staff Expenses', 'Masters', 'System']);
    expect(NAV.find((g) => g.label === 'After-sales')!.items.map((i) => i.path)).toEqual(['/service/requests', '/service/free-replacements', '/service/repairs', '/service/returns', '/service/warranty']);
    expect(NAV.find((g) => g.label === 'Quality')!.items.map((i) => i.path)).toEqual(['/quality/inward', '/quality/pending', '/quality/rejection-memos', '/quality/daily-inspection', '/quality/supplier-rejections', '/quality/rejection-reasons']);
    expect(NAV.find((g) => g.label === 'Purchase')!.items.map((i) => i.path)).toEqual([
      '/purchase/shortage', '/purchase/indents', '/purchase/stock-levels', '/purchase/orders', '/purchase/orders/pending', '/purchase/orders/from-indents', '/purchase/po-lines',
    ]);
    expect(NAV.find((g) => g.label === 'Stores')!.items.map((i) => i.path)).toEqual(['/stores/stock-statement', '/stores/item-ledger', '/stores/stock-journal', '/stores/opening-stock', '/stores/gate-passes', '/stores/grn', '/stores/grn-pending', '/stores/requisitions',
      '/stores/issues', '/stores/issue-returns', '/stores/wip', '/stores/stock/valuation', '/stores/stock/ageing', '/stores/stock/non-moving', '/stores/stock/consumption', '/stores/stock/min-max']);
    expect(NAV.find((g) => g.label === 'Accounts')!.items.map((i) => i.path)).toEqual([
      '/accounts/receipts', '/accounts/cheque-returns', '/accounts/journals', '/accounts/receivables', '/accounts/party-balance', '/accounts/ledger', '/accounts/ledger-mapping',
      '/accounts/vendor-bills', '/accounts/vendor-payments', '/accounts/notes', '/accounts/opening-balances', '/accounts/tds-sections',
      '/accounts/vendor-outstanding', '/accounts/payables-ageing', '/accounts/vendor-ledger', '/accounts/bill-settlement', '/accounts/tds-report',
      '/accounts/tds-challans', '/accounts/tds-return',
      '/accounts/trial-balance', '/accounts/day-book', '/accounts/cash-bank-book', '/accounts/profit-loss', '/accounts/balance-sheet', '/accounts/gst-summary', '/accounts/books-check', '/accounts/year-end',
      '/masters/ledgers', '/masters/currencies', '/masters/payment-terms',
    ]);
    expect(NAV.find((g) => g.label === 'Production')!.items.map((i) => i.path)).toEqual(['/production/boms', '/production/order-boms', '/production/orders', '/production/job-cards']);
  });
  it('shows Pending Approvals to an approver of parties, items or ledgers, and to nobody else', () => {
    const paths = (permissions: string[]) => visibleNav({ permissions, hiddenFields: [] }).flatMap((g) => g.items.map((i) => i.path));
    for (const key of ['mst.party.approve', 'mst.item.approve', 'mst.ledger.approve']) expect(paths([key])).toContain('/masters/approvals');
    expect(paths(['mst.party.view', 'mst.item.edit', 'mst.ledger.create'])).not.toContain('/masters/approvals');
    expect(landingPath({ permissions: ['mst.ledger.approve'], hiddenFields: [] }, '/masters/approvals')).toBe('/masters/approvals');
  });
  it('can() with a list means any one of them', () => {
    expect(can(clerk, ['sys.role.view', 'mst.item.view'])).toBe(true);
    expect(can(clerk, ['sys.role.view'])).toBe(false);
    expect(can(clerk, [])).toBe(false);
  });
  it('Ctrl+K finds pages by keyword but never a page the user cannot open', () => {
    expect(searchNav(admin, 'gstin').map((i) => i.path)).toEqual(['/masters/parties']);
    expect(searchNav(clerk, 'gstin')).toEqual([]);
    expect(searchNav(clerk, 'item').map((i) => i.path)).toEqual(['/masters/items']);
  });
});

describe('landing page after sign-in', () => {
  it('returns to the wanted page only if this user may open it', () => {
    expect(landingPath(clerk, '/masters/items?q=bolt')).toBe('/masters/items?q=bolt');
    expect(landingPath(clerk, '/masters/items/abc')).toBe('/masters/items/abc');
    expect(landingPath(clerk, '/admin/audit')).toBe('/');
    expect(landingPath(admin, '/admin/audit')).toBe('/admin/audit');
  });
  it('My work and the Sales pages follow their rules: My work is for everyone, Quotations need its View key', () => {
    expect(landingPath(clerk, '/my-work')).toBe('/my-work');
    expect(landingPath(clerk, '/sales/quotations/abc')).toBe('/');
    expect(landingPath({ permissions: ['sal.quotation.view'], hiddenFields: [] }, '/sales/quotations/abc')).toBe('/sales/quotations/abc');
  });
  it('ignores unknown, missing and off-site targets', () => {
    expect(landingPath(admin, undefined)).toBe('/');
    expect(landingPath(admin, '/nowhere')).toBe('/');
    expect(landingPath(admin, '//evil.example')).toBe('/');
    expect(landingPath(admin, 'https://evil.example')).toBe('/');
  });
});

describe('Indian formatting', () => {
  it('groups rupees in lakh and crore', () => {
    expect(formatINR(12345678.5)).toBe('₹1,23,45,678.50');
    expect(formatINR('1500')).toBe('₹1,500.00');
    expect(formatINR(null)).toBe('');
  });
  it('shows dates as DD-MM-YYYY', () => {
    expect(formatDate(new Date(2026, 11, 8))).toBe('08-12-2026');
    expect(formatDate('not a date')).toBe('');
  });
});

describe('accounts pages in the sidebar (Phase 4a)', () => {
  it('each page behind its own view right; Ledger View and Ledger Mapping are told apart', () => {
    expect(navItemFor('/accounts/receipts/new')?.label).toBe('Receipts');
    expect(navItemFor('/accounts/journals/abc')?.label).toBe('Journals');
    expect(navItemFor('/accounts/ledger')?.label).toBe('Ledger View');
    expect(navItemFor('/accounts/ledger-mapping')?.label).toBe('Ledger Mapping');
    const cashier = { permissions: ['acc.receipt.view', 'acc.receipt.create'], hiddenFields: [] };
    expect(visibleNav(cashier).map((g) => [g.label, g.items.map((i) => i.path)])).toEqual([['Accounts', ['/accounts/receipts']]]);
    expect(landingPath(cashier, '/accounts/receipts/abc')).toBe('/accounts/receipts/abc');
    expect(landingPath(cashier, '/accounts/ledger-mapping')).toBe('/');
    const reports = { permissions: ['acc.open_item.view'], hiddenFields: [] };
    expect(visibleNav(reports).flatMap((g) => g.items.map((i) => i.path))).toEqual(['/accounts/receivables', '/accounts/party-balance']);
  });
});

describe('payables pages in the sidebar (Phase 4b)', () => {
  it('each page behind its own right; Vendor Ledger is not the Ledger View; My work links land on the records', () => {
    expect(navItemFor('/accounts/vendor-bills/abc')?.label).toBe('Vendor Bills');
    expect(navItemFor('/accounts/vendor-payments/new')?.label).toBe('Vendor Payments');
    expect(navItemFor('/accounts/notes/abc')?.label).toBe('Debit and Credit Notes');
    expect(navItemFor('/accounts/opening-balances/abc')?.label).toBe('Opening Balances');
    expect(navItemFor('/accounts/tds-sections/new')?.label).toBe('TDS Sections');
    expect(navItemFor('/accounts/vendor-ledger')?.label).toBe('Vendor Ledger');
    const payables = { permissions: ['acc.payable.view'], hiddenFields: [] };
    expect(visibleNav(payables).flatMap((g) => g.items.map((i) => i.path))).toEqual([
      '/accounts/vendor-outstanding', '/accounts/payables-ageing', '/accounts/vendor-ledger', '/accounts/bill-settlement', '/accounts/tds-report',
    ]);
    const clerk = { permissions: ['acc.vendor_bill.view', 'acc.payment.view'], hiddenFields: [] };
    expect(landingPath(clerk, '/accounts/vendor-bills/abc')).toBe('/accounts/vendor-bills/abc');
    expect(landingPath(clerk, '/accounts/vendor-payments/abc')).toBe('/accounts/vendor-payments/abc');
    expect(landingPath(clerk, '/accounts/notes/abc')).toBe('/');
    expect(searchNav(clerk, 'three way match').map((i) => i.path)).toEqual(['/accounts/vendor-bills']);
  });
});

describe('order pages in the sidebar (Phase 2b)', () => {
  it('a path belongs to the longest sidebar path it starts with', () => {
    expect(navItemFor('/orders/clearance')?.label).toBe('Order Clearance');
    expect(navItemFor('/orders/stock-block')?.label).toBe('Order Stock Block');
    expect(navItemFor('/orders/abc')?.label).toBe('Orders');
  });
  it('order control sees Order Clearance without Orders rights; a Sales user does not', () => {
    const control = { permissions: ['ord.clearance.view'], hiddenFields: [] };
    expect(landingPath(control, '/orders/clearance')).toBe('/orders/clearance');
    expect(landingPath(control, '/orders/abc')).toBe('/');
    const sales = { permissions: ['ord.order.view'], hiddenFields: [] };
    expect(landingPath(sales, '/orders/clearance')).toBe('/');
    expect(visibleNav(sales).find((g) => g.label === 'Orders')?.items.map((i) => i.label)).toEqual(['Orders']);
  });
});
