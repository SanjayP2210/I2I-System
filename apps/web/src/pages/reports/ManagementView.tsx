import { ReactNode, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { Download, Printer } from 'lucide-react';
import { Drill, DUE_SOON_DAYS, ManagementView as View, MonthFigure } from '@erp/shared';
import { api, download, errorText, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatINR, formatNumber } from '@/lib/format';
import { Alert, Badge, Button, Card, Checkbox, Field, Input, Loading, PageHeader } from '@/components/ui';
import { fyLabel } from '@/lib/workContext';
import { barScale, monthLabel, shortINR } from './managementChart';

const PATH = '/reports/management';

/**
 * /dashboard/management (6e): the Owner's dashboard. Sales and collections of the period, then what stands open now. Each
 * tile opens the report behind it when the role may see it; lists open for the working branch.
 */
export default function ManagementView() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const filters = { allBranches: params.get('allBranches') ?? undefined, from: params.get('from') ?? undefined, to: params.get('to') ?? undefined };
  const set = (k: string, v: string) => { const p = new URLSearchParams(params); v ? p.set(k, v) : p.delete(k); setParams(p, { replace: true }); };
  const query = useQuery({ queryKey: ['management', filters], queryFn: () => api<View>(`${PATH}${qs(filters)}`), placeholderData: keepPreviousData });
  const exporting = useMutation({ mutationFn: (format: 'xlsx' | 'pdf') => download(`${PATH}/export${qs({ ...filters, format })}`, `management-view.${format}`) });
  const v = query.data;
  return (
    <>
      <PageHeader title="Management View" description={v ? `Year ${fyLabel(v.scope.fyCode)}, ${v.scope.allBranches ? `branches ${v.scope.branches.join(', ')}` : `branch ${v.scope.branches.join('')}`}` : 'The business on one screen'}
        actions={can(user, 'rpt.management.export') && <>
          <Button size="sm" variant="secondary" disabled={exporting.isPending} onClick={() => exporting.mutate('xlsx')}><Download className="h-4 w-4" aria-hidden /> Export</Button>
          <Button size="sm" variant="secondary" disabled={exporting.isPending} onClick={() => exporting.mutate('pdf')}><Printer className="h-4 w-4" aria-hidden /> PDF</Button>
        </>} />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="From" htmlFor="from"><Input id="from" type="date" value={filters.from ?? v?.scope.from ?? ''} onChange={(e) => set('from', e.target.value)} /></Field>
        <Field label="To" htmlFor="to"><Input id="to" type="date" value={filters.to ?? v?.scope.to ?? ''} onChange={(e) => set('to', e.target.value)} /></Field>
        {(user?.branches?.length ?? 0) > 1 && <label className="flex h-9 items-center gap-2 text-sm"><Checkbox checked={filters.allBranches === 'true'} onChange={(e) => set('allBranches', e.target.checked ? 'true' : '')} /> All my branches</label>}
      </div>
      {(query.error ?? exporting.error) && <Alert>{errorText(query.error ?? exporting.error)}</Alert>}
      {query.isLoading && <Loading />}
      {v && (
        <div className="space-y-6">
          <section aria-label="In the period" className="space-y-3">
            <h2 className="text-sm font-semibold">In the period, {formatDate(v.scope.from)} to {formatDate(v.scope.to)}</h2>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <Tile label="Sales before tax" value={formatINR(v.sales.net)} drill={v.sales.drill} action="Invoices">{formatNumber(v.sales.invoices)} invoice(s), {formatINR(v.sales.total)} with tax{v.sales.creditNotes ? `, after ${formatINR(v.sales.creditNotes)} of credit notes` : ''}</Tile>
              <Tile label="Collections" value={formatINR(v.collections.amount)} drill={v.collections.drill} action="Receipts">{formatNumber(v.collections.receipts)} receipt(s)</Tile>
              <Tile label="Warranty claims" value={formatNumber(v.warranty.claims)} drill={v.warranty.drill} action="Service requests">{formatNumber(v.warranty.freeReplacements)} free replacement(s) approved</Tile>
            </div>
            <MonthlyChart months={v.months} />
          </section>

          <section aria-label="Now" className="space-y-3">
            <h2 className="text-sm font-semibold">As of {formatDate(v.scope.asOf)}</h2>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Tile label="Payables" value={formatINR(v.payables.outstanding)} drill={v.payables.drill} action="Payables ageing">{formatINR(v.payables.overdue)} overdue, {formatINR(v.payables.dueSoon)} due within {DUE_SOON_DAYS} days</Tile>
              <Tile label="Stock value" value={v.stock.value === undefined ? 'Hidden' : formatINR(v.stock.value)} drill={v.stock.drill} action="Stock valuation">{formatNumber(v.stock.items)} item(s) in stock</Tile>
              <Tile label="Material shortages" value={formatNumber(v.shortage.items)} drill={v.shortage.drill} action="Shortage list">order line(s) short, {formatNumber(v.shortage.belowMinimum)} item(s) below minimum</Tile>
              <Tile label="Production in progress" value={formatNumber(v.production.orders)} drill={v.production.drill} action="Production orders">order(s), {formatNumber(v.production.pendingQty)} still to make, {formatNumber(v.production.jobCards)} open job card(s)</Tile>
              <Tile label="Material in WIP" value={v.wip.value === undefined ? 'Hidden' : formatINR(v.wip.value)} drill={v.wip.drill} action="Stock in WIP">{formatNumber(v.wip.lines)} material line(s) on the shop floor</Tile>
              <Tile label="Open service requests" value={formatNumber(v.service.open)} drill={v.service.drill} action="Service requests">waiting or being worked</Tile>
            </div>
            <div className="grid gap-3 lg:grid-cols-2">
              <Ageing v={v} />
              <Approvals v={v} />
            </div>
          </section>
        </div>
      )}
    </>
  );
}

/** The link to a report, only for a role that may open it. */
function DrillLink({ drill, children }: { drill: Drill; children: ReactNode }) {
  const { user } = useAuth();
  return can(user, drill.permission) ? <Link to={drill.path} className="text-sm text-primary underline">{children}</Link> : null;
}

function Tile({ label, value, drill, action, children }: { label: string; value: string; drill: Drill; action: string; children: ReactNode }) {
  return (
    <Card className="space-y-1">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="text-2xl font-semibold">{value}</p>
      <p className="text-xs text-muted-foreground">{children}</p>
      <DrillLink drill={drill}>{action}</DrillLink>
    </Card>
  );
}

const SERIES = [['sales', 'Sales before tax', '#257de0'], ['collections', 'Collections', '#f47230']] as const;
const H = 180;
const LEFT = 56;

/** Sales beside collections, month by month, on one scale; a hover or focus names both figures, and a table holds them all. */
function MonthlyChart({ months }: { months: MonthFigure[] }) {
  const [at, setAt] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const { top, bottom, ticks } = barScale(months.flatMap((m) => [m.sales, m.collections]));
  const y = (n: number) => 8 + ((top - n) / (top - bottom)) * (H - 16);
  const step = 60;
  const width = LEFT + months.length * step;
  const shown = at === null ? null : months[at];
  return (
    <Card className="space-y-2">
      <div className="flex flex-wrap items-center gap-4">
        <h3 className="text-sm font-semibold">Sales and collections by month</h3>
        {SERIES.map(([k, label, color]) => <span key={k} className="flex items-center gap-1.5 text-xs"><span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: color }} />{label}</span>)}
        <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setTable(!table)}>{table ? 'Show chart' : 'Show table'}</Button>
      </div>
      {table ? (
        <table className="w-full max-w-xl text-sm">
          <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1">Month</th><th className="py-1 text-right">Sales before tax</th><th className="py-1 text-right">Collections</th></tr></thead>
          <tbody>{months.map((m) => <tr key={m.month} className="border-t border-border"><td className="py-1">{monthLabel(m.month)}</td><td className="py-1 text-right tabular-nums">{formatINR(m.sales)}</td><td className="py-1 text-right tabular-nums">{formatINR(m.collections)}</td></tr>)}</tbody>
        </table>
      ) : (
        <>
          <p aria-live="polite" className="min-h-5 text-xs text-muted-foreground">{shown ? `${monthLabel(shown.month)}: sales ${formatINR(shown.sales)}, collections ${formatINR(shown.collections)}` : 'Point at a month to read its figures'}</p>
          <div className="overflow-x-auto">
            <svg width={width} height={H + 22} role="img" aria-label="Bar chart of sales before tax and collections by month; the table holds the same figures">
              {ticks.map((t) => <g key={t}><line x1={LEFT} x2={width} y1={y(t)} y2={y(t)} stroke="currentColor" strokeOpacity={t === 0 ? 0.4 : 0.12} /><text x={LEFT - 6} y={y(t) + 3} textAnchor="end" fontSize={10} fill="currentColor" fillOpacity={0.65}>{shortINR(t)}</text></g>)}
              {months.map((m, i) => (
                <g key={m.month} tabIndex={0} aria-label={`${monthLabel(m.month)}: sales ${formatINR(m.sales)}, collections ${formatINR(m.collections)}`} onMouseEnter={() => setAt(i)} onMouseLeave={() => setAt(null)} onFocus={() => setAt(i)} onBlur={() => setAt(null)}>
                  <rect x={LEFT + i * step} y={0} width={step} height={H} fill="currentColor" fillOpacity={at === i ? 0.05 : 0} />
                  {SERIES.map(([k, , color], s) => { const a = y(Math.max(0, m[k])); const h = Math.abs(y(m[k]) - y(0)); return h > 0 && <rect key={k} x={LEFT + i * step + 13 + s * 18} y={a} width={16} height={Math.max(h, 1)} rx={Math.min(3, h / 2)} fill={color} />; })}
                  <text x={LEFT + i * step + step / 2} y={H + 14} textAnchor="middle" fontSize={10} fill="currentColor" fillOpacity={0.65}>{monthLabel(m.month)}</text>
                </g>
              ))}
            </svg>
          </div>
        </>
      )}
    </Card>
  );
}

/** What customers owe, by how late it is: one hue, the figure beside each bar. */
function Ageing({ v }: { v: View }) {
  const r = v.receivables;
  const max = Math.max(1, ...r.buckets.map((b) => b.amount));
  return (
    <Card className="space-y-2">
      <div className="flex items-baseline justify-between gap-2"><h3 className="text-sm font-semibold">Receivables ageing</h3><DrillLink drill={r.drill}>Receivables</DrillLink></div>
      <p className="text-2xl font-semibold">{formatINR(r.outstanding)}</p>
      <p className="text-xs text-muted-foreground">{formatINR(r.overdue)} overdue; {formatINR(r.advance)} held as advances</p>
      <ul className="space-y-1.5">
        {r.buckets.map((b) => (
          <li key={b.key} className="grid grid-cols-[7rem_1fr_8rem] items-center gap-2 text-sm">
            <span>{b.label}</span><span className="h-3" aria-hidden><span className="block h-3 rounded-r" style={{ width: `${(Math.max(0, b.amount) / max) * 100}%`, background: '#257de0' }} /></span><span className="text-right tabular-nums">{formatINR(b.amount)}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Approvals({ v }: { v: View }) {
  const a = v.approvals;
  return (
    <Card className="space-y-2">
      <h3 className="text-sm font-semibold">Waiting for approval</h3>
      <p className="text-2xl font-semibold">{formatNumber(a.total)}</p>
      {a.types.length ? (
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1">Document</th><th className="py-1 text-right">Waiting</th><th className="py-1 text-right">Oldest</th><th /></tr></thead>
          <tbody>
            {a.types.map((t) => (
              <tr key={t.docType} className="border-t border-border">
                <td className="py-1">{t.label}</td><td className="py-1 text-right tabular-nums">{formatNumber(t.count)}</td>
                <td className="py-1 text-right">{t.oldestDays > 7 ? <Badge tone="warning">{`${t.oldestDays} days, late`}</Badge> : `${t.oldestDays} day(s)`}</td><td className="py-1 text-right"><DrillLink drill={t.drill}>Open</DrillLink></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="text-sm text-muted-foreground">Nothing waits for approval.</p>}
    </Card>
  );
}
