import { passwordProblems } from '@erp/shared';
import { FailureWindow, lockMessage } from '../auth/login-limits';
import { validateLedger } from '../import/import.module';
import { cleanFilterParams, visibleColumns } from './list-tools';

describe('password policy', () => {
  const policy = { minLength: 10 };
  it('accepts a long, uncommon password without the username', () => {
    expect(passwordProblems('Brass-Valve-27-Kettle', 'clerk1', policy)).toEqual([]);
  });
  it('refuses one shorter than the company minimum, and never allows less than 8', () => {
    expect(passwordProblems('Tq9#vbLm', 'clerk1', policy)).toEqual(['Use at least 10 characters']);
    expect(passwordProblems('Tq9#vbL', 'clerk1', { minLength: 4 })).toEqual(['Use at least 8 characters']);
  });
  it('refuses the username inside the password, in any case', () => {
    expect(passwordProblems('MyCLERK1-login-x', 'clerk1', policy)).toContain('Do not use your username in the password');
  });
  it('refuses common passwords, also with digits or symbols added at the end, and repeated characters', () => {
    for (const pw of ['password123!', 'Qwertyuiop', 'Welcome2026', 'aaaaaaaaaaaa']) {
      expect(passwordProblems(pw, 'someone', policy).join()).toMatch(/too common/);
    }
  });
});

describe('sign-in failure window', () => {
  it('blocks a key after max failures inside the window, until the oldest ages out', () => {
    const w = new FailureWindow(3, 60_000);
    w.add('ip', 0); w.add('ip', 1_000);
    expect(w.blockedFor('ip', 2_000)).toBe(0);
    w.add('ip', 2_000);
    expect(w.blockedFor('ip', 2_000)).toBe(58_000);
    expect(w.blockedFor('ip', 60_000)).toBe(0);
    expect(w.blockedFor('other', 2_000)).toBe(0);
  });
  it('says how long to wait, in whole minutes', () => {
    expect(lockMessage(61_000)).toMatch(/Try again in 2 minutes/);
    expect(lockMessage(5_000)).toMatch(/Try again in 1 minute,/);
  });
});

describe('ledger import validation', () => {
  it('needs code, name and a known group; the group is upper-cased', () => {
    expect(validateLedger({ code: 'L1', name: 'Cash', group: 'asset' }).ok).toEqual({ code: 'L1', name: 'Cash', group: 'ASSET', openingBalance: undefined });
    expect(validateLedger({ code: 'L1', name: 'Cash' }).error).toMatch(/group is required/);
    expect(validateLedger({ code: 'L1', name: 'Cash', group: 'CAPITAL' }).error).toMatch(/invalid group/);
    expect(validateLedger({ code: '', name: 'Cash', group: 'ASSET' }).error).toMatch(/required/);
  });
  it('takes an opening balance with at most 2 decimals, commas allowed, negative allowed', () => {
    expect(validateLedger({ code: 'L1', name: 'Bank', group: 'ASSET', openingbalance: '1,25,000.50' }).ok?.openingBalance).toBe(125000.5);
    expect(validateLedger({ code: 'L1', name: 'Bank', group: 'ASSET', openingbalance: '-10' }).ok?.openingBalance).toBe(-10);
    expect(validateLedger({ code: 'L1', name: 'Bank', group: 'ASSET', openingbalance: '1.234' }).error).toMatch(/2 decimals/);
    expect(validateLedger({ code: 'L1', name: 'Bank', group: 'ASSET', openingbalance: 'ten' }).error).toMatch(/number/);
  });
});

describe('list tools', () => {
  it('a saved filter keeps short text conditions and drops paging and blanks', () => {
    expect(cleanFilterParams({ q: 'steel', isActive: 'true', page: '3', type: '' })).toEqual({ q: 'steel', isActive: 'true' });
    expect(() => cleanFilterParams({ q: { $ne: 1 } as unknown as string })).toThrow(/short text/);
  });
  it('an export drops the columns of hidden fields', () => {
    const cols = [{ header: 'Code', field: 'code' }, { header: 'Purchase rate', field: 'purchaseRate' }, { header: 'Opening', field: 'openingBalance' }];
    expect(visibleColumns(cols, ['purchase_rate', 'opening_balance']).map((c) => c.field)).toEqual(['code']);
    expect(visibleColumns(cols, [])).toHaveLength(3);
  });
});
