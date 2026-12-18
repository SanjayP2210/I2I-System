import { Link, useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { Plus, Upload } from 'lucide-react';
import { ACC_DOC_STATUS_LABEL, ACC_DOC_STATUSES } from '@erp/shared';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatINR } from '@/lib/format';
import type { OpeningRow } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Badge, Button, PageHeader } from '@/components/ui';
import { AccStatusBadge } from './accountsUi';

const STATUS: FilterDef = { key: 'status', label: 'Status', options: ACC_DOC_STATUSES.map((s) => [s, ACC_DOC_STATUS_LABEL[s]] as const) };
const col = createColumnHelper<OpeningRow>();

/**
 * /accounts/opening-balances: the branch and year's opening balance entry (one live entry; cancelled ones stay listed).
 * Export gives every line (ledger, party, Dr, Cr).
 */
export default function OpeningList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<OpeningRow>('opening', '/accounts/opening-balances', ['status']);
  const columns = [
    col.accessor('docNo', { header: 'Number', cell: (c) => <span className="font-mono text-xs">{c.getValue() ?? '(not approved)'}</span> }),
    col.accessor('docDate', { header: 'Posting date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor('lineCount', { header: 'Lines', meta: { align: 'right' } }),
    col.accessor('totalDebit', { header: 'Debit', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    col.accessor('totalCredit', { header: 'Credit', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    col.accessor('suspense', { header: 'Suspense (Dr − Cr)', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    col.accessor('status', { header: 'Status', cell: (c) => <span className="flex gap-1"><AccStatusBadge status={c.getValue()} />{c.getValue() === 'AU' && <Badge tone="neutral">Locked</Badge>}</span> }),
  ];
  return (
    <>
      <PageHeader title="Opening Balances" description="Ledger balances and customers' and vendors' open bills at the start of the year, balanced against the suspense ledger; locked once approved"
        actions={can(user, 'acc.opening_balance.create') && (
          <div className="flex gap-2">
            <Link to="/accounts/opening-balances/import"><Button variant="secondary"><Upload className="h-4 w-4" /> Import from Excel</Button></Link>
            <Link to="/accounts/opening-balances/new"><Button><Plus className="h-4 w-4" /> New opening entry</Button></Link>
          </div>
        )} />
      <ListTools list={list} filters={[STATUS]} savedFilters={false} exportPermission="acc.opening_balance.export" searchPlaceholder="Search number" />
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/accounts/opening-balances/${r.id}`)}
        empty="No opening balance entry for this branch and year yet." />
    </>
  );
}
