import { Link } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { formatDate, formatINR } from '@/lib/format';
import type { AccRef, LedgerViewPage, LedgerViewRow, Page } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { RefSelect } from '@/components/RefSelect';
import { Badge, Card, Field, Input, PageHeader } from '@/components/ui';

const col = createColumnHelper<LedgerViewRow>();

/** Where a ledger row's document opens. */
const DOC_PATH: Record<string, string> = { 'acc.receipt': '/accounts/receipts', 'acc.cheque_return': '/accounts/cheque-returns', 'acc.journal': '/accounts/journals', 'dis.invoice': '/dispatch/invoices' };

/**
 * /accounts/ledger?ledgerId=: one ledger's rows in the branch (the working year unless dates are given) with the
 * running balance, opening and closing (no opening for a role that hides opening balances), a voucher type filter and
 * an export. Modelled on the Item Ledger.
 */
export default function LedgerView() {
  const list = useServerList<LedgerViewRow>('ledger-view', '/accounts/ledger', ['ledgerId', 'voucherTypeId', 'from', 'to']);
  const ledgerId = list.filters.ledgerId;
  const vouchers = useQuery({ queryKey: ['/masters/voucher-types', 'filter'], queryFn: () => api<Page<AccRef>>('/masters/voucher-types?pageSize=100') });
  const VOUCHER: FilterDef = { key: 'voucherTypeId', label: 'Voucher type', options: (vouchers.data?.items ?? []).map((v) => [v.id, `${v.code} · ${v.name}`] as const) };
  const data = ledgerId ? (list.query.data as LedgerViewPage | undefined) : undefined;
  const s = data?.summary;
  const columns = [
    col.accessor('txnDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor('voucherCode', { header: 'Voucher', cell: (c) => <span title={c.row.original.voucherName}>{c.getValue()}</span> }),
    col.accessor('docNo', {
      header: 'Document',
      cell: (c) => {
        const r = c.row.original;
        const to = DOC_PATH[r.docType];
        const label = r.docNo ?? '—';
        return <span>{to ? <Link className="font-mono text-xs text-primary underline" to={`${to}/${r.docId}`}>{label}</Link> : <span className="font-mono text-xs">{label}</span>}{r.reversal && <Badge tone="neutral">Reversal</Badge>}</span>;
      },
    }),
    col.accessor('partyName', { header: 'Party', cell: (c) => c.getValue() ?? '' }),
    col.accessor('narration', { header: 'Narration', cell: (c) => c.getValue() ?? '' }),
    col.accessor('debit', { header: 'Debit', cell: (c) => (c.getValue() ? formatINR(c.getValue()) : ''), meta: { align: 'right' } }),
    col.accessor('credit', { header: 'Credit', cell: (c) => (c.getValue() ? formatINR(c.getValue()) : ''), meta: { align: 'right' } }),
    col.accessor('balanceLabel', { header: 'Balance', meta: { align: 'right' } }),
  ];
  return (
    <>
      <PageHeader title={s ? `Ledger: ${s.ledger.code}` : 'Ledger View'}
        description={s ? `${s.ledger.name} · every posting in this branch with the balance after it` : 'Choose a ledger to see its postings'} />
      <div className="mb-2 flex flex-wrap items-end gap-3">
        <Field label="Ledger" htmlFor="ledgerId" className="min-w-72">
          <RefSelect<AccRef & { isActive?: boolean }> id="ledgerId" endpoint="/masters/ledgers" searchable value={ledgerId ?? ''} label={(r) => `${r.code} · ${r.name}`}
            current={s ? { id: s.ledger.id, code: s.ledger.code, name: s.ledger.name } : null} onChange={(v) => list.setFilter('ledgerId', v ?? '')} />
        </Field>
        <Field label="From" htmlFor="from"><Input id="from" type="date" className="w-auto" value={list.filters.from ?? ''} onChange={(e) => list.setFilter('from', e.target.value)} /></Field>
        <Field label="To" htmlFor="to"><Input id="to" type="date" className="w-auto" value={list.filters.to ?? ''} onChange={(e) => list.setFilter('to', e.target.value)} /></Field>
      </div>
      {ledgerId && (
        <>
          <ListTools list={list} filters={[VOUCHER]} exportPermission="acc.ledger_entry.export" savedFilters={false} searchPlaceholder="Search is by the filters above" />
          {s && (
            <div role="group" aria-label="Totals"><Card className="mb-3 flex flex-wrap gap-6 text-sm">
              {s.openingLabel !== undefined && <span>Opening <strong>{s.openingLabel}</strong></span>}
              <span>Debit <strong>{formatINR(s.totalDebit)}</strong></span>
              <span>Credit <strong>{formatINR(s.totalCredit)}</strong></span>
              <span>Closing <strong>{s.closingLabel}</strong></span>
              <span className="text-muted-foreground">{formatDate(s.from)} to {formatDate(s.to)}</span>
            </Card></div>
          )}
          <DataTable columns={columns} rows={data?.items ?? []} total={data?.total ?? 0} page={list.page} pageSize={list.pageSize}
            loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} empty="No postings to this ledger for these filters." />
        </>
      )}
    </>
  );
}
