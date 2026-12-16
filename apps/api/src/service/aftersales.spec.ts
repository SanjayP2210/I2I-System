import {
  isServiceHsn, repairActionRefusal, repairBillable, repairCloseRefusal, repairWarrantyRefusal, serviceBillRefusal, STANDARD_VOUCHER_TYPES,
  clearanceRefusal, DEFAULT_SERIES, defaultRolePermissions, frCancelRefusal, FREE_ORDER_DISC_PCT, frQtyRefusal, frWarrantyRefusal, invoiceTotals,
} from '@erp/shared';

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

describe('repair job card (5c)', () => {
  it('steps: a running card may be changed (approved again); a done one is billed, returned and closed, never cancelled', () => {
    expect(repairActionRefusal('AU', 'edit')).toBeNull();
    expect(repairActionRefusal('SB', 'edit')).toMatch(/Pending authorisation/);
    expect(repairActionRefusal('DR', 'done')).toMatch(/in repair/);
    expect(repairActionRefusal('RD', 'cancel')).toMatch(/closed instead/);
    for (const a of ['bill', 'return', 'close'] as const) expect([repairActionRefusal('RD', a), repairActionRefusal('AU', a)]).toEqual([null, expect.stringMatching(/work must be done/)]);
  });
  it('a warranty repair needs the machine in warranty', () => {
    expect(repairWarrantyRefusal('WARRANTY', 'IN_WARRANTY')).toBeNull();
    expect(repairWarrantyRefusal('WARRANTY', 'UNKNOWN')).toMatch(/chargeable job card/);
    expect(repairWarrantyRefusal('CHARGEABLE', 'OUT_OF_WARRANTY')).toBeNull();
  });
  it('billed only when chargeable, repaired and with charges; closed once returned and, if billable, invoiced', () => {
    expect(repairBillable({ repairType: 'CHARGEABLE', result: 'REPAIRED', totalCharges: 100 })).toBe(true);
    expect(repairBillable({ repairType: 'WARRANTY', result: 'REPAIRED', totalCharges: 100 })).toBe(false);
    expect(repairBillable({ repairType: 'CHARGEABLE', result: 'NOT_REPAIRABLE', totalCharges: 0 })).toBe(false);
    const base = { billable: true, invoiced: true, returned: true, closingRemarks: 'ok', closedOn: '2026-09-05', docDate: '2026-09-01', today: '2026-09-10' };
    expect(repairCloseRefusal(base)).toBeNull();
    expect(repairCloseRefusal({ ...base, returned: false })).toMatch(/still here/);
    expect(repairCloseRefusal({ ...base, invoiced: false })).toMatch(/service invoice/);
    expect(repairCloseRefusal({ ...base, billable: false, invoiced: false })).toBeNull();
    expect(repairCloseRefusal({ ...base, closedOn: '2026-09-11' })).toMatch(/future/);
  });
  it('a service item has a SAC code; parts leave stock through RPI, the job card itself moves none', () => {
    expect([isServiceHsn('998719'), isServiceHsn('84137010'), isServiceHsn('')]).toEqual([true, false, false]);
    expect(STANDARD_VOUCHER_TYPES.find((v) => v.code === 'RPI')).toMatchObject({ stockEffect: '-1', docType: 'ser.repair_jobcard' });
    expect(STANDARD_VOUCHER_TYPES.find((v) => v.code === 'RJC')).toMatchObject({ stockEffect: '0' });
  });
  it('a service request is billed once, after it closes and only with charges', () => {
    const r = { status: 'CL', serviceType: 'CHARGEABLE', charges: 500, order: null };
    expect(serviceBillRefusal(r)).toBeNull();
    expect(serviceBillRefusal({ ...r, status: 'AS' })).toMatch(/Close/);
    expect(serviceBillRefusal({ ...r, charges: 0 })).toMatch(/no charges/);
    expect(serviceBillRefusal({ ...r, order: { docNo: 'OP/1', status: 'B' } })).toMatch(/already bills/);
    expect(serviceBillRefusal({ ...r, order: { docNo: 'OP/1', status: 'X' } })).toBeNull();
  });
});
