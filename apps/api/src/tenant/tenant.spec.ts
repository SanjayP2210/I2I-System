import { BRANCH_CODE_RE, fyForStartYear, invalidFinancialYear } from '@erp/shared';
import { branchStateCode } from './tenant.module';

describe('financial years (April to March)', () => {
  it('names the year by its two two-digit years', () => {
    expect(fyForStartYear(2026)).toEqual({ code: '2627', startDate: '2026-04-01', endDate: '2027-03-31' });
    expect(fyForStartYear(2099)).toEqual({ code: '9900', startDate: '2099-04-01', endDate: '2100-03-31' });
  });
  it('accepts a correct year and refuses a wrong start, end or code', () => {
    expect(invalidFinancialYear(fyForStartYear(2027))).toBeNull();
    expect(invalidFinancialYear({ code: '2627', startDate: '2026-01-01', endDate: '2026-12-31' })).toMatch(/1 April/);
    expect(invalidFinancialYear({ code: '2627', startDate: '2026-04-01', endDate: '2027-04-30' })).toMatch(/ends on 2027-03-31/);
    expect(invalidFinancialYear({ code: '2026', startDate: '2026-04-01', endDate: '2027-03-31' })).toMatch(/is 2627/);
  });
});

describe('branches', () => {
  it('takes the state code from the GSTIN, checks a given one, allows none', () => {
    expect(branchStateCode('27ABCDE1234F1Z5', undefined)).toBe('27');
    expect(branchStateCode('27ABCDE1234F1Z5', '27')).toBe('27');
    expect(() => branchStateCode('27ABCDE1234F1Z5', '24')).toThrow(/does not match/);
    expect(branchStateCode(null, '24')).toBe('24');
    expect(branchStateCode(undefined, undefined)).toBeNull();
  });
  it('allows short capital codes for branches', () => {
    expect(BRANCH_CODE_RE.test('HO')).toBe(true);
    expect(BRANCH_CODE_RE.test('PUNE-2')).toBe(true);
    for (const bad of ['ho', 'HEAD OFFICE', 'A_B', '', 'ABCDEFGHIJK']) expect(BRANCH_CODE_RE.test(bad)).toBe(false);
  });
});

describe('work context', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { requireContext } = require('../common/auth');
  const base = { userId: 'u', tenantId: 't', username: 'x', permissions: [], isAdmin: false, hiddenFields: [], branches: [] };
  it('needs both a branch and a year', () => {
    expect(() => requireContext(base)).toThrow(/Choose a branch/);
    expect(() => requireContext({ ...base, branch: { id: 'b', code: 'HO', name: 'Head Office' } })).toThrow(/Choose a branch/);
    expect(requireContext({ ...base, branch: { id: 'b', code: 'HO', name: 'Head Office' }, fy: { id: 'f', code: '2627', isOpen: true } }))
      .toEqual({ tenantId: 't', branchId: 'b', branchCode: 'HO', fyCode: '2627', fyOpen: true });
  });
});
