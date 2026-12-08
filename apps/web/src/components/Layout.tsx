import { Suspense, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { ChevronDown, LogOut, Search } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { visibleNav } from '@/lib/nav';
import { CommandPalette } from './CommandPalette';
import { cn, Loading } from './ui';

const COLLAPSED_KEY = 'erp.nav.collapsed';

export function Layout() {
  const { user, logout } = useAuth();
  const [collapsed, setCollapsed] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]'); } catch { return []; }
  });
  const toggle = (g: string) => {
    const next = collapsed.includes(g) ? collapsed.filter((x) => x !== g) : [...collapsed, g];
    setCollapsed(next);
    localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next));
  };
  const groups = visibleNav(user);

  return (
    <div className="flex min-h-screen">
      <aside className="flex w-60 shrink-0 flex-col bg-sidebar text-sidebar-foreground">
        <NavLink to="/" className="block border-b border-white/10 px-4 py-4">
          <div className="text-base font-semibold text-white">erp</div>
          <div className="truncate text-xs opacity-70">{user?.tenantName}</div>
        </NavLink>
        <nav className="flex-1 overflow-y-auto px-2 py-3" aria-label="Main">
          {groups.map((g) => {
            const open = !collapsed.includes(g.label);
            return (
              <div key={g.label} className="mb-2">
                <button
                  type="button"
                  className="flex w-full items-center justify-between rounded px-2 py-1.5 text-xs font-semibold uppercase tracking-wide opacity-70 hover:opacity-100"
                  aria-expanded={open}
                  onClick={() => toggle(g.label)}
                >
                  {g.label}
                  <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', !open && '-rotate-90')} aria-hidden />
                </button>
                {open && (
                  <ul className="mt-0.5 space-y-0.5">
                    {g.items.map((i) => (
                      <li key={i.path}>
                        <NavLink
                          to={i.path}
                          className={({ isActive }) => cn('block rounded px-3 py-1.5 text-sm hover:bg-white/10', isActive && 'bg-white/15 font-medium text-white')}
                        >
                          {i.label}
                        </NavLink>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between gap-4 border-b border-border bg-background px-6">
          <button
            type="button"
            className="flex h-9 w-72 items-center gap-2 rounded-md border border-input px-3 text-sm text-muted-foreground hover:bg-accent"
            onClick={() => window.dispatchEvent(new Event('open-command-palette'))}
          >
            <Search className="h-4 w-4" aria-hidden /> Go to page…
            <kbd className="ml-auto rounded border border-border px-1.5 text-xs">Ctrl K</kbd>
          </button>
          <div className="flex items-center gap-3 text-sm">
            <span><span className="font-medium">{user?.fullName}</span> <span className="text-muted-foreground">({user?.username})</span></span>
            <button type="button" onClick={logout} className="flex items-center gap-1 rounded px-2 py-1 text-muted-foreground hover:bg-accent hover:text-foreground">
              <LogOut className="h-4 w-4" aria-hidden /> Sign out
            </button>
          </div>
        </header>
        <main className="flex-1 p-6">
          <Suspense fallback={<Loading />}><Outlet /></Suspense>
        </main>
      </div>
      <CommandPalette />
    </div>
  );
}
