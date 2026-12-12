import { Link } from 'react-router-dom';
import { formatDate, formatINR } from '@/lib/format';
import type { ProfitLossReport, StatementRow } from '@/lib/types';
import { useServerList } from '@/components/DataTable';
import { ListTools } from '@/components/ListTools';
import { PageHeader } from '@/components/ui';
import { GridCard, Td, TotalsBar } from './payablesUi';
import { BooksFilters } from './booksUi';
import { BOOKS_FILTER_KEYS, scopeText } from './booksView';

/** A statement section: each ledger (to its Ledger) and the section's total. */
export function StatementSection({ title, rows, total, totalLabel = 'Total' }: { title: string; rows: StatementRow[]; total: number; totalLabel?: string }) {
  return (
    <GridCard title={title} head={['Ledger', 'Amount']}>
      {rows.map((r) => (
        <tr key={r.ledgerId ?? r.name} className="border-t border-border">
          <Td>{r.ledgerId ? <Link className="text-primary underline" to={`/accounts/ledger?ledgerId=${r.ledgerId}`}>{r.code} · {r.name}</Link> : r.name}</Td>
          <Td right>{formatINR(r.amount)}</Td>
        </tr>
      ))}
      {!rows.length && <tr><td className="px-3 py-3 text-muted-foreground" colSpan={2}>Nothing in this section.</td></tr>}
      <tr className="border-t-2 border-border font-semibold"><Td>{totalLabel}</Td><Td right>{formatINR(total)}</Td></tr>
    </GridCard>
  );
}

/** /accounts/profit-loss (4c-2): income and expense ledgers for the period and the net profit or loss. */
export default function ProfitLoss() {
  const list = useServerList<never>('profit-loss', '/accounts/books/profit-loss', BOOKS_FILTER_KEYS);
  const data = list.query.data as unknown as ProfitLossReport | undefined;
  return (
    <>
      <PageHeader title="Profit and Loss" description={data ? scopeText(data.summary, formatDate) : 'Income and expenses of the period'} />
      <BooksFilters list={list} />
      <ListTools list={list} exportPermission="acc.profit_loss.export" savedFilters={false} searchPlaceholder="Search is by the filters above" />
      {list.query.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      {data && (
        <>
          <TotalsBar>
            <span>Income <strong>{formatINR(data.totalIncome)}</strong></span>
            <span>Expenses <strong>{formatINR(data.totalExpense)}</strong></span>
            <span>{data.resultLabel} <strong className={data.result < 0 ? 'text-danger' : ''}>{formatINR(Math.abs(data.result))}</strong></span>
          </TotalsBar>
          <div className="grid gap-4 lg:grid-cols-2">
            <StatementSection title="Income" rows={data.income} total={data.totalIncome} />
            <StatementSection title="Expenses" rows={data.expense} total={data.totalExpense} />
          </div>
        </>
      )}
    </>
  );
}
