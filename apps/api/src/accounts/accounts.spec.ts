import {
  accDocActionRefusal, advanceRequired, ageingBucket, ageingBuckets, ageingTotals, allocateOldestFirst, allocationRefusal, ALL_PERMISSIONS, chequeReturnRefusal, clearancePaymentBasis, daysPastDue,
  defaultRolePermissions, DEFAULT_SERIES, dueDateFor, invoiceClearanceRefusal, parseAgeingBuckets, receiptSplit, salesVoucherLines, STANDARD_LEDGER_MAPPING, STANDARD_LEDGERS,
  STANDARD_VOUCHER_TYPES, voucherRefusal, voucherTotals,
} from '@erp/shared';

/** Phase 4a business rules (packages/shared accounts.ts): voucher balance, sales posting, allocation, ageing, clearance from receipts. Sample amounts only. */
describe('Accounts rules (4a)', () => {
  describe('double entry', () => {
    const L = (debit: number, credit: number) => ({ ledgerId: 'l', debit, credit });
    it('a balanced voucher passes', () => {
      expect(voucherRefusal([L(1180, 0), L(0, 1000), L(0, 90), L(0, 90)])).toBeNull();
      expect(voucherTotals([L(1180, 0), L(0, 1000), L(0, 180)])).toEqual({ debit: 1180, credit: 1180 });
    });
    it('debits must equal credits', () => {
      expect(voucherRefusal([L(100, 0), L(0, 99.99)])?.code).toBe('VOUCHER_NOT_BALANCED');
    });
    it('each line is a debit or a credit, never both, never negative or below a paisa', () => {
      expect(voucherRefusal([L(100, 100), L(0, 0)])?.code).toBe('LINE_ONE_SIDE');
      expect(voucherRefusal([L(-5, 0), L(0, -5)])?.code).toBe('LINE_ONE_SIDE');
      expect(voucherRefusal([L(0.001, 0), L(0, 0.001)])?.code).toBe('LINE_ONE_SIDE');
    });
    it('needs at least one debit and one credit line', () => {
      expect(voucherRefusal([L(100, 0)])?.code).toBe('VOUCHER_LINES');
      expect(voucherRefusal([L(100, 0), L(100, 0)])?.code).toBe('VOUCHER_LINES');
    });
    it('floating point sums do not break the balance', () => {
      expect(voucherRefusal([L(0.1, 0), L(0.2, 0), L(0, 0.3)])).toBeNull();
    });
  });

  describe('sales posting', () => {
    const ledgers = { party: 'P', sales: 'S', cgst: 'C', sgst: 'G', igst: 'I', roundOff: 'R' };
    it('debits the party the invoice total and credits sales, each GST ledger and a rounding up', () => {
      const { lines, missing } = salesVoucherLines({ invoiceTotal: 1181, cgst: 90.05, sgst: 90.05, igst: 0, roundOff: 0.4 }, ledgers);
      expect(missing).toEqual([]);
      expect(lines).toEqual([
        { ledgerId: 'P', debit: 1181, credit: 0 }, { ledgerId: 'S', debit: 0, credit: 1000.5 }, { ledgerId: 'C', debit: 0, credit: 90.05 }, { ledgerId: 'G', debit: 0, credit: 90.05 }, { ledgerId: 'R', debit: 0, credit: 0.4 },
      ]);
      expect(voucherRefusal(lines)).toBeNull();
    });
    it('a rounding down is a debit to round-off; IGST for another state', () => {
      const { lines } = salesVoucherLines({ invoiceTotal: 590, cgst: 0, sgst: 0, igst: 90.06, roundOff: -0.36 }, ledgers);
      expect(lines).toContainEqual({ ledgerId: 'R', debit: 0.36, credit: 0 });
      expect(lines).toContainEqual({ ledgerId: 'I', debit: 0, credit: 90.06 });
      expect(lines.some((l) => l.ledgerId === 'C')).toBe(false);
      expect(voucherRefusal(lines)).toBeNull();
    });
    it('names the mapping entries missing for this invoice only', () => {
      expect(salesVoucherLines({ invoiceTotal: 118, cgst: 9, sgst: 9, igst: 0, roundOff: 0 }, { ...ledgers, igst: null, roundOff: null }).missing).toEqual([]);
      expect(salesVoucherLines({ invoiceTotal: 118, cgst: 9, sgst: 9, igst: 0, roundOff: 0 }, { ...ledgers, sgst: null, sales: null }).missing).toEqual(['sales', 'sgst']);
    });
    it('the due date is the invoice date plus the payment term days', () => {
      expect(dueDateFor('2026-07-20', 30)).toBe('2026-08-19');
      expect(dueDateFor('2027-03-15', 0)).toBe('2027-03-15');
      expect(dueDateFor('2026-12-31', 1)).toBe('2027-01-01');
    });
  });

  describe('cheque return', () => {
    const r = { status: 'AU', mode: 'CHEQUE', docNo: 'RCT/1', docDate: '2026-03-20' };
    it('takes a posted bank receipt of any year, on or after its date', () => {
      expect(chequeReturnRefusal(r, '2026-05-10')).toBeNull();
      expect(chequeReturnRefusal(r, '2026-03-20')).toBeNull();
      expect(chequeReturnRefusal({ ...r, mode: 'NEFT' }, '2026-05-10')).toBeNull();
      expect(chequeReturnRefusal(r, '2026-03-19')?.code).toBe('RETURN_BEFORE_RECEIPT');
      expect(chequeReturnRefusal({ ...r, mode: 'CASH' }, '2026-05-10')?.code).toBe('CASH_RECEIPT');
      for (const status of ['DR', 'SB', 'CN', 'RJ', 'RT']) expect(chequeReturnRefusal({ ...r, status }, '2026-05-10')?.code).toBe('RECEIPT_NOT_POSTED');
    });

    it('has its own voucher type, series and keys; Accounts enters it, approving is granted', () => {
      expect(STANDARD_VOUCHER_TYPES.find((v) => v.code === 'CQR')).toMatchObject({ seriesCode: 'CQR', docType: 'acc.cheque_return', stockEffect: '0' });
      expect(DEFAULT_SERIES.CQR).toBe('{T}/{B}/CQR/{N:5}/{FY}');
      const keys = defaultRolePermissions('accounts').filter((k) => k.startsWith('acc.cheque_return.'));
      expect(keys).toEqual(['acc.cheque_return.view', 'acc.cheque_return.create', 'acc.cheque_return.edit', 'acc.cheque_return.export', 'acc.cheque_return.print']);
    });
  });

  describe('allocation', () => {
    const items = [
      { id: 'b', docNo: 'INV/2', docDate: '2026-06-10', dueDate: '2026-07-10', outstanding: 500 },
      { id: 'a', docNo: 'INV/1', docDate: '2026-05-01', dueDate: '2026-06-01', outstanding: 300 },
      { id: 'c', docNo: 'INV/3', docDate: '2026-07-01', dueDate: '2026-07-31', outstanding: 200 },
    ];
    it('defaults to the oldest bill first', () => {
      expect(allocateOldestFirst(1000, items)).toEqual({ allocations: [{ openItemId: 'a', amount: 300 }, { openItemId: 'b', amount: 500 }, { openItemId: 'c', amount: 200 }], advance: 0 });
    });
    it('a part payment leaves the next bill with a balance', () => {
      expect(allocateOldestFirst(450, items)).toEqual({ allocations: [{ openItemId: 'a', amount: 300 }, { openItemId: 'b', amount: 150 }], advance: 0 });
    });
    it('what matches nothing stays as an advance', () => {
      expect(allocateOldestFirst(1250.5, items).advance).toBe(250.5);
      expect(allocateOldestFirst(400, [])).toEqual({ allocations: [], advance: 400 });
      expect(receiptSplit(1000, [{ amount: 300 }, { amount: 150 }])).toEqual({ allocated: 450, advance: 550 });
    });
    const owed = { a: 300, b: 500, c: 200 };
    it('the user may change it: any open bill of the party within what it owes', () => {
      expect(allocationRefusal(600, [{ openItemId: 'c', amount: 200 }, { openItemId: 'b', amount: 100 }], owed)).toBeNull();
    });
    it('refuses over-allocation: more than the receipt, more than a bill owes', () => {
      expect(allocationRefusal(400, [{ openItemId: 'a', amount: 300 }, { openItemId: 'c', amount: 200 }], owed)?.code).toBe('OVER_ALLOCATED');
      expect(allocationRefusal(1000, [{ openItemId: 'a', amount: 300.01 }], owed)?.code).toBe('ABOVE_OUTSTANDING');
    });
    it('refuses another party\'s bill, the same bill twice and amounts not above zero', () => {
      expect(allocationRefusal(100, [{ openItemId: 'x', amount: 50 }], owed)?.code).toBe('OPEN_ITEM_NOT_FOUND');
      expect(allocationRefusal(100, [{ openItemId: 'a', amount: 20 }, { openItemId: 'a', amount: 20 }], owed)?.code).toBe('ALLOCATION_DUPLICATE');
      expect(allocationRefusal(100, [{ openItemId: 'a', amount: 0 }], owed)?.code).toBe('ALLOCATION_AMOUNT');
    });
  });

  describe('ageing', () => {
    it('buckets by days past due as on a date', () => {
      expect(ageingBuckets([30, 60, 90]).map((b) => b.key)).toEqual(['NOT_DUE', 'D1_30', 'D31_60', 'D61_90', 'D91_PLUS']);
      expect(daysPastDue('2026-07-01', '2026-07-31')).toBe(30);
      expect(ageingBucket('2026-08-01', '2026-07-31')).toBe('NOT_DUE');
      expect(ageingBucket('2026-07-31', '2026-07-31')).toBe('NOT_DUE');
      expect(ageingBucket('2026-07-01', '2026-07-31')).toBe('D1_30');
      expect(ageingBucket('2026-06-30', '2026-07-31')).toBe('D31_60');
      expect(ageingBucket('2026-04-01', '2026-07-31')).toBe('D91_PLUS');
    });
    it('totals every bucket, empty ones at zero', () => {
      const t = ageingTotals([{ dueDate: '2026-07-01', outstanding: 100 }, { dueDate: '2026-07-10', outstanding: 50.5 }, { dueDate: '2026-09-01', outstanding: 10 }], '2026-07-31');
      expect(t).toEqual({ buckets: { NOT_DUE: 10, D1_30: 150.5, D31_60: 0, D61_90: 0, D91_PLUS: 0 }, total: 160.5 });
    });
    it('custom buckets must be rising whole days', () => {
      expect(parseAgeingBuckets(undefined)).toEqual([30, 60, 90]);
      expect(parseAgeingBuckets('15,45')).toEqual([15, 45]);
      expect(parseAgeingBuckets('60,30')).toBeNull();
      expect(parseAgeingBuckets('abc')).toBeNull();
    });
  });

  describe('Invoice Clearance from receipts', () => {
    const order = { orderStatus: 'A' as const, orderType: 'PR_STD', orderCleared: true, creditDays: 0, paymentStatus: 'PENDING' as const };
    it('what an advance client\'s order needs: the advance asked, else its percentage, else the whole', () => {
      expect(advanceRequired({ advanceAmount: 5000, advancePct: 50, confirmedAmount: 20000, grandTotal: 21000 })).toBe(5000);
      expect(advanceRequired({ advanceAmount: 0, advancePct: 25, confirmedAmount: 20000, grandTotal: 21000 })).toBe(5000);
      expect(advanceRequired({ advanceAmount: 0, advancePct: 0, confirmedAmount: 0, grandTotal: 2360 })).toBe(2360);
    });
    it('receipts covering the required amount pass the stop; less does not', () => {
      expect(invoiceClearanceRefusal({ ...order, advanceRequired: 2360, advanceCovered: 2360 })).toBeNull();
      expect(clearancePaymentBasis({ ...order, advanceRequired: 2360, advanceCovered: 2360 })).toBe('RECEIPTS');
      const r = invoiceClearanceRefusal({ ...order, advanceRequired: 2360, advanceCovered: 1000 });
      expect(r?.code).toBe('PAYMENT_NOT_RECEIVED');
      expect(r?.message).toContain('1000.00 of the 2360.00');
    });
    it('the manual marker is only a fallback, and the basis says so', () => {
      expect(invoiceClearanceRefusal({ ...order, paymentStatus: 'RECEIVED', advanceRequired: 2360, advanceCovered: 0 })).toBeNull();
      expect(clearancePaymentBasis({ ...order, paymentStatus: 'RECEIVED', advanceRequired: 2360, advanceCovered: 0 })).toBe('MANUAL_MARKER');
      expect(clearancePaymentBasis({ ...order, paymentStatus: 'RECEIVED', advanceRequired: 2360, advanceCovered: 2360 })).toBe('RECEIPTS');
    });
    it('credit clients and free replacements keep their rules', () => {
      expect(invoiceClearanceRefusal({ ...order, creditDays: 90, advanceRequired: 100, advanceCovered: 500 })?.code).toBe('CREDIT_TERMS_NOT_MET');
      expect(clearancePaymentBasis({ ...order, creditDays: 90, paymentStatus: 'CREDIT_OK' })).toBe('CREDIT_TERMS');
    });
  });

  describe('statuses, catalog and standard data', () => {
    it('receipts and journals: draft or rejected are changed, submitted approved, posted allocated', () => {
      expect(accDocActionRefusal('Receipt', 'DR', 'edit')).toBeNull();
      expect(accDocActionRefusal('Receipt', 'AU', 'edit')).toMatch(/Posted/);
      // A returned receipt is undone by its cheque return, not by itself.
      for (const a of ['edit', 'submit', 'approve', 'allocate'] as const) expect(accDocActionRefusal('Receipt', 'RT', a)).toMatch(/Returned/);
      expect(accDocActionRefusal('Receipt', 'RT', 'cancel')).toMatch(/cancel its cheque return/);
      expect(accDocActionRefusal('Receipt', 'DR', 'approve')).toMatch(/submitted/);
      expect(accDocActionRefusal('Receipt', 'AU', 'allocate')).toBeNull();
      expect(accDocActionRefusal('Receipt', 'SB', 'allocate')).toMatch(/posted/);
      expect(accDocActionRefusal('Journal', 'CN', 'cancel')).toMatch(/already/);
    });
    it('new keys are in the catalog, held by Admin, and the Accounts role works the reports and mapping (no approve)', () => {
      const keys = ['acc.open_item.view', 'acc.open_item.export', 'acc.ledger_entry.view', 'acc.ledger_entry.export', 'acc.ledger_mapping.view', 'acc.ledger_mapping.edit'];
      for (const k of keys) expect(ALL_PERMISSIONS).toContain(k);
      expect(defaultRolePermissions('admin')).toEqual(expect.arrayContaining(keys));
      expect(defaultRolePermissions('accounts')).toEqual(expect.arrayContaining([...keys, 'acc.receipt.create', 'acc.journal.create']));
      expect(defaultRolePermissions('accounts')).not.toContain('acc.receipt.approve');
    });
    it('accounting voucher types are data with their series; the standard mapping names standard ledgers', () => {
      expect(STANDARD_VOUCHER_TYPES.filter((v) => ['SV', 'RCT', 'JV'].includes(v.code)).map((v) => `${v.code}:${v.seriesCode}:${v.stockEffect}`)).toEqual(['SV:null:0', 'RCT:RCT:0', 'JV:JV:0']);
      expect(DEFAULT_SERIES.RCT).toBe('{T}/{B}/RCT/{N:5}/{FY}');
      expect(DEFAULT_SERIES.JV).toBe('{T}/{B}/JV/{N:5}/{FY}');
      const codes = STANDARD_LEDGERS.map((l) => l.code);
      for (const c of Object.values(STANDARD_LEDGER_MAPPING)) expect(codes).toContain(c);
    });
  });
});
