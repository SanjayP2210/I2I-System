import {
  ACTIONS, ADMIN_LOCKED_PERMISSIONS, ADMIN_ROLE, ALL_PERMISSIONS, defaultRolePermissions, isKnownPermission,
  MODULE_KEYS, MODULES, ROLE_KEYS, SEEDED_ROLES, SEEDED_SCREENS, viewKeyOf, withImpliedView,
} from '@erp/shared';

/** The permission catalog follows 05_ROLES_PERMISSIONS and 01_DECISIONS #16 and #24. */
describe('permission catalog', () => {
  it('has exactly the 13 module prefixes, each once', () => {
    expect(MODULES.map((m) => m.key)).toEqual([...MODULE_KEYS]);
    expect([...MODULE_KEYS].sort()).toEqual(['acc', 'dis', 'exp', 'mst', 'ord', 'prd', 'pur', 'qc', 'rpt', 'sal', 'ser', 'sto', 'sys']);
  });

  it('names resources in singular snake_case, unique within their module, with known actions only', () => {
    for (const m of MODULES) {
      const keys = m.resources.map((r) => r.key);
      expect(new Set(keys).size).toBe(keys.length);
      for (const r of m.resources) {
        expect(r.key).toMatch(/^[a-z]+(_[a-z]+)*$/);
        expect(r.key.replace(/status$/, '')).not.toMatch(/[^s]s$/); // plural ("users"), but "gate_pass" and "payment_status" are fine
        expect(r.actions.length).toBeGreaterThan(0);
        for (const a of r.actions) expect(ACTIONS).toContain(a);
      }
    }
    expect(new Set(ALL_PERMISSIONS).size).toBe(ALL_PERMISSIONS.length);
  });

  it('puts each resource under the module that owns its data', () => {
    expect(isKnownPermission('dis.invoice.approve')).toBe(true);
    expect(isKnownPermission('acc.invoice.approve')).toBe(false);
    expect(isKnownPermission('ser.sales_return.create')).toBe(true);
    expect(isKnownPermission('dis.return.create')).toBe(false);
    expect(isKnownPermission('ord.order.approve')).toBe(true);
    expect(isKnownPermission('sal.order.approve')).toBe(false);
  });

  it('uses singular system resources', () => {
    for (const k of ['sys.role.edit', 'sys.user.edit', 'sys.setting.edit']) expect(isKnownPermission(k)).toBe(true);
    for (const k of ['sys.roles.edit', 'sys.users.edit', 'sys.settings.edit']) expect(isKnownPermission(k)).toBe(false);
  });

  it('offers override only on invoice clearance and the vendor bill match (4b), and cancel on documents but not on masters or reports', () => {
    expect(ALL_PERMISSIONS.filter((k) => k.endsWith('.override')).sort()).toEqual(['acc.vendor_bill.override', 'ord.invoice_clearance.override']);
    for (const k of ['sal.quotation.cancel', 'ord.order.cancel', 'pur.po.cancel', 'dis.invoice.cancel', 'ser.sales_return.cancel']) {
      expect(isKnownPermission(k)).toBe(true);
    }
    for (const k of ['mst.party.cancel', 'rpt.management.cancel', 'mst.party.delete']) expect(isKnownPermission(k)).toBe(false);
  });

  it('every screen has a View action, so "any action includes View" always has a key to add', () => {
    for (const k of ALL_PERMISSIONS) expect(isKnownPermission(viewKeyOf(k))).toBe(true);
  });

  it('any action includes View: the View key is added once, unknown screens get nothing', () => {
    expect(withImpliedView(['ord.order.approve', 'ord.order.edit']).sort()).toEqual(['ord.order.approve', 'ord.order.edit', 'ord.order.view']);
    expect(withImpliedView(['mst.item.view'])).toEqual(['mst.item.view']);
    expect(withImpliedView(['x.y.edit'])).toEqual(['x.y.edit']);
  });
});

describe('seeded roles', () => {
  it('are the 12 role keys of 05_ROLES_PERMISSIONS, each with a name', () => {
    expect([...ROLE_KEYS]).toEqual(['admin', 'owner', 'sales', 'order_control', 'design', 'production', 'purchase', 'stores', 'quality', 'billing', 'accounts', 'service']);
    for (const k of ROLE_KEYS) expect(SEEDED_ROLES[k].name.length).toBeGreaterThan(0);
    expect(ADMIN_ROLE).toBe('admin');
  });

  it('Admin starts with every key in the catalog, including the locked ones', () => {
    expect(defaultRolePermissions('admin').sort()).toEqual([...ALL_PERMISSIONS].sort());
    for (const k of ADMIN_LOCKED_PERMISSIONS) expect(isKnownPermission(k)).toBe(true);
    expect([...ADMIN_LOCKED_PERMISSIONS].sort()).toEqual(['sys.role.edit', 'sys.user.edit']);
  });

  it('other roles start with working actions only: never delete, approve, cancel or override (limits are set by an admin)', () => {
    for (const k of ROLE_KEYS.filter((r) => r !== 'admin')) {
      const keys = defaultRolePermissions(k);
      expect(keys.length).toBeGreaterThan(0);
      expect(keys.filter((p) => /\.(delete|approve|cancel|override)$/.test(p))).toEqual([]);
      for (const p of keys) expect(isKnownPermission(p)).toBe(true);
      // Every working action already includes its View.
      expect(withImpliedView(keys).sort()).toEqual([...keys].sort());
    }
  });

  it('gives each role the screens 07_PAGES_AND_ROUTES assigns it, and staff expenses to everyone', () => {
    const has = (role: (typeof ROLE_KEYS)[number], key: string) => defaultRolePermissions(role).includes(key);
    expect(has('sales', 'sal.quotation.create')).toBe(true);
    // 01 #38: Support books orders, Sales views them, approval needs another user's ord.order.approve.
    expect(has('sales', 'ord.order.create')).toBe(false);
    expect(has('sales', 'ord.order.edit')).toBe(false);
    expect(has('sales', 'ord.order.view')).toBe(true);
    expect(has('order_control', 'ord.order.create')).toBe(true);
    expect(has('order_control', 'ord.order.edit')).toBe(true);
    expect(has('order_control', 'ord.order.approve')).toBe(false);
    expect(has('order_control', 'ord.invoice_clearance.create')).toBe(true);
    expect(has('order_control', 'ord.invoice_clearance.override')).toBe(false);
    expect(has('billing', 'dis.invoice.create')).toBe(true);
    expect(has('accounts', 'mst.ledger.edit')).toBe(true);
    expect(has('design', 'prd.bom.edit')).toBe(true);
    expect(has('owner', 'rpt.management.view')).toBe(true);
    expect(has('owner', 'mst.party.view')).toBe(false);
    expect(has('stores', 'sys.user.view')).toBe(false);
    for (const k of ROLE_KEYS) expect(has(k, 'exp.cash_voucher.create')).toBe(true);
  });

  it('lists only screens that exist in the catalog', () => {
    const screens = new Set(MODULES.flatMap((m) => m.resources.map((r) => `${m.key}.${r.key}`)));
    for (const s of SEEDED_SCREENS) expect(screens.has(s)).toBe(true);
  });
});
