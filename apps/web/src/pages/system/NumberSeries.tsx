import { useState } from 'react';
import { createColumnHelper } from '@tanstack/react-table';
import { useNavigate } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { RESTART_RULES } from '@erp/shared';
import { api, contextStore, qs } from '@/lib/api';
import { FinancialYear, NumberSeries as Series, Page } from '@/lib/types';
import { DataTable, SearchBox } from '@/components/DataTable';
import { Badge, Field, PageHeader, Select } from '@/components/ui';

const PAGE_SIZE = 25;
const col = createColumnHelper<Series>();
const columns = [
  col.accessor('label', { header: 'Document', cell: (c) => <span className="font-medium">{c.getValue()} <span className="font-mono text-xs text-muted-foreground">{c.row.original.docType}</span></span> }),
  col.accessor('branchCodes', {
    header: 'Branch / GSTIN',
    cell: (c) => (c.row.original.scope === 'GSTIN'
      ? <span title="Invoice series run per GSTIN: every branch on it shares one series"><span className="font-mono text-xs">{c.row.original.gstin}</span> <span className="text-xs text-muted-foreground">({c.getValue().join(', ')})</span></span>
      : <span className="font-mono text-xs">{c.getValue()[0]}</span>),
  }),
  col.accessor('pattern', { header: 'Pattern', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
  col.accessor('restartRule', { header: 'Restarts', cell: (c) => RESTART_RULES[c.getValue()] }),
  col.accessor('issued', { header: 'Issued', cell: (c) => <span className="tabular-nums">{c.getValue()}</span> }),
  col.accessor('nextNumber', { header: 'Next number', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
  col.accessor('locked', {
    header: 'Status',
    cell: (c) => (c.row.original.id === null ? <Badge>Not used yet</Badge> : c.getValue() ? <Badge tone="info">In use: pattern fixed</Badge> : <Badge tone="success">Editable</Badge>),
  }),
];

/** /admin/numbering: every document series of a financial year, per branch (invoices: per GSTIN). */
export default function NumberSeries() {
  const navigate = useNavigate();
  const [fyCode, setFy] = useState(contextStore.get()?.fy ?? '');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const years = useQuery({ queryKey: ['financial-years', 'all'], queryFn: () => api<Page<FinancialYear>>('/financial-years?pageSize=100') });
  const list = useQuery({
    queryKey: ['number-series', 'list', fyCode, q, page],
    queryFn: () => api<Page<Series>>('/numbering/series' + qs({ fyCode: fyCode || undefined, q, page, pageSize: PAGE_SIZE })),
    placeholderData: keepPreviousData,
  });
  const open = (s: Series) => navigate(s.id ? `/admin/numbering/${s.id}` : `/admin/numbering/new${qs({ docType: s.docType, fyCode: s.fyCode, branchId: s.branchId })}`);
  return (
    <>
      <PageHeader
        title="Number Series"
        description="How each document is numbered, per branch and financial year. Invoice series run per GSTIN: branches on one GSTIN share them. Once a series has issued a number, its pattern is fixed for the year, so numbers stay gap-free."
      />
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <Field label="Financial year" htmlFor="fy">
          <Select id="fy" value={fyCode || list.data?.items[0]?.fyCode || ''} onChange={(e) => { setFy(e.target.value); setPage(1); }}>
            {(years.data?.items ?? []).map((y) => <option key={y.id} value={y.code}>{y.code}</option>)}
          </Select>
        </Field>
        <SearchBox value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Search document" />
      </div>
      <DataTable columns={columns} rows={list.data?.items ?? []} total={list.data?.total ?? 0} page={page} pageSize={PAGE_SIZE}
        loading={list.isLoading} error={list.error} onPageChange={setPage} onRowClick={open} />
    </>
  );
}
