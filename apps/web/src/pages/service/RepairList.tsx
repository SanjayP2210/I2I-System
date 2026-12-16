import { Link, useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { Plus } from 'lucide-react';
import { REPAIR_STATUS_LABEL, REPAIR_STATUSES, REPAIR_TYPES } from '@erp/shared';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatINR } from '@/lib/format';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Button, Card, Field, Input, PageHeader } from '@/components/ui';
import { DocStatusBadge } from '../stores/storesUi';
import { WarrantyBadge } from './WarrantyRegister';
import { RepairJobcard } from './repairForm';

const FILTERS: FilterDef[] = [
  { key: 'status', label: 'Status', options: REPAIR_STATUSES.map((s) => [s, REPAIR_STATUS_LABEL[s]] as const) },
  { key: 'repairType', label: 'Type', options: Object.entries(REPAIR_TYPES) },
];
const col = createColumnHelper<RepairJobcard>();

/** /service/repairs: the branch's repair job cards for the year (12 Stores "Repair JobCard"), with filters and export. */
export default function RepairList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<RepairJobcard>('repair-job-cards', '/service/repairs', ['status', 'repairType', 'from', 'to', 'partyId']);
  const f = list.filters as Record<string, string | undefined>;
  const columns = [
    col.accessor('docNo', { header: 'Job no', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
    col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor('repairType', { header: 'Type', cell: (c) => REPAIR_TYPES[c.getValue()] }),
    col.accessor((r) => r.party.name, { id: 'party', header: 'Party' }),
    col.accessor((r) => r.grnLine.doc.docNo, { id: 'grn', header: 'GRN no' }),
    col.accessor((r) => `${r.item.code} · ${r.item.name}${r.serial ? ` (${r.serial.serialNo})` : ''}`, { id: 'product', header: 'Product' }),
    col.accessor('warrantyStatus', { header: 'Warranty', cell: (c) => <WarrantyBadge status={c.getValue()} /> }),
    col.accessor('totalCharges', { header: 'Charges', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    col.accessor('status', { header: 'Status', cell: (c) => <DocStatusBadge status={c.getValue()} labels={REPAIR_STATUS_LABEL} /> }),
  ];
  return (
    <>
      <PageHeader title="Repair Job Cards" description="Customers' machines in for repair, under warranty or against charges"
        actions={can(user, 'ser.repair_jobcard.create') && <Link to="/service/repairs/new"><Button><Plus className="h-4 w-4" /> New job card</Button></Link>} />
      <Card className="mb-3 grid max-w-md grid-cols-2 gap-2">
        <Field label="From" htmlFor="from"><Input id="from" type="date" value={f.from ?? ''} onChange={(e) => list.setFilter('from', e.target.value)} /></Field>
        <Field label="To" htmlFor="to"><Input id="to" type="date" value={f.to ?? ''} onChange={(e) => list.setFilter('to', e.target.value)} /></Field>
      </Card>
      <ListTools list={list} filters={FILTERS} exportPermission="ser.repair_jobcard.export" savedFilters={false} searchPlaceholder="Search number, party, GRN, product, serial, order or fault" />
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/service/repairs/${r.id}`)}
        empty="No repair job cards in this branch and year." />
    </>
  );
}
