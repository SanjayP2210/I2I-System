import { Link, useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { Plus } from 'lucide-react';
import { STOCK_JOURNAL_STATUSES } from '@erp/shared';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatINR, formatNumber } from '@/lib/format';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Button, PageHeader } from '@/components/ui';
import { OpeningStockBadge } from './storesUi';
import { JOURNAL_STATUS_LABEL, StockJournalRow } from './stockJournalForm';

const STATUS: FilterDef = { key: 'status', label: 'Status', options: STOCK_JOURNAL_STATUSES.map((s) => [s, JOURNAL_STATUS_LABEL[s]] as const) };
const col = createColumnHelper<StockJournalRow>();

/** /stores/stock-journal: stock journals (increases and decreases with a reason) of the branch and year. */
export default function StockJournalList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<StockJournalRow>('stock-journal', '/stores/stock-journal', ['status']);
  const columns = [
    col.accessor('docNo', { header: 'Number', cell: (c) => <span className="font-mono text-xs">{c.getValue() ?? 'Not posted'}</span> }),
    col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor('adjustReason', { header: 'Reason' }),
    col.accessor((r) => r._count.lines, { id: 'lines', header: 'Lines', meta: { align: 'right' } }),
    col.accessor('totalIn', { header: 'Qty in', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
    col.accessor('totalOut', { header: 'Qty out', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
    // Absent for a role that hides the purchase rate.
    ...(list.query.data?.items.some((r) => r.totalValue !== undefined) ? [col.accessor('totalValue', { header: 'Value', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } })] : []),
    col.accessor('status', { header: 'Status', cell: (c) => <OpeningStockBadge status={c.getValue()} /> }),
  ];
  return (
    <>
      <PageHeader title="Stock Journal" description="Increase or decrease stock with a reason; posted to the stock ledger when approved"
        actions={can(user, 'sto.stock_journal.create') && <Link to="/stores/stock-journal/new"><Button><Plus className="h-4 w-4" /> New</Button></Link>} />
      <ListTools list={list} filters={[STATUS]} savedFilters={false} searchPlaceholder="Search number, reason or item" />
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/stores/stock-journal/${r.id}`)}
        empty="No stock journals in this branch and year." />
    </>
  );
}
