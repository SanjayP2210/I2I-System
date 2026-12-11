import { describe, expect, it } from 'vitest';
import { locationTree, MASTERS, toBody } from './reference';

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
      // Masters are mst.*; voucher types (sys_voucher_type) and godown locations (sto_location) take their table's module.
      expect(d.permission).toMatch(/^(mst\.[a-z_]+|sys\.voucher_type|sto\.location)$/);
      expect(d.fields.length).toBeGreaterThan(0);
    }
  });

  it('lock a standard GST slab (only Active can change) and leave a company slab editable', () => {
    const row = { id: 'x', rowVersion: 1, isActive: true };
    expect(MASTERS['tax-rates'].locked!({ ...row, isStandard: true })).toMatch(/vendor/);
    expect(MASTERS['tax-rates'].locked!({ ...row, isStandard: false })).toBeNull();
  });

  it('send the date a changed HSN rate applies from', () => {
    const body = toBody(MASTERS.hsn, { code: '84581100', description: 'Lathe', taxId: 't5', rateFrom: '2025-09-22', isService: false, isActive: true }, { id: 'x', rowVersion: 2, isActive: true });
    expect(body).toMatchObject({ taxId: 't5', rateFrom: '2025-09-22', rowVersion: 2 });
    expect(toBody(MASTERS.hsn, { code: '84581100', description: 'Lathe', taxId: 't5', rateFrom: '', isActive: true })).toMatchObject({ rateFrom: null });
  });
});

describe('godown location tree', () => {
  it('lists parents before their children, indented by depth', () => {
    const loc = (id: string, code: string, parentId: string | null) => ({ id, code, name: code, parentId, isRejected: false, isActive: true, locationType: { name: 'Bin' } });
    const tree = locationTree([loc('b', 'R1-B1', 'r'), loc('x', 'REJ', null), loc('r', 'R1', null), loc('c', 'R1-B1-S1', 'b')]);
    expect(tree.map((l) => `${l.depth}:${l.code}`)).toEqual(['0:REJ', '0:R1', '1:R1-B1', '2:R1-B1-S1']);
  });
});
