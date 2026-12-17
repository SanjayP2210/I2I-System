import { Link, useSearchParams } from 'react-router-dom';
import { INVOICE_REPORT_VIEW_KEYS, INVOICE_REPORT_VIEWS, InvoiceReportView, ORDER_REPORT_VIEW_KEYS, ORDER_REPORT_VIEWS, ORDER_STATUSES, OrderReportView, ReportColumn } from '@erp/shared';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatINR, formatNumber } from '@/lib/format';
import { useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { RefSelect } from '@/components/RefSelect';
import { Alert, Button, Checkbox, Field, Input, Loading, PageHeader } from '@/components/ui';
import { errorText } from '@/lib/api';
import { GridCard, Td } from '../accounts/payablesUi';
import { monthLabel } from '../accounts/booksView';

type Kind = 'orders' | 'invoices';
interface Row { id: string; branch?: string; link?: { path: string; permission: string }; drill?: Record<string, string>; [field: string]: unknown }
interface Report { items: Row[]; total: number; summary: { view: string; totals: Record<string, number>; regions: string[]; industries: string[] } }

const KINDS = {
  orders: { title: 'Order Report', path: '/reports/orders', permission: 'rpt.order.export', first: 'booking', views: ORDER_REPORT_VIEW_KEYS.map((k) => [k, ORDER_REPORT_VIEWS[k]] as const), search: 'Order, customer PO, customer or item', about: 'Values are before tax. Invoiced counts issued invoices.' },
  invoices: { title: 'Invoice Report', path: '/reports/invoices', permission: 'rpt.invoice.export', first: 'list', views: INVOICE_REPORT_VIEW_KEYS.map((k) => [k, INVOICE_REPORT_VIEWS[k]] as const), search: 'Invoice, order, customer or item', about: 'Issued invoices, before credit notes. Value is before tax.' },
} as const;
const FILTERS = ['view', 'month', 'from', 'to', 'region', 'industry', 'partyId', 'status', 'itemId', 'allBranches'] as const;
/** The order statuses a filter offers; the pending views only hold the first ones. */
const STATUS: FilterDef = { key: 'status', label: 'Status', options: Object.entries(ORDER_STATUSES) };

/** A cell as its column reads: ₹ amounts, plain quantities, DD-MM-YYYY dates. */
export function reportCell(col: Pick<ReportColumn, 'kind' | 'field'>, v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (col.kind === 'money') return formatINR(Number(v));
  if (col.kind === 'qty' || col.kind === 'count') return formatNumber(Number(v));
  if (col.kind === 'date') return formatDate(String(v));
  return col.field === 'month' ? monthLabel(String(v)) : String(v);
}

/**
 * /reports/orders and /reports/invoices (Phase 6): one page per report with its views, the same filters kept while the view
 * changes, totals of every row and not only of the page, Export and PDF of what is shown. A document number opens its
 * document; a month, region, customer, industry or item opens the list behind its figures.
 */
function OrderInvoiceReport({ kind }: { kind: Kind }) {
  const k = KINDS[kind];
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const list = useServerList<Row>(`report-${kind}`, k.path, FILTERS);
  const data = list.query.data as unknown as Report | undefined;
  const view = params.get('view') ?? k.first;
  const meta = k.views.find(([key]) => key === view)?.[1] ?? k.views[0][1];
  const all = list.filters.allBranches === 'true';
  const columns: readonly ReportColumn[] = [...(all && data?.items.some((r) => r.branch) ? [{ field: 'branch', header: 'Branch', kind: 'text' as const }] : []), ...meta.columns];
  const right = (c: ReportColumn) => c.kind === 'money' || c.kind === 'qty' || c.kind === 'count';
  /** Another view or the list behind a figure keeps the other filters. */
  const href = (next: Record<string, string>) => { const p = new URLSearchParams(params); p.delete('page'); if (next.month) { p.delete('from'); p.delete('to'); } for (const [a, b] of Object.entries(next)) p.set(a, b); return `?${p}`; };
  const options = (of: string[] | undefined) => (of ?? []).map((x) => [x, x] as const);
  const hasStatus = kind === 'orders';
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / list.pageSize));
  const totals = data?.summary.totals ?? {};
  return (
    <>
      <PageHeader title={k.title} description={`${meta.hint}. ${k.about}`} />
      <nav aria-label="Views" className="mb-3 flex flex-wrap gap-2">
        {k.views.map(([key, v]) => {
          const p = new URLSearchParams(params); p.set('view', key); p.delete('page'); p.delete('itemId');
          return <Button key={key} size="sm" variant={v === meta ? 'primary' : 'secondary'} aria-pressed={v === meta} onClick={() => setParams(p, { replace: true })}>{v.label}</Button>;
        })}
      </nav>
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <Field label="Month" htmlFor="month"><Input id="month" type="month" className="w-40" value={list.filters.month ?? ''} onChange={(e) => list.setFilter('month', e.target.value)} /></Field>
        {!list.filters.month && (
          <>
            <Field label="From" htmlFor="from"><Input id="from" type="date" className="w-40" value={list.filters.from ?? ''} onChange={(e) => list.setFilter('from', e.target.value)} /></Field>
            <Field label="To" htmlFor="to"><Input id="to" type="date" className="w-40" value={list.filters.to ?? ''} onChange={(e) => list.setFilter('to', e.target.value)} /></Field>
          </>
        )}
        {can(user, 'mst.party.view') && (
          <Field label="Customer" htmlFor="partyId" className="min-w-56">
            <RefSelect<{ id: string; code: string; name: string; isActive?: boolean }> id="partyId" endpoint="/masters/parties" filter={{ customer: 'true' }} searchable allowEmpty emptyLabel="Any" value={list.filters.partyId ?? ''}
              label={(p) => `${p.code} · ${p.name}`} onChange={(v) => list.setFilter('partyId', v ?? '')} />
          </Field>
        )}
        {(user?.branches?.length ?? 0) > 1 && <label className="flex items-center gap-2 pb-2 text-sm"><Checkbox checked={all} onChange={(e) => list.setFilter('allBranches', e.target.checked ? 'true' : '')} /> All my branches</label>}
        {list.filters.itemId && <Button size="sm" variant="ghost" onClick={() => list.setFilter('itemId', '')}>Show every item</Button>}
      </div>
      <ListTools list={list} savedFilters={false} exportPermission={k.permission} searchPlaceholder={k.search}
        filters={[{ key: 'region', label: 'Region', options: options(data?.summary.regions) }, ...(kind === 'invoices' ? [{ key: 'industry', label: 'Industry', options: options(data?.summary.industries) }] : []), ...(hasStatus ? [STATUS] : [])]} />
      {list.query.error && <Alert>{errorText(list.query.error)}</Alert>}
      {list.query.isLoading && <Loading />}
      {data && (
        <GridCard head={columns.map((c) => c.header)}>
          {data.items.map((r) => (
            <tr key={r.id} className="border-t border-border">
              {columns.map((c) => {
                const text = reportCell(c, r[c.field]);
                const to = !c.link ? null : r.drill ? href(r.drill) : r.link && can(user, r.link.permission) ? r.link.path : null;
                return <Td key={c.field} right={right(c)}>{to ? <Link className="text-primary underline" to={to}>{text}</Link> : text}</Td>;
              })}
            </tr>
          ))}
          {!data.items.length && <tr><td className="px-3 py-6 text-center text-muted-foreground" colSpan={columns.length}>Nothing matches these filters.</td></tr>}
          {!!data.items.length && (
            <tr className="border-t-2 border-border font-semibold">
              {columns.map((c, i) => <Td key={c.field} right={right(c)}>{totals[c.field] !== undefined ? reportCell(c, totals[c.field]) : i === 0 ? `Total of ${formatNumber(data.total)}` : ''}</Td>)}
            </tr>
          )}
        </GridCard>
      )}
      {pages > 1 && (
        <div className="mt-3 flex items-center gap-2 text-sm">
          <Button size="sm" variant="ghost" disabled={list.page <= 1} onClick={() => list.setPage(list.page - 1)}>Previous</Button>Page {list.page} of {pages}
          <Button size="sm" variant="ghost" disabled={list.page >= pages} onClick={() => list.setPage(list.page + 1)}>Next</Button>
        </div>
      )}
    </>
  );
}

export const OrderReport = () => <OrderInvoiceReport kind="orders" />;
export const InvoiceReport = () => <OrderInvoiceReport kind="invoices" />;
export type { InvoiceReportView, OrderReportView };
