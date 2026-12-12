import { formatDate, formatINR } from '@/lib/format';
import type { BalanceSheetReport, StatementRow } from '@/lib/types';
import { useServerList } from '@/components/DataTable';
import { ListTools } from '@/components/ListTools';
import { Card, PageHeader } from '@/components/ui';
import { BooksFilters, CheckLine } from './booksUi';
import { BOOKS_FILTER_KEYS, scopeText } from './booksView';
import { StatementSection } from './ProfitLoss';

/**
 * /accounts/balance-sheet (4c-2): assets against liabilities and capital as on a date, with the year's profit or loss
 * and earlier years' not yet closed carried in, so it balances; ledgers whose group has no nature in their own section.
 */
export default function BalanceSheet() {
  const list = useServerList<never>('balance-sheet', '/accounts/books/balance-sheet', BOOKS_FILTER_KEYS);
  const data = list.query.data as unknown as BalanceSheetReport | undefined;
  const pnl = (d: BalanceSheetReport): StatementRow[] => [
    { ledgerId: null, code: '', name: d.currentPnlLabel, group: '', nature: 'LIABILITY', amount: d.currentPnl },
    ...(d.earlierPnl ? [{ ledgerId: null, code: '', name: d.earlierPnlLabel, group: '', nature: 'LIABILITY', amount: d.earlierPnl }] : []),
  ];
  return (
    <>
      <PageHeader title="Balance Sheet" description={data ? scopeText(data.summary, formatDate, data.summary.asOn) : 'Assets, liabilities and capital as on a date'} />
      <BooksFilters list={list} from={false} />
      <ListTools list={list} exportPermission="acc.balance_sheet.export" savedFilters={false} searchPlaceholder="Search is by the filters above" />
      {list.query.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      {data && (
        <>
          <Card className="mb-3"><CheckLine check={data.check} /></Card>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-4">
              <StatementSection title="Liabilities and capital" rows={[...data.liabilities, ...pnl(data)]} total={data.totalLiabilitiesAndPnl - data.totalUnclassified} />
              {!!data.unclassified.length && <StatementSection title="Unclassified (ledger group with no nature)" rows={data.unclassified} total={data.totalUnclassified} />}
              <p className="text-sm font-semibold">Liabilities, capital and profit: {formatINR(data.totalLiabilitiesAndPnl)}</p>
            </div>
            <StatementSection title="Assets" rows={data.assets} total={data.totalAssets} />
          </div>
        </>
      )}
    </>
  );
}
