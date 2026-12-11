import { Link, useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatINR } from '@/lib/format';
import type { PartyBalancePage, PartyBalanceRow } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { ListTools } from '@/components/ListTools';
import { Card, PageHeader } from '@/components/ui';

const col = createColumnHelper<PartyBalanceRow>();
const ledgerPath = (ledgerId: string) => `/accounts/ledger?ledgerId=${ledgerId}`;

/** /accounts/party-balance: each customer's ledger balance in the branch, with open bills and advances. A row opens its ledger. */
export default function PartyBalance() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const canLedger = can(user, 'acc.ledger_entry.view');
  const list = useServerList<PartyBalanceRow>('party-balance', '/accounts/party-balance', ['partyId']);
  const data = list.query.data as PartyBalancePage | undefined;
  const columns = [
    col.accessor('partyName', { header: 'Party', cell: (c) => <span>{c.getValue()} <span className="text-xs text-muted-foreground">{c.row.original.partyCode}</span></span> }),
    col.accessor('ledgerCode', {
      header: 'Ledger',
      cell: (c) => (c.getValue() && c.row.original.ledgerId && canLedger
        ? <Link className="font-mono text-xs text-primary underline" to={ledgerPath(c.row.original.ledgerId)} onClick={(e) => e.stopPropagation()}>{c.getValue()}</Link>
        : <span className="font-mono text-xs">{c.getValue() ?? '—'}</span>),
    }),
    col.accessor('debit', { header: 'Debit', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    col.accessor('credit', { header: 'Credit', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    col.accessor('balanceLabel', { header: 'Balance', meta: { align: 'right' } }),
    col.accessor('outstanding', { header: 'Open bills', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    col.accessor('advance', { header: 'Advance', cell: (c) => (c.getValue() ? formatINR(c.getValue()) : ''), meta: { align: 'right' } }),
  ];
  return (
    <>
      <PageHeader title="Party Balance" description="Each customer's ledger balance in this branch (Dr: owes us), with open bills and advances held" />
      <ListTools list={list} exportPermission="acc.open_item.export" savedFilters={false} searchPlaceholder="Search party name or code" />
      {data?.summary && (
        <div role="group" aria-label="Totals"><Card className="mb-3 flex flex-wrap gap-6 text-sm">
          <span>Debit <strong>{formatINR(data.summary.debit)}</strong></span>
          <span>Credit <strong>{formatINR(data.summary.credit)}</strong></span>
          <span>Balance <strong>{formatINR(Math.abs(data.summary.balance))} {data.summary.balance < 0 ? 'Cr' : 'Dr'}</strong></span>
          <span>Open bills <strong>{formatINR(data.summary.outstanding)}</strong></span>
          <span>Advance <strong>{formatINR(data.summary.advance)}</strong></span>
        </Card></div>
      )}
      <DataTable columns={columns} rows={data?.items ?? []} total={data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage}
        onRowClick={canLedger ? (r) => { if (r.ledgerId) navigate(ledgerPath(r.ledgerId)); } : undefined}
        empty="No party has a balance, open bill or advance in this branch." />
    </>
  );
}
