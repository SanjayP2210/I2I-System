import { Barcode, BookOpen, Building2, CalendarRange, ClipboardCheck, Hash, MonitorSmartphone, ListChecks, Coins, Cog, FileUp, Globe, HandCoins, Percent, Ruler, Warehouse, Handshake, History, Package, Settings, ShieldCheck, Users, type LucideIcon } from 'lucide-react';
import { can, PermissionHolder } from './permissions';

/** One sidebar entry. `permission` is what the route needs; the sidebar, Ctrl+K and route guard all read it. */
export interface NavItem {
  label: string;
  path: string;
  permission: string;
  /** Shown beside the label, and alone when the sidebar is collapsed. Each page has its own. */
  icon: LucideIcon;
  keywords?: string;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

/** Sidebar grouped by cluster (docs/13_UX_GUIDELINES.md). Later phases add Sales, Orders, Purchase, ... groups. */
export const NAV: NavGroup[] = [
  {
    label: 'Masters',
    items: [
      { label: 'Party Master', path: '/masters/parties', permission: 'mst.party.view', icon: Handshake, keywords: 'customer vendor supplier gstin' },
      { label: 'Item Master', path: '/masters/items', permission: 'mst.item.view', icon: Package, keywords: 'product hsn rate' },
      { label: 'Geography', path: '/masters/geography/states', permission: 'mst.geography.view', icon: Globe, keywords: 'country state city gst state code' },
      { label: 'Units of Measure', path: '/masters/uoms', permission: 'mst.uom.view', icon: Ruler, keywords: 'uom uqc unit' },
      { label: 'HSN and SAC Codes', path: '/masters/hsn', permission: 'mst.hsn.view', icon: Barcode, keywords: 'hsn sac gst code' },
      { label: 'GST Rates', path: '/masters/tax-rates', permission: 'mst.tax.view', icon: Percent, keywords: 'gst tax cgst sgst igst slab' },
      { label: 'Currency Master', path: '/masters/currencies', permission: 'mst.currency.view', icon: Coins, keywords: 'currency exchange rate inr usd' },
      { label: 'Payment Terms', path: '/masters/payment-terms', permission: 'mst.payment_term.view', icon: HandCoins, keywords: 'advance credit days terms' },
      { label: 'Godowns', path: '/masters/godowns', permission: 'mst.godown.view', icon: Warehouse, keywords: 'godown store warehouse' },
      { label: 'Machines', path: '/masters/machines', permission: 'mst.machine.view', icon: Cog, keywords: 'machine model warranty' },
      { label: 'Pending Approvals', path: '/masters/approvals', permission: 'mst.party.approve', icon: ListChecks, keywords: 'approve reject maker checker pending masters' },
      { label: 'Ledger Master', path: '/masters/ledgers', permission: 'mst.ledger.view', icon: BookOpen, keywords: 'account opening balance' },
    ],
  },
  {
    label: 'System',
    items: [
      { label: 'Role Master', path: '/admin/roles', permission: 'sys.role.view', icon: ShieldCheck, keywords: 'permission access approval limit' },
      { label: 'Users', path: '/admin/users', permission: 'sys.user.view', icon: Users, keywords: 'login password' },
      { label: 'Branches', path: '/admin/branches', permission: 'sys.branch.view', icon: Building2, keywords: 'location gstin state branch' },
      { label: 'Financial Years', path: '/admin/financial-years', permission: 'sys.fy.view', icon: CalendarRange, keywords: 'fy year april march close' },
      { label: 'Number Series', path: '/admin/numbering', permission: 'sys.numbering.view', icon: Hash, keywords: 'numbering prefix series invoice number padding' },
      { label: 'Approval Rules', path: '/admin/approvals', permission: 'sys.approval_rule.view', icon: ClipboardCheck, keywords: 'approval workflow step limit maker checker' },
      { label: 'Registered Devices', path: '/admin/devices', permission: 'sys.device.view', icon: MonitorSmartphone, keywords: 'device laptop phone approve block sign in' },
      { label: 'Settings', path: '/admin/settings', permission: 'sys.setting.view', icon: Settings, keywords: 'challan valuation gsp fifo' },
      { label: 'Data Import', path: '/admin/import', permission: 'sys.import.create', icon: FileUp, keywords: 'excel upload' },
      { label: 'Audit Log', path: '/admin/audit', permission: 'sys.audit.view', icon: History, keywords: 'history changes who' },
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
