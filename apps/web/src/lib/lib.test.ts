import { describe, expect, it } from 'vitest';
import { formatDate, formatINR } from './format';
import { landingPath, searchNav, visibleNav } from './nav';
import { can, isHidden } from './permissions';

const clerk = { isAdmin: false, permissions: ['mst.item.view', 'mst.item.create'], hiddenFields: ['purchase_rate'] };
const admin = { isAdmin: true, permissions: [], hiddenFields: ['purchase_rate'] };

describe('permissions', () => {
  it('admin can do anything; others only what they hold', () => {
    expect(can(admin, 'sys.roles.edit')).toBe(true);
    expect(can(clerk, 'mst.item.create')).toBe(true);
    expect(can(clerk, 'mst.item.edit')).toBe(false);
    expect(can(null, 'mst.item.view')).toBe(false);
  });
  it('hidden fields apply to non-admins only', () => {
    expect(isHidden(clerk, 'purchase_rate')).toBe(true);
    expect(isHidden(admin, 'purchase_rate')).toBe(false);
  });
});

describe('navigation', () => {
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
    expect(landingPath(clerk, '/system/audit')).toBe('/');
    expect(landingPath(admin, '/system/audit')).toBe('/system/audit');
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
