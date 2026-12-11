import { Link, useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { Plus } from 'lucide-react';
import { GATE_PASS_KIND_CODES, GATE_PASS_KINDS, GATE_PASS_STATUS_LABEL, GATE_PASS_STATUSES } from '@erp/shared';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatINR, formatNumber } from '@/lib/format';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Button, PageHeader } from '@/components/ui';
import { DocStatusBadge } from './storesUi';
import { GatePassRow } from './grnForm';

const STATUS: FilterDef = { key: 'status', label: 'Status', options: GATE_PASS_STATUSES.map((s) => [s, GATE_PASS_STATUS_LABEL[s]] as const) };
const KIND: FilterDef = { key: 'kind', label: 'Kind', options: GATE_PASS_KIND_CODES.map((k) => [k, GATE_PASS_KINDS[k]] as const) };
const PENDING: FilterDef = { key: 'pendingReturn', label: 'Returns', options: [['true', 'Goods still out']] };
const col = createColumnHelper<GatePassRow>();

/** /stores/gate-passes: returnable (RGP) and non-returnable (NGP) gate passes of the branch and year (12 Stores "GatePass (RGP&NGP)"). */
export default function GatePassList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<GatePassRow>('gate-passes', '/stores/gate-passes', ['status', 'kind', 'pendingReturn']);
  const rows = list.query.data?.items ?? [];
  const columns = [
    col.accessor('docNo', { header: 'Number', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
    col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor('kind', { header: 'Kind', cell: (c) => GATE_PASS_KINDS[c.getValue()] }),
    col.accessor((r) => r.party.name, { id: 'party', header: 'Party' }),
    col.accessor('purpose', { header: 'Purpose', cell: (c) => c.getValue() ?? '—' }),
    col.accessor('totalQty', { header: 'Qty', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
    col.accessor('pendingReturn', { header: 'Still out', cell: (c) => (c.row.original.kind === 'RGP' ? formatNumber(c.getValue()) : '—'), meta: { align: 'right' } }),
    col.accessor('expectedReturnDate', { header: 'Expected back', cell: (c) => (c.getValue() ? `${formatDate(c.getValue())}${c.row.original.overdue ? ' (overdue)' : ''}` : '—') }),
    ...(rows.some((r) => r.totalValue !== undefined) ? [col.accessor('totalValue', { header: 'Value', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } })] : []),
    col.accessor('enteredByName', { header: 'Entered by', cell: (c) => c.getValue() ?? '—' }),
    col.accessor('authByName', { header: 'Authorised by', cell: (c) => c.getValue() ?? '—' }),
    col.accessor('status', { header: 'Status', cell: (c) => <DocStatusBadge status={c.getValue()} labels={GATE_PASS_STATUS_LABEL} /> }),
  ];
  return (
    <>
      <PageHeader title="Gate Pass" description="Goods leaving without a sale: returnable passes come back on a return gate pass GRN"
        actions={can(user, 'sto.gate_pass.create') && <Link to="/stores/gate-passes/new"><Button><Plus className="h-4 w-4" /> New</Button></Link>} />
      <ListTools list={list} filters={[STATUS, KIND, PENDING]} savedFilters={false} searchPlaceholder="Search number, party, purpose or item" />
      <DataTable columns={columns} rows={rows} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/stores/gate-passes/${r.id}`)}
        empty="No gate passes in this branch and year." />
    </>
  );
}
