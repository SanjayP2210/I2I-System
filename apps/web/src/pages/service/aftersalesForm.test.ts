import { describe, expect, it } from 'vitest';
import { emptyFr, flowActions, frFormError, frLineOf, frPayload, frValue, SoldLine } from './aftersalesForm';

const sold: SoldLine = {
  id: 'l1', seq: 1, itemId: 'i1', item: { id: 'i1', code: 'PUMP', name: 'Sample Pump' }, qty: '2', rate: '900', salesRate: '1000.0000', warrantyEnd: '2028-01-19', warranty: 'IN_WARRANTY',
  serials: [{ id: 's1', serialNo: 'SN-1', warrantyEnd: '2026-01-01', warranty: 'OUT_OF_WARRANTY' }],
};

describe('free replacement form (5b)', () => {
  it('needs an invoice and goods in warranty; additional supply passes out-of-warranty goods', () => {
    const f = { ...emptyFr('2026-09-01'), invoiceId: 'inv' };
    expect(frFormError(emptyFr('2026-09-01'))).toMatch(/invoice/);
    expect(frFormError(f)).toMatch(/at least one/);
    const bad = { ...f, lines: [frLineOf(sold, sold.serials[0])] };
    expect(frFormError(bad)).toMatch(/Line 1: PUMP · Sample Pump \(SN-1\) is out of warranty/);
    expect(frFormError({ ...bad, frType: 'ADDITIONAL' })).toBeNull();
    expect(frFormError({ ...f, lines: [frLineOf(sold)] })).toBeNull();
  });
  it('a serial line is one unit at the item\'s sales rate; the payload drops blanks', () => {
    const f = { ...emptyFr('2026-09-01'), invoiceId: 'inv', lines: [frLineOf(sold, sold.serials[0]), { ...frLineOf(sold), qty: '2', rate: '10' }] };
    expect(frValue(f)).toBe(1020);
    expect(frPayload(f)).toMatchObject({ remarks: undefined, lines: [{ serialId: 's1', itemId: 'i1', qty: 1, rate: 1000, description: undefined }, { serialId: null, qty: 2, rate: 10 }] });
  });
});

describe('document actions (5b to 5d)', () => {
  const perm = 'ser.free_replacement';
  const all = { permissions: ['edit', 'approve', 'cancel'].map((a) => `${perm}.${a}`), hiddenFields: [], userId: 'me' } as never;
  it('the entry user submits and cancels but never approves or rejects', () => {
    expect(flowActions(all, perm, { status: 'DR', enteredBy: 'me' })).toEqual(['submit', 'cancel']);
    expect(flowActions(all, perm, { status: 'SB', enteredBy: 'me' })).toEqual(['cancel']);
    expect(flowActions(all, perm, { status: 'SB', enteredBy: 'other' })).toEqual(['approve', 'reject', 'cancel']);
    expect(flowActions(all, perm, { status: 'CN', enteredBy: 'other' })).toEqual([]);
  });
});
