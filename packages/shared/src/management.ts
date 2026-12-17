/**
 * Management View (Phase 6e; 08, 10): the shapes and small rules of the Owner dashboard. Pure functions, shared by the API
 * and the web app and unit-tested in apps/api/src/reports/management.spec.ts.
 */
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Where a figure leads: its report with the same filters, and the key that opens it. */
export interface Drill { path: string; permission: string }
export interface MonthFigure { month: string; sales: number; collections: number }
export interface AgeFigure { key: string; label: string; amount: number }
export interface ApprovalFigure { docType: string; label: string; count: number; oldestDays: number; drill: Drill }

export interface ManagementView {
  scope: { fyCode: string; from: string; to: string; asOf: string; allBranches: boolean; branches: string[] };
  sales: { net: number; tax: number; total: number; creditNotes: number; invoices: number; drill: Drill };
  collections: { amount: number; receipts: number; drill: Drill };
  months: MonthFigure[];
  receivables: { outstanding: number; overdue: number; advance: number; buckets: AgeFigure[]; drill: Drill };
  payables: { outstanding: number; overdue: number; dueSoon: number; drill: Drill };
  stock: { value?: number; items: number; drill: Drill };
  shortage: { items: number; belowMinimum: number; drill: Drill };
  production: { orders: number; pendingQty: number; jobCards: number; drill: Drill };
  wip: { value?: number; lines: number; drill: Drill };
  approvals: { total: number; types: ApprovalFigure[] };
  service: { open: number; drill: Drill };
  warranty: { claims: number; freeReplacements: number; drill: Drill };
}

/** Payables falling due within this many days count as due soon. */
export const DUE_SOON_DAYS = 7;

/** Every month from the period's first to its last, so a month without sales still shows. */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.slice(0, 7).split('-').map(Number);
  const end = to.slice(0, 7);
  while (out.length < 24) {
    const k = `${y}-${String(m).padStart(2, '0')}`;
    if (k > end) break;
    out.push(k);
    if (++m > 12) { m = 1; y++; }
  }
  return out;
}

/** Sales and collections by month, months without either at zero. Sales are net of credit notes (a negative amount). */
export function monthFigures(from: string, to: string, sales: readonly { month: string; amount: number }[], collections: readonly { month: string; amount: number }[]): MonthFigure[] {
  const sum = (l: readonly { month: string; amount: number }[], k: string) => r2(l.filter((x) => x.month === k).reduce((s, x) => s + x.amount, 0));
  return monthsBetween(from, to).map((month) => ({ month, sales: sum(sales, month), collections: sum(collections, month) }));
}

/** Adds the ageing of several branches up by bucket, in the buckets' order. */
export function addBuckets(buckets: readonly { key: string; label: string }[], rows: readonly { buckets: Record<string, number> }[]): AgeFigure[] {
  return buckets.map((b) => ({ key: b.key, label: b.label, amount: r2(rows.reduce((s, r) => s + (r.buckets[b.key] ?? 0), 0)) }));
}

export interface ManagementRow { section: string; figure: string; value: number; /** The value is an amount of money, not a count. */ money?: boolean }

/** The figures as rows, for the export: one line per figure, hidden ones left out. */
export function managementRows(v: ManagementView): ManagementRow[] {
  const out: ManagementRow[] = [];
  const add = (section: string, figure: string, value: number | undefined) => { if (value !== undefined) out.push({ section, figure, value, money: true }); };
  const count = (section: string, figure: string, value: number) => { out.push({ section, figure, value }); };
  add('Sales', 'Sales before tax, less credit notes', v.sales.net); add('Sales', 'Tax', v.sales.tax); add('Sales', 'Invoiced total', v.sales.total); add('Sales', 'Credit notes before tax', v.sales.creditNotes); count('Sales', 'Invoices', v.sales.invoices);
  add('Collections', 'Received', v.collections.amount); count('Collections', 'Receipts', v.collections.receipts);
  for (const m of v.months) { add(`Month ${m.month}`, 'Sales before tax', m.sales); add(`Month ${m.month}`, 'Collections', m.collections); }
  add('Receivables', 'Outstanding', v.receivables.outstanding); add('Receivables', 'Overdue', v.receivables.overdue); add('Receivables', 'Advances held', v.receivables.advance);
  for (const b of v.receivables.buckets) add('Receivables', b.label, b.amount);
  add('Payables', 'Outstanding', v.payables.outstanding); add('Payables', 'Overdue', v.payables.overdue); add('Payables', `Due within ${DUE_SOON_DAYS} days`, v.payables.dueSoon);
  add('Stock', 'Value', v.stock.value); count('Stock', 'Items in stock', v.stock.items); count('Stock', 'Order lines short', v.shortage.items); count('Stock', 'Items below minimum', v.shortage.belowMinimum);
  count('Production', 'Orders in progress', v.production.orders); count('Production', 'Quantity still to make', v.production.pendingQty); count('Production', 'Open job cards', v.production.jobCards); count('Production', 'Material in WIP (lines)', v.wip.lines); add('Production', 'WIP value', v.wip.value);
  for (const a of v.approvals.types) count('Waiting for approval', a.label, a.count);
  count('Service', 'Open service requests', v.service.open); count('Service', 'Warranty claims in the period', v.warranty.claims); count('Service', 'Free replacements in the period', v.warranty.freeReplacements);
  return out;
}
