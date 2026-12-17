/**
 * Order Report and Invoice Report (Phase 6, 08_PAGE_GUIDE): the views of each, their columns and their math. One report with
 * views stands for the many order and invoice reports of the old system. Pure, shared by the API (rows, export) and the
 * page (tables), and unit-tested in apps/api/src/reports/order-invoice-reports.spec.ts.
 *
 * A value is always before tax unless its column says total. What is invoiced counts issued invoices only, so the order
 * report and the invoice report agree; credit notes are not deducted (the Management View and the GST summary do that).
 */
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const r4 = (n: number) => Math.round((n + Number.EPSILON) * 1e4) / 1e4;

/** How a column reads: money, quantities and counts have a total; a column with a link opens its document or the list behind a figure. */
export type ReportColumnKind = 'text' | 'date' | 'qty' | 'money' | 'count';
export interface ReportColumn { field: string; header: string; kind: ReportColumnKind; link?: boolean }
const c = (field: string, header: string, kind: ReportColumnKind = 'text', link?: boolean): ReportColumn => ({ field, header, kind, ...(link ? { link } : {}) });

interface View { label: string; hint: string; columns: readonly ReportColumn[] }

const ORDER_HEAD = [c('docNo', 'Order', 'text', true), c('docDate', 'Date', 'date'), c('party', 'Customer'), c('region', 'Region')];
const ORDER_SUMS = [c('orders', 'Orders', 'count'), c('qty', 'Quantity', 'qty'), c('value', 'Value', 'money'), c('total', 'Total with tax', 'money'), c('confirmed', 'Confirmed', 'money'), c('invoiced', 'Invoiced', 'money'), c('pendingValue', 'In hand', 'money')];

/** The views of the Order Report. `pending`: only orders still to be delivered, also those of a closed year. */
export const ORDER_REPORT_VIEW_KEYS = ['booking', 'month', 'region', 'in-hand', 'summary', 'lines', 'stock', 'bom-po'] as const;
export type OrderReportView = (typeof ORDER_REPORT_VIEW_KEYS)[number];
export const ORDER_REPORT_VIEWS: Readonly<Record<OrderReportView, View & { pending: boolean }>> = {
  booking: {
    label: 'Order booking', pending: false, hint: 'Every order booked in the period',
    columns: [...ORDER_HEAD, c('poNo', 'Customer PO'), c('orderType', 'Order type'), c('statusLabel', 'Status'), c('deliveryDate', 'Delivery', 'date'), c('marketing', 'Marketing'), c('qty', 'Quantity', 'qty'), c('value', 'Value', 'money'), c('total', 'Total with tax', 'money'), c('confirmed', 'Confirmed', 'money'), c('invoiced', 'Invoiced', 'money'), c('invoiceNos', 'Invoices')],
  },
  month: { label: 'By month', pending: false, hint: 'The order book by the month of the order', columns: [c('month', 'Month', 'text', true), ...ORDER_SUMS] },
  region: { label: 'By region', pending: false, hint: 'The order book by the customer\'s region', columns: [c('region', 'Region', 'text', true), ...ORDER_SUMS] },
  'in-hand': {
    label: 'Orders in hand', pending: true, hint: 'Orders with something still to invoice',
    columns: [...ORDER_HEAD, c('statusLabel', 'Status'), c('deliveryDate', 'Delivery', 'date'), c('daysLate', 'Days late', 'count'), c('value', 'Value', 'money'), c('invoiced', 'Invoiced', 'money'), c('pendingQty', 'Pending quantity', 'qty'), c('pendingValue', 'In hand', 'money')],
  },
  summary: {
    label: 'Pending summary', pending: true, hint: 'What is still to deliver, by customer',
    columns: [c('party', 'Customer', 'text', true), c('region', 'Region'), c('orders', 'Orders', 'count'), c('lines', 'Pending lines', 'count'), c('late', 'Late lines', 'count'), c('pendingQty', 'Pending quantity', 'qty'), c('pendingValue', 'Pending value', 'money'), c('deliveryDate', 'Oldest delivery', 'date')],
  },
  lines: {
    label: 'Pending lines', pending: true, hint: 'Order lines still to deliver',
    columns: [...ORDER_HEAD, c('poNo', 'Customer PO'), c('statusLabel', 'Status'), c('itemCode', 'Part code'), c('item', 'Item'), c('uom', 'Unit'), c('deliveryDate', 'Delivery', 'date'), c('qty', 'Ordered', 'qty'), c('invoicedQty', 'Invoiced', 'qty'), c('pendingQty', 'Pending', 'qty'), c('pendingValue', 'Pending value', 'money')],
  },
  stock: {
    label: 'Stock against orders', pending: true, hint: 'Pending quantity of each item beside the usable stock',
    columns: [c('itemCode', 'Part code', 'text', true), c('item', 'Item'), c('uom', 'Unit'), c('orders', 'Orders', 'count'), c('pendingQty', 'Pending', 'qty'), c('stockQty', 'Usable stock', 'qty'), c('blockedQty', 'Blocked for orders', 'qty'), c('shortQty', 'Short', 'qty')],
  },
  'bom-po': {
    label: 'BOM and purchase', pending: true, hint: 'Whether each pending line has its BOM, production order and purchase orders',
    columns: [...ORDER_HEAD, c('itemCode', 'Part code'), c('item', 'Item'), c('pendingQty', 'Pending', 'qty'), c('bom', 'BOM'), c('prodOrders', 'Production orders'), c('purchaseOrders', 'Purchase orders'), c('deliveryDate', 'Delivery', 'date'), c('plannedEnd', 'Production planned to', 'date')],
  },
};

const INVOICE_HEAD = [c('docNo', 'Invoice', 'text', true), c('docDate', 'Date', 'date'), c('party', 'Customer')];
const INVOICE_SUMS = [c('invoices', 'Invoices', 'count'), c('qty', 'Quantity', 'qty'), c('value', 'Value', 'money'), c('tax', 'Tax', 'money'), c('total', 'Invoice total', 'money')];

/** The views of the Invoice Report. */
export const INVOICE_REPORT_VIEW_KEYS = ['list', 'industry', 'region', 'dispatch', 'pending', 'production'] as const;
export type InvoiceReportView = (typeof INVOICE_REPORT_VIEW_KEYS)[number];
export const INVOICE_REPORT_VIEWS: Readonly<Record<InvoiceReportView, View>> = {
  list: {
    label: 'Invoices', hint: 'Every invoice issued in the period',
    columns: [...INVOICE_HEAD, c('typeLabel', 'Type'), c('city', 'City'), c('region', 'Region'), c('industry', 'Industry'), c('orderNo', 'Order'), c('orderType', 'Order type'), c('marketing', 'Marketing'), c('qty', 'Quantity', 'qty'), c('value', 'Value', 'money'), c('tax', 'Tax', 'money'), c('total', 'Invoice total', 'money')],
  },
  industry: { label: 'By industry', hint: 'Sales by the customer\'s industry', columns: [c('industry', 'Industry', 'text', true), ...INVOICE_SUMS] },
  region: { label: 'By region', hint: 'Sales by the customer\'s region', columns: [c('region', 'Region', 'text', true), ...INVOICE_SUMS] },
  dispatch: {
    label: 'Dispatch details', hint: 'How the goods of each invoice went out',
    columns: [...INVOICE_HEAD, c('shipTo', 'Ship to'), c('challanNo', 'Challan'), c('transporter', 'Transporter'), c('vehicleNo', 'Vehicle'), c('lrNo', 'LR number'), c('lrDate', 'LR date', 'date'), c('ewayNo', 'E-way bill'), c('ewayValid', 'E-way bill valid to', 'date'), c('qty', 'Quantity', 'qty')],
  },
  pending: {
    label: 'Pending orders', hint: 'Orders waiting for an invoice, and whether Invoice Clearance released them',
    columns: [...ORDER_HEAD, c('industry', 'Industry'), c('statusLabel', 'Status'), c('clearance', 'Invoice clearance'), c('deliveryDate', 'Delivery', 'date'), c('pendingQty', 'To invoice', 'qty'), c('pendingValue', 'Value to invoice', 'money')],
  },
  production: {
    label: 'Production and invoice', hint: 'The production orders behind each invoiced item',
    columns: [...INVOICE_HEAD, c('orderNo', 'Order'), c('itemCode', 'Part code'), c('item', 'Item'), c('qty', 'Invoiced', 'qty'), c('prodOrders', 'Production orders'), c('madeQty', 'Produced', 'qty')],
  },
};

/** Where a customer without a region or an industry is counted, so nothing drops out of a total. */
export const NOT_SET = 'Not set';
/** The customer's sales region: the one on the Party Master, else its state. */
export const regionOf = (p: { region?: { name: string } | null; state?: { name: string } | null }): string => p.region?.name || p.state?.name || NOT_SET;
export const industryOf = (p: { industry?: { name: string } | null }): string => p.industry?.name || NOT_SET;

/** What is left of an order line after its issued invoices: the quantity, and its share of the line's value. */
export function pendingLine(l: { qty: number; amount: number; invoicedQty: number }): { pendingQty: number; pendingValue: number } {
  const pendingQty = Math.max(0, r4(l.qty - l.invoicedQty));
  return { pendingQty, pendingValue: l.qty > 0 ? r2((l.amount * pendingQty) / l.qty) : 0 };
}

/** Whole days a delivery is late on a date (0: not due yet, or no date). */
export const daysLate = (due: string | null | undefined, today: string): number => (due ? Math.max(0, Math.round((Date.parse(today) - Date.parse(due)) / 86_400_000)) : 0);

export type GroupRow = Record<string, number | string> & { key: string };
/** Adds rows up by a key: how many there are in the `count` field, and the sum of each field of `sums`. Sorted by the key. */
export function groupRows<T extends object>(rows: readonly T[], key: (r: T) => string, count: string, sums: readonly string[]): GroupRow[] {
  const by = new Map<string, GroupRow>();
  for (const r of rows) {
    const k = key(r);
    let g = by.get(k);
    if (!g) { g = { key: k, [count]: 0 } as GroupRow; for (const s of sums) g[s] = 0; by.set(k, g); }
    g[count] = Number(g[count]) + 1;
    for (const s of sums) g[s] = r4(Number(g[s]) + Number((r as Record<string, unknown>)[s] ?? 0));
  }
  return [...by.values()].sort((a, b) => a.key.localeCompare(b.key));
}

/** The total of every money, quantity and count column over all the rows, not only the page shown. Days late are not added up. */
export function reportTotals(columns: readonly ReportColumn[], rows: readonly object[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const col of columns) {
    if (col.kind === 'text' || col.kind === 'date' || col.field === 'daysLate') continue;
    const sum = rows.reduce((s: number, r) => s + Number((r as Record<string, unknown>)[col.field] ?? 0), 0);
    out[col.field] = col.kind === 'money' ? r2(sum) : r4(sum);
  }
  return out;
}
