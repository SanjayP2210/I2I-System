import { ConflictException } from '@nestjs/common';
import { stripHidden } from './hidden-fields';
import { assertVersionMatched, versionBump } from './versioning';

describe('stripHidden', () => {
  const item = { code: 'I-1', salesRate: 100, purchaseRate: 60 };

  it('removes a snake_case hidden field from the camelCase row', () => {
    expect(stripHidden(item, new Set(['purchase_rate']))).toEqual({ code: 'I-1', salesRate: 100 });
  });
  it('returns the row unchanged when nothing is hidden', () => {
    expect(stripHidden(item, new Set())).toEqual(item);
  });
  it('ignores hidden fields the row does not have', () => {
    expect(stripHidden(item, new Set(['bank_details']))).toEqual(item);
  });
  it('does not modify the original row', () => {
    stripHidden(item, new Set(['purchase_rate']));
    expect(item.purchaseRate).toBe(60);
  });
});

describe('optimistic locking', () => {
  it('throws 409 when no row matched the expected version', () => {
    expect(() => assertVersionMatched(0)).toThrow(ConflictException);
  });
  it('passes when the row matched', () => {
    expect(() => assertVersionMatched(1)).not.toThrow();
  });
  it('bumps the version and records the updater', () => {
    const u = { userId: 'u1', tenantId: 't1', username: 'x', permissions: [], isAdmin: false };
    expect(versionBump(u)).toEqual({ rowVersion: { increment: 1 }, updatedBy: 'u1' });
  });
});
