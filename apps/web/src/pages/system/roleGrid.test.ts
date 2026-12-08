import { describe, expect, it } from 'vitest';
import { invalidLimits, isLockedCell, limitsForSave, toggleCell, toggleRow, withLocks } from './roleGrid';

const order = { module: 'ord', resource: 'order', actions: ['view', 'create', 'edit', 'approve', 'cancel', 'export', 'print'] };
const item = { module: 'mst', resource: 'item', actions: ['view', 'create', 'edit', 'approve', 'export', 'print'] };
const role = { module: 'sys', resource: 'role', actions: ['view', 'create', 'edit', 'delete', 'export', 'print'] };
const adminLocks = new Set(['sys.role.edit', 'sys.user.edit']);

describe('Role Master grid rules', () => {
  it('ticking an action also ticks View', () => {
    expect([...toggleCell(new Set(), order, 'approve')].sort()).toEqual(['ord.order.approve', 'ord.order.view']);
  });

  it('clearing View clears the whole row, other rows untouched', () => {
    const s = new Set(['ord.order.view', 'ord.order.edit', 'mst.item.view']);
    expect([...toggleCell(s, order, 'view')]).toEqual(['mst.item.view']);
  });

  it('clearing a non-View action keeps View', () => {
    const s = new Set(['ord.order.view', 'ord.order.edit']);
    expect([...toggleCell(s, order, 'edit')]).toEqual(['ord.order.view']);
  });

  it('row toggle fills a partial row with that screen\'s own actions, then clears a full one', () => {
    const full = toggleRow(new Set(['mst.item.view']), item);
    expect(full.size).toBe(item.actions.length);
    expect(full.has('mst.item.cancel')).toBe(false);
    expect(toggleRow(full, item).size).toBe(0);
  });

  it('locked Admin rights cannot be cleared, by cell or by row, and keep their View', () => {
    const start = withLocks(new Set(), adminLocks);
    expect([...start].sort()).toEqual(['sys.role.edit', 'sys.role.view', 'sys.user.edit', 'sys.user.view']);
    expect(toggleCell(start, role, 'edit', adminLocks).has('sys.role.edit')).toBe(true);
    const afterView = toggleCell(start, role, 'view', adminLocks);
    expect(afterView.has('sys.role.view')).toBe(true);
    expect(afterView.has('sys.role.edit')).toBe(true);
    const full = toggleRow(start, role, adminLocks);
    const cleared = toggleRow(full, role, adminLocks);
    expect([...cleared].filter((k) => k.startsWith('sys.role.')).sort()).toEqual(['sys.role.edit', 'sys.role.view']);
  });

  it('knows which cells are locked: the locked keys and their View', () => {
    expect(isLockedCell('sys.role.edit', adminLocks)).toBe(true);
    expect(isLockedCell('sys.role.view', adminLocks)).toBe(true);
    expect(isLockedCell('sys.role.create', adminLocks)).toBe(false);
    expect(isLockedCell('sys.role.edit', new Set())).toBe(false);
  });

  it('saves limits only for selected Approve cells with a value; blank means unlimited', () => {
    const sel = new Set(['ord.order.approve', 'dis.invoice.approve']);
    const limits = { 'ord.order.approve': '50000', 'dis.invoice.approve': ' ', 'dis.challan.approve': '10' };
    expect(limitsForSave(sel, limits)).toEqual({ 'ord.order.approve': 50000 });
  });

  it('flags negative, non-numeric and 3-decimal limits', () => {
    const sel = new Set(['a.b.approve', 'c.d.approve', 'e.f.approve', 'g.h.approve']);
    const limits = { 'a.b.approve': '-1', 'c.d.approve': 'abc', 'e.f.approve': '1.234', 'g.h.approve': '1500.50' };
    expect(invalidLimits(sel, limits).sort()).toEqual(['a.b.approve', 'c.d.approve', 'e.f.approve']);
  });
});
