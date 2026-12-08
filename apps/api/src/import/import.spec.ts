import { validateItem, validateParty } from './import.module';

describe('import validation', () => {
  it('rejects a party with a malformed GSTIN', () => {
    expect(validateParty({ code: 'P1', name: 'Test Co', gstin: '12ABC' }).error).toMatch(/invalid GSTIN/);
  });
  it('accepts a party with a valid GSTIN and uppercases it', () => {
    const r = validateParty({ code: 'P1', name: 'Test Co', gstin: '24aabcu9603r1zx' });
    expect(r.ok?.gstin).toBe('24AABCU9603R1ZX');
  });
  it('rejects rows missing code or name', () => {
    expect(validateParty({ code: '', name: 'X' }).error).toBeDefined();
    expect(validateItem({ code: 'I1', name: '' }).error).toBeDefined();
  });
  it('rejects non-numeric rates on items', () => {
    expect(validateItem({ code: 'I1', name: 'Bolt', salesrate: 'abc' }).error).toMatch(/numbers/);
  });
});
