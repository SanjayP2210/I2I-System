import {
  splitGst, STANDARD_CURRENCIES, STANDARD_GST_RATES, STANDARD_STATES, STANDARD_UOMS,
} from '@erp/shared';

describe('standard data (generic, public reference data only)', () => {
  it('lists every state and union territory once, each with a two-digit GST state code', () => {
    expect(STANDARD_STATES).toHaveLength(37);
    expect(new Set(STANDARD_STATES.map((s) => s.code)).size).toBe(37);
    expect(new Set(STANDARD_STATES.map((s) => s.gstStateCode)).size).toBe(37);
    for (const s of STANDARD_STATES) expect(s.gstStateCode).toMatch(/^[0-9]{2}$/);
    const code = (name: string) => STANDARD_STATES.find((s) => s.name === name)?.gstStateCode;
    expect([code('Maharashtra'), code('Gujarat'), code('Karnataka'), code('Telangana'), code('Andhra Pradesh'), code('Ladakh')]).toEqual(['27', '24', '29', '36', '37', '38']);
    // Retired codes are not offered.
    expect(STANDARD_STATES.map((s) => s.gstStateCode)).not.toContain('25');
    expect(STANDARD_STATES.map((s) => s.gstStateCode)).not.toContain('28');
  });

  it('has unique currency and unit codes', () => {
    expect(new Set(STANDARD_CURRENCIES.map((c) => c.code)).size).toBe(STANDARD_CURRENCIES.length);
    expect(STANDARD_CURRENCIES.map((c) => c.code)).toContain('INR');
    expect(new Set(STANDARD_UOMS.map((u) => u.code)).size).toBe(STANDARD_UOMS.length);
    for (const u of STANDARD_UOMS) expect(u.code).toMatch(/^[A-Z]{3}$/);
  });

  it('has the GST slabs in force, and the retired 12% and 28% only as inactive', () => {
    expect(STANDARD_GST_RATES.filter((t) => t.isActive).map((t) => t.rate)).toEqual(['0', '0.25', '3', '5', '18', '40']);
    expect(STANDARD_GST_RATES.filter((t) => !t.isActive).map((t) => t.rate)).toEqual(['12', '28']);
  });

  it('splits GST exactly into equal CGST and SGST, and IGST equal to the total', () => {
    expect(splitGst('18')).toEqual({ cgst: '9', sgst: '9', igst: '18' });
    expect(splitGst('5')).toEqual({ cgst: '2.5', sgst: '2.5', igst: '5' });
    expect(splitGst('0.25')).toEqual({ cgst: '0.125', sgst: '0.125', igst: '0.25' });
    expect(splitGst('3')).toEqual({ cgst: '1.5', sgst: '1.5', igst: '3' });
    expect(splitGst('0')).toEqual({ cgst: '0', sgst: '0', igst: '0' });
  });
});
