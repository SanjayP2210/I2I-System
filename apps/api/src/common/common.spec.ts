import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { hiddenKeys, stripHiddenDeep } from './hidden-fields';
import { assertVersionMatched, versionBump } from './versioning';

describe('stripHiddenDeep', () => {
  const keys = hiddenKeys(['purchase_rate', 'cost_price']);
  const item = { code: 'I-1', salesRate: 100, purchaseRate: 60 };

  it('removes a snake_case hidden field from the camelCase row', () => {
    expect(stripHiddenDeep(item, keys)).toEqual({ code: 'I-1', salesRate: 100 });
  });
  it('removes it at any depth: document lines, list envelopes, audit snapshots', () => {
    const doc = { items: [{ no: 'Q1', lines: [{ itemId: 'a', costPrice: 5, rate: 9 }] }], total: 1, after: { purchaseRate: 1, name: 'x' } };
    expect(stripHiddenDeep(doc, keys)).toEqual({ items: [{ no: 'Q1', lines: [{ itemId: 'a', rate: 9 }] }], total: 1, after: { name: 'x' } });
  });
  it('keeps Decimal and Date values as they are', () => {
    const rate = new Prisma.Decimal('12.3456');
    const at = new Date('2026-12-09T00:00:00Z');
    const out = stripHiddenDeep({ salesRate: rate, at, purchaseRate: 1 }, keys);
    expect(out.salesRate).toBe(rate);
    expect(out.at).toBe(at);
    expect(out).not.toHaveProperty('purchaseRate');
  });
  it('returns the value unchanged when nothing is hidden, and never modifies the input', () => {
    expect(stripHiddenDeep(item, new Set())).toBe(item);
    stripHiddenDeep(item, keys);
    expect(item.purchaseRate).toBe(60);
  });
  it('leaves values that are not objects, and hidden names used as values, alone', () => {
    expect(stripHiddenDeep('purchaseRate', keys)).toBe('purchaseRate');
    expect(stripHiddenDeep({ hiddenFields: ['purchase_rate'] }, keys)).toEqual({ hiddenFields: ['purchase_rate'] });
  });
});

describe('optimistic locking', () => {
  it('throws 409 VERSION_CONFLICT when no row matched the expected version', () => {
    expect(() => assertVersionMatched(0)).toThrow(ConflictException);
    try { assertVersionMatched(0); } catch (e) { expect((e as ConflictException).getResponse()).toMatchObject({ code: 'VERSION_CONFLICT' }); }
  });
  it('passes when the row matched', () => {
    expect(() => assertVersionMatched(1)).not.toThrow();
  });
  it('bumps the version and records the updater', () => {
    const u = { userId: 'u1', tenantId: 't1', username: 'x', permissions: [], isAdmin: false, hiddenFields: [], branches: [], ownPartiesOnly: false };
    expect(versionBump(u)).toEqual({ rowVersion: { increment: 1 }, updatedBy: 'u1' });
  });
});
