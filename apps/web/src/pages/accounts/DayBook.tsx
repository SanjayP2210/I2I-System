import { Link } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { formatDate, formatINR } from '@/lib/format';
import type { AccRef, DayBookPage, DayBookRow, Page } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Badge, PageHeader } from '@/components/ui';
import { TotalsBar } from './payablesUi';
import { BooksFilters } from './booksUi';
import { BOOKS_FILTER_KEYS, nonZero, scopeText } from './booksView';

const col = createColumnHelper<DayBookRow>();
const DOC_PATH: Record<string, string> = {
  'acc.receipt': '/accounts/receipts', 'acc.cheque_return': '/accounts/cheque-returns', 'acc.journal': '/accounts/journals', 'dis.invoice': '/dispatch/invoices', 'acc.vendor_bill': '/accounts/vendor-bills',
  'acc.payment': '/accounts/vendor-payments', 'acc.note': '/accounts/notes', 'acc.opening_balance': '/accounts/opening-balances',
};

/** /accounts/day-book (4c-2): every ledger row of the period in posting order, with a voucher type and ledger group filter. */
export default function DayBook() {
  const list = useServerList<DayBookRow>('day-book', '/accounts/books/day-book', [...BOOKS_FILTER_KEYS, 'voucherTypeId']);
  const vouchers = useQuery({ queryKey: ['/masters/voucher-types', 'filter'], queryFn: () => api<Page<AccRef>>('/masters/voucher-types?pageSize=100') });
  const VOUCHER: FilterDef = { key: 'voucherTypeId', label: 'Voucher type', options: (vouchers.data?.items ?? []).map((v) => [v.id, `${v.code} · ${v.name}`] as const) };
  const data = list.query.data as DayBookPage | undefined;
  const s = data?.summary;
  const columns = [
    col.accessor('txnDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor('voucherCode', { header: 'Voucher', cell: (c) => <span title={c.row.original.voucherName}>{c.getValue()}</span> }),
    col.accessor('docNo', {
      header: 'Number',
      cell: (c) => {
        const r = c.row.original;
        const to = DOC_PATH[r.docType];
        return <span>{to ? <Link className="font-mono text-xs text-primary underline" to={`${to}/${r.docId}`}>{r.docNo ?? '—'}</Link> : <span className="font-mono text-xs">{r.docNo ?? '—'}</span>}{r.reversal && <Badge tone="neutral">Reversal</Badge>}</span>;
      },
    }),
    col.accessor('ledgerName', { header: 'Ledger', cell: (c) => <span>{c.getValue()} <span className="text-xs text-muted-foreground">{c.row.original.ledgerCode}</span></span> }),
    col.accessor('partyName', { header: 'Party', cell: (c) => c.getValue() ?? '' }),
    col.accessor('narration', { header: 'Narration', cell: (c) => c.getValue() ?? '' }),
    col.accessor('debit', { header: 'Debit', cell: (c) => formatINR(nonZero(c.getValue())), meta: { align: 'right' } }),
    col.accessor('credit', { header: 'Credit', cell: (c) => formatINR(nonZero(c.getValue())), meta: { align: 'right' } }),
  ];
  return (
    <>
      <PageHeader title="Day Book" description={s ? scopeText(s, formatDate) : 'Every posting of the period, in order'} />
      <BooksFilters list={list} />
      <ListTools list={list} filters={[VOUCHER]} exportPermission="acc.day_book.export" savedFilters={false} searchPlaceholder="Search number, narration or ledger" />
      {s && <TotalsBar><span>Debit <strong>{formatINR(s.totalDebit)}</strong></span><span>Credit <strong>{formatINR(s.totalCredit)}</strong></span></TotalsBar>}
      <DataTable columns={columns} rows={data?.items ?? []} total={data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} empty="Nothing posted for these filters." />
    </>
  );
}
