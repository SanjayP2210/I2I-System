import {
  ALL_PERMISSIONS, billPending, DEFAULT_SERIES, DEFAULT_SETTINGS, defaultRolePermissions, formatDocNo, GATE_PASS_DOC, gatePassActionRefusal, gatePassDatesRefusal, gatePassOverdue,
  gatePassStatusAfterReturn, GRN_RECEIPT_STOCK_TYPE, GRN_VOUCHER_CODES, grnActionRefusal, grnLineQtyRefusal, grnNetQty, grnOverReceiptRefusal, grnReferenceRefusal,
  grnReturnRefusal, grnTotals, isUsableStock, poLinePendingReceipt, poReceiptLimit, poStatusAfterReceipt, qcPending, returnPending, STANDARD_VOUCHER_TYPES,
} from '@erp/shared';

/** Phase 3d rules: received quantity, over-receipt tolerance, QC hold, PO close, gate pass returns, statuses, numbering, grants. Invented sample data. */
describe('GRN received quantity', () => {
  it('takes in what was received less what was rejected at the gate', () => {
    expect(grnNetQty(10, 2)).toBe(8);
    expect(grnNetQty(5)).toBe(5);
    expect(grnNetQty(3, 3)).toBe(0);
  });

  it('refuses nothing received, a negative rejection, or more rejected than received', () => {
    expect(grnLineQtyRefusal(10, 2)).toBeNull();
    expect(grnLineQtyRefusal(10, 10)).toBeNull();
    expect(grnLineQtyRefusal(0)).toMatch(/more than zero/);
    expect(grnLineQtyRefusal(5, -1)).toMatch(/below zero/);
    expect(grnLineQtyRefusal(5, 6)).toMatch(/More cannot be rejected/);
  });

  it('totals received, rejected, taken in, the amount at line rates and the amount in INR', () => {
    expect(grnTotals([{ receivedQty: 10, rejectedQty: 2, rate: 12.5 }, { receivedQty: 4, rate: 100 }], 1)).toEqual({ totalReceived: 14, totalRejected: 2, totalQty: 12, totalAmount: 500, baseTotal: 500 });
    expect(grnTotals([{ receivedQty: 2, rate: 10 }], 83.25).baseTotal).toBe(1665);
  });

  it('keeps what is left to receive on a PO line, never below zero', () => {
    expect(poLinePendingReceipt(20, 8)).toBe(12);
    expect(poLinePendingReceipt(20, 21)).toBe(0);
  });
});

describe('over-receipt tolerance', () => {
  it('without a tolerance a PO line receives at most its quantity, over all live GRNs', () => {
    expect(grnOverReceiptRefusal({ poQty: 20, onOtherGrns: 0, requested: 20 })).toBeNull();
    expect(grnOverReceiptRefusal({ poQty: 20, onOtherGrns: 12, requested: 8 })).toBeNull();
    expect(grnOverReceiptRefusal({ poQty: 20, onOtherGrns: 12, requested: 9 })).toMatch(/Only 8 more .*no over-receipt allowed.*12 already on other GRNs/);
    expect(grnOverReceiptRefusal({ poQty: 20, onOtherGrns: 20, requested: 0.001 })).toMatch(/Only 0 more/);
  });

  it('the company tolerance (% of the line) allows that much more and no more', () => {
    expect(poReceiptLimit(20, 5)).toBe(21);
    expect(poReceiptLimit(20, 0)).toBe(20);
    expect(poReceiptLimit(20, -3)).toBe(20);
    expect(grnOverReceiptRefusal({ poQty: 20, onOtherGrns: 0, requested: 21, tolerancePct: 5 })).toBeNull();
    expect(grnOverReceiptRefusal({ poQty: 20, onOtherGrns: 0, requested: 21.5, tolerancePct: 5 })).toMatch(/Only 21 more .*plus the 5% tolerance/);
    expect(grnOverReceiptRefusal({ poQty: 20, onOtherGrns: 15, requested: 6, tolerancePct: 5 })).toBeNull();
    expect(DEFAULT_SETTINGS.grnOverReceiptPct).toBe(0);
  });
});

describe('PO receipt and close', () => {
  it('an authorised PO closes when every line is fully received, and reopens when a GRN is cancelled', () => {
    expect(poStatusAfterReceipt('AU', [{ qty: 20, grnQty: 20 }, { qty: 5, grnQty: 6 }])).toBe('CL');
    expect(poStatusAfterReceipt('AU', [{ qty: 20, grnQty: 20 }, { qty: 5, grnQty: 4 }])).toBeNull();
    expect(poStatusAfterReceipt('CL', [{ qty: 20, grnQty: 12 }])).toBe('AU');
    expect(poStatusAfterReceipt('CL', [{ qty: 20, grnQty: 20 }])).toBeNull();
    expect(poStatusAfterReceipt('CN', [{ qty: 20, grnQty: 20 }])).toBeNull();
    expect(poStatusAfterReceipt('AU', [])).toBeNull();
  });
});

describe('QC hold', () => {
  it('received goods come in on QC hold, which is never usable stock', () => {
    expect(GRN_RECEIPT_STOCK_TYPE).toBe('QC_HOLD');
    expect(isUsableStock(GRN_RECEIPT_STOCK_TYPE, false)).toBe(false);
    expect(isUsableStock('FRESH', false)).toBe(true);
  });

  it('what waits for QC and what is still to be billed', () => {
    expect(qcPending(10)).toBe(10);
    expect(qcPending(10, 6, 3)).toBe(1);
    expect(qcPending(10, 7, 3)).toBe(0);
    expect(billPending(10)).toBe(10);
    expect(billPending(10, 2, 5)).toBe(3);
    expect(billPending(10, 2, 8)).toBe(0);
  });

  it('every GRN voucher type adds stock and shares the GRN number series', () => {
    for (const code of GRN_VOUCHER_CODES) expect(STANDARD_VOUCHER_TYPES.find((v) => v.code === code)).toMatchObject({ stockEffect: '1', seriesCode: 'GR', docType: 'sto.grn' });
    for (const code of ['RGP', 'NGP']) expect(STANDARD_VOUCHER_TYPES.find((v) => v.code === code)).toMatchObject({ stockEffect: '-1', seriesCode: code, docType: GATE_PASS_DOC.docType });
  });
});

describe('GRN references by voucher type', () => {
  it('a goods receipt takes PO lines; a line without one needs the no-PO reason', () => {
    expect(grnReferenceRefusal('GRN', [{ poLineId: 'p1' }])).toBeNull();
    expect(grnReferenceRefusal('GRN', [{ poLineId: 'p1' }, {}])).toMatch(/need a reason/);
    expect(grnReferenceRefusal('GRN', [{}], 'Urgent breakdown purchase')).toBeNull();
    expect(grnReferenceRefusal('GRN', [{ gatePassLineId: 'g1' }], 'x')).toMatch(/Only a return gate pass/);
  });
  it('a return gate pass GRN takes every line from a gate pass; repairing material takes neither', () => {
    expect(grnReferenceRefusal('GRG', [{ gatePassLineId: 'g1' }])).toBeNull();
    expect(grnReferenceRefusal('GRG', [{ gatePassLineId: 'g1' }, {}])).toMatch(/Every line/);
    expect(grnReferenceRefusal('REP', [{}])).toBeNull();
    expect(grnReferenceRefusal('REP', [{ poLineId: 'p1' }])).toMatch(/does not receive against a purchase order/);
  });
  it('goods back on a gate pass may not pass what is still out', () => {
    expect(grnReturnRefusal({ sent: 4, onOtherGrns: 1, requested: 3 })).toBeNull();
    expect(grnReturnRefusal({ sent: 4, onOtherGrns: 1, requested: 4 })).toMatch(/Only 3 of this gate pass line is still out/);
  });
});

describe('GRN and gate pass statuses', () => {
  it('GRN: draft or rejected edit and submit; submitted approve or reject; cancel until QC acts or it is billed', () => {
    expect(grnActionRefusal('DR', 'edit')).toBeNull();
    expect(grnActionRefusal('SB', 'edit')).toMatch(/only a draft or a rejected/);
    expect(grnActionRefusal('SB', 'approve')).toBeNull();
    expect(grnActionRefusal('AU', 'approve')).toMatch(/only a submitted/);
    for (const s of ['DR', 'SB', 'AU', 'RJ'] as const) expect(grnActionRefusal(s, 'cancel')).toBeNull();
    expect(grnActionRefusal('AU', 'cancel', { qcDone: true })).toMatch(/QC has accepted or rejected/);
    expect(grnActionRefusal('AU', 'cancel', { billed: true })).toMatch(/billed/);
    expect(grnActionRefusal('CN', 'cancel')).toMatch(/no longer be cancelled/);
  });

  it('gate pass: cancel until goods come back; a returnable pass closes when all is back and reopens on a cancelled return', () => {
    expect(gatePassActionRefusal('AU', 'cancel')).toBeNull();
    expect(gatePassActionRefusal('AU', 'cancel', { returned: true })).toMatch(/goods have come back/);
    expect(gatePassActionRefusal('CL', 'cancel')).toMatch(/no longer be cancelled/);
    expect(gatePassStatusAfterReturn('RGP', 'AU', [{ qty: 4, returnedQty: 4 }])).toBe('CL');
    expect(gatePassStatusAfterReturn('RGP', 'AU', [{ qty: 4, returnedQty: 3 }])).toBeNull();
    expect(gatePassStatusAfterReturn('RGP', 'CL', [{ qty: 4, returnedQty: 1 }])).toBe('AU');
    expect(gatePassStatusAfterReturn('NGP', 'AU', [{ qty: 4, returnedQty: 4 }])).toBeNull();
    expect(returnPending(4, 1)).toBe(3);
  });

  it('a returnable pass needs an expected return date on or after its date; a non-returnable one has none', () => {
    expect(gatePassDatesRefusal('RGP', '2026-07-01', '2026-07-15')).toBeNull();
    expect(gatePassDatesRefusal('RGP', '2026-07-01')).toMatch(/needs the date/);
    expect(gatePassDatesRefusal('RGP', '2026-07-01', '2026-06-30')).toMatch(/on or after/);
    expect(gatePassDatesRefusal('NGP', '2026-07-01')).toBeNull();
    expect(gatePassDatesRefusal('NGP', '2026-07-01', '2026-07-15')).toMatch(/no expected return date/);
    expect(gatePassOverdue({ kind: 'RGP', status: 'AU', expectedReturnDate: '2026-07-15', pending: 1 }, '2026-07-16')).toBe(true);
    expect(gatePassOverdue({ kind: 'RGP', status: 'AU', expectedReturnDate: '2026-07-15', pending: 0 }, '2026-07-16')).toBe(false);
  });
});

describe('GRN numbering and grants', () => {
  it('numbers GRNs per branch {T}/{B}/GR/{FY}/nnnnn, the year before the serial; gate passes have their own series', () => {
    expect(formatDocNo(DEFAULT_SERIES.GR, { tenant: 'SMP', fy: '2627', no: 42, branch: 'WK' })).toBe('SMP/WK/GR/2627/00042');
    expect(DEFAULT_SERIES.RGP).not.toBe(DEFAULT_SERIES.NGP);
  });

  it('Stores raises GRNs and gate passes but does not approve or cancel them; Quality sees GRNs', () => {
    for (const k of ['sto.grn.create', 'sto.grn.approve', 'sto.grn.cancel', 'sto.gate_pass.approve']) expect(ALL_PERMISSIONS).toContain(k);
    const stores = defaultRolePermissions('stores');
    for (const k of ['sto.grn.create', 'sto.grn.edit', 'sto.grn.export', 'sto.gate_pass.create', 'mst.party.view', 'mst.currency.view', 'pur.po.view']) expect(stores).toContain(k);
    for (const k of ['sto.grn.approve', 'sto.grn.cancel', 'sto.gate_pass.approve', 'pur.po.create']) expect(stores).not.toContain(k);
    expect(defaultRolePermissions('quality')).toContain('sto.grn.view');
    expect(defaultRolePermissions('quality')).not.toContain('sto.grn.create');
    expect(defaultRolePermissions('purchase')).not.toContain('sto.grn.create');
  });
});
