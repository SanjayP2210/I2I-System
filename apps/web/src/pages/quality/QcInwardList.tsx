import { Link, useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { Plus } from 'lucide-react';
import { QC_INWARD_STATUS_LABEL, QC_INWARD_STATUSES } from '@erp/shared';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatNumber } from '@/lib/format';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Button, PageHeader } from '@/components/ui';
import { DocStatusBadge } from '../stores/storesUi';
import { QcInwardRow } from './qcForm';

const STATUS: FilterDef = { key: 'status', label: 'Status', options: QC_INWARD_STATUSES.map((s) => [s, QC_INWARD_STATUS_LABEL[s]] as const) };
const col = createColumnHelper<QcInwardRow>();

/** /quality/inward: goods acceptance memos (GAM) of the branch and year (12 Stores "QC Inward" list). */
export default function QcInwardList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<QcInwardRow>('qc-inward', '/quality/inward', ['status']);
  const columns = [
    col.accessor('docNo', { header: 'GAM no', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
    col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor((r) => r.godown.code, { id: 'godown', header: 'Godown' }),
    col.accessor((r) => r.grn.docNo, { id: 'grn', header: 'GRN no', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
    col.accessor((r) => r.vendor.name, { id: 'vendor', header: 'Party' }),
    col.accessor('refNo', { header: 'Ref no', cell: (c) => c.getValue() ?? '—' }),
    col.accessor('totalQty', { header: 'Total qty', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
    col.accessor('totalRejected', { header: 'Rej qty', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
    col.accessor('totalAccepted', { header: 'QC qty (accepted)', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
    col.accessor('qcByName', { header: 'QC by', cell: (c) => c.getValue() ?? '—' }),
    col.accessor('authByName', { header: 'Auth by', cell: (c) => c.getValue() ?? '—' }),
    col.accessor('status', { header: 'Status', cell: (c) => <DocStatusBadge status={c.getValue()} labels={QC_INWARD_STATUS_LABEL} /> }),
  ];
  return (
    <>
      <PageHeader title="QC Inward" description="Goods acceptance memos: QC accepts or rejects goods on QC hold; accepted goods become usable stock"
        actions={can(user, 'qc.inward.create') && <Link to="/quality/pending"><Button><Plus className="h-4 w-4" /> New from a GRN</Button></Link>} />
      <ListTools list={list} filters={[STATUS]} savedFilters={false} searchPlaceholder="Search GAM, GRN, vendor, ref or item" />
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/quality/inward/${r.id}`)}
        empty="No GAMs in this branch and year." />
    </>
  );
}
