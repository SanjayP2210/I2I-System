import { Fragment, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { api, errorText, qs } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { AuditRow, OverrideRow, Page } from '@/lib/types';
import { Alert, Badge, Button, Field, Input, PageHeader, Select } from '@/components/ui';

const PAGE_SIZE = 50;
const ENTITIES = ['party', 'item', 'ledger', 'role', 'user', 'settings', 'parties', 'items'];
const ACTIONS = ['CREATE', 'UPDATE', 'DELETE', 'LOGIN', 'IMPORT', 'OVERRIDE'];
const tone = (a: string) => (a === 'DELETE' || a === 'OVERRIDE' ? 'danger' : a === 'CREATE' || a === 'IMPORT' ? 'success' : a === 'UPDATE' ? 'info' : 'neutral');

/** Dates from the filter are local calendar days: from 00:00 to 23:59:59.999. */
const dayStart = (d: string) => (d ? new Date(`${d}T00:00:00`).toISOString() : undefined);
const dayEnd = (d: string) => (d ? new Date(`${d}T23:59:59.999`).toISOString() : undefined);

/** /admin/audit: the audit log, and (?view=overrides) the override log: every rule passed by an override, with its reason. */
export default function Audit() {
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'overrides' ? 'overrides' : 'changes';
  const tabs = (
    <div role="tablist" aria-label="Audit views" className="mb-3 flex gap-1 border-b border-border">
      {([['changes', 'All changes'], ['overrides', 'Overrides']] as const).map(([k, label]) => (
        <button key={k} type="button" role="tab" aria-selected={view === k}
          className={`-mb-px border-b-2 px-3 py-2 text-sm ${view === k ? 'border-primary font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
          onClick={() => setParams(k === 'overrides' ? { view: k } : {}, { replace: true })}>{label}</button>
      ))}
    </div>
  );
  if (view === 'overrides') return <><PageHeader title="Audit Log" description="Every hard stop passed by an override: who, when, which document and why." />{tabs}<Overrides /></>;
  return <><Changes tabs={tabs} /></>;
}

function Changes({ tabs }: { tabs: React.ReactNode }) {
  const [params, setParams] = useSearchParams();
  const f = { entity: params.get('entity') ?? '', action: params.get('action') ?? '', from: params.get('from') ?? '', to: params.get('to') ?? '' };
  const page = Math.max(1, Number(params.get('page') ?? 1) || 1);
  const [open, setOpen] = useState<string | null>(null);

  const log = useQuery({
    queryKey: ['audit', f, page],
    queryFn: () => api<Page<AuditRow>>('/audit' + qs({ entity: f.entity, action: f.action, from: dayStart(f.from), to: dayEnd(f.to), page, pageSize: PAGE_SIZE })),
    placeholderData: keepPreviousData,
  });
  const set = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    v ? p.set(k, v) : p.delete(k);
    if (k !== 'page') p.delete('page');
    setParams(p, { replace: true });
  };
  const total = log.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <>
      <PageHeader title="Audit Log" description="Who changed what, and when. Fields hidden from your role are left out." />
      {tabs}
      <div className="mb-3 grid gap-3 sm:grid-cols-4">
        <Field label="Record type" htmlFor="entity">
          <Select id="entity" value={f.entity} onChange={(e) => set('entity', e.target.value)}>
            <option value="">All</option>
            {ENTITIES.map((e) => <option key={e} value={e}>{e}</option>)}
          </Select>
        </Field>
        <Field label="Action" htmlFor="action">
          <Select id="action" value={f.action} onChange={(e) => set('action', e.target.value)}>
            <option value="">All</option>
            {ACTIONS.map((a) => <option key={a} value={a}>{a}</option>)}
          </Select>
        </Field>
        <Field label="From" htmlFor="from"><Input id="from" type="date" value={f.from} onChange={(e) => set('from', e.target.value)} /></Field>
        <Field label="To" htmlFor="to"><Input id="to" type="date" value={f.to} onChange={(e) => set('to', e.target.value)} /></Field>
      </div>

      {log.error ? <Alert>{errorText(log.error)}</Alert> : (
        <div className="overflow-hidden rounded-lg border border-border bg-background">
          <table className="w-full text-sm">
            <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr><th className="px-3 py-2">When</th><th className="px-3 py-2">User</th><th className="px-3 py-2">Action</th><th className="px-3 py-2">Record</th><th className="px-3 py-2">Details</th></tr>
            </thead>
            <tbody>
              {log.data?.items.map((r) => (
                <Fragment key={r.id}>
                  <tr className="border-t border-border">
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums">{formatDateTime(r.createdAt)}</td>
                    <td className="px-3 py-2">{r.username ?? '—'}</td>
                    <td className="px-3 py-2"><Badge tone={tone(r.action)}>{r.action}</Badge></td>
                    <td className="px-3 py-2">{r.entity} <span className="font-mono text-xs text-muted-foreground">{r.entityId?.slice(0, 8)}</span></td>
                    <td className="px-3 py-2">
                      {(r.before != null || r.after != null) && (
                        <button type="button" className="text-primary hover:underline" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)}>
                          {open === r.id ? 'Hide' : 'Show'}
                        </button>
                      )}
                    </td>
                  </tr>
                  {open === r.id && (
                    <tr className="bg-muted/30">
                      <td colSpan={5} className="px-3 py-3">
                        <div className="grid gap-3 md:grid-cols-2">
                          <Snapshot title="Before" value={r.before} />
                          <Snapshot title="After" value={r.after} />
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
              {!log.data?.items.length && <tr><td colSpan={5} className="px-3 py-8 text-center text-muted-foreground">{log.isLoading ? 'Loading…' : 'No entries for these filters.'}</td></tr>}
            </tbody>
          </table>
          <div className="flex items-center justify-between border-t border-border px-3 py-2 text-sm text-muted-foreground">
            <span>{total} entries</span>
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="sm" aria-label="Previous page" disabled={page <= 1} onClick={() => set('page', String(page - 1))}><ChevronLeft className="h-4 w-4" /></Button>
              <span>Page {page} of {pages}</span>
              <Button variant="ghost" size="sm" aria-label="Next page" disabled={page >= pages} onClick={() => set('page', String(page + 1))}><ChevronRight className="h-4 w-4" /></Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function Overrides() {
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page') ?? 1) || 1);
  const [q, setQ] = useState(params.get('q') ?? '');
  const log = useQuery({
    queryKey: ['audit', 'overrides', params.get('q') ?? '', page],
    queryFn: () => api<Page<OverrideRow>>('/audit/overrides' + qs({ q: params.get('q') ?? undefined, page, pageSize: PAGE_SIZE })),
    placeholderData: keepPreviousData,
  });
  const go = (next: Record<string, string>) => setParams({ view: 'overrides', ...next }, { replace: true });
  const total = log.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  return (
    <>
      <form className="mb-3 flex max-w-md gap-2" onSubmit={(e) => { e.preventDefault(); go(q.trim() ? { q: q.trim() } : {}); }}>
        <Input aria-label="Search document number or reason" placeholder="Search document number or reason" value={q} onChange={(e) => setQ(e.target.value)} />
        <Button type="submit" variant="secondary">Search</Button>
      </form>
      {log.error ? <Alert>{errorText(log.error)}</Alert> : (
        <div className="overflow-hidden rounded-lg border border-border bg-background">
          <table className="w-full text-sm">
            <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr><th className="px-3 py-2">When</th><th className="px-3 py-2">By</th><th className="px-3 py-2">Rule</th><th className="px-3 py-2">Document</th><th className="px-3 py-2">Reason</th></tr>
            </thead>
            <tbody>
              {log.data?.items.map((r) => (
                <tr key={r.id} className="border-t border-border">
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums">{formatDateTime(r.at)}</td>
                  <td className="px-3 py-2">{r.approver ?? '—'}</td>
                  <td className="px-3 py-2"><Badge tone="danger">{r.rule.replace(/_/g, ' ')}</Badge></td>
                  <td className="px-3 py-2 font-mono text-xs">{r.docNo ?? r.entityId.slice(0, 8)}</td>
                  <td className="px-3 py-2">{r.reason}</td>
                </tr>
              ))}
              {!log.data?.items.length && <tr><td colSpan={5} className="px-3 py-8 text-center text-muted-foreground">{log.isLoading ? 'Loading…' : 'No overrides.'}</td></tr>}
            </tbody>
          </table>
          <div className="flex items-center justify-between border-t border-border px-3 py-2 text-sm text-muted-foreground">
            <span>{total} overrides</span>
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="sm" aria-label="Previous page" disabled={page <= 1} onClick={() => go({ ...(params.get('q') ? { q: params.get('q')! } : {}), page: String(page - 1) })}><ChevronLeft className="h-4 w-4" /></Button>
              <span>Page {page} of {pages}</span>
              <Button variant="ghost" size="sm" aria-label="Next page" disabled={page >= pages} onClick={() => go({ ...(params.get('q') ? { q: params.get('q')! } : {}), page: String(page + 1) })}><ChevronRight className="h-4 w-4" /></Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function Snapshot({ title, value }: { title: string; value: unknown }) {
  return (
    <div>
      <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</div>
      <pre className="max-h-72 overflow-auto rounded border border-border bg-background p-2 text-xs">{value == null ? '—' : JSON.stringify(value, null, 2)}</pre>
    </div>
  );
}
