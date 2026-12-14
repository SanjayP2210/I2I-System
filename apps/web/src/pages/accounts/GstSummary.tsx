import { formatDate, formatINR } from '@/lib/format';
import type { GstSummaryReport } from '@/lib/types';
import { useServerList } from '@/components/DataTable';
import { ListTools } from '@/components/ListTools';
import { PageHeader } from '@/components/ui';
import { GridCard, Td, TotalsBar } from './payablesUi';
import { BooksFilters } from './booksUi';
import { monthLabel, scopeText } from './booksView';

/**
 * /accounts/gst-summary (4c-2): output and input GST and the net payable by month and branch GSTIN, from the GST
 * ledgers of the Ledger Mapping (the books, so it agrees with the Trial Balance).
 */
export default function GstSummary() {
  const list = useServerList<never>('gst-summary', '/accounts/books/gst-summary', ['from', 'to', 'allBranches']);
  const data = list.query.data as unknown as GstSummaryReport | undefined;
  const t = data?.summary.totals;
  return (
    <>
      <PageHeader title="GST Summary" description={data ? `${scopeText(data.summary, formatDate)} · from the ${data.summary.source}` : 'Output and input GST by month and GSTIN'} />
      <BooksFilters list={list} group={false} />
      <ListTools list={list} exportPermission="acc.gst_summary.export" savedFilters={false} searchPlaceholder="Search GSTIN or branch" />
      {!!data?.summary.missing.length && <p className="mb-2 text-sm text-danger">Not set on the Ledger Mapping page: {data.summary.missing.join(', ')}. Those taxes are not counted.</p>}
      {t && (
        <TotalsBar>
          <span>Output tax <strong>{formatINR(t.output)}</strong></span><span>Input tax <strong>{formatINR(t.input)}</strong></span>
          <span>Net payable <strong>{formatINR(t.net)}</strong></span>
        </TotalsBar>
      )}
      {list.query.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      {data && (
        <GridCard head={['Month', 'Branch', 'GSTIN', 'CGST out', 'SGST out', 'IGST out', 'Output', 'CGST in', 'SGST in', 'IGST in', 'Input', 'Net payable']}>
          {data.rows.map((r) => (
            <tr key={`${r.month}-${r.branchId}`} className="border-t border-border">
              <Td>{monthLabel(r.month)}</Td><Td>{r.branchCode}</Td><Td mono>{r.gstin ?? 'No GSTIN'}</Td>
              <Td right>{formatINR(r.cgstOut)}</Td><Td right>{formatINR(r.sgstOut)}</Td><Td right>{formatINR(r.igstOut)}</Td><Td right>{formatINR(r.output)}</Td>
              <Td right>{formatINR(r.cgstIn)}</Td><Td right>{formatINR(r.sgstIn)}</Td><Td right>{formatINR(r.igstIn)}</Td><Td right>{formatINR(r.input)}</Td>
              <Td right>{formatINR(r.net)}</Td>
            </tr>
          ))}
          {!data.rows.length && <tr><td className="px-3 py-6 text-center text-muted-foreground" colSpan={12}>No GST posted for these filters.</td></tr>}
        </GridCard>
      )}
    </>
  );
}
