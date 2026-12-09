import { describe, expect, it } from 'vitest';
import { formatDate, formatINR } from './format';
import { landingPath, NAV, searchNav, visibleNav } from './nav';
import { can, isHidden } from './permissions';

const clerk = { isAdmin: false, permissions: ['mst.item.view', 'mst.item.create'], hiddenFields: ['purchase_rate'] };
/** Admin's rights are the keys of its role, like anyone's (it starts with the whole catalog). */
const admin = {
  isAdmin: true,
  permissions: ['mst.party.view', 'mst.item.view', 'mst.ledger.view', 'sys.role.view', 'sys.role.edit', 'sys.user.view', 'sys.user.edit', 'sys.setting.view', 'sys.import.create', 'sys.audit.view'],
  hiddenFields: [],
};

describe('permissions', () => {
  it('a user can do only what their roles hold', () => {
    expect(can(admin, 'sys.role.edit')).toBe(true);
    expect(can(clerk, 'mst.item.create')).toBe(true);
    expect(can(clerk, 'mst.item.edit')).toBe(false);
    expect(can(null, 'mst.item.view')).toBe(false);
  });
  it('Admin has no shortcut: a right taken off the Admin role is gone', () => {
    expect(can({ ...admin, permissions: [] }, 'sys.role.edit')).toBe(false);
  });
  it('hidden fields come from the roles, Admin included', () => {
    expect(isHidden(clerk, 'purchase_rate')).toBe(true);
    expect(isHidden(admin, 'purchase_rate')).toBe(false);
    expect(isHidden({ ...admin, hiddenFields: ['purchase_rate'] }, 'purchase_rate')).toBe(true);
  });
});

describe('navigation', () => {
  it('gives every page its own icon (the collapsed sidebar shows icons only)', () => {
    const icons = NAV.flatMap((g) => g.items.map((i) => i.icon));
    expect(icons.every(Boolean)).toBe(true);
    expect(new Set(icons).size).toBe(icons.length);
  });
  it('shows only permitted pages and drops empty groups', () => {
    const groups = visibleNav(clerk);
    expect(groups.map((g) => g.label)).toEqual(['Masters']);
    expect(groups[0].items.map((i) => i.path)).toEqual(['/masters/items']);
  });
  it('Ctrl+K finds pages by keyword but never a page the user cannot open', () => {
    expect(searchNav(admin, 'gstin').map((i) => i.path)).toEqual(['/masters/parties']);
    expect(searchNav(clerk, 'gstin')).toEqual([]);
    expect(searchNav(clerk, 'item').map((i) => i.path)).toEqual(['/masters/items']);
  });
});

describe('landing page after sign-in', () => {
  it('returns to the wanted page only if this user may open it', () => {
    expect(landingPath(clerk, '/masters/items?q=bolt')).toBe('/masters/items?q=bolt');
    expect(landingPath(clerk, '/masters/items/abc')).toBe('/masters/items/abc');
    expect(landingPath(clerk, '/admin/audit')).toBe('/');
    expect(landingPath(admin, '/admin/audit')).toBe('/admin/audit');
  });
  it('ignores unknown, missing and off-site targets', () => {
    expect(landingPath(admin, undefined)).toBe('/');
    expect(landingPath(admin, '/nowhere')).toBe('/');
    expect(landingPath(admin, '//evil.example')).toBe('/');
    expect(landingPath(admin, 'https://evil.example')).toBe('/');
  });
});

describe('Indian formatting', () => {
  it('groups rupees in lakh and crore', () => {
    expect(formatINR(12345678.5)).toBe('₹1,23,45,678.50');
    expect(formatINR('1500')).toBe('₹1,500.00');
    expect(formatINR(null)).toBe('');
  });
  it('shows dates as DD-MM-YYYY', () => {
    expect(formatDate(new Date(2026, 11, 8))).toBe('08-12-2026');
    expect(formatDate('not a date')).toBe('');
  });
});
