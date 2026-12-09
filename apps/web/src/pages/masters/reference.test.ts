import { describe, expect, it } from 'vitest';
import { MASTERS, toBody } from './reference';

describe('reference master forms', () => {
  it('send numbers as numbers, blank optional fields as null, and the rowVersion on update', () => {
    const body = toBody(MASTERS.currencies, { code: ' CHF ', name: 'Swiss Franc', symbol: 'CHF', rateToInr: '', isActive: true }, { id: 'x', rowVersion: 3, isActive: true });
    expect(body).toEqual({ code: 'CHF', name: 'Swiss Franc', symbol: 'CHF', rateToInr: null, isActive: true, rowVersion: 3 });
  });
  it('leave out a blank required field, so the server names it', () => {
    expect(toBody(MASTERS.uoms, { code: '', name: 'Kits', isActive: true })).toEqual({ name: 'Kits', isActive: true });
  });
  it('send payment percentages and days as numbers, and the service flag for HSN codes', () => {
    expect(toBody(MASTERS['payment-terms'], { code: 'A', name: 'B', advancePct: '30', balancePct: '70', trigger: 'DISPATCH', days: '45' }))
      .toMatchObject({ advancePct: 30, balancePct: 70, days: 45, trigger: 'DISPATCH' });
    expect(toBody(MASTERS.hsn, { code: '998719', description: 'Repairs', taxId: 't', isService: true })).toMatchObject({ isService: true, taxId: 't' });
  });
  it('cover every reference master with a route and a permission', () => {
    for (const d of Object.values(MASTERS)) {
      expect(d.route).toMatch(/^[a-z/-]+$/);
      expect(d.permission).toMatch(/^mst\.[a-z_]+$/);
      expect(d.fields.length).toBeGreaterThan(0);
    }
  });
});
