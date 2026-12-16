import { clearanceRefusal, DEFAULT_SERIES, defaultRolePermissions, frCancelRefusal, FREE_ORDER_DISC_PCT, frQtyRefusal, frWarrantyRefusal, invoiceTotals } from '@erp/shared';

/** Phase 5 after-sales rules (packages/shared aftersales.ts). Invented sample data. */
describe('free replacement (5b)', () => {
  it('a warranty fault needs the goods in warranty; additional supply does not', () => {
    expect(frWarrantyRefusal('WARRANTY', 'Serial S1', 'IN_WARRANTY')).toBeNull();
    expect(frWarrantyRefusal('WARRANTY', 'Serial S1', 'OUT_OF_WARRANTY')).toMatch(/S1 is out of warranty/);
    expect(frWarrantyRefusal('WARRANTY', 'Serial S1', 'UNKNOWN')).toMatch(/no known warranty/);
    expect(frWarrantyRefusal('ADDITIONAL', 'Serial S1', 'OUT_OF_WARRANTY')).toBeNull();
  });
  it('quantity within the invoice, less what other live requests hold', () => {
    expect(frQtyRefusal(2, 4, 2, 'VALVE')).toBeNull();
    expect(frQtyRefusal(3, 4, 2, 'VALVE')).toMatch(/Only 2 of VALVE/);
    expect(frQtyRefusal(0, 4, 0, 'VALVE')).toMatch(/positive/);
  });
  it('an authorised request is cancelled only after its order', () => {
    expect(frCancelRefusal('SB', null)).toBeNull();
    expect(frCancelRefusal('AU', { docNo: 'OP/1', status: 'B' })).toMatch(/OP\/1 is Booked/);
    expect(frCancelRefusal('AU', { docNo: 'OP/1', status: 'X' })).toBeNull();
  });
  it('the free order is worth nothing: no tax, no total, and Order Clearance asks for no amount', () => {
    const t = invoiceTotals([{ qty: 2, listRate: 1000, discPct: FREE_ORDER_DISC_PCT, gstRate: 18 }], true, true);
    expect([t.taxableTotal, t.taxTotal, t.invoiceTotal]).toEqual([0, 0, 0]);
    const c = { advanceAmount: 0, paymentTermsConfirmed: true, advanceReceived: 0, confirmedAmount: 0 };
    expect(clearanceRefusal({ ...c, grandTotal: 0 })).toBeNull();
    expect(clearanceRefusal({ ...c, grandTotal: 100 })?.code).toBe('CONFIRMED_AMOUNT_REQUIRED');
  });
  it('FR series; Service works requests and does not approve them', () => {
    expect(DEFAULT_SERIES.FR).toBe('{T}/FR/{N:5}/{FY}');
    expect(defaultRolePermissions('service')).toContain('ser.free_replacement.create');
    expect(defaultRolePermissions('service')).not.toContain('ser.free_replacement.approve');
  });
});
