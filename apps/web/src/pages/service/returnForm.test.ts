import { describe, expect, it } from 'vitest';
import { SoldLine } from './aftersalesForm';
import { canReceive, emptyReturn, returnActions, returnFormError, returnLineOf, returnPayload, returnValue, settleChoices } from './returnForm';

const sold: SoldLine = {
  id: 'il1', seq: 1, itemId: 'i1', item: { id: 'i1', code: 'PUMP', name: 'Sample Pump' }, qty: '3', rate: '900', salesRate: '1000', warrantyEnd: null, warranty: 'UNKNOWN',
  serials: [{ id: 's1', serialNo: 'SN-1', warrantyEnd: null, warranty: 'UNKNOWN' }],
};
describe('sales return form (5d)', () => {
  it('goods come back at the invoice rate, within the invoiced quantity; a serial is one unit', () => {
    const f = { ...emptyReturn('2026-09-01'), invoiceId: 'inv', lines: [returnLineOf(sold, sold.serials[0]), { ...returnLineOf(sold), qty: '2' }] };
    expect(returnFormError({ ...f, lines: [] })).toMatch(/at least one/);
    expect(returnFormError({ ...f, lines: [{ ...returnLineOf(sold), qty: '4' }] })).toMatch(/only 3/);
    expect(returnFormError(f)).toBeNull();
    expect(returnValue(f)).toBe(2700);
    expect(returnPayload(f).lines).toEqual([{ invoiceLineId: 'il1', serialId: 's1', qty: 1, remarks: undefined }, { invoiceLineId: 'il1', serialId: null, qty: 2, remarks: undefined }]);
  });
  it('Receive shows while goods are still to come in and no GRN waits for approval', () => {
    const d = { status: 'AU' as const, grns: [] as { id: string; docNo: string; status: string }[], lines: [{ qty: '2', received: 0 }] as never };
    expect(canReceive(d)).toBe(true);
    expect(canReceive({ ...d, grns: [{ id: 'g', docNo: 'GR/1', status: 'DR' }] })).toBe(false);
    expect(canReceive({ ...d, lines: [{ qty: '2', received: 2 }] as never })).toBe(false);
  });
  it('replace and credit may change places after QC; a repair stays a repair', () => {
    expect(settleChoices('CREDIT').map(([k]) => k)).toEqual(['REPLACE', 'CREDIT']);
    expect(settleChoices('REPAIR').map(([k]) => k)).toEqual(['REPAIR']);
  });
  it('no Cancel once goods are on a GRN', () => {
    const u = { permissions: ['edit', 'approve', 'cancel'].map((a) => `ser.sales_return.${a}`), hiddenFields: [], userId: 'me' } as never;
    expect(returnActions(u, { status: 'AU', enteredBy: 'x', grns: [] })).toEqual(['cancel']);
    expect(returnActions(u, { status: 'AU', enteredBy: 'x', grns: [{ id: 'g', docNo: 'GR/1', status: 'AU' }] })).toEqual([]);
    expect(returnActions(u, { status: 'CL', enteredBy: 'x', grns: [] })).toEqual([]);
  });
});
