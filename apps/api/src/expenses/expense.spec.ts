import {
  ALL_PERMISSIONS, claimCancelRefusal, claimLineAmount, claimLineRefusal, claimTotal, claimTypeOfPath, claimVoucherLines, DEFAULT_SERIES, defaultRolePermissions, EXPENSE_CLAIM_TYPES, paymentState,
  reportingHeadRefusal, tourRefusal, voucherRefusal,
} from '@erp/shared';

/** Phase 5h rules: staff expense claims (packages/shared expenses.ts). Invented sample data. */
describe('claim money (5h)', () => {
  it('petrol is kilometres times the rate; every other line is the amount typed', () => {
    expect(claimLineAmount('PETROL', { km: 120.5, ratePerKm: 8.25 })).toEqual({ qty: 120.5, rate: 8.25, amount: 994.13 });
    expect(claimLineAmount('CASH_VOUCHER', { amount: 250.5 })).toEqual({ qty: 1, rate: 250.5, amount: 250.5 });
    expect(claimTotal([{ amount: 100.1 }, { amount: 200.2 }])).toBe(300.3);
  });
  const line = { description: 'Taxi', lineDate: '2026-08-01', ledgerId: 'L1', amount: 100 };
  it('a line is described, dated not after the claim, and booked to an expense head; an advance has no head', () => {
    expect(claimLineRefusal('TA', line, '2026-08-05', 0)).toBeNull();
    expect(claimLineRefusal('TA', { ...line, description: ' ' }, '2026-08-05', 0)?.code).toBe('DESCRIPTION_REQUIRED');
    expect(claimLineRefusal('TA', { ...line, amount: 0 }, '2026-08-05', 0)?.code).toBe('AMOUNT_REQUIRED');
    expect(claimLineRefusal('TA', { ...line, lineDate: '2026-08-06' }, '2026-08-05', 0)?.code).toBe('LINE_DATE_AFTER_CLAIM');
    expect(claimLineRefusal('TA', { ...line, ledgerId: null }, '2026-08-05', 0)?.code).toBe('LEDGER_REQUIRED');
    expect(claimLineRefusal('PETROL', { ...line, amount: undefined, km: 10 }, '2026-08-05', 0)?.code).toBe('RATE_REQUIRED');
    expect(claimLineRefusal('PETROL', { ...line, amount: undefined, km: 10, ratePerKm: 8 }, '2026-08-05', 0)).toBeNull();
    expect(claimLineRefusal('TOUR_ADVANCE', { description: 'Advance', amount: 5000 }, '2026-08-05', 0)).toBeNull();
    expect(claimLineRefusal('TOUR_ADVANCE', { description: 'Advance', amount: 5000, ledgerId: 'L1' }, '2026-08-05', 0)?.code).toBe('ADVANCE_NO_LEDGER');
  });
  it('the tour: an advance names its dates, before the tour ends; both dates or neither', () => {
    expect(tourRefusal('TOUR_ADVANCE', '2026-08-01', null, null)).toMatch(/dates of the tour/);
    expect(tourRefusal('TOUR_ADVANCE', '2026-08-01', '2026-08-03', '2026-08-02')).toMatch(/cannot end before/);
    expect(tourRefusal('TOUR_ADVANCE', '2026-08-10', '2026-08-03', '2026-08-05')).toMatch(/before the tour ends/);
    expect(tourRefusal('TOUR_ADVANCE', '2026-08-01', '2026-08-03', '2026-08-05')).toBeNull();
    expect(tourRefusal('TA', '2026-08-10', '2026-08-03', null)).toMatch(/both dates/);
    expect(tourRefusal('TA', '2026-08-10', null, null)).toBeNull();
  });
});

describe('approval and booking (5h)', () => {
  it('only the reporting head approves or rejects; a claimant with no head is judged by any approver', () => {
    const c = { reportsToId: 'head', name: 'Sample Clerk' };
    expect(reportingHeadRefusal(c, 'head', 'approve')).toBeNull();
    expect(reportingHeadRefusal(c, 'other', 'approve')).toMatch(/Only Sample Clerk's reporting head approves/);
    expect(reportingHeadRefusal(c, 'other', 'reject')).toMatch(/rejects/);
    expect(reportingHeadRefusal({ reportsToId: null, name: 'X' }, 'other', 'approve')).toBeNull();
  });
  it('the voucher debits each expense head and credits the employee for the total, and balances', () => {
    const lines = claimVoucherLines([{ ledgerId: 'TRAVEL', amount: 100.25 }, { ledgerId: 'FOOD', amount: 50 }, { ledgerId: 'TRAVEL', amount: 49.75 }], 'EMP');
    expect(lines).toEqual([{ ledgerId: 'TRAVEL', debit: 150, credit: 0 }, { ledgerId: 'FOOD', debit: 50, credit: 0 }, { ledgerId: 'EMP', debit: 0, credit: 200 }]);
    expect(voucherRefusal(lines)).toBeNull();
  });
  it('payment shows as not, part or all paid; an approved claim is cancelled only while none is paid', () => {
    expect([paymentState(100, 0), paymentState(100, 40), paymentState(100, 100)]).toEqual(['UNPAID', 'PART', 'PAID']);
    expect(claimCancelRefusal('AU', 10)).toMatch(/paid part/);
    expect(claimCancelRefusal('AU', 0)).toBeNull();
    expect(claimCancelRefusal('SB', 10)).toBeNull();
  });
});

describe('kinds and keys (5h)', () => {
  it('each kind is a permission resource with its own route', () => {
    expect(Object.values(EXPENSE_CLAIM_TYPES).map((t) => t.docType)).toEqual(['exp.cash_voucher', 'exp.petrol_bill', 'exp.ta_bill', 'exp.tour_advance']);
    for (const t of Object.values(EXPENSE_CLAIM_TYPES)) { expect(ALL_PERMISSIONS).toContain(`${t.docType}.approve`); expect(claimTypeOfPath(t.path)).not.toBeNull(); }
    expect(claimTypeOfPath('nope')).toBeNull();
    expect(DEFAULT_SERIES.EXP).toBe('{T}/{B}/EXP/{N:5}/{FY}');
  });
  it('every seeded role claims expenses (base access) and none approves them from the start', () => {
    for (const role of ['sales', 'stores', 'accounts', 'service'] as const) {
      expect(defaultRolePermissions(role)).toEqual(expect.arrayContaining(['exp.cash_voucher.create', 'exp.petrol_bill.view', 'exp.ta_bill.edit', 'exp.tour_advance.create']));
      expect(defaultRolePermissions(role)).not.toContain('exp.cash_voucher.approve');
    }
    expect(defaultRolePermissions('admin')).toContain('exp.tour_advance.approve');
  });
});
