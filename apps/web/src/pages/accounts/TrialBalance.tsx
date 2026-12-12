import { Link } from 'react-router-dom';
import { formatDate, formatINR } from '@/lib/format';
import type { TrialBalanceReport } from '@/lib/types';
import { useServerList } from '@/components/DataTable';
import { ListTools } from '@/components/ListTools';
import { Card, PageHeader } from '@/components/ui';
import { GridCard, Td } from './payablesUi';
import { BooksFilters, CheckLine } from './booksUi';
import { BOOKS_FILTER_KEYS, nonZero, scopeText } from './booksView';

/**
 * /accounts/trial-balance (4c-2): each ledger's opening, the period's debit and credit and its closing, by nature
 * (assets, liabilities and capital, income, expenses), with the totals and the check that debits equal credits.
 * Opening balances flow in; earlier years' profit not closed is one line. A role hiding opening_balance sees no opening.
 */
export default function TrialBalance() {
  const list = useServerList<never>('trial-balance', '/accounts/books/trial-balance', BOOKS_FILTER_KEYS);
  const data = list.query.data as unknown as TrialBalanceReport | undefined;
  const s = data?.summary;
  const opening = s?.withOpening ?? true;
  const head = ['Ledger', 'Nature', ...(opening ? ['Opening Dr', 'Opening Cr'] : []), 'Debit', 'Credit', 'Closing Dr', 'Closing Cr'];
  const t = s?.totals;
  return (
    <>
      <PageHeader title="Trial Balance" description={s ? scopeText(s, formatDate) : 'Every ledger\'s opening, movement and closing'} />
      <BooksFilters list={list} />
      <ListTools list={list} exportPermission="acc.trial_balance.export" savedFilters={false} searchPlaceholder="Search ledger code or name" />
      {s && <Card className="mb-3"><CheckLine check={s.check} /></Card>}
      {list.query.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      {data && (
        <GridCard head={head}>
          {data.rows.map((r) => (
            <tr key={r.ledgerId ?? r.name} className="border-t border-border">
              <Td>{r.ledgerId ? <Link className="text-primary underline" to={`/accounts/ledger?ledgerId=${r.ledgerId}`}>{r.code} · {r.name}</Link> : <em>{r.name}</em>}</Td>
              <Td>{r.natureLabel}</Td>
              {opening && <><Td right>{formatINR(nonZero(r.openingDr))}</Td><Td right>{formatINR(nonZero(r.openingCr))}</Td></>}
              <Td right>{formatINR(nonZero(r.debit))}</Td><Td right>{formatINR(nonZero(r.credit))}</Td>
              <Td right>{formatINR(nonZero(r.closingDr))}</Td><Td right>{formatINR(nonZero(r.closingCr))}</Td>
            </tr>
          ))}
          {!data.rows.length && <tr><td className="px-3 py-6 text-center text-muted-foreground" colSpan={head.length}>Nothing posted for these filters.</td></tr>}
          {t && (
            <tr className="border-t-2 border-border font-semibold" aria-label="Totals">
              <Td>Total{s?.ledgerGroup ? ' (every group)' : ''}</Td><Td />
              {opening && <><Td right>{formatINR(t.openingDr)}</Td><Td right>{formatINR(t.openingCr)}</Td></>}
              <Td right>{formatINR(t.debit)}</Td><Td right>{formatINR(t.credit)}</Td><Td right>{formatINR(t.closingDr)}</Td><Td right>{formatINR(t.closingCr)}</Td>
            </tr>
          )}
        </GridCard>
      )}
    </>
  );
}
