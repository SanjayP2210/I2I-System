import { describe, expect, it } from 'vitest';
import { emptyRepair, repairActions, repairFormError, repairNext, repairPayload, repairTotal } from './repairForm';

const item = { id: 'i', code: 'VALVE', name: 'Sample Valve' };
describe('repair job card form (5c)', () => {
  it('needs the machine, a found serial and the fault; lines need an item and a quantity', () => {
    const f = { ...emptyRepair('2026-09-02'), grnLineId: 'g', fault: 'Leaks' };
    expect(repairFormError(emptyRepair('2026-09-02'))).toMatch(/repair GRN/);
    expect(repairFormError({ ...f, serialNo: 'X1' })).toMatch(/serial number/);
    expect(repairFormError({ ...f, fault: ' ' })).toMatch(/fault/);
    expect(repairFormError({ ...f, lines: [{ itemId: null, item: null, qty: '1', rate: '', remarks: '' }] })).toMatch(/Line 1/);
    expect(repairFormError(f)).toBeNull();
  });
  it('total and payload: a blank rate is left to the API', () => {
    const f = { ...emptyRepair('2026-09-02'), grnLineId: 'g', fault: ' Leaks ', lines: [{ itemId: 'i', item, qty: '2', rate: '250', remarks: '' }, { itemId: 'i', item, qty: '1', rate: '', remarks: 'spare' }] };
    expect(repairTotal(f)).toBe(500);
    expect(repairPayload(f)).toMatchObject({ fault: 'Leaks', lines: [{ qty: 2, rate: 250 }, { qty: 1, remarks: 'spare' }] });
    expect(repairPayload(f).lines[1]).not.toHaveProperty('rate');
  });
  it('a done card is billed (chargeable), sent back, then closed', () => {
    const d = { status: 'RD' as const, billable: true, order: null, challans: [] };
    expect(repairNext(d)).toEqual({ bill: true, return: true, close: false, waiting: null });
    const order = { id: 'o', docNo: 'OP/1', status: 'B' };
    expect(repairNext({ ...d, order, challans: [{ id: 'c', docNo: null, status: 'DR' }] })).toMatchObject({ bill: false, return: false, close: false, waiting: 'Waiting for order OP/1 to be invoiced and the repair-return challan to be issued' });
    expect(repairNext({ ...d, order: { ...order, status: 'E' }, challans: [{ id: 'c', docNo: 'DC/1', status: 'AU' }] })).toMatchObject({ close: true, waiting: null });
    expect(repairNext({ ...d, billable: false, challans: [{ id: 'c', docNo: 'DC/1', status: 'AU' }] })).toMatchObject({ bill: false, close: true });
  });
  it('actions follow the status; the entry user never approves', () => {
    const u = { permissions: ['edit', 'approve', 'cancel'].map((a) => `ser.repair_jobcard.${a}`), hiddenFields: [], userId: 'me' } as never;
    expect(repairActions(u, { status: 'SB', enteredBy: 'me' })).toEqual(['cancel']);
    expect(repairActions(u, { status: 'SB', enteredBy: 'x' })).toEqual(['approve', 'reject', 'cancel']);
    expect(repairActions(u, { status: 'RD', enteredBy: 'x' })).toEqual([]);
  });
});
