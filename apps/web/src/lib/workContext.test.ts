import { describe, expect, it } from 'vitest';
import { canSkipChoice, defaultChoice, fyLabel } from './workContext';

const ho = { id: 'b1', code: 'HO', name: 'Head Office' };
const wks = { id: 'b2', code: 'WKS', name: 'Works' };
const y = (code: string, isCurrent: boolean, isOpen = true) => ({ id: code, code, startDate: '', endDate: '', isCurrent, isOpen });

describe('branch and year choice after sign-in', () => {
  it('shows 2627 as 2026-27', () => {
    expect(fyLabel('2627')).toBe('2026-27');
    expect(fyLabel('9900')).toBe('2099-00');
  });
  it('starts with the first branch and the current year, else the latest open one', () => {
    expect(defaultChoice([ho, wks], [y('2728', false), y('2627', true)])).toEqual({ branch: 'HO', fy: '2627' });
    expect(defaultChoice([wks], [y('2627', false, false), y('2526', false)])).toEqual({ branch: 'WKS', fy: '2526' });
    expect(defaultChoice([], [])).toEqual({ branch: undefined, fy: undefined });
  });
  it('skips the page only with one branch and a current year', () => {
    expect(canSkipChoice([ho], [y('2627', true)])).toBe(true);
    expect(canSkipChoice([ho, wks], [y('2627', true)])).toBe(false);
    expect(canSkipChoice([ho], [y('2627', false)])).toBe(false);
  });
});
