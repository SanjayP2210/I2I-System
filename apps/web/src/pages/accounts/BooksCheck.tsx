import { formatDate, formatINR } from '@/lib/format';
import type { BooksCheckReport } from '@/lib/types';
import { useServerList } from '@/components/DataTable';
import { Badge, Card, PageHeader } from '@/components/ui';
import { GridCard, Td } from './payablesUi';
import { BooksFilters, CheckLine } from './booksUi';
import { checkBadge, scopeText } from './booksView';

/**
 * /accounts/books-check (4c-2): do the books agree? The Trial Balance balances, the Balance Sheet balances, and each
 * party ledger equals its open bills and money on account; a party that does not is listed with its difference.
 */
export default function BooksCheck() {
  const list = useServerList<never>('books-check', '/accounts/books/check', ['to', 'allBranches']);
  const data = list.query.data as unknown as BooksCheckReport | undefined;
  const party = data?.checks.find((c) => c.key === 'PARTY_OPEN_ITEMS');
  const all = data ? checkBadge(data) : null;
  return (
    <>
      <PageHeader title="Books Check" description={data ? scopeText(data.summary, formatDate, data.summary.asOn) : 'Do the report totals agree with each other?'} />
      <BooksFilters list={list} from={false} group={false} />
      {list.query.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      {data && all && (
        <>
          <Card className="mb-3 space-y-3">
            <p className="text-sm">Overall <Badge tone={all.tone}>{all.label}</Badge></p>
            {data.checks.map((c) => <CheckLine key={c.key} check={c} />)}
          </Card>
          {!!party?.details?.length && (
            <GridCard title="Parties whose ledger does not equal their open items" head={['Party', 'Ledger balance', 'Open items and money on account', 'Difference']}>
              {party.details.map((d) => (
                <tr key={d.partyId} className="border-t border-border">
                  <Td>{d.partyCode} · {d.partyName}</Td><Td right>{d.ledgerBalance === undefined ? '—' : formatINR(d.ledgerBalance)}</Td>
                  <Td right>{d.openItems === undefined ? '—' : formatINR(d.openItems)}</Td><Td right>{formatINR(d.difference)}</Td>
                </tr>
              ))}
            </GridCard>
          )}
        </>
      )}
    </>
  );
}
