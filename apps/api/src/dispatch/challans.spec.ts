import {
  CHALLAN_ACTIONS, CHALLAN_STATUSES, challanActionRefusal, challanToInvoiceRefusal, invoiceChallanRefusal, isApprovalDocType, isKnownPermission, parseSerials, serialCountRefusal,
} from '@erp/shared';

/** Slice 2d-2: Dispatch Challan statuses, the challan setting and the serial number rules (sample data only). */
describe('Dispatch Challan rules', () => {
  it('draft and rejected are changed and submitted; submitted is approved or rejected; cancel needs no live invoice', () => {
    const allowed = Object.fromEntries(CHALLAN_STATUSES.map((s) => [s, CHALLAN_ACTIONS.filter((a) => !challanActionRefusal(s, a))]));
    expect(allowed).toEqual({
      DR: ['edit', 'submit', 'cancel'], SB: ['approve', 'reject', 'cancel'], AU: ['cancel'], RJ: ['edit', 'submit', 'cancel'], CN: [],
    });
    expect(challanActionRefusal('AU', 'cancel', true)).toMatch('cancel the invoice first');
  });
  it('only an issued challan against an order becomes an invoice, once', () => {
    expect(challanToInvoiceRefusal({ status: 'AU', challanType: 'AGAINST_ORDER', hasLiveInvoice: false })).toBeNull();
    expect(challanToInvoiceRefusal({ status: 'SB', challanType: 'AGAINST_ORDER', hasLiveInvoice: false })).toMatch('only an issued challan');
    expect(challanToInvoiceRefusal({ status: 'AU', challanType: 'SAMPLE', hasLiveInvoice: false })).toMatch('against an order');
    expect(challanToInvoiceRefusal({ status: 'AU', challanType: 'AGAINST_ORDER', hasLiveInvoice: true })).toMatch('already has an invoice');
  });
  it('challanRequiredBeforeInvoice: on, an invoice needs a challan; off, either way', () => {
    expect(invoiceChallanRefusal(true, false)).toMatch('challan first');
    expect(invoiceChallanRefusal(true, true)).toBeNull();
    expect(invoiceChallanRefusal(false, false)).toBeNull();
    expect(invoiceChallanRefusal(false, true)).toBeNull();
  });
  it('the challan, serial and e-invoice keys are in the catalog; challans go through Approval Rules', () => {
    for (const k of ['dis.challan.approve', 'dis.challan.cancel', 'dis.serial.create', 'dis.einvoice.view', 'dis.einvoice.create', 'dis.einvoice.cancel']) expect(isKnownPermission(k)).toBe(true);
    expect(isApprovalDocType('dis.challan')).toBe(true);
  });
});

describe('Dispatch serial numbers', () => {
  it('splits on new lines and commas, trims, upper-cases and drops blanks', () => {
    expect(parseSerials(' sn-001, sn-002\n\nSN-003 ,')).toEqual({ serials: ['SN-001', 'SN-002', 'SN-003'], problems: [] });
    expect(parseSerials(['a1', ' b2 '])).toEqual({ serials: ['A1', 'B2'], problems: [] });
  });
  it('reports a serial entered twice in one entry and one that is too long', () => {
    const r = parseSerials(['SN-1', 'sn-1', 'X'.repeat(61)]);
    expect(r.serials).toEqual(['SN-1']);
    expect(r.problems).toEqual(['SN-1 is entered twice', expect.stringMatching('longer than 60')]);
  });
  it('never more serials than units dispatched', () => {
    expect(serialCountRefusal(2, 2)).toBeNull();
    expect(serialCountRefusal(0, 0.5)).toBeNull();
    expect(serialCountRefusal(3, 2)).toMatch('at most one per unit');
    expect(serialCountRefusal(2, 1.5)).toMatch('at most one per unit');
  });
});
