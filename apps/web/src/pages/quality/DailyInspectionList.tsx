import { Link, useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { Plus } from 'lucide-react';
import { INSPECTION_RESULTS, INSPECTION_SHIFTS, INSPECTION_STATUS_LABEL, INSPECTION_STATUSES, INSPECTION_SUBJECTS } from '@erp/shared';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatNumber } from '@/lib/format';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Button, Card, Field, Input, PageHeader } from '@/components/ui';
import { DocStatusBadge } from '../stores/storesUi';
import { Inspection } from './inspectionForm';

const FILTERS: FilterDef[] = [
  { key: 'status', label: 'Status', options: INSPECTION_STATUSES.map((s) => [s, INSPECTION_STATUS_LABEL[s]] as const) },
  { key: 'result', label: 'Result', options: Object.entries(INSPECTION_RESULTS) },
  { key: 'subject', label: 'Inspected', options: Object.entries(INSPECTION_SUBJECTS) },
  { key: 'shift', label: 'Shift', options: Object.entries(INSPECTION_SHIFTS) },
];
const col = createColumnHelper<Inspection>();

/** /quality/daily-inspection: the day's inspections of the branch and year (12 Stores "DAILY INSPECTION" register), with filters and export. */
export default function DailyInspectionList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<Inspection>('daily-inspections', '/quality/daily-inspections', ['status', 'result', 'subject', 'shift', 'from', 'to', 'jobCardId', 'itemId']);
  const columns = [
    col.accessor('docNo', { header: 'Inspection no', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
    col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor('shift', { header: 'Shift', cell: (c) => INSPECTION_SHIFTS[c.getValue() as keyof typeof INSPECTION_SHIFTS] ?? c.getValue() }),
    col.accessor((r) => (r.item ? `${r.item.code} · ${r.item.name}` : r.machine ? `${r.machine.model} · ${r.machine.name}` : r.process ?? ''), { id: 'what', header: 'Item, process or machine' }),
    col.accessor((r) => r.jobCard?.docNo ?? r.prodOrder?.docNo ?? '—', { id: 'for', header: 'Job card / production order', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
    col.accessor('inspectorName', { header: 'Inspector', cell: (c) => c.getValue() ?? '—' }),
    col.accessor('qty', { header: 'Qty', cell: (c) => (Number(c.getValue()) ? formatNumber(c.getValue()) : '—'), meta: { align: 'right' } }),
    col.accessor('result', { header: 'Result', cell: (c) => <span className={c.getValue() === 'FAIL' ? 'font-medium text-destructive' : ''}>{INSPECTION_RESULTS[c.getValue()]}{c.row.original.failedCount ? ` (${c.row.original.failedCount})` : ''}</span> }),
    col.accessor('authByName', { header: 'Auth by', cell: (c) => c.getValue() ?? '—' }),
    col.accessor('status', { header: 'Status', cell: (c) => <DocStatusBadge status={c.getValue()} labels={INSPECTION_STATUS_LABEL} /> }),
  ];
  const f = list.filters as Record<string, string | undefined>;
  return (
    <>
      <PageHeader title="Daily Inspection" description="Inspections of items, processes and machines by shift, with pass or fail on each parameter"
        actions={can(user, 'qc.inspection.create') && <Link to="/quality/daily-inspection/new"><Button><Plus className="h-4 w-4" /> New inspection</Button></Link>} />
      <Card className="mb-3 grid max-w-md grid-cols-2 gap-2">
        <Field label="From" htmlFor="from"><Input id="from" type="date" value={f.from ?? ''} onChange={(e) => list.setFilter('from', e.target.value)} /></Field>
        <Field label="To" htmlFor="to"><Input id="to" type="date" value={f.to ?? ''} onChange={(e) => list.setFilter('to', e.target.value)} /></Field>
      </Card>
      <ListTools list={list} filters={FILTERS} exportPermission="qc.inspection.export" savedFilters={false} searchPlaceholder="Search number, item, machine, process, job card or remarks" />
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/quality/daily-inspection/${r.id}`)}
        empty="No inspections in this branch and year." />
    </>
  );
}
