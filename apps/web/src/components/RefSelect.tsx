import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api, qs } from '@/lib/api';
import { Page } from '@/lib/types';
import { Input, Select } from './ui';

/**
 * Picks a row of another master (a state, a unit, an HSN code...). Loads up to 100 active rows of the endpoint,
 * filtered by `filter` (for example the cities of a state); `searchable` adds a box that searches on the server, for
 * masters that can be long (cities, HSN codes). The current value always stays in the list, even if inactive.
 */
export function RefSelect<T extends { id: string; isActive?: boolean }>({
  id, endpoint, value, onChange, label, filter, searchable, allowEmpty, emptyLabel = '—', disabled, current,
}: {
  id: string;
  endpoint: string;
  value: string | null | undefined;
  onChange: (id: string | null, row?: T) => void;
  label: (row: T) => string;
  filter?: Record<string, string | undefined>;
  searchable?: boolean;
  allowEmpty?: boolean;
  emptyLabel?: string;
  disabled?: boolean;
  /** The row the record points at now (from the record itself), so it shows before the list loads. */
  current?: T | null;
}) {
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { const t = setTimeout(() => setQ(text.trim()), 300); return () => clearTimeout(t); }, [text]);
  const blocked = filter && Object.values(filter).some((v) => !v);
  const list = useQuery({
    queryKey: [endpoint, 'pick', filter ?? {}, q],
    queryFn: () => api<Page<T>>(endpoint + qs({ ...(filter ?? {}), q, pageSize: 100 })),
    placeholderData: keepPreviousData,
    enabled: !blocked,
    staleTime: 60_000,
  });
  const rows = (list.data?.items ?? []).filter((r) => r.isActive !== false || r.id === value);
  if (current && !rows.some((r) => r.id === current.id)) rows.unshift(current);

  return (
    <div className="space-y-1">
      {searchable && (
        <Input aria-label="Search the list" placeholder="Type to search…" value={text} disabled={disabled || blocked} onChange={(e) => setText(e.target.value)} className="h-8 text-xs" />
      )}
      <Select id={id} value={value ?? ''} disabled={disabled || blocked}
        onChange={(e) => onChange(e.target.value || null, rows.find((r) => r.id === e.target.value))}>
        {(allowEmpty || !value) && <option value="">{blocked ? 'Choose the one above first' : emptyLabel}</option>}
        {rows.map((r) => <option key={r.id} value={r.id}>{label(r)}{r.isActive === false ? ' (inactive)' : ''}</option>)}
      </Select>
    </div>
  );
}
