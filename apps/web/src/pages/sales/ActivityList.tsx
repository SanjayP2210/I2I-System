import { Link, useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { Plus } from 'lucide-react';
import { ACTIVITY_KINDS, ACTIVITY_STATUS_LABEL, ACTIVITY_STATUSES, ActivityKind, INQUIRY_SOURCES, VISIT_TYPES } from '@erp/shared';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate } from '@/lib/format';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Button, Card, Field, Input, PageHeader } from '@/components/ui';
import { DocStatusBadge } from '../stores/storesUi';
import { Activity } from './activityForm';

const col = createColumnHelper<Activity>();

/** /sales/inquiries and /sales/visits: the branch's inquiries or visit reports for the year (12 Sales 2.1, 2.2), with filters, follow-ups due and export. */
export default function ActivityList({ kind }: { kind: ActivityKind }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { path, docType } = ACTIVITY_KINDS[kind];
  const inquiry = kind === 'INQUIRY';
  const list = useServerList<Activity>(inquiry ? 'inquiries' : 'visit-reports', path, ['status', 'source', 'visitType', 'due', 'from', 'to', 'partyId', 'ownerId']);
  const f = list.filters as Record<string, string | undefined>;
  const filters: FilterDef[] = [
    { key: 'status', label: 'Status', options: ACTIVITY_STATUSES.map((s) => [s, ACTIVITY_STATUS_LABEL[s]] as const) },
    inquiry ? { key: 'source', label: 'Source', options: Object.entries(INQUIRY_SOURCES) } : { key: 'visitType', label: 'Visit type', options: Object.entries(VISIT_TYPES) },
    { key: 'due', label: 'Follow-up', options: [['true', 'Due']] },
  ];
  const columns = [
    col.accessor('docNo', { header: inquiry ? 'Inquiry no' : 'Report no', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
    col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor((r) => (inquiry ? (r.source ? INQUIRY_SOURCES[r.source] : '—') : r.visitType ? VISIT_TYPES[r.visitType] : '—'), { id: 'type', header: inquiry ? 'Source' : 'Visit type' }),
    col.accessor((r) => r.party?.name ?? `${r.prospectName} (prospect)`, { id: 'party', header: 'Party' }),
    col.accessor('contactPerson', { header: 'Contact person', cell: (c) => c.getValue() ?? '—' }),
    col.accessor((r) => r.lines.map((l) => l.item.code).join(', ') || '—', { id: 'products', header: 'Products' }),
    col.accessor((r) => r.owner.fullName, { id: 'owner', header: inquiry ? 'Owner' : 'Visit by' }),
    col.accessor((r) => (r.nextActionOn ? `${formatDate(r.nextActionOn)}: ${r.nextAction}` : '—'), { id: 'next', header: 'Next action' }),
    col.accessor('status', { header: 'Status', cell: (c) => <DocStatusBadge status={c.getValue()} labels={ACTIVITY_STATUS_LABEL} /> }),
  ];
  return (
    <>
      <PageHeader title={inquiry ? 'Inquiries' : 'Visit Reports'} description={inquiry ? 'Leads: who asked, what for, and the next action' : 'Visits to customers, vendors and conferences, with the outcome and the next action'}
        actions={can(user, `${docType}.create`) && <Link to={`${path}/new`}><Button><Plus className="h-4 w-4" /> {inquiry ? 'New inquiry' : 'New visit report'}</Button></Link>} />
      <Card className="mb-3 grid max-w-md grid-cols-2 gap-2">
        <Field label="From" htmlFor="from"><Input id="from" type="date" value={f.from ?? ''} onChange={(e) => list.setFilter('from', e.target.value)} /></Field>
        <Field label="To" htmlFor="to"><Input id="to" type="date" value={f.to ?? ''} onChange={(e) => list.setFilter('to', e.target.value)} /></Field>
      </Card>
      <ListTools list={list} filters={filters} exportPermission={`${docType}.export`} savedFilters={false} searchPlaceholder="Search number, party, contact, product, owner, quotation or request" />
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`${path}/${r.id}`)} empty={`No ${inquiry ? 'inquiries' : 'visit reports'} in this branch and year.`} />
    </>
  );
}
