import { formatINR } from '@/lib/format';
import type { BooksCheckResult } from '@/lib/types';
import { Badge, Checkbox, Field, Input, Select } from '@/components/ui';
import { checkBadge, LEDGER_GROUP_OPTIONS } from './booksView';

interface FilterList { filters: Record<string, string | undefined>; setFilter: (key: string, value: string) => void }

/**
 * The filter row of a books report: from and to (the working year when empty; the year is the one chosen at the top),
 * the ledger group and "all my branches" (the working branch otherwise). A Balance Sheet is as on a date: no from.
 */
export function BooksFilters({ list, from = true, group = true }: { list: FilterList; from?: boolean; group?: boolean }) {
  return (
    <div className="mb-2 flex flex-wrap items-end gap-3">
      {from && <Field label="From" htmlFor="from"><Input id="from" type="date" className="w-auto" value={list.filters.from ?? ''} onChange={(e) => list.setFilter('from', e.target.value)} /></Field>}
      <Field label={from ? 'To' : 'As on'} htmlFor="to"><Input id="to" type="date" className="w-auto" value={list.filters.to ?? ''} onChange={(e) => list.setFilter('to', e.target.value)} /></Field>
      {group && (
        <Field label="Ledger group" htmlFor="ledgerGroup">
          <Select id="ledgerGroup" className="w-auto" value={list.filters.ledgerGroup ?? ''} onChange={(e) => list.setFilter('ledgerGroup', e.target.value)}>
            <option value="">All groups</option>
            {LEDGER_GROUP_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Select>
        </Field>
      )}
      <label className="flex h-9 items-center gap-2 text-sm">
        <Checkbox checked={list.filters.allBranches === 'true'} onChange={(e) => list.setFilter('allBranches', e.target.checked ? 'true' : '')} /> All my branches
      </label>
    </div>
  );
}

/** One books check: its label, Agrees or Does not agree, both sides and the difference. */
export function CheckLine({ check }: { check: BooksCheckResult }) {
  const b = checkBadge(check);
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm" aria-label={check.label}>
      <Badge tone={b.tone}>{b.label}</Badge>
      <span className="font-medium">{check.label}</span>
      <span className="text-muted-foreground">{formatINR(check.left)} against {formatINR(check.right)}</span>
      {!check.pass && <span className="text-danger">Difference {formatINR(check.difference)}</span>}
    </div>
  );
}
