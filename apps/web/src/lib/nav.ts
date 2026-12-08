import { can, PermissionHolder } from './permissions';

/** One sidebar entry. `permission` is what the route needs; the sidebar, Ctrl+K and route guard all read it. */
export interface NavItem {
  label: string;
  path: string;
  permission: string;
  keywords?: string;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

/** Sidebar grouped by cluster (docs/UX_GUIDELINES.md). Later phases add Sales, Orders, Purchase, ... groups. */
export const NAV: NavGroup[] = [
  {
    label: 'Masters',
    items: [
      { label: 'Party Master', path: '/masters/parties', permission: 'mst.party.view', keywords: 'customer vendor supplier gstin' },
      { label: 'Item Master', path: '/masters/items', permission: 'mst.item.view', keywords: 'product hsn rate' },
      { label: 'Ledger Master', path: '/masters/ledgers', permission: 'mst.ledger.view', keywords: 'account opening balance' },
    ],
  },
  {
    label: 'System',
    items: [
      { label: 'Role Master', path: '/system/roles', permission: 'sys.roles.view', keywords: 'permission access approval limit' },
      { label: 'Users', path: '/system/users', permission: 'sys.users.view', keywords: 'login password' },
      { label: 'Settings', path: '/system/settings', permission: 'sys.settings.view', keywords: 'challan valuation gsp fifo' },
      { label: 'Data Import', path: '/system/import', permission: 'sys.import.create', keywords: 'excel upload' },
      { label: 'Audit Log', path: '/system/audit', permission: 'sys.audit.view', keywords: 'history changes who' },
    ],
  },
];

/** Groups and items this user may open; empty groups are dropped. */
export function visibleNav(user: PermissionHolder | null): NavGroup[] {
  return NAV.map((g) => ({ ...g, items: g.items.filter((i) => can(user, i.permission)) })).filter((g) => g.items.length);
}

/**
 * Where to go after sign-in: the page the user was heading for, but only if this user may open it.
 * The previous user's last page (or a stale link) must not land someone on "no access".
 */
export function landingPath(user: PermissionHolder | null, wanted: string | undefined): string {
  if (!wanted || !wanted.startsWith('/') || wanted.startsWith('//')) return '/';
  const pathname = wanted.split(/[?#]/)[0];
  if (pathname === '/') return '/';
  const item = NAV.flatMap((g) => g.items).find((i) => pathname === i.path || pathname.startsWith(i.path + '/'));
  return item && can(user, item.permission) ? wanted : '/';
}

/**
 * Page name for the browser tab title ("<Page name> | I2I ERP System"): the sidebar label of the page
 * the path belongs to, so a record (e.g. /masters/parties/12) is named after its list page.
 */
export function pageName(pathname: string): string | undefined {
  if (pathname === '/' || pathname === '') return 'Home';
  return NAV.flatMap((g) => g.items).find((i) => pathname === i.path || pathname.startsWith(i.path + '/'))?.label;
}

/** Ctrl+K matching: every word of the query must appear in the label, group or keywords. */
export function searchNav(user: PermissionHolder | null, query: string): (NavItem & { group: string })[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return visibleNav(user)
    .flatMap((g) => g.items.map((i) => ({ ...i, group: g.label })))
    .filter((i) => {
      const hay = `${i.label} ${i.group} ${i.keywords ?? ''}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
}
