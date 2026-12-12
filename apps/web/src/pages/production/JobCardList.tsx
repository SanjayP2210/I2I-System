import { Link, useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { Plus } from 'lucide-react';
import { JOB_CARD_STATUS_LABEL, JOB_CARD_STATUSES, JOB_CARD_TYPES } from '@erp/shared';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatINR, formatNumber } from '@/lib/format';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Button, PageHeader } from '@/components/ui';
import { DocStatusBadge } from '../stores/storesUi';
import { JobCardRow } from './jobCardForm';

const STATUS: FilterDef = { key: 'status', label: 'Status', options: JOB_CARD_STATUSES.map((s) => [s, JOB_CARD_STATUS_LABEL[s]] as const) };
const col = createColumnHelper<JobCardRow>();

/** /production/job-cards: manufacturing job cards of the branch and year (12 Stores "Manufacturing JobCard"). */
export default function JobCardList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<JobCardRow>('job-cards', '/production/job-cards', ['status', 'prodOrderId', 'orderId']);
  const rows = list.query.data?.items ?? [];
  const columns = [
    col.accessor('docNo', { header: 'Job card', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
    col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor('jcType', { header: 'Type', cell: (c) => JOB_CARD_TYPES[c.getValue()] }),
    col.accessor((r) => r.prodOrder.docNo, { id: 'prodOrder', header: 'Production order' }),
    col.accessor((r) => r.order.docNo, { id: 'order', header: 'Order' }),
    col.accessor((r) => `${r.item.code} · ${r.item.name}`, { id: 'item', header: 'Item' }),
    col.accessor('qty', { header: 'Qty', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
    col.accessor('completedQty', { header: 'Completed', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
    col.accessor('processAmount', { header: 'Process cost', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    ...(rows.some((r) => r.totalAmount !== undefined) ? [col.accessor('totalAmount', { header: 'Total cost', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } })] : []),
    col.accessor('status', { header: 'Status', cell: (c) => <DocStatusBadge status={c.getValue()} labels={JOB_CARD_STATUS_LABEL} /> }),
  ];
  return (
    <>
      <PageHeader title="Manufacturing Job Cards" description="Material from the order BOM and process time on the shop floor, so order costing includes labour and machine time"
        actions={can(user, 'prd.jobcard.create') && <Link to="/production/job-cards/new"><Button><Plus className="h-4 w-4" /> New</Button></Link>} />
      <ListTools list={list} filters={[STATUS]} exportPermission="prd.jobcard.export" savedFilters={false} searchPlaceholder="Search job card, production order, order or item" />
      <DataTable columns={columns} rows={rows} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/production/job-cards/${r.id}`)}
        empty="No job cards in this branch and year." />
    </>
  );
}
