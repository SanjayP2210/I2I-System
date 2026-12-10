import { ColumnDef, flexRender, getCoreRowModel, useReactTable } from '@tanstack/react-table';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { api, errorText, qs } from '@/lib/api';
import { Page } from '@/lib/types';
import { applyFilterParams, filterParamsOf } from '@/lib/listParams';
import { Alert, Button, cn, Input } from './ui';

const PAGE_SIZE = 25;

/**
 * Server-paged list backed by ?q=&page= in the URL, so Back returns to the same page and search.
 * The API returns { items, total, page, pageSize } and caps pageSize at 100.
 */
export function useServerList<T>(key: string, path: string, filterKeys: readonly string[] = []) {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const page = Math.max(1, Number(params.get('page') ?? 1) || 1);
  /** q and the list's own filters (type, isActive, ...): what a saved filter keeps and an export uses. */
  const filters = filterParamsOf(params, filterKeys);
  const query = useQuery({
    queryKey: [key, 'list', filters, page],
    queryFn: () => api<Page<T>>(path + qs({ ...filters, page, pageSize: PAGE_SIZE })),
    placeholderData: keepPreviousData,
  });
  const set = (next: { q?: string; page?: number }) => {
    const p = new URLSearchParams(params);
    if (next.q !== undefined) { next.q ? p.set('q', next.q) : p.delete('q'); p.delete('page'); }
    if (next.page !== undefined) { next.page > 1 ? p.set('page', String(next.page)) : p.delete('page'); }
    setParams(p, { replace: true });
  };
  const setFilter = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    v ? p.set(k, v) : p.delete(k);
    p.delete('page');
    setParams(p, { replace: true });
  };
  const applyFilters = (next: Record<string, string>) => setParams(applyFilterParams(params, filterKeys, next), { replace: true });
  return { key, path, q, page, pageSize: PAGE_SIZE, query, filters, filterKeys, setSearch: (v: string) => set({ q: v }), setPage: (n: number) => set({ page: n }), setFilter, applyFilters };
}

export type ServerList<T> = ReturnType<typeof useServerList<T>>;

/** Search box that applies after the user pauses typing. */
export function SearchBox({ value, onChange, placeholder = 'Search…' }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  useEffect(() => {
    if (text === value) return;
    const t = setTimeout(() => onChange(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text, value, onChange]);
  return (
    <div className="relative w-full max-w-xs">
      <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden />
      <Input aria-label="Search" className="pl-8" value={text} placeholder={placeholder} onChange={(e) => setText(e.target.value)} />
    </div>
  );
}

export function DataTable<T>({ columns, rows, total, page, pageSize, loading, error, onPageChange, onRowClick, empty = 'No records found.' }: {
  columns: ColumnDef<T, any>[];
  rows: T[];
  total: number;
  page: number;
  pageSize: number;
  loading?: boolean;
  error?: unknown;
  onPageChange: (page: number) => void;
  onRowClick?: (row: T) => void;
  empty?: string;
}) {
  const table = useReactTable({ data: rows, columns, getCoreRowModel: getCoreRowModel(), manualPagination: true });
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total ? (page - 1) * pageSize + 1 : 0;
  const to = Math.min(page * pageSize, total);

  if (error) return <Alert>{errorText(error)}</Alert>;

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-background">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id}>
                {hg.headers.map((h) => (
                  <th key={h.id} className={cn('px-3 py-2 font-medium', (h.column.columnDef.meta as { align?: string } | undefined)?.align === 'right' && 'text-right')}>
                    {flexRender(h.column.columnDef.header, h.getContext())}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((r) => (
              <tr
                key={r.id}
                className={cn('border-t border-border', onRowClick && 'cursor-pointer hover:bg-accent/60')}
                onClick={onRowClick ? () => onRowClick(r.original) : undefined}
                onKeyDown={onRowClick ? (e) => { if (e.key === 'Enter') onRowClick(r.original); } : undefined}
                tabIndex={onRowClick ? 0 : undefined}
              >
                {r.getVisibleCells().map((c) => (
                  <td key={c.id} className={cn('px-3 py-2', (c.column.columnDef.meta as { align?: string } | undefined)?.align === 'right' && 'text-right tabular-nums')}>
                    {flexRender(c.column.columnDef.cell, c.getContext())}
                  </td>
                ))}
              </tr>
            ))}
            {!rows.length && (
              <tr><td colSpan={columns.length} className="px-3 py-8 text-center text-muted-foreground">{loading ? 'Loading…' : empty}</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between border-t border-border px-3 py-2 text-sm text-muted-foreground">
        <span>{total ? `${from}–${to} of ${total}` : '0 records'}</span>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" aria-label="Previous page" disabled={page <= 1} onClick={() => onPageChange(page - 1)}><ChevronLeft className="h-4 w-4" /></Button>
          <span>Page {page} of {pages}</span>
          <Button variant="ghost" size="sm" aria-label="Next page" disabled={page >= pages} onClick={() => onPageChange(page + 1)}><ChevronRight className="h-4 w-4" /></Button>
        </div>
      </div>
    </div>
  );
}
