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

describe('import validation: cities and HSN codes', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { validateCity, validateHsn } = require('./import.module');
  it('a city needs a name and a state; an STD code is digits', () => {
    expect(validateCity({ name: 'Pune', state: 'MH', stdcode: '020' }).ok).toEqual({ name: 'Pune', state: 'MH', stdCode: '020' });
    expect(validateCity({ name: 'Pune' }).error).toMatch(/state/);
    expect(validateCity({ name: 'Pune', state: 'MH', stdcode: 'x1' }).error).toMatch(/STD/);
  });
  it('an HSN code is 4, 6 or 8 digits with a GST rate; 99xxxx is a service (SAC)', () => {
    expect(validateHsn({ code: '84581100', description: 'Lathes', gstrate: '18' }).ok).toEqual({ code: '84581100', description: 'Lathes', rate: 18, isService: false });
    expect(validateHsn({ code: '998719', description: 'Repairs', gstrate: '18' }).ok.isService).toBe(true);
    expect(validateHsn({ code: '845', description: 'X', gstrate: '18' }).error).toMatch(/4, 6 or 8/);
    expect(validateHsn({ code: '8458', description: 'X' }).error).toMatch(/gstrate/);
  });
  it('an item without a unit column is in NOS', () => {
    expect(validateItem({ code: 'I1', name: 'Bolt' }).ok?.uom).toBe('NOS');
  });
});
