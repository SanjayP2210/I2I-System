import {
  CHALLAN_ACTIONS, CHALLAN_STATUSES, challanActionRefusal, challanToInvoiceRefusal, invoiceChallanRefusal, isApprovalDocType, isKnownPermission, parseSerials, serialCountRefusal,
  challanReturnDateRefusal, challanReturnRefusal, challanReturnState,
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

describe('challan returns (5e)', () => {
  it('a returnable challan needs a return date on or after its own; a sample may have one; others none', () => {
    expect(challanReturnDateRefusal('RETURNABLE', '2026-08-01', null)).toMatch(/needs the date/);
    expect(challanReturnDateRefusal('RETURNABLE', '2026-08-01', '2026-07-31')).toMatch(/on or after/);
    expect(challanReturnDateRefusal('RETURNABLE', '2026-08-01', '2026-08-01')).toBeNull();
    expect(challanReturnDateRefusal('SAMPLE', '2026-08-01', null)).toBeNull();
    expect(challanReturnDateRefusal('AGAINST_ORDER', '2026-08-01', '2026-08-05')).toMatch(/Only a returnable/);
  });
  it('a line is out, overdue after its date, or returned', () => {
    const l = { qty: 5, returned: 2, expected: '2026-08-31' };
    expect(challanReturnState(l, '2026-08-31')).toBe('PENDING');
    expect(challanReturnState(l, '2026-09-01')).toBe('OVERDUE');
    expect(challanReturnState({ ...l, expected: null }, '2027-09-01')).toBe('PENDING');
    expect(challanReturnState({ ...l, returned: 5 }, '2026-09-01')).toBe('RETURNED');
  });
  it('within what is out; serial numbers are named unless the rest has none', () => {
    expect(challanReturnRefusal({ qty: 4, out: 3, serialsOut: 0, serialsNamed: 0 })).toMatch(/Only 3/);
    expect(challanReturnRefusal({ qty: 1, out: 2, serialsOut: 2, serialsNamed: 0 })).toMatch(/Name the serial/);
    expect(challanReturnRefusal({ qty: 1, out: 3, serialsOut: 2, serialsNamed: 0 })).toBeNull();
    expect(challanReturnRefusal({ qty: 1, out: 2, serialsOut: 2, serialsNamed: 2 })).toMatch(/More serial/);
  });
});
