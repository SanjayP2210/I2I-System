import {
  ALL_PERMISSIONS, allocateOldestFirst, allocationRefusal, billLineTaxRefusal, billMatchStatus, clearancePaymentBasis, creditRefusal, defaultRolePermissions, invoiceClearanceRefusal,
  matchLine, matchRefusal, normalBillNo, noteAdjustment, noteRefusal, noteVoucherLines, openingRefusal, openingVoucherLines, paymentSplit, paymentVoucherLines, purchaseVoucherLines,
  receiptSplit, roundOffRefusal, roundRupee, tdsAmount, tdsSectionOn, tdsSectionRefusal, threeWayMatch, voucherRefusal, vendorBillTotals,
} from '@erp/shared';

/** Phase 4b business rules (packages/shared payables.ts), all with invented sample figures. */
describe('Phase 4b payables rules', () => {
  const tol0 = { qtyPct: 0, ratePct: 0 };
  const line = { acceptedQty: 10, billedElsewhere: 0, poRate: 100, grnRate: 100, qty: 10, rate: 100 };

  describe('three-way match (PO, QC accepted quantity, bill)', () => {
    it('matches when quantity and rate are within the accepted quantity and the PO rate', () => {
      expect(matchLine(line, tol0).status).toBe('OK');
      expect(matchLine({ ...line, qty: 4, rate: 90 }, tol0).status).toBe('OK');
    });
    it('uses the QC accepted quantity only, less what other bills charge', () => {
      expect(matchLine({ ...line, qty: 11 }, tol0).status).toBe('QTY');
      expect(matchLine({ ...line, billedElsewhere: 6, qty: 5 }, tol0)).toMatchObject({ status: 'QTY', maxQty: 4 });
      expect(matchLine({ ...line, acceptedQty: 0, qty: 1 }, tol0).status).toBe('QTY');
    });
    it('refuses a rate above the PO rate, and checks against the GRN rate when there is no PO', () => {
      expect(matchLine({ ...line, rate: 100.01 }, tol0).status).toBe('RATE');
      expect(matchLine({ ...line, qty: 12, rate: 101 }, tol0).status).toBe('QTY_RATE');
      expect(matchLine({ ...line, poRate: null, grnRate: 80, rate: 85 }, tol0).status).toBe('RATE');
    });
    it('applies the quantity and rate tolerances from settings', () => {
      const tol = { qtyPct: 10, ratePct: 2 };
      expect(matchLine({ ...line, qty: 11, rate: 102 }, tol)).toMatchObject({ status: 'OK', maxQty: 11, maxRate: 102 });
      expect(matchLine({ ...line, qty: 11.01 }, tol).status).toBe('QTY');
      expect(matchLine({ ...line, rate: 102.01 }, tol).status).toBe('RATE');
    });
    it('a bill is MATCHED only when every line matches; a mismatch is a hard stop unless overridden', () => {
      expect(threeWayMatch([line, line], tol0).status).toBe('MATCHED');
      const m = threeWayMatch([line, { ...line, qty: 20 }], tol0);
      expect(m.status).toBe('MISMATCH');
      expect(m.lines[1].reasons[0]).toContain('above the 10 QC accepted');
      expect(matchRefusal(billMatchStatus('MISMATCH', false))?.code).toBe('MATCH_FAILED');
      expect(matchRefusal(billMatchStatus('MISMATCH', true))).toBeNull();
      expect(billMatchStatus('MATCHED', true)).toBe('MATCHED');
    });
    it('compares vendor invoice numbers without case or spaces (duplicate check)', () => {
      expect(normalBillNo(' inv / 12 ')).toBe(normalBillNo('INV/12'));
    });
  });

  describe('tax, totals and TDS', () => {
    const lines = [{ qty: 10, rate: 100, gstRate: 18, taxCategory: 'TAXABLE' }, { qty: 2, rate: 50, gstRate: 18, taxCategory: 'EXEMPT' }];
    it('totals the bill through the shared line-tax rule (exempt lines carry no GST)', () => {
      const t = vendorBillTotals(lines, true);
      expect(t).toMatchObject({ basic: 1100, taxableTotal: 1000, nonTaxableTotal: 100, cgstTotal: 90, sgstTotal: 90, igstTotal: 0, billTotal: 1280, tdsAmount: 0, netPayable: 1280 });
      expect(vendorBillTotals(lines, false)).toMatchObject({ igstTotal: 180, cgstTotal: 0, billTotal: 1280 });
    });
    it('deducts TDS on the basic amount by default, or on the bill total', () => {
      expect(vendorBillTotals(lines, true, { tdsRatePct: 2 })).toMatchObject({ tdsBase: 1100, tdsAmount: 22, netPayable: 1258 });
      // 2 % of the bill total 1280 is 25.60: TDS is a whole number of rupees, so 26 (50 paise or more goes up).
      expect(vendorBillTotals(lines, true, { tdsRatePct: 2, tdsOnBasic: false })).toMatchObject({ tdsBase: 1280, tdsAmount: 26, netPayable: 1254 });
      expect(tdsAmount(100, 0)).toBe(0);
    });
    it('rounds TDS to the whole rupee as the law requires: 50 paise or more goes up, less is dropped', () => {
      expect([roundRupee(0.49), roundRupee(0.5), roundRupee(123.45), roundRupee(123.5), roundRupee(99.999), roundRupee(0)]).toEqual([0, 1, 123, 124, 100, 0]);
      // A float that stands for exactly 1234.50 (or just under it) is read as the paise it means.
      expect([roundRupee(1234.4999999999998), roundRupee(1234.495), roundRupee(1234.5000000000002)]).toEqual([1235, 1234, 1235]);
      expect(tdsAmount(333.33, 1)).toBe(3); // 3.3333
      expect([tdsAmount(12345, 1), tdsAmount(12350, 1)]).toEqual([123, 124]); // 123.45 and 123.50
      expect([tdsAmount(61724.75, 2), tdsAmount(61725, 2)]).toEqual([1234, 1235]); // 1234.495 and 1234.50
      expect([tdsAmount(0, 5), tdsAmount(-100, 5), tdsAmount(1000, 0)]).toEqual([0, 0, 0]);
    });
    it('a payment and a bill both take the whole-rupee TDS, and what is paid is the rest to the paisa', () => {
      expect(paymentSplit(12345.5, 1)).toEqual({ amount: 12345.5, tdsAmount: 123, netAmount: 12222.5 });
      expect(paymentSplit(12350, 1)).toEqual({ amount: 12350, tdsAmount: 124, netAmount: 12226 });
      const bill = vendorBillTotals([{ qty: 3, rate: 111.11, gstRate: 18 }], true, { tdsRatePct: 10 }); // basic 333.33, TDS 33.333
      expect(bill).toMatchObject({ basic: 333.33, tdsBase: 333.33, tdsAmount: 33 });
      expect(bill.netPayable).toBe(Math.round((bill.billTotal - 33) * 100) / 100);
    });
    it('takes the vendor\'s round-off within one rupee', () => {
      expect(vendorBillTotals(lines, true, { roundOff: -0.4 }).billTotal).toBe(1279.6);
      expect(roundOffRefusal(1)?.code).toBe('ROUND_OFF_TOO_LARGE');
      expect(roundOffRefusal(-0.99)).toBeNull();
    });
    it('needs an HSN code on a taxable line', () => {
      expect(billLineTaxRefusal({ taxCategory: 'TAXABLE', hsnId: null }, 0)?.code).toBe('HSN_REQUIRED');
      expect(billLineTaxRefusal({ taxCategory: 'NON_GST', hsnId: null }, 0)).toBeNull();
    });
    it('finds the section rate in force on a date and refuses overlapping or invalid rows', () => {
      const rows = [
        { id: 'a', code: '194C', ratePct: 1, effectiveFrom: '2026-04-01', effectiveTo: '2026-09-30' },
        { id: 'b', code: '194C', ratePct: 2, effectiveFrom: '2026-10-01', effectiveTo: null },
      ];
      expect(tdsSectionOn(rows, '194C', '2026-06-15')?.ratePct).toBe(1);
      expect(tdsSectionOn(rows, '194C', '2026-12-01')?.ratePct).toBe(2);
      expect(tdsSectionOn(rows, '194C', '2026-03-31')).toBeNull();
      expect(tdsSectionRefusal({ code: '194C', ratePct: 3, effectiveFrom: '2027-01-01', effectiveTo: null }, rows)?.code).toBe('TDS_PERIOD_OVERLAP');
      expect(tdsSectionRefusal({ code: '194J', ratePct: 101, effectiveFrom: '2027-01-01', effectiveTo: null }, rows)?.code).toBe('TDS_RATE');
      expect(tdsSectionRefusal({ code: '194J', ratePct: 10, effectiveFrom: '2027-01-01', effectiveTo: '2026-01-01' }, rows)?.code).toBe('INVALID_DATES');
      expect(tdsSectionRefusal({ code: '194J', ratePct: 10, effectiveFrom: '2027-01-01', effectiveTo: null }, rows)).toBeNull();
    });
  });

  describe('postings balance', () => {
    const L = { party: 'V', purchase: 'P', cgst: 'C', sgst: 'S', igst: 'I', roundOff: 'R', tds: 'T' };
    it('vendor bill: Dr purchase and input GST, Cr vendor net of TDS and TDS payable', () => {
      const t = vendorBillTotals([{ qty: 10, rate: 100, gstRate: 18 }], true, { tdsRatePct: 1, roundOff: 0.2 });
      const { lines, missing } = purchaseVoucherLines(t, L);
      expect(missing).toEqual([]);
      expect(voucherRefusal(lines)).toBeNull();
      expect(lines).toEqual([
        { ledgerId: 'P', debit: 1000, credit: 0 }, { ledgerId: 'C', debit: 90, credit: 0 }, { ledgerId: 'S', debit: 90, credit: 0 }, { ledgerId: 'R', debit: 0.2, credit: 0 },
        { ledgerId: 'V', debit: 0, credit: 1170.2 }, { ledgerId: 'T', debit: 0, credit: 10 },
      ]);
      expect(purchaseVoucherLines(t, { ...L, tds: null }).missing).toEqual(['tds']);
    });
    it('payment: Dr vendor gross, Cr bank net and TDS payable', () => {
      const s = paymentSplit(10000, 1);
      expect(s).toEqual({ amount: 10000, tdsAmount: 100, netAmount: 9900 });
      const { lines } = paymentVoucherLines(s, { party: 'V', bank: 'B', tds: 'T' });
      expect(voucherRefusal(lines)).toBeNull();
      expect(lines).toEqual([{ ledgerId: 'V', debit: 10000, credit: 0 }, { ledgerId: 'B', debit: 0, credit: 9900 }, { ledgerId: 'T', debit: 0, credit: 100 }]);
    });
    it('debit note reverses the purchase and input tax; credit note reverses the sale and output tax', () => {
      const t = { basic: 200, cgstTotal: 18, sgstTotal: 18, igstTotal: 0, total: 236 };
      const d = noteVoucherLines('DEBIT', t, { party: 'V', value: 'P', cgst: 'C', sgst: 'S', igst: 'I' });
      expect(d.lines[0]).toEqual({ ledgerId: 'V', debit: 236, credit: 0 });
      expect(voucherRefusal(d.lines)).toBeNull();
      const c = noteVoucherLines('CREDIT', t, { party: 'K', value: 'SALES', cgst: 'CO', sgst: 'SO', igst: 'IO' });
      expect(c.lines[0]).toEqual({ ledgerId: 'K', debit: 0, credit: 236 });
      expect(c.lines.slice(1)).toEqual([{ ledgerId: 'SALES', debit: 200, credit: 0 }, { ledgerId: 'CO', debit: 18, credit: 0 }, { ledgerId: 'SO', debit: 18, credit: 0 }]);
      expect(noteVoucherLines('DEBIT', t, { party: 'V', value: null, cgst: 'C', sgst: 'S', igst: null }).missing).toEqual(['purchase']);
    });
    it('opening balances balance against the suspense ledger', () => {
      const v = openingVoucherLines([{ ledgerId: 'A', debit: 500, credit: 0 }, { ledgerId: 'B', debit: 0, credit: 300 }], 'SUSP');
      expect(v.suspense).toBe(200);
      expect(v.lines.at(-1)).toEqual({ ledgerId: 'SUSP', debit: 0, credit: 200 });
      expect(voucherRefusal(v.lines)).toBeNull();
      expect(openingVoucherLines([{ ledgerId: 'A', debit: 0, credit: 50 }], 'SUSP').lines.at(-1)).toEqual({ ledgerId: 'SUSP', debit: 50, credit: 0 });
      expect(openingVoucherLines([{ ledgerId: 'A', debit: 1, credit: 0 }], null).missing).toEqual(['openingSuspense']);
    });
    it('opening lines: one side each, customers debit, vendors credit, a ledger once', () => {
      expect(openingRefusal([])?.code).toBe('OPENING_LINES');
      expect(openingRefusal([{ ledgerId: 'A', debit: 1, credit: 1 }])?.code).toBe('LINE_ONE_SIDE');
      expect(openingRefusal([{ ledgerId: 'K', debit: 0, credit: 10, partySide: 'R' }])?.code).toBe('OPENING_PARTY_SIDE');
      expect(openingRefusal([{ ledgerId: 'V', debit: 10, credit: 0, partySide: 'P' }])?.code).toBe('OPENING_PARTY_SIDE');
      expect(openingRefusal([{ ledgerId: 'A', debit: 1, credit: 0 }, { ledgerId: 'A', debit: 0, credit: 2 }])?.code).toBe('OPENING_DUPLICATE');
      expect(openingRefusal([{ ledgerId: 'K', debit: 5, credit: 0, partySide: 'R' }, { ledgerId: 'K', debit: 7, credit: 0, partySide: 'R' }])).toBeNull();
    });
  });

  describe('payment allocation', () => {
    const bills = [
      { id: 'b2', docNo: 'PB2', docDate: '2026-05-10', dueDate: '2026-06-10', outstanding: 300 },
      { id: 'b1', docNo: 'PB1', docDate: '2026-04-10', dueDate: '2026-05-10', outstanding: 500 },
    ];
    it('allocates oldest due first with a part payment, the rest an advance', () => {
      expect(allocateOldestFirst(600, bills)).toEqual({ allocations: [{ openItemId: 'b1', amount: 500 }, { openItemId: 'b2', amount: 100 }], advance: 0 });
      expect(allocateOldestFirst(1000, bills).advance).toBe(200);
      expect(receiptSplit(1000, [{ amount: 800 }])).toEqual({ allocated: 800, advance: 200 });
    });
    it('refuses over-allocation and more than a bill owes', () => {
      const owe = { b1: 500, b2: 300 };
      expect(allocationRefusal(400, [{ openItemId: 'b1', amount: 300 }, { openItemId: 'b2', amount: 200 }], owe)?.code).toBe('OVER_ALLOCATED');
      expect(allocationRefusal(900, [{ openItemId: 'b2', amount: 301 }], owe)?.code).toBe('ABOVE_OUTSTANDING');
      expect(allocationRefusal(900, [{ openItemId: 'x', amount: 1 }], owe)?.code).toBe('OPEN_ITEM_NOT_FOUND');
    });
  });

  describe('note effects', () => {
    it('settles the source up to what it owes; the rest stays unadjusted', () => {
      expect(noteAdjustment(236, 1000)).toEqual({ adjusted: 236, unadjusted: 0 });
      expect(noteAdjustment(236, 100)).toEqual({ adjusted: 100, unadjusted: 136 });
      expect(noteAdjustment(236, 0)).toEqual({ adjusted: 0, unadjusted: 236 });
    });
    it('a debit note is against a bill, a credit note against an invoice, never above what is left', () => {
      const base = { kind: 'DEBIT' as const, sourceType: 'acc.vendor_bill', total: 100, sourceTotal: 1180, notedBefore: 0 };
      expect(noteRefusal(base)).toBeNull();
      expect(noteRefusal({ ...base, sourceType: 'dis.invoice' })?.code).toBe('NOTE_SOURCE');
      expect(noteRefusal({ ...base, kind: 'CREDIT' })?.code).toBe('NOTE_SOURCE');
      expect(noteRefusal({ ...base, notedBefore: 1100 })?.code).toBe('NOTE_ABOVE_SOURCE');
      expect(noteRefusal({ ...base, total: 0 })?.code).toBe('NOTE_AMOUNT');
    });
  });

  describe('credit clients at Invoice Clearance', () => {
    const pos = { overdueBills: 0, overdue: 0, outstanding: 40000, creditLimit: 100000, orderPending: 50000 };
    const order = { orderStatus: 'A' as const, orderType: 'NORMAL', orderCleared: true, creditDays: 30, paymentStatus: 'PENDING' as const };
    it('stops on an overdue bill or above the credit limit', () => {
      expect(creditRefusal(pos)).toBeNull();
      expect(creditRefusal({ ...pos, overdueBills: 1, overdue: 10 })?.code).toBe('CREDIT_OVERDUE');
      expect(creditRefusal({ ...pos, orderPending: 60000.01 })?.code).toBe('CREDIT_LIMIT_EXCEEDED');
      expect(creditRefusal({ ...pos, creditLimit: null, outstanding: 1e9 })).toBeNull();
    });
    it('decides a credit client from its position (no manual marker), and only the override passes the stop', () => {
      expect(invoiceClearanceRefusal({ ...order, credit: pos })).toBeNull();
      expect(clearancePaymentBasis({ ...order, credit: pos })).toBe('CREDIT_TERMS');
      const over = { ...order, paymentStatus: 'CREDIT_OK' as const, credit: { ...pos, overdueBills: 2, overdue: 500 } };
      expect(invoiceClearanceRefusal(over)?.code).toBe('CREDIT_OVERDUE');
      expect(clearancePaymentBasis(over)).toBeNull();
      expect(invoiceClearanceRefusal(over, { override: true })).toBeNull();
    });
  });

  describe('permission keys', () => {
    it('every 4b key is in the catalog; the override is not a working action of the Accounts role', () => {
      for (const k of ['acc.vendor_bill.override', 'acc.opening_balance.approve', 'acc.tds_section.approve', 'acc.payable.view', 'acc.payable.export']) expect(ALL_PERMISSIONS).toContain(k);
      const acc = defaultRolePermissions('accounts');
      expect(acc).toEqual(expect.arrayContaining(['acc.opening_balance.create', 'acc.tds_section.create', 'acc.payable.view', 'acc.vendor_bill.create', 'acc.payment.create', 'acc.note.create']));
      expect(acc).not.toContain('acc.vendor_bill.override');
      expect(acc).not.toContain('acc.vendor_bill.approve');
      expect(defaultRolePermissions('owner')).toEqual(expect.arrayContaining(['acc.payable.view']));
      expect(defaultRolePermissions('admin')).toContain('acc.vendor_bill.override');
    });
  });
});
