import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { hiddenKeys, stripHiddenDeep } from './hidden-fields';
import { assertVersionMatched, versionBump } from './versioning';
import { toErrorBody } from './errors';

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

describe('database rule refusals in the error body', () => {
  const known = (message: string) => new Prisma.PrismaClientKnownRequestError('Raw query failed', { code: 'P2010', clientVersion: '5', meta: { code: 'P0001', message } });
  const unknown = (message: string) => new Prisma.PrismaClientUnknownRequestError(`Error occurred during query execution: ${message}`, { clientVersion: '5' });

  it('an unbalanced voucher is 422 VOUCHER_NOT_BALANCED with the correlation id, never a 500', () => {
    for (const e of [known('ERROR: Voucher abc does not balance: debits and credits differ by 5.00'), unknown('Voucher abc does not balance')]) {
      const b = toErrorBody(e, 'corr-1234567');
      expect(b).toMatchObject({ statusCode: 422, code: 'VOUCHER_NOT_BALANCED', correlationId: 'corr-1234567' });
      expect(b.message).not.toMatch(/abc|ERROR/);
    }
  });

  it('a change to an append-only or locked row is 409 RECORD_LOCKED', () => {
    expect(toErrorBody(unknown('acc_ledger_entry is append-only: post a reversing row instead'), 'c-12345678')).toMatchObject({ statusCode: 409, code: 'RECORD_LOCKED' });
    expect(toErrorBody(known('Opening balance OB/1 is approved and locked'), 'c-12345678')).toMatchObject({ statusCode: 409, code: 'RECORD_LOCKED' });
  });

  it('any other database error stays a 500 with no SQL in the message', () => {
    const b = toErrorBody(unknown('relation "x" does not exist'), 'c-12345678');
    expect(b).toMatchObject({ statusCode: 500, code: 'INTERNAL_ERROR' });
    expect(b.message).not.toMatch(/relation/);
  });
});
