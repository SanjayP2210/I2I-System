import { describe, expect, it } from 'vitest';
import { invalidLimits, limitsForSave, toggleCell, toggleRow } from './roleGrid';

const ACTIONS = ['view', 'create', 'edit', 'delete', 'approve', 'export', 'print'] as const;

describe('Role Master grid rules', () => {
  it('ticking an action also ticks View', () => {
    expect([...toggleCell(new Set(), 'ord', 'order', 'approve', ACTIONS)].sort()).toEqual(['ord.order.approve', 'ord.order.view']);
  });

  it('clearing View clears the whole row, other rows untouched', () => {
    const s = new Set(['ord.order.view', 'ord.order.edit', 'mst.item.view']);
    expect([...toggleCell(s, 'ord', 'order', 'view', ACTIONS)]).toEqual(['mst.item.view']);
  });

  it('clearing a non-View action keeps View', () => {
    const s = new Set(['ord.order.view', 'ord.order.edit']);
    expect([...toggleCell(s, 'ord', 'order', 'edit', ACTIONS)]).toEqual(['ord.order.view']);
  });

  it('row toggle fills a partial row, then clears a full one', () => {
    const full = toggleRow(new Set(['mst.item.view']), 'mst', 'item', ACTIONS);
    expect(full.size).toBe(7);
    expect(toggleRow(full, 'mst', 'item', ACTIONS).size).toBe(0);
  });

  it('saves limits only for selected Approve cells with a value; blank means unlimited', () => {
    const sel = new Set(['ord.order.approve', 'acc.invoice.approve']);
    const limits = { 'ord.order.approve': '50000', 'acc.invoice.approve': ' ', 'dis.challan.approve': '10' };
    expect(limitsForSave(sel, limits)).toEqual({ 'ord.order.approve': 50000 });
  });

  it('flags negative, non-numeric and 3-decimal limits', () => {
    const sel = new Set(['a.b.approve', 'c.d.approve', 'e.f.approve', 'g.h.approve']);
    const limits = { 'a.b.approve': '-1', 'c.d.approve': 'abc', 'e.f.approve': '1.234', 'g.h.approve': '1500.50' };
    expect(invalidLimits(sel, limits).sort()).toEqual(['a.b.approve', 'c.d.approve', 'e.f.approve']);
  });
});
