import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { searchNav } from '@/lib/nav';
import { cn } from './ui';

/** Ctrl+K / Cmd+K: jump to any page the user may open. Document search (by number or party) comes with Phase 2. */
export function CommandPalette() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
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
    if (open) { setQuery(''); setActive(0); setTimeout(() => inputRef.current?.focus(), 0); }
  }, [open]);

  if (!open) return null;
  const results = searchNav(user, query);
  const go = (path: string) => { setOpen(false); navigate(path); };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 pt-[15vh]" onMouseDown={() => setOpen(false)}>
      <div role="dialog" aria-label="Go to page" className="w-full max-w-lg overflow-hidden rounded-lg border border-border bg-background shadow-xl" onMouseDown={(e) => e.stopPropagation()}>
        <input
          ref={inputRef}
          value={query}
          placeholder="Go to page…"
          aria-label="Go to page"
          className="w-full border-b border-border px-4 py-3 text-sm outline-none"
          onChange={(e) => { setQuery(e.target.value); setActive(0); }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false);
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, results.length - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
            if (e.key === 'Enter' && results[active]) go(results[active].path);
          }}
        />
        <ul className="max-h-80 overflow-y-auto py-1" role="listbox">
          {results.map((r, i) => (
            <li key={r.path} role="option" aria-selected={i === active}>
              <button
                type="button"
                className={cn('flex w-full items-center justify-between px-4 py-2 text-left text-sm', i === active && 'bg-accent')}
                onMouseEnter={() => setActive(i)}
                onClick={() => go(r.path)}
              >
                <span>{r.label}</span>
                <span className="text-xs text-muted-foreground">{r.group}</span>
              </button>
            </li>
          ))}
          {!results.length && <li className="px-4 py-6 text-center text-sm text-muted-foreground">No matching page.</li>}
        </ul>
      </div>
    </div>
  );
}
