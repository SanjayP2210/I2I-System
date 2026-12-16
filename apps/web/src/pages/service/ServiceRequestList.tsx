import { Link, useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { Plus } from 'lucide-react';
import { SERVICE_NATURES, SERVICE_REQUEST_STATUS_LABEL, SERVICE_REQUEST_STATUSES, SERVICE_TYPES, WARRANTY_STATUSES } from '@erp/shared';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatINR } from '@/lib/format';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Button, Card, Field, Input, PageHeader } from '@/components/ui';
import { DocStatusBadge } from '../stores/storesUi';
import { WarrantyBadge } from './WarrantyRegister';
import { ServiceRequest } from './serviceForm';

const FILTERS: FilterDef[] = [
  { key: 'status', label: 'Status', options: SERVICE_REQUEST_STATUSES.map((s) => [s, SERVICE_REQUEST_STATUS_LABEL[s]] as const) },
  { key: 'serviceType', label: 'Service type', options: Object.entries(SERVICE_TYPES) },
  { key: 'serviceNature', label: 'Type of service', options: Object.entries(SERVICE_NATURES) },
  { key: 'warranty', label: 'Warranty', options: Object.entries(WARRANTY_STATUSES) },
];
const col = createColumnHelper<ServiceRequest>();

/** /service/requests: the branch's service requests for the year (12 Sales 5.2 register), with filters and export. */
export default function ServiceRequestList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<ServiceRequest>('service-requests', '/service/requests', ['status', 'serviceType', 'serviceNature', 'warranty', 'from', 'to', 'partyId', 'serviceById']);
  const f = list.filters as Record<string, string | undefined>;
  const columns = [
    col.accessor('docNo', { header: 'Req. no', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
    col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor((r) => r.party.name, { id: 'party', header: 'Customer' }),
    col.accessor('serviceType', { header: 'Service type', cell: (c) => SERVICE_TYPES[c.getValue()] }),
    col.accessor((r) => `${r.item.code} · ${r.item.name}${r.serial ? ` (${r.serial.serialNo})` : ''}`, { id: 'product', header: 'Product' }),
    col.accessor('warrantyStatus', { header: 'Warranty', cell: (c) => <WarrantyBadge status={c.getValue()} /> }),
    col.accessor('complaintBy', { header: 'Complaint by', cell: (c) => c.getValue() ?? '—' }),
    col.accessor('serviceByName', { header: 'Service by', cell: (c) => c.getValue() ?? '—' }),
    col.accessor('estimatedCharges', { header: 'Charges', cell: (c) => (Number(c.getValue()) ? formatINR(c.getValue()) : '—'), meta: { align: 'right' } }),
    col.accessor('closedOn', { header: 'Close date', cell: (c) => (c.getValue() ? formatDate(c.getValue()) : '—') }),
    col.accessor('status', { header: 'Status', cell: (c) => <DocStatusBadge status={c.getValue()} labels={SERVICE_REQUEST_STATUS_LABEL} /> }),
  ];
  return (
    <>
      <PageHeader title="Service Requests" description="Customer calls about machines: warranty, engineer, visits and closing"
        actions={can(user, 'ser.service_request.create') && <Link to="/service/requests/new"><Button><Plus className="h-4 w-4" /> New service request</Button></Link>} />
      <Card className="mb-3 grid max-w-md grid-cols-2 gap-2">
        <Field label="From" htmlFor="from"><Input id="from" type="date" value={f.from ?? ''} onChange={(e) => list.setFilter('from', e.target.value)} /></Field>
        <Field label="To" htmlFor="to"><Input id="to" type="date" value={f.to ?? ''} onChange={(e) => list.setFilter('to', e.target.value)} /></Field>
      </Card>
      <ListTools list={list} filters={FILTERS} exportPermission="ser.service_request.export" savedFilters={false} searchPlaceholder="Search number, customer, product, serial, invoice, complaint or mobile" />
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/service/requests/${r.id}`)}
        empty="No service requests in this branch and year." />
    </>
  );
}
