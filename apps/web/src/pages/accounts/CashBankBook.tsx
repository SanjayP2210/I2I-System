import { createColumnHelper } from '@tanstack/react-table';
import { formatDate, formatINR } from '@/lib/format';
import type { CashBankReport, LedgerViewPage, LedgerViewRow } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Badge, Card, PageHeader } from '@/components/ui';
import { GridCard, Td, TotalsBar } from './payablesUi';
import { BooksFilters } from './booksUi';
import { BOOKS_FILTER_KEYS, nonZero, scopeText } from './booksView';

const col = createColumnHelper<LedgerViewRow>();
const KIND: FilterDef = { key: 'kind', label: 'Cash or bank', options: [['CASH', 'Cash'], ['BANK', 'Bank']] };

/**
 * /accounts/cash-bank-book (4c-2): the cash and bank ledgers of the Ledger Mapping, each with its opening, receipts
 * (debits), payments (credits) and closing; choose one for its book: every posting with the running balance.
 */
export default function CashBankBook() {
  const list = useServerList<LedgerViewRow>('cash-bank-book', '/accounts/books/cash-bank', [...BOOKS_FILTER_KEYS, 'kind', 'ledgerId']);
  const ledgerId = list.filters.ledgerId;
  const book = ledgerId ? (list.query.data as LedgerViewPage | undefined) : undefined;
  const summary = ledgerId ? undefined : (list.query.data as unknown as CashBankReport | undefined);
  const s = summary?.summary;
  const opening = s?.withOpening ?? true;
  const columns = [
    col.accessor('txnDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor('voucherCode', { header: 'Voucher', cell: (c) => <span title={c.row.original.voucherName}>{c.getValue()}</span> }),
    col.accessor('docNo', { header: 'Number', cell: (c) => <span className="font-mono text-xs">{c.getValue() ?? '—'}{c.row.original.reversal && <Badge tone="neutral">Reversal</Badge>}</span> }),
    col.accessor('partyName', { header: 'Party', cell: (c) => c.getValue() ?? '' }),
    col.accessor('narration', { header: 'Narration', cell: (c) => c.getValue() ?? '' }),
    col.accessor('debit', { header: 'Receipt', cell: (c) => formatINR(nonZero(c.getValue())), meta: { align: 'right' } }),
    col.accessor('credit', { header: 'Payment', cell: (c) => formatINR(nonZero(c.getValue())), meta: { align: 'right' } }),
    col.accessor('balanceLabel', { header: 'Balance', meta: { align: 'right' } }),
  ];
  const b = book?.summary;
  return (
    <>
      <PageHeader title={b ? `Cash and Bank Book: ${b.ledger.code}` : 'Cash and Bank Book'}
        description={b ? `${b.ledger.name} · ${formatDate(b.from)} to ${formatDate(b.to)}` : s ? scopeText(s, formatDate) : 'The cash and bank ledgers of the Ledger Mapping'} />
      {ledgerId && <p className="mb-2 text-sm"><button type="button" className="text-primary underline" onClick={() => list.setFilter('ledgerId', '')}>Back to every cash and bank ledger</button></p>}
      <BooksFilters list={list} group={false} />
      <ListTools list={list} filters={ledgerId ? [] : [KIND]} exportPermission="acc.cash_bank_book.export" savedFilters={false} searchPlaceholder="Search is by the filters above" />
      {ledgerId ? (
        <>
          {b && (
            <TotalsBar>
              {b.openingLabel !== undefined && <span>Opening <strong>{b.openingLabel}</strong></span>}
              <span>Receipts <strong>{formatINR(b.totalDebit)}</strong></span><span>Payments <strong>{formatINR(b.totalCredit)}</strong></span><span>Closing <strong>{b.closingLabel}</strong></span>
            </TotalsBar>
          )}
          <DataTable columns={columns} rows={book?.items ?? []} total={book?.total ?? 0} page={list.page} pageSize={list.pageSize}
            loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} empty="No postings for these filters." />
        </>
      ) : summary ? (
        <GridCard head={['Ledger', 'Kind', ...(opening ? ['Opening'] : []), 'Receipts', 'Payments', 'Closing']}>
          {summary.rows.map((r) => (
            <tr key={r.ledgerId} className="border-t border-border">
              <Td><button type="button" className="text-primary underline" onClick={() => list.setFilter('ledgerId', r.ledgerId)}>{r.code} · {r.name}</button></Td>
              <Td>{r.kind === 'CASH' ? 'Cash' : 'Bank'}</Td>
              {opening && <Td right>{formatINR(r.opening ?? 0)}</Td>}
              <Td right>{formatINR(r.receipts)}</Td><Td right>{formatINR(r.payments)}</Td><Td right>{r.closingLabel}</Td>
            </tr>
          ))}
          {!summary.rows.length && <tr><td className="px-3 py-6 text-center text-muted-foreground" colSpan={6}>No cash or bank ledger is set on the Ledger Mapping page.</td></tr>}
          {s && (
            <tr className="border-t-2 border-border font-semibold" aria-label="Totals">
              <Td>Total</Td><Td />{opening && <Td right>{formatINR(s.opening ?? 0)}</Td>}<Td right>{formatINR(s.receipts)}</Td><Td right>{formatINR(s.payments)}</Td><Td right>{formatINR(s.closing)}</Td>
            </tr>
          )}
        </GridCard>
      ) : list.query.isLoading ? <Card><p className="text-sm text-muted-foreground">Loading…</p></Card> : null}
    </>
  );
}
