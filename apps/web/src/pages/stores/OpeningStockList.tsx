import { Link, useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { FileUp, Plus } from 'lucide-react';
import { OPENING_STOCK_STATUS_LABEL, OPENING_STOCK_STATUSES } from '@erp/shared';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatINR, formatNumber } from '@/lib/format';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Button, PageHeader } from '@/components/ui';
import { OpeningStockBadge, OpeningStockRow } from './storesUi';

const STATUS: FilterDef = { key: 'status', label: 'Status', options: OPENING_STOCK_STATUSES.map((s) => [s, OPENING_STOCK_STATUS_LABEL[s]] as const) };
const col = createColumnHelper<OpeningStockRow>();

/** /stores/opening-stock: opening stock entries of the branch and year (12 Stores "Opening Stock"). */
export default function OpeningStockList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<OpeningStockRow>('opening-stock', '/stores/opening-stock', ['status']);
  const columns = [
    col.accessor('docNo', { header: 'Number', cell: (c) => <span className="font-mono text-xs">{c.getValue() ?? 'Not posted'}</span> }),
    col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor((r) => r._count.lines, { id: 'lines', header: 'Lines', meta: { align: 'right' } }),
    col.accessor('totalQty', { header: 'Total qty', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
    // Absent for a role that hides the purchase rate.
    ...(list.query.data?.items.some((r) => r.totalValue !== undefined) ? [col.accessor('totalValue', { header: 'Value', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } })] : []),
    col.accessor('remarks', { header: 'Remarks', cell: (c) => c.getValue() ?? '—' }),
    col.accessor('status', { header: 'Status', cell: (c) => <OpeningStockBadge status={c.getValue()} /> }),
  ];
  const canCreate = can(user, 'sto.opening_stock.create');
  return (
    <>
      <PageHeader title="Opening Stock" description="Year-start or go-live stock by item, godown and location; posted to the stock ledger when approved"
        actions={canCreate && (
          <div className="flex gap-2">
            <Link to="/stores/opening-stock/import"><Button variant="secondary"><FileUp className="h-4 w-4" /> Import from Excel</Button></Link>
            <Link to="/stores/opening-stock/new"><Button><Plus className="h-4 w-4" /> New</Button></Link>
          </div>
        )} />
      <ListTools list={list} filters={[STATUS]} savedFilters={false} searchPlaceholder="Search number, remarks or item" />
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/stores/opening-stock/${r.id}`)}
        empty="No opening stock in this branch and year." />
    </>
  );
}
