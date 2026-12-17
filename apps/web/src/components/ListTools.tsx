import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bookmark, Download, Printer, Trash2 } from 'lucide-react';
import { api, download, errorText, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { sameFilters } from '@/lib/listParams';
import { Alert, Button, Input, Select } from './ui';
import { SearchBox, ServerList } from './DataTable';

/** A filter of a list: a select whose blank option means "any". */
export interface FilterDef { key: string; label: string; options: readonly (readonly [string, string])[] }

export const ACTIVE_FILTER: FilterDef = { key: 'isActive', label: 'Status', options: [['true', 'Active'], ['false', 'Inactive']] };
export const APPROVAL_FILTER: FilterDef = {
  key: 'approvalStatus', label: 'Approval',
  options: [['APPROVED', 'Approved'], ['SUBMITTED', 'Waiting for approval'], ['DRAFT', 'Draft'], ['REJECTED', 'Rejected']],
};

interface SavedFilter { id: string; name: string; params: Record<string, string> }

/**
 * The bar above a master list (13_UX_GUIDELINES): search, filters, the user's saved filters, and Export when the
 * user's role has the Export right. The filters live in the address bar, so a saved filter is just its parameters.
 */
export function ListTools<T>({ list, filters = [], exportPermission, searchPlaceholder, savedFilters = true }: {
  list: ServerList<T>;
  filters?: FilterDef[];
  /** e.g. mst.party.export: without it the Export button is not shown (the server refuses it too). */
  exportPermission?: string;
  /** Worklists without their own saved filters (Order Clearance, Order Stock Block) turn them off. */
  savedFilters?: boolean;
  searchPlaceholder?: string;
}) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const base = list.path;
  const saved = useQuery({ queryKey: [list.key, 'saved-filters'], queryFn: () => api<SavedFilter[]>(`${base}/saved-filters`), enabled: savedFilters });
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const refresh = () => qc.invalidateQueries({ queryKey: [list.key, 'saved-filters'] });
  const save = useMutation({
    mutationFn: () => api<SavedFilter>(`${base}/saved-filters`, { method: 'POST', json: { name: name.trim(), params: list.filters } }),
    onSuccess: () => { setNaming(false); setName(''); refresh(); },
  });
  const remove = useMutation({ mutationFn: (id: string) => api(`${base}/saved-filters/${id}`, { method: 'DELETE' }), onSuccess: refresh });
  const exporting = useMutation({ mutationFn: (format: 'xlsx' | 'pdf') => download(base + '/export' + qs({ ...list.filters, ...(format === 'pdf' ? { format } : {}) }), `${list.key}.${format}`) });

  const current = (saved.data ?? []).find((f) => sameFilters(f.params, list.filters));
  const hasFilters = Object.keys(list.filters).length > 0;
  const error = save.error ?? remove.error ?? exporting.error;

  return (
    <div className="mb-3 space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <SearchBox value={list.q} onChange={list.setSearch} placeholder={searchPlaceholder} />
        {filters.map((f) => (
          <Select key={f.key} aria-label={f.label} className="w-auto" value={list.filters[f.key] ?? ''} onChange={(e) => list.setFilter(f.key, e.target.value)}>
            <option value="">{f.label}: any</option>
            {f.options.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </Select>
        ))}
        {savedFilters && <Select aria-label="Saved filters" className="w-auto" value={current?.id ?? ''}
          onChange={(e) => { const f = saved.data?.find((x) => x.id === e.target.value); list.applyFilters(f ? f.params : {}); }}>
          <option value="">{saved.data?.length ? 'Saved filters…' : 'No saved filters'}</option>
          {(saved.data ?? []).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </Select>}
        {current && (
          <Button variant="ghost" size="sm" aria-label={`Delete saved filter ${current.name}`} title="Delete this saved filter" onClick={() => remove.mutate(current.id)}>
            <Trash2 className="h-4 w-4" />
          </Button>
        )}
        {savedFilters && hasFilters && !current && !naming && (
          <Button variant="ghost" size="sm" onClick={() => setNaming(true)}><Bookmark className="h-4 w-4" /> Save filter</Button>
        )}
        {naming && (
          <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); if (name.trim()) save.mutate(); }}>
            <Input aria-label="Filter name" autoFocus className="w-44" placeholder="Name, e.g. Active vendors" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
            <Button size="sm" type="submit" disabled={!name.trim() || save.isPending}>Save</Button>
            <Button size="sm" variant="ghost" type="button" onClick={() => { setNaming(false); setName(''); }}>Cancel</Button>
          </form>
        )}
        {exportPermission && can(user, exportPermission) && (
          <span className="ml-auto flex gap-2">
            <Button variant="secondary" size="sm" disabled={exporting.isPending} onClick={() => exporting.mutate('xlsx')}>
              <Download className="h-4 w-4" /> {exporting.isPending ? 'Exporting…' : 'Export'}
            </Button>
            <Button variant="secondary" size="sm" disabled={exporting.isPending} onClick={() => exporting.mutate('pdf')}><Printer className="h-4 w-4" aria-hidden /> PDF</Button>
          </span>
        )}
      </div>
      {error && <Alert>{errorText(error)}</Alert>}
    </div>
  );
}
