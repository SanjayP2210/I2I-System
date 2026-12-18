import { passwordProblems, DEFAULT_SETTINGS } from '@erp/shared';
import { financialYearCode, generatePassword, onboardProblems } from './onboard';

const ok = { code: 'ACME', name: 'Acme Works', fyStartYear: 2026, branches: [{ code: 'HO', name: 'Head Office', gstin: '24AABCA1234F1Z5' }] };

describe('tenant onboarding (6g)', () => {
  it('generates a different password each time that meets the default policy', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 50; i++) {
      const p = generatePassword();
      seen.add(p);
      expect(p).toHaveLength(20);
      expect(passwordProblems(p, 'admin', { minLength: DEFAULT_SETTINGS.passwordMinLength })).toEqual([]);
    }
    expect(seen.size).toBe(50);
  });
  it('the year code is the two digits of each calendar year', () => {
    expect(financialYearCode(2026)).toBe('2627');
    expect(financialYearCode(2099)).toBe('9900');
  });
  it('accepts good input and names every problem in plain words', () => {
    expect(onboardProblems(ok)).toEqual([]);
    const bad = onboardProblems({ code: 'a b', name: ' ', fyStartYear: 26, branches: [{ code: 'HO', name: 'A' }, { code: 'HO', name: '', gstin: '12' }] });
    expect(bad).toEqual(expect.arrayContaining([expect.stringMatching(/^code/), 'name is required', expect.stringMatching(/^fyStartYear/), 'branch code HO is used twice', 'branch HO: a name is required', expect.stringMatching(/GSTIN 12/)]));
    expect(onboardProblems({ ...ok, branches: [] })).toEqual(['at least one branch is required']);
  });
});
