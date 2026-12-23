import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { searchNav } from '@/lib/nav';
import { PALETTE_NAVIGATED_EVENT } from '@/lib/scroll';
import { paletteEntries, SEARCH_MIN_LENGTH, SearchResult } from '@/lib/search';
import { cn } from './ui';

/**
 * Ctrl+K / Cmd+K: jump to any page the user may open, or to a record found by number or party (GET /search: only the
 * types the user may view, in the chosen branch and year, within their Sales scope). The last row opens /search.
 */
export function CommandPalette() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [term, setTerm] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('open-command-palette', onOpen);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('open-command-palette', onOpen); };
  }, []);

  useEffect(() => {
    if (open) { setQuery(''); setTerm(''); setActive(0); setTimeout(() => inputRef.current?.focus(), 0); }
  }, [open]);

  // Records are searched once typing pauses, so each key press does not call the server.
  useEffect(() => { const t = setTimeout(() => setTerm(query.trim()), 250); return () => clearTimeout(t); }, [query]);

  const records = useQuery({
    queryKey: ['search', 'palette', term],
    queryFn: () => api<SearchResult>(`/search?q=${encodeURIComponent(term)}&limit=3`),
    enabled: open && term.length >= SEARCH_MIN_LENGTH,
    staleTime: 30_000,
  });

  if (!open) return null;
  const entries = paletteEntries(searchNav(user, query), term === query.trim() ? records.data?.items ?? [] : [], query);
  const go = (path: string) => { setOpen(false); navigate(path); window.dispatchEvent(new Event(PALETTE_NAVIGATED_EVENT)); };
  const searching = term.length >= SEARCH_MIN_LENGTH && records.isFetching;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 pt-[15vh]" onMouseDown={() => setOpen(false)}>
      <div role="dialog" aria-label="Go to page or record" className="w-full max-w-lg overflow-hidden rounded-lg border border-border bg-background shadow-xl" onMouseDown={(e) => e.stopPropagation()}>
        <input
          ref={inputRef}
          value={query}
          placeholder="Go to a page, or find a document number or party…"
          aria-label="Go to page or record"
          className="w-full border-b border-border px-4 py-3 text-sm outline-none"
          onChange={(e) => { setQuery(e.target.value); setActive(0); }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false);
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, entries.length - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
            if (e.key === 'Enter' && entries[active]) go(entries[active].path);
          }}
        />
        <ul className="max-h-80 overflow-y-auto py-1" role="listbox" aria-label="Results">
          {entries.map((r, i) => (
            <li key={r.key} role="option" aria-selected={i === active}>
              <button
                type="button"
                className={cn('flex w-full items-center justify-between gap-3 px-4 py-2 text-left text-sm', i === active && 'bg-accent', r.kind === 'all' && 'border-t border-border text-primary')}
                onMouseEnter={() => setActive(i)}
                onClick={() => go(r.path)}
              >
                <span className={cn('truncate', r.kind === 'record' && 'font-mono text-xs')}>{r.label}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{r.hint}</span>
              </button>
            </li>
          ))}
          {searching && <li className="px-4 py-2 text-xs text-muted-foreground">Searching records…</li>}
          {!entries.length && <li className="px-4 py-6 text-center text-sm text-muted-foreground">No matching page. Type two or more characters to find a record.</li>}
        </ul>
      </div>
    </div>
  );
}
