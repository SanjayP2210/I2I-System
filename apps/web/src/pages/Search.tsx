import { FormEvent, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, contextStore, errorText } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { fyLabel } from '@/lib/workContext';
import { groupHits, SEARCH_MIN_LENGTH, searchStatusLabel, SearchResult } from '@/lib/search';
import { Alert, Badge, Button, Card, Input, Loading, PageHeader } from '@/components/ui';

/**
 * /search: global search results (07, 13). Documents by number or party, masters by code, name or GSTIN; only the
 * types the user may view, documents in the chosen branch and year and within the user's Sales scope. The query
 * lives in the address bar (?q=), so links and Back keep it; Ctrl+K's "See all results" opens this page.
 */
export default function Search() {
  const [params, setParams] = useSearchParams();
  const q = (params.get('q') ?? '').trim();
  const [text, setText] = useState(q);
  useEffect(() => setText(q), [q]);
  const ctx = contextStore.get();

  const result = useQuery({
    queryKey: ['search', 'page', q],
    queryFn: () => api<SearchResult>(`/search?q=${encodeURIComponent(q)}&limit=20`),
    enabled: q.length >= SEARCH_MIN_LENGTH,
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const next = text.trim();
    setParams(next ? { q: next } : {});
  };

  const groups = groupHits(result.data?.items ?? []);
  return (
    <>
      <PageHeader
        title="Search"
        description={`Documents by number or party${ctx ? ` in branch ${ctx.branch}, year ${fyLabel(ctx.fy)}` : ''}; parties and items by code or name. Only what you may view.`}
      />
      <form onSubmit={submit} role="search" className="mb-4 flex max-w-xl gap-2">
        <Input aria-label="Search for" placeholder="Document number, party, item code…" value={text} onChange={(e) => setText(e.target.value)} autoFocus />
        <Button type="submit">Search</Button>
      </form>
      {q.length > 0 && q.length < SEARCH_MIN_LENGTH && <Alert tone="info">Type at least {SEARCH_MIN_LENGTH} characters.</Alert>}
      {result.isLoading && <Loading label="Searching…" />}
      {result.error && <Alert>{errorText(result.error)}</Alert>}
      {result.data && !groups.length && <Alert tone="info">Nothing found for “{q}”. Documents of other branches or years: change the branch or year in the sidebar footer.</Alert>}
      <div className="max-w-5xl space-y-4">
        {groups.map((g) => (
          <Card key={g.type} className="space-y-2 p-0">
            <h2 className="px-4 pt-3 text-sm font-semibold">{g.label} <span className="text-muted-foreground">({g.items.length}{g.items.length >= 20 ? '+' : ''})</span></h2>
            <table className="w-full text-sm">
              <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr><th className="px-4 py-2">{g.type === 'party' || g.type === 'item' ? 'Code' : 'Number'}</th><th className="px-4 py-2">{g.type === 'item' ? 'Name' : 'Party'}</th><th className="px-4 py-2">Date</th><th className="px-4 py-2">Status</th></tr>
              </thead>
              <tbody>
                {g.items.map((h) => (
                  <tr key={h.id} className="border-t border-border">
                    <td className="px-4 py-2"><Link className="font-mono text-xs underline-offset-2 hover:underline" to={h.link}>{h.number}</Link></td>
                    <td className="px-4 py-2">{h.party ?? '—'}</td>
                    <td className="px-4 py-2">{h.date ? formatDate(h.date) : '—'}</td>
                    <td className="px-4 py-2">{h.status ? <Badge>{searchStatusLabel(h.type, h.status)}</Badge> : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        ))}
      </div>
    </>
  );
}
