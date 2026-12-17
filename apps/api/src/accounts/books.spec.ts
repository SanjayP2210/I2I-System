import {
  ALL_PERMISSIONS, balanceSheet, balanceSheetCheck, defaultRolePermissions, documentTaxable, EARLIER_PNL_LABEL, gstSummary, gstSummaryTotals, isProfitAndLoss, LedgerSums, natureOf,
  partyExpectedBalance, partyOpenItemsCheck, profitAndLoss, trialBalance, trialBalanceCheck,
} from '@erp/shared';

/**
 * Phase 4c-2 report math (packages/shared books.ts): Trial Balance, Profit and Loss, Balance Sheet with the profit and
 * loss carried in, the GST summary and the three books checks. Sample books with invented amounts:
 * - an earlier year: capital 10000 into the bank; a sale of 2000 on credit (not closed into capital);
 * - this year's opening balance voucher: cash 500 against the opening suspense;
 * - the period: an invoice 1000 + CGST 90 + SGST 90; a purchase 400 + 36 + 36 on credit; a receipt of 1000.
 */
const S = (code: string, group: string, earlier: number, opening: number, debit: number, credit: number): LedgerSums => ({ ledgerId: `id-${code}`, code, name: `Sample ${code}`, group, earlier, opening, debit, credit });
const books: LedgerSums[] = [
  S('CAPITAL', 'LIABILITY', -10000, 0, 0, 0),
  S('BANK', 'ASSET', 10000, 0, 1000, 0),
  S('SALES', 'INCOME', -2000, 0, 0, 1000),
  S('DEBTOR-A', 'ASSET', 2000, 0, 1180, 1000),
  S('CASH', 'ASSET', 0, 500, 0, 0),
  S('OPENING-SUSPENSE', 'LIABILITY', 0, -500, 0, 0),
  S('CGST-OUT', 'LIABILITY', 0, 0, 0, 90),
  S('SGST-OUT', 'LIABILITY', 0, 0, 0, 90),
  S('PURCHASE', 'EXPENSE', 0, 0, 400, 0),
  S('CGST-IN', 'ASSET', 0, 0, 36, 0),
  S('SGST-IN', 'ASSET', 0, 0, 36, 0),
  S('VENDOR-B', 'LIABILITY', 0, 0, 0, 472),
  S('UNUSED', 'ASSET', 0, 0, 0, 0),
];

describe('Books of account (4c-2)', () => {
  describe('ledger groups', () => {
    it('place each ledger by its group nature; an unknown group is unclassified, never dropped', () => {
      expect(['ASSET', 'LIABILITY', 'INCOME', 'EXPENSE'].map(natureOf)).toEqual(['ASSET', 'LIABILITY', 'INCOME', 'EXPENSE']);
      expect(natureOf('SOMETHING')).toBe('UNCLASSIFIED');
      expect(natureOf(null)).toBe('UNCLASSIFIED');
      expect(isProfitAndLoss('INCOME') && isProfitAndLoss('EXPENSE')).toBe(true);
      expect(isProfitAndLoss('ASSET') || isProfitAndLoss('LIABILITY') || isProfitAndLoss('UNCLASSIFIED')).toBe(false);
    });
  });

  describe('trial balance', () => {
    const tb = trialBalance(books);
    const row = (code: string) => tb.rows.find((r) => r.code === code)!;

    it('balance sheet ledgers open with earlier years and the opening voucher; income and expense start the year at zero', () => {
      expect(row('BANK')).toMatchObject({ opening: 10000, debit: 1000, credit: 0, closing: 11000, closingDr: 11000, closingCr: 0 });
      expect(row('CASH')).toMatchObject({ opening: 500, openingDr: 500, closing: 500 });
      expect(row('SALES')).toMatchObject({ opening: 0, credit: 1000, closing: -1000, closingCr: 1000 });
      expect(row('DEBTOR-A')).toMatchObject({ opening: 2000, closing: 2180 });
    });

    it('earlier years\' profit and loss is one line, so it still balances; ledgers with nothing are left out', () => {
      const earlier = tb.rows.find((r) => r.name === EARLIER_PNL_LABEL)!;
      expect(earlier).toMatchObject({ ledgerId: null, opening: -2000, openingCr: 2000, closingCr: 2000 });
      expect(tb.rows.some((r) => r.code === 'UNUSED')).toBe(false);
      expect(tb.totals).toEqual({ openingDr: 12500, openingCr: 12500, debit: 2652, credit: 2652, closingDr: 14152, closingCr: 14152 });
      expect(trialBalanceCheck(tb.totals)).toMatchObject({ key: 'TB_BALANCED', pass: true, difference: 0 });
    });

    it('orders rows by nature then code', () => {
      expect(tb.rows.map((r) => r.nature)).toEqual([...tb.rows.map((r) => r.nature)].sort((a, b) => ['ASSET', 'LIABILITY', 'INCOME', 'EXPENSE', 'UNCLASSIFIED'].indexOf(a) - ['ASSET', 'LIABILITY', 'INCOME', 'EXPENSE', 'UNCLASSIFIED'].indexOf(b)));
    });

    it('without the opening (a role hiding opening_balance) every ledger closes at its movement and it still balances', () => {
      const hidden = trialBalance(books, false);
      expect(hidden.rows.every((r) => r.opening === 0)).toBe(true);
      expect(hidden.rows.some((r) => r.code === 'CASH' || r.code === 'CAPITAL' || r.name === EARLIER_PNL_LABEL)).toBe(false);
      expect(hidden.totals).toMatchObject({ openingDr: 0, openingCr: 0, closingDr: hidden.totals.closingCr });
      expect(trialBalanceCheck(hidden.totals).pass).toBe(true);
    });

    it('a difference fails the check and says how much', () => {
      const broken = trialBalance([...books, S('ODD', 'ASSET', 0, 0, 25.5, 0)]);
      expect(trialBalanceCheck(broken.totals)).toMatchObject({ pass: false, difference: 25.5 });
    });
  });

  describe('profit and loss', () => {
    it('income at credit less debit, expenses at debit less credit, the period only', () => {
      const pl = profitAndLoss(books);
      expect(pl.income.map((r) => [r.code, r.amount])).toEqual([['SALES', 1000]]);
      expect(pl.expense.map((r) => [r.code, r.amount])).toEqual([['PURCHASE', 400]]);
      expect(pl).toMatchObject({ totalIncome: 1000, totalExpense: 400, result: 600, resultLabel: 'Net profit' });
    });
    it('a loss is negative', () => {
      expect(profitAndLoss([S('SALES', 'INCOME', 0, 0, 0, 100), S('RENT', 'EXPENSE', 0, 0, 250.25, 0)])).toMatchObject({ result: -150.25, resultLabel: 'Net loss' });
    });

    it('shows last year\'s closing stock as opening stock and this year\'s as closing stock; the result is the same', () => {
      const sums = [S('SALES', 'INCOME', 0, 0, 0, 1000), S('STOCK', 'INCOME', 0, 0, 400, 650)];
      const pl = profitAndLoss(sums, { ledgerId: sums[1].ledgerId, opening: 400 });
      expect(pl).toMatchObject({ openingStock: 400, closingStock: 650, totalIncome: 1650, totalExpense: 400, result: 1250 });
      expect([pl.expense.map((r) => r.name), pl.income.map((r) => r.name)]).toEqual([['Opening stock'], ['Sample SALES', 'Closing stock']]);
      expect(pl.result).toBe(profitAndLoss(sums).result);
      // A cancelled closing-stock journal (posted and reversed) leaves no line.
      expect(profitAndLoss([S('STOCK', 'INCOME', 0, 0, 650, 650)], { ledgerId: 'id-STOCK', opening: 0 })).toMatchObject({ income: [], expense: [], closingStock: 0 });
    });
  });

  describe('balance sheet', () => {
    it('carries the year\'s profit and the earlier years\' profit in, so assets equal liabilities, capital and profit', () => {
      const bs = balanceSheet(books);
      expect(bs.totalAssets).toBe(13752);
      expect(bs.totalLiabilities).toBe(11152);
      expect(bs).toMatchObject({ currentPnl: 600, earlierPnl: 2000, totalLiabilitiesAndPnl: 13752, difference: 0 });
      expect(bs.liabilities.find((r) => r.code === 'CAPITAL')!.amount).toBe(10000);
      expect(balanceSheetCheck(bs)).toMatchObject({ key: 'BS_BALANCED', pass: true, left: 13752, right: 13752 });
    });

    it('the opening voucher\'s income or expense rows count in the year\'s profit', () => {
      const bs = balanceSheet([S('BANK', 'ASSET', 0, 100, 0, 0), S('OTHER-INCOME', 'INCOME', 0, -100, 0, 0)]);
      expect(bs).toMatchObject({ currentPnl: 100, difference: 0 });
    });

    it('an unclassified ledger goes in its own labelled section and it still balances', () => {
      const bs = balanceSheet([S('BANK', 'ASSET', 0, 0, 100, 0), S('MYSTERY', 'OTHER', 0, 0, 0, 100)]);
      expect(bs.unclassified.map((r) => [r.code, r.amount, r.nature])).toEqual([['MYSTERY', 100, 'UNCLASSIFIED']]);
      expect(bs).toMatchObject({ totalUnclassified: 100, difference: 0 });
    });

    it('without the opening it shows the year\'s movements and still balances', () => {
      const bs = balanceSheet(books, false);
      expect(bs).toMatchObject({ totalAssets: 1252, totalLiabilities: 652, currentPnl: 600, earlierPnl: 0, difference: 0 });
    });

    it('a ledger posted one-sided shows as the difference', () => {
      expect(balanceSheetCheck(balanceSheet([...books, S('ODD', 'ASSET', 0, 0, 10, 0)]))).toMatchObject({ pass: false, difference: 10 });
    });
  });

  describe('GST summary', () => {
    const roles = { cgstOut: 'co', sgstOut: 'so', igstOut: 'io', cgstIn: 'ci', sgstIn: 'si', igstIn: null };
    const rows = gstSummary([
      { month: '2026-07', branchId: 'b1', ledgerId: 'co', debit: 0, credit: 90 },
      { month: '2026-07', branchId: 'b1', ledgerId: 'so', debit: 0, credit: 90 },
      { month: '2026-07', branchId: 'b1', ledgerId: 'ci', debit: 36, credit: 0 },
      { month: '2026-07', branchId: 'b1', ledgerId: 'si', debit: 36, credit: 0 },
      // A credit note in August lowers the output tax; another branch has its own GSTIN.
      { month: '2026-08', branchId: 'b1', ledgerId: 'co', debit: 9, credit: 0 },
      { month: '2026-08', branchId: 'b2', ledgerId: 'io', debit: 0, credit: 180 },
      { month: '2026-08', branchId: 'b2', ledgerId: 'not-gst', debit: 0, credit: 1000 },
    ], roles, (id) => (id === 'b1' ? '24AAACS1234F1Z5' : null));

    it('output at credit less debit, input at debit less credit, net payable by month and GSTIN', () => {
      expect(rows.map((r) => [r.month, r.gstin, r.output, r.input, r.net])).toEqual([
        ['2026-07', '24AAACS1234F1Z5', 180, 72, 108],
        ['2026-08', null, 180, 0, 180],
        ['2026-08', '24AAACS1234F1Z5', -9, 0, -9],
      ]);
      expect(gstSummaryTotals(rows)).toMatchObject({ cgstOut: 81, sgstOut: 90, igstOut: 180, output: 351, input: 72, net: 279 });
    });

    it('has no taxable value of its own: a journal to a GST ledger carries tax and no document', () => {
      expect(rows.every((r) => r.taxableOut === 0 && r.taxableIn === 0)).toBe(true);
      expect(gstSummaryTotals(rows)).toMatchObject({ taxableOut: 0, taxableIn: 0 });
    });

    describe('taxable value beside the tax', () => {
      const lines = [{ qty: 10, listRate: 100, gstRate: 18 }, { qty: 2, listRate: 50, gstRate: 18, taxCategory: 'EXEMPT' }, { qty: 1, listRate: 1000, discPct: 10, gstRate: 5 }];
      it('is the lines of a document through the shared line-tax rule: exempt lines are left out, a discount lowers it, the state changes the tax and not the value', () => {
        expect(documentTaxable(lines, true)).toBe(1900); // 1000 + 900 (1000 less 10 %); the 100 of exempt goods carries no tax
        expect(documentTaxable(lines, false)).toBe(1900);
        expect(documentTaxable([], true)).toBe(0);
        expect(documentTaxable([{ qty: 3, listRate: 33.33, gstRate: 12 }], true)).toBe(99.99);
      });

      it('sits next to the tax by month and GSTIN; a credit or debit note takes value off; a month with documents and no tax still shows', () => {
        const ledger = [
          { month: '2026-07', branchId: 'b1', ledgerId: 'co', debit: 0, credit: 90 },
          { month: '2026-07', branchId: 'b1', ledgerId: 'so', debit: 0, credit: 90 },
          { month: '2026-07', branchId: 'b1', ledgerId: 'ci', debit: 36, credit: 0 },
          { month: '2026-07', branchId: 'b1', ledgerId: 'si', debit: 36, credit: 0 },
          { month: '2026-08', branchId: 'b1', ledgerId: 'co', debit: 9, credit: 0 }, // a credit note's tax
        ];
        const taxable = [
          { month: '2026-07', branchId: 'b1', side: 'OUT' as const, taxable: 600 },
          { month: '2026-07', branchId: 'b1', side: 'OUT' as const, taxable: 400 }, // two invoices
          { month: '2026-07', branchId: 'b1', side: 'IN' as const, taxable: 400 },
          { month: '2026-08', branchId: 'b1', side: 'OUT' as const, taxable: -100 }, // the credit note
          { month: '2026-09', branchId: 'b1', side: 'OUT' as const, taxable: 500 }, // nil-rated sales: value, no tax
        ];
        const shown = gstSummary(ledger, roles, () => '24AAACS1234F1Z5', taxable);
        expect(shown.map((r) => [r.month, r.taxableOut, r.output, r.taxableIn, r.input])).toEqual([
          ['2026-07', 1000, 180, 400, 72],
          ['2026-08', -100, -9, 0, 0],
          ['2026-09', 500, 0, 0, 0],
        ]);
        expect(gstSummaryTotals(shown)).toMatchObject({ taxableOut: 1400, taxableIn: 400, output: 171, input: 72, net: 99 });
      });
    });
  });

  describe('party ledgers equal their open items', () => {
    const none = { receivable: 0, payable: 0, receiptsOnAccount: 0, paymentsOnAccount: 0, debitNotesOpen: 0, creditNotesOpen: 0 };
    it('the expected balance from open bills and money on account', () => {
      expect(partyExpectedBalance({ ...none, receivable: 1180, receiptsOnAccount: 200, creditNotesOpen: 100 })).toBe(880);
      expect(partyExpectedBalance({ ...none, payable: 472, paymentsOnAccount: 72, debitNotesOpen: 50 })).toBe(-350);
    });
    it('passes when every party agrees and lists each party that does not', () => {
      const parties = [
        { partyId: 'a', partyCode: 'C-A', partyName: 'Sample A', ledgerBalance: 180, open: { ...none, receivable: 180 } },
        { partyId: 'b', partyCode: 'V-B', partyName: 'Sample B', ledgerBalance: -472, open: { ...none, payable: 472 } },
        { partyId: 'c', partyCode: 'C-C', partyName: 'Sample C', ledgerBalance: -300, open: { ...none, receiptsOnAccount: 300 } },
      ];
      expect(partyOpenItemsCheck(parties)).toMatchObject({ key: 'PARTY_OPEN_ITEMS', pass: true, left: -592, right: -592, difference: 0, details: [] });
      const bad = partyOpenItemsCheck([...parties, { partyId: 'd', partyCode: 'C-D', partyName: 'Sample D', ledgerBalance: 50, open: none }]);
      expect(bad).toMatchObject({ pass: false, difference: 50 });
      expect(bad.details).toEqual([{ partyId: 'd', partyCode: 'C-D', partyName: 'Sample D', ledgerBalance: 50, openItems: 0, difference: 50 }]);
    });
  });

  describe('permission keys', () => {
    const keys = ['trial_balance', 'day_book', 'cash_bank_book', 'profit_loss', 'balance_sheet', 'gst_summary'].flatMap((r) => [`acc.${r}.view`, `acc.${r}.export`, `acc.${r}.print`]);
    it('every 4c-2 key is in the catalog and held by Admin and Accounts; the owner reads the statements; others do not', () => {
      for (const k of [...keys, 'acc.books_check.view']) expect(ALL_PERMISSIONS).toContain(k);
      expect(defaultRolePermissions('admin')).toEqual(expect.arrayContaining([...keys, 'acc.books_check.view']));
      expect(defaultRolePermissions('accounts')).toEqual(expect.arrayContaining([...keys, 'acc.books_check.view']));
      expect(defaultRolePermissions('owner')).toEqual(expect.arrayContaining(['acc.trial_balance.view', 'acc.profit_loss.view', 'acc.balance_sheet.view', 'acc.gst_summary.view', 'acc.books_check.view']));
      expect(defaultRolePermissions('owner')).not.toContain('acc.day_book.view');
      expect(defaultRolePermissions('sales')).not.toContain('acc.trial_balance.view');
      expect(ALL_PERMISSIONS).not.toContain('acc.books_check.export');
    });
  });
});
