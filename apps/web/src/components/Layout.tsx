import { Suspense, useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ChevronDown, LogOut, PanelLeftClose, PanelLeftOpen, Search, Inbox } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useDocumentTitle } from '@/lib/brand';
import { pageName, visibleNav } from '@/lib/nav';
import { fyLabel } from '@/lib/workContext';
import { PALETTE_NAVIGATED_EVENT, prefersReducedMotion, scrollBehavior, scrollToTop } from '@/lib/scroll';
import { CommandPalette } from './CommandPalette';
import { Logo } from './Logo';
import { cn, Loading } from './ui';

const COLLAPSED_KEY = 'erp.nav.collapsed';
const SIDEBAR_KEY = 'erp.sidebar.collapsed';

export function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  useDocumentTitle(pageName(pathname));
  const navRef = useRef<HTMLElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  // Every new page opens at its top (an instant jump, no animation). The sidebar keeps its place.
  useEffect(() => {
    scrollToTop(window, 'auto');
    scrollToTop(mainRef.current, 'auto');
  }, [pathname]);
  // Only a Ctrl+K jump returns the sidebar to its top; a sidebar click leaves it where the user put it.
  useEffect(() => {
    const onPalette = () => scrollToTop(navRef.current, scrollBehavior(prefersReducedMotion()));
    window.addEventListener(PALETTE_NAVIGATED_EVENT, onPalette);
    return () => window.removeEventListener(PALETTE_NAVIGATED_EVENT, onPalette);
  }, []);
  // Whole sidebar: expanded (logo + menu) or a narrow rail with the mark and menu icons.
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => localStorage.getItem(SIDEBAR_KEY) === '1');
  const toggleSidebar = () => {
    const next = !sidebarCollapsed;
    setSidebarCollapsed(next);
    localStorage.setItem(SIDEBAR_KEY, next ? '1' : '0');
  };
  // A deliberate sign-out starts clean: the next person to sign in must not inherit this page.
  const signOut = () => { navigate('/login', { replace: true }); logout(); };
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
      <aside id="sidebar" className={cn('sticky top-0 flex h-screen shrink-0 flex-col bg-sidebar text-sidebar-foreground', sidebarCollapsed ? 'w-16' : 'w-60')}>
        {sidebarCollapsed ? (
          <NavLink to="/" className="flex justify-center border-b border-white/10 py-4" title={user?.tenantName}>
            <Logo variant="mark" size={32} />
          </NavLink>
        ) : (
          <NavLink to="/" className="block border-b border-white/10 px-4 py-4">
            <Logo variant="full" tone="inverse" size={40} />
            <div className="mt-2 truncate text-xs opacity-70">{user?.tenantName}</div>
          </NavLink>
        )}
        <nav ref={navRef} className="flex-1 overflow-y-auto px-2 py-3" aria-label="Main">
          {/* My work is everyone's (05 base access): above the clusters. */}
          <NavLink to="/my-work" title="My work" aria-label="My work"
            className={({ isActive }) => cn('mb-2 flex items-center gap-2 rounded text-sm hover:bg-white/10', sidebarCollapsed ? 'h-10 justify-center' : 'px-2 py-1.5', isActive && 'bg-white/15 text-white')}>
            <Inbox className={sidebarCollapsed ? 'h-5 w-5' : 'h-4 w-4'} aria-hidden />{!sidebarCollapsed && 'My work'}
          </NavLink>
          {sidebarCollapsed ? groups.map((g, gi) => (
            // Rail: icons only. Every item shows, because group headers (and so a way to reopen a closed group) are hidden here.
            <ul key={g.label} aria-label={g.label} className={cn('space-y-1', gi > 0 && 'mt-2 border-t border-white/10 pt-2')}>
              {g.items.map((i) => (
                <li key={i.path}>
                  <NavLink
                    to={i.path}
                    aria-label={i.label}
                    title={i.label}
                    className={({ isActive }) => cn('flex h-10 items-center justify-center rounded hover:bg-white/10', isActive && 'bg-white/15 text-white')}
                  >
                    <i.icon className="h-5 w-5" aria-hidden />
                  </NavLink>
                </li>
              ))}
            </ul>
          )) : groups.map((g) => {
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
                          className={({ isActive }) => cn('flex items-center gap-2.5 rounded px-3 py-1.5 text-sm hover:bg-white/10', isActive && 'bg-white/15 font-medium text-white')}
                        >
                          <i.icon className="h-4 w-4 shrink-0 opacity-80" aria-hidden />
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
        {/* Branch and year of this tab (13: branch and financial year at the bottom of the sidebar). */}
        {user?.context.branch && user.context.fy && (
          sidebarCollapsed ? (
            <NavLink to="/context" title={`${user.context.branch.name}, ${fyLabel(user.context.fy.code)}: change`} aria-label="Change branch or year"
              className="border-t border-white/10 px-1 py-3 text-center text-[10px] leading-tight opacity-80 hover:bg-white/10">
              {user.context.branch.code}<br />{user.context.fy.code}
            </NavLink>
          ) : (
            <div className="border-t border-white/10 px-4 py-3 text-xs">
              <div className="truncate font-medium">{user.context.branch.name} ({user.context.branch.code})</div>
              <div className="flex items-center justify-between opacity-80">
                <span>FY {fyLabel(user.context.fy.code)}{user.context.fy.isOpen ? '' : ' (closed)'}</span>
                <NavLink to="/context" className="underline hover:opacity-100">Change</NavLink>
              </div>
            </div>
          )
        )}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between gap-4 border-b border-border bg-background px-6">
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="-ml-2 flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
              onClick={toggleSidebar}
              aria-controls="sidebar"
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {sidebarCollapsed ? <PanelLeftOpen className="h-5 w-5" aria-hidden /> : <PanelLeftClose className="h-5 w-5" aria-hidden />}
            </button>
            <button
              type="button"
              className="flex h-9 w-72 items-center gap-2 rounded-md border border-input px-3 text-sm text-muted-foreground hover:bg-accent"
              onClick={() => window.dispatchEvent(new Event('open-command-palette'))}
            >
              <Search className="h-4 w-4" aria-hidden /> Search pages, documents…
              <kbd className="ml-auto rounded border border-border px-1.5 text-xs">Ctrl K</kbd>
            </button>
          </div>
          <div className="flex items-center gap-3 text-sm">
            <NavLink to="/profile" title="Profile and password" className="rounded px-1 hover:bg-accent"><span className="font-medium">{user?.fullName}</span> <span className="text-muted-foreground">({user?.username})</span></NavLink>
            <button type="button" onClick={signOut} className="flex items-center gap-1 rounded px-2 py-1 text-muted-foreground hover:bg-accent hover:text-foreground">
              <LogOut className="h-4 w-4" aria-hidden /> Sign out
            </button>
          </div>
        </header>
        <main ref={mainRef} className="flex-1 p-6">
          <Suspense fallback={<Loading />}><Outlet /></Suspense>
        </main>
      </div>
      <CommandPalette />
    </div>
  );
}
