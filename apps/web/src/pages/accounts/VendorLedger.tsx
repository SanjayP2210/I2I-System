import { Link } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { formatDate, formatINR } from '@/lib/format';
import type { AccRef, LedgerViewPage, LedgerViewRow } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { ListTools } from '@/components/ListTools';
import { RefSelect } from '@/components/RefSelect';
import { Badge, Field, Input, PageHeader } from '@/components/ui';
import { TotalsBar } from './payablesUi';

const col = createColumnHelper<LedgerViewRow>();

/** Where a ledger row's document opens. */
const DOC_PATH: Record<string, string> = {
  'acc.vendor_bill': '/accounts/vendor-bills', 'acc.payment': '/accounts/vendor-payments', 'acc.note': '/accounts/notes',
  'acc.opening_balance': '/accounts/opening-balances', 'acc.journal': '/accounts/journals', 'acc.receipt': '/accounts/receipts', 'acc.cheque_return': '/accounts/cheque-returns', 'dis.invoice': '/dispatch/invoices',
};

/**
 * /accounts/vendor-ledger?partyId=: a vendor's ledger rows in the branch (the working year unless dates are given) with
 * the running balance, opening and closing. Copied from the Ledger View.
 */
export default function VendorLedger() {
  const list = useServerList<LedgerViewRow>('vendor-ledger', '/accounts/vendor-ledger', ['partyId', 'from', 'to']);
  const partyId = list.filters.partyId;
  const data = partyId ? (list.query.data as LedgerViewPage | undefined) : undefined;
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
    col.accessor('narration', { header: 'Narration', cell: (c) => c.getValue() ?? '' }),
    col.accessor('debit', { header: 'Debit', cell: (c) => (c.getValue() ? formatINR(c.getValue()) : ''), meta: { align: 'right' } }),
    col.accessor('credit', { header: 'Credit', cell: (c) => (c.getValue() ? formatINR(c.getValue()) : ''), meta: { align: 'right' } }),
    col.accessor('balanceLabel', { header: 'Balance', meta: { align: 'right' } }),
  ];
  return (
    <>
      <PageHeader title={s ? `Vendor Ledger: ${s.ledger.name}` : 'Vendor Ledger'} description={s ? 'Every posting to the vendor in this branch with the balance after it' : 'Choose a vendor to see its ledger'} />
      <div className="mb-2 flex flex-wrap items-end gap-3">
        <Field label="Vendor" htmlFor="partyId" className="min-w-72">
          <RefSelect<AccRef & { isActive?: boolean }> id="partyId" endpoint="/masters/parties" filter={{ vendor: 'true' }} searchable value={partyId ?? ''}
            label={(r) => `${r.code} · ${r.name}`} onChange={(v) => list.setFilter('partyId', v ?? '')} />
        </Field>
        <Field label="From" htmlFor="from"><Input id="from" type="date" className="w-auto" value={list.filters.from ?? ''} onChange={(e) => list.setFilter('from', e.target.value)} /></Field>
        <Field label="To" htmlFor="to"><Input id="to" type="date" className="w-auto" value={list.filters.to ?? ''} onChange={(e) => list.setFilter('to', e.target.value)} /></Field>
      </div>
      {partyId && (
        <>
          <ListTools list={list} exportPermission="acc.payable.export" savedFilters={false} searchPlaceholder="Search is by the filters above" />
          {s && (
            <TotalsBar>
              {s.openingLabel !== undefined && <span>Opening <strong>{s.openingLabel}</strong></span>}
              <span>Debit <strong>{formatINR(s.totalDebit)}</strong></span>
              <span>Credit <strong>{formatINR(s.totalCredit)}</strong></span>
              <span>Closing <strong>{s.closingLabel}</strong></span>
              <span className="text-muted-foreground">{formatDate(s.from)} to {formatDate(s.to)}</span>
            </TotalsBar>
          )}
          <DataTable columns={columns} rows={data?.items ?? []} total={data?.total ?? 0} page={list.page} pageSize={list.pageSize}
            loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} empty="No postings to this vendor for these filters." />
        </>
      )}
    </>
  );
}
