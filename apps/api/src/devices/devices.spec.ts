import { deviceAtSignIn } from '@erp/shared';
import { deviceNameFrom } from './devices.module';

describe('Registered Devices rules (deviceAtSignIn)', () => {
  const base = { ruleOn: true, isAdmin: false, companyHasApprovedDevice: true };

  it('with the company setting off (the default), every device is approved', () => {
    expect(deviceAtSignIn({ ...base, ruleOn: false })).toEqual({ status: 'APPROVED', exemption: 'RULE_OFF' });
  });

  it('with it on, a new device of an ordinary user is held for approval', () => {
    expect(deviceAtSignIn(base)).toEqual({ status: 'REQUESTED' });
  });

  it('Admins and the first sign-in of a new company are exempt, so nobody is locked out', () => {
    expect(deviceAtSignIn({ ...base, isAdmin: true })).toEqual({ status: 'APPROVED', exemption: 'ADMIN' });
    expect(deviceAtSignIn({ ...base, companyHasApprovedDevice: false })).toEqual({ status: 'APPROVED', exemption: 'FIRST_SIGN_IN' });
  });

  it('a blocked device stays blocked, even for an Admin or with the setting off', () => {
    for (const p of [base, { ...base, isAdmin: true }, { ...base, ruleOn: false }]) expect(deviceAtSignIn({ ...p, known: 'BLOCKED' })).toEqual({ status: 'BLOCKED' });
  });

  it('an approved device stays approved; a waiting one keeps waiting unless an exemption now applies', () => {
    expect(deviceAtSignIn({ ...base, known: 'APPROVED' })).toEqual({ status: 'APPROVED' });
    expect(deviceAtSignIn({ ...base, known: 'REQUESTED' })).toEqual({ status: 'REQUESTED' });
    expect(deviceAtSignIn({ ...base, known: 'REQUESTED', ruleOn: false })).toMatchObject({ status: 'APPROVED' });
  });

  it('names a device from its browser', () => {
    expect(deviceNameFrom('Mozilla/5.0 (Windows NT 10.0) AppleWebKit Chrome/120 Safari/537 Edg/120')).toBe('Edge on Windows');
    expect(deviceNameFrom('Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile Safari/537')).toBe('Chrome on Android');
    expect(deviceNameFrom('curl/8')).toBe('Browser');
  });
});
