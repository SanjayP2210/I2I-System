import { describe, expect, it } from 'vitest';
import { emptyExpense, emptyLine, expenseActions, expenseEditable, expenseFormError, expensePayload, expenseTotal } from './expenseForm';

const base = { ...emptyExpense('2026-08-05'), payeePartyId: 'p', purpose: 'Customer visit' };
const led = { ledgerId: 'L', ledger: { id: 'L', code: 'TRV', name: 'Travel' } };

describe('staff expense form (5h)', () => {
  it('needs the employee account, a purpose and lines; each line by its kind', () => {
    expect(expenseFormError('CASH_VOUCHER', emptyExpense('2026-08-05'))).toMatch(/vendor party/);
    expect(expenseFormError('CASH_VOUCHER', { ...base, purpose: ' ' })).toMatch(/purpose/);
    expect(expenseFormError('CASH_VOUCHER', base)).toMatch(/at least one line/);
    const l = { ...emptyLine('2026-08-01'), ...led, description: 'Taxi', amount: '120' };
    expect(expenseFormError('CASH_VOUCHER', { ...base, lines: [l] })).toBeNull();
    expect(expenseFormError('CASH_VOUCHER', { ...base, lines: [{ ...l, ledgerId: null, ledger: null }] })).toMatch(/expense head/);
    expect(expenseFormError('PETROL', { ...base, lines: [{ ...l, km: '10' }] })).toMatch(/rate per kilometre/);
    expect(expenseFormError('TOUR_ADVANCE', { ...base, lines: [{ ...emptyLine(''), description: 'Advance', amount: '5000' }] })).toMatch(/dates of the tour/);
    expect(expenseFormError('TOUR_ADVANCE', { ...base, tourFrom: '2026-08-10', tourTo: '2026-08-12', lines: [{ ...emptyLine(''), description: 'Advance', amount: '5000' }] })).toBeNull();
  });
  it('the total is km times rate for petrol, the amounts otherwise; the payload keeps to the kind', () => {
    const petrol = { ...base, vehicleNo: 'GJ01AB1234', lines: [{ ...emptyLine('2026-08-01'), ...led, description: 'Round', km: '100', ratePerKm: '8.5' }] };
    expect(expenseTotal('PETROL', petrol)).toBe(850);
    expect(expensePayload('PETROL', petrol)).toMatchObject({ vehicleNo: 'GJ01AB1234', lines: [{ km: 100, ratePerKm: 8.5, ledgerId: 'L' }] });
    expect(expensePayload('PETROL', petrol).lines[0]).not.toHaveProperty('amount');
    const ta = { ...base, tourAdvanceId: 'adv', vehicleNo: 'X', lines: [{ ...emptyLine('2026-08-01'), ...led, description: 'Train', amount: '300', fromPlace: 'A', toPlace: 'B', mode: 'TRAIN' }] };
    expect(expensePayload('TA', ta)).toMatchObject({ tourAdvanceId: 'adv', lines: [{ amount: 300, fromPlace: 'A', mode: 'TRAIN' }] });
    expect(expensePayload('TA', ta)).not.toHaveProperty('vehicleNo');
    expect(expensePayload('TOUR_ADVANCE', { ...base, lines: [{ ...emptyLine(''), description: 'Advance', amount: '5000' }] }).lines[0]).not.toHaveProperty('ledgerId');
  });
  it('the claimant edits and submits; the reporting head approves; nobody approves their own', () => {
    const u = (id: string, keys: string[]) => ({ permissions: keys.map((k) => `exp.cash_voucher.${k}`), hiddenFields: [], userId: id }) as never;
    const claim = (status: 'DR' | 'SB', mine: boolean) => ({ status, enteredBy: 'me', mine });
    expect(expenseActions(u('me', ['edit']), 'CASH_VOUCHER', claim('DR', true))).toEqual(['submit']);
    expect(expenseActions(u('head', ['edit', 'approve', 'cancel']), 'CASH_VOUCHER', claim('SB', false))).toEqual(['approve', 'reject', 'cancel']);
    expect(expenseActions(u('me', ['edit', 'approve']), 'CASH_VOUCHER', claim('SB', true))).toEqual([]);
    expect(expenseActions(u('head', ['edit']), 'CASH_VOUCHER', claim('DR', false))).toEqual([]);
    expect(expenseEditable(u('me', ['edit']), 'CASH_VOUCHER', claim('DR', true))).toBe(true);
    expect(expenseEditable(u('me', ['edit']), 'CASH_VOUCHER', claim('SB', true))).toBe(false);
    expect(expenseEditable(u('head', ['edit']), 'CASH_VOUCHER', claim('DR', false))).toBe(false);
  });
});
