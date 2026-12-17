import {
  ADJUSTMENT_DOC_TYPES, ALL_PERMISSIONS, carryProof, CloseCheck, closeRefusal, closingJournal, closingStock, closingStockLines, closingStockProblem, defaultRolePermissions, LedgerSums, outstandingAtClose, StockMove, voucherRefusal,
  yearActionRefusal, yearLockRefusal,
} from '@erp/shared';
import { assertYearTakes, PENDING_STATUSES, yearScope } from '../common/year-scope';

/** Phase 6a year-end rules (packages/shared year-end.ts) and the year scope of pending documents, with invented amounts. */
const S = (code: string, group: string, earlier: number, opening: number, debit: number, credit: number): LedgerSums => ({ ledgerId: code, code, name: code, group, earlier, opening, debit, credit });

describe('Year-end closing (6a)', () => {
  describe('the year lock', () => {
    it('a hard-closed year takes nothing, a soft-closed one only adjustments', () => {
      expect(yearLockRefusal('2526', 'OPEN', false)).toBeNull();
      expect(yearLockRefusal('2526', 'SOFT', true)).toBeNull();
      expect(yearLockRefusal('2526', 'SOFT', false)?.code).toBe('YEAR_SOFT_CLOSED');
      expect(yearLockRefusal('2526', 'HARD', true)?.code).toBe('YEAR_HARD_CLOSED');
      expect(ADJUSTMENT_DOC_TYPES).toEqual(['acc.journal', 'sto.stock_journal', 'acc.year_close']);
    });

    it('assertYearTakes refuses by the state of every closed year the row touches', async () => {
      const db = (years: object[]) => ({ financialYear: { findMany: async () => years } }) as never;
      await expect(assertYearTakes(db([]), 't', '2526', new Date(), 'acc.receipt')).resolves.toBeUndefined();
      await expect(assertYearTakes(db([{ code: '2526', closeState: 'SOFT' }]), 't', '2526', null, 'acc.journal')).resolves.toBeUndefined();
      await expect(assertYearTakes(db([{ code: '2526', closeState: 'SOFT' }]), 't', '2526', null, 'acc.receipt')).rejects.toMatchObject({ response: { code: 'YEAR_SOFT_CLOSED' } });
      await expect(assertYearTakes(db([{ code: '2526', closeState: 'HARD' }]), 't', '2627', new Date(), 'acc.journal')).rejects.toMatchObject({ response: { code: 'YEAR_HARD_CLOSED' } });
    });

    it('steps follow the state', () => {
      expect(yearActionRefusal('2526', 'OPEN', 'soft')).toBeNull();
      expect(yearActionRefusal('2526', 'SOFT', 'soft')?.code).toBe('INVALID_STATUS');
      expect(yearActionRefusal('2526', 'OPEN', 'hard')?.code).toBe('INVALID_STATUS');
      expect(yearActionRefusal('2526', 'SOFT', 'hard')).toBeNull();
      expect(yearActionRefusal('2526', 'HARD', 'reject')?.code).toBe('INVALID_STATUS');
      expect(yearActionRefusal('2526', 'HARD', 'reopen')).toBeNull();
      expect(yearActionRefusal('2526', 'OPEN', 'reopen')?.code).toBe('INVALID_STATUS');
    });
  });

  describe('pre-close checks', () => {
    const check = (level: CloseCheck['level'], pass: boolean): CloseCheck => ({ code: level, label: level, level, pass, count: 0, message: `${level} open`, details: [] });
    it('a blocker stops the close; a warning must be acknowledged; information never stops it', () => {
      expect(closeRefusal([check('BLOCK', true), check('WARN', true), check('INFO', false)], false)).toBeNull();
      expect(closeRefusal([check('BLOCK', false), check('WARN', false)], true)?.code).toBe('CLOSE_BLOCKED');
      expect(closeRefusal([check('WARN', false)], false)?.code).toBe('WARNINGS_NOT_ACKNOWLEDGED');
      expect(closeRefusal([check('WARN', false)], true)).toBeNull();
    });
  });

  describe('closing journal', () => {
    it('brings every income and expense ledger to zero and moves the profit to reserves, balanced', () => {
      const j = closingJournal([S('SALES', 'INCOME', 0, 0, 100, 2100), S('PURCHASE', 'EXPENSE', 0, 0, 1200, 0), S('CASH', 'ASSET', 0, 0, 900, 0), S('IDLE', 'INCOME', 0, 0, 5, 5)], 'RES');
      expect(j).toMatchObject({ income: 2000, expense: 1200, result: 800 });
      expect(j.lines).toEqual([{ ledgerId: 'PURCHASE', debit: 0, credit: 1200 }, { ledgerId: 'SALES', debit: 2000, credit: 0 }, { ledgerId: 'RES', debit: 0, credit: 800 }]);
      expect(voucherRefusal(j.lines)).toBeNull();
    });

    it('a loss debits reserves; earlier years not closed yet go along; nothing to move makes no lines', () => {
      const loss = closingJournal([S('SALES', 'INCOME', -50, 0, 0, 100), S('RENT', 'EXPENSE', 0, 0, 400.5, 0)], 'RES');
      expect(loss.result).toBe(-250.5);
      expect(loss.lines.at(-1)).toEqual({ ledgerId: 'RES', debit: 250.5, credit: 0 });
      expect(voucherRefusal(loss.lines)).toBeNull();
      expect(closingJournal([S('CASH', 'ASSET', 10, 0, 0, 0)], 'RES').lines).toEqual([]);
      // Income equal to expenses: the ledgers are still cleared, with nothing for reserves.
      const even = closingJournal([S('SALES', 'INCOME', 0, 0, 0, 10), S('RENT', 'EXPENSE', 0, 0, 10, 0)], 'RES');
      expect(even.lines).toHaveLength(2);
      expect(voucherRefusal(even.lines)).toBeNull();
    });
  });

  describe('closing stock', () => {
    const m = (id: string, qtyIn: number, qtyOut: number, rate: number, godownId = 'G1', stockType = 'FRESH', reversesId?: string): StockMove & { godownId: string; locationId: string | null; stockType: string } =>
      ({ id, qtyIn, qtyOut, rate, godownId, locationId: null, stockType, reversesId });
    const moves = [m('1', 10, 0, 100), m('2', 10, 0, 130, 'G2'), m('3', 0, 4, 100), m('4', 3, 0, 130, 'G1', 'QC_HOLD')];

    it('FIFO: keeps the layers, oldest first, and the parts add up to the whole value', () => {
      const c = closingStock('FIFO', moves);
      expect(c.qty).toBe(19);
      expect(c.value).toBe(6 * 100 + 13 * 130);
      expect(c.layers).toEqual([{ qty: 6, rate: 100 }, { qty: 10, rate: 130 }, { qty: 3, rate: 130 }]);
      expect(c.buckets.map((b) => [b.godownId, b.stockType, b.qty])).toEqual([['G2', 'FRESH', 10], ['G1', 'FRESH', 6], ['G1', 'QC_HOLD', 3]]);
      expect(Math.round(c.buckets.reduce((s, b) => s + b.value, 0) * 100) / 100).toBe(c.value);
    });

    it('weighted average: the average rate on every part; a reversed row does not count', () => {
      const c = closingStock('WEIGHTED_AVG', [m('1', 10, 0, 100), m('2', 10, 0, 200), m('3', 5, 0, 999), m('4', 0, 5, 999, 'G1', 'FRESH', '3')]);
      expect(c).toMatchObject({ qty: 20, value: 3000, rate: 150 });
      expect(c.buckets).toEqual([{ godownId: 'G1', locationId: null, stockType: 'FRESH', qty: 20, rate: 150, value: 3000 }]);
    });
  });

  describe('the closing-stock journal', () => {
    it('debits the asset and credits profit and loss at the stock\'s value; its reversal swaps them; nil makes none', () => {
      expect(closingStockLines(2290, 'ASSET', 'PNL')).toEqual([{ ledgerId: 'ASSET', debit: 2290, credit: 0 }, { ledgerId: 'PNL', debit: 0, credit: 2290 }]);
      expect(closingStockLines(2290, 'ASSET', 'PNL', true)).toEqual([{ ledgerId: 'PNL', debit: 2290, credit: 0 }, { ledgerId: 'ASSET', debit: 0, credit: 2290 }]);
      expect(closingStockLines(-10.5, 'ASSET', 'PNL')).toEqual([{ ledgerId: 'PNL', debit: 10.5, credit: 0 }, { ledgerId: 'ASSET', debit: 0, credit: 10.5 }]);
      expect(closingStockLines(0, 'ASSET', 'PNL')).toEqual([]);
      for (const v of [2290, -10.5]) expect(voucherRefusal(closingStockLines(v, 'A', 'P'))).toBeNull();
    });

    it('is done only when approved and the books hold the stock\'s value', () => {
      const j = (status: 'DR' | 'SB' | 'AU' | 'RJ', amount = 100) => ({ status, amount });
      expect(closingStockProblem({ value: 100, booked: 100, journal: j('AU') })).toBeNull();
      expect(closingStockProblem({ value: 0, booked: 0, journal: null })).toBeNull();
      expect(closingStockProblem({ value: 100, booked: 0, journal: null })).toContain('propose it');
      for (const s of ['DR', 'SB', 'RJ'] as const) expect(closingStockProblem({ value: 100, booked: 0, journal: j(s) })).toContain('approve it');
      expect(closingStockProblem({ value: 120, booked: 0, journal: j('DR') })).toContain('propose it again');
      expect(closingStockProblem({ value: 120, booked: 100, journal: j('AU') })).toContain('cancel the journal');
      expect(closingStockProblem({ value: 100, booked: 150, journal: j('AU') })).toContain('another amount');
      expect(closingStockProblem({ value: 0, booked: 50, journal: null })).toContain('another amount');
    });

    it('the closing journal then moves a profit that includes the closing stock', () => {
      const r = closingJournal([S('SALES', 'INCOME', 0, 0, 0, 1000), S('PURCHASE', 'EXPENSE', 0, 0, 310, 0), S('STOCK-CHANGE', 'INCOME', 0, 0, 0, 2290), S('CLOSING-STOCK', 'ASSET', 0, 0, 2290, 0)], 'RES');
      expect(r).toMatchObject({ income: 3290, expense: 310, result: 2980 });
    });
  });

  describe('open items at the close', () => {
    const end = '2026-03-31';
    const closed = '2026-06-10T10:00:00.000Z';
    const a = (amount: number, otherDate: string, allocatedAt: string, status = 'ACTIVE', releasedAt: string | null = null) => ({ amount, status, otherDate, allocatedAt, releasedAt });
    it('counts only what documents of the old year settled before the close', () => {
      expect(outstandingAtClose(1000, [], end, closed)).toBe(1000);
      expect(outstandingAtClose(1000, [a(400, '2026-03-20', '2026-03-21T00:00:00.000Z')], end, closed)).toBe(600);
      expect(outstandingAtClose(1000, [a(400, '2026-04-02', '2026-04-03T00:00:00.000Z')], end, closed)).toBe(1000); // a new-year receipt
      expect(outstandingAtClose(1000, [a(400, '2026-03-20', '2026-07-01T00:00:00.000Z')], end, closed)).toBe(1000); // an old advance used after the close
      expect(outstandingAtClose(1000, [a(400, '2026-03-20', '2026-03-21T00:00:00.000Z', 'RELEASED', '2026-07-01T00:00:00.000Z')], end, closed)).toBe(600); // released after the close
      expect(outstandingAtClose(1000, [a(400, '2026-03-20', '2026-03-21T00:00:00.000Z', 'RELEASED', '2026-04-01T00:00:00.000Z')], end, closed)).toBe(1000);
    });
  });

  describe('the proof', () => {
    it('agrees line by line; a changed, missing or extra line is a difference', () => {
      const rows = carryProof([{ key: 'a', amount: 10 }, { key: 'b', amount: 5, qty: 2 }, { key: 'c', amount: 1 }], [{ key: 'a', amount: 10 }, { key: 'b', amount: 5, qty: 3 }, { key: 'd', amount: 7 }]);
      expect(rows.map((r) => [r.key, r.match, r.difference])).toEqual([['a', true, 0], ['b', false, 0], ['c', false, -1], ['d', false, 7]]);
    });
  });

  describe('pending documents of a closed year', () => {
    const ctx = { tenantId: 't', branchId: 'b', branchCode: 'HO', fyCode: '2627', fyOpen: true };
    it('show in the working year only once their year was closed, and only while pending', () => {
      expect(yearScope(ctx, PENDING_STATUSES.order)).toEqual({ fyCode: '2627' });
      expect(yearScope({ ...ctx, carriedFy: ['2526'] }, PENDING_STATUSES.order)).toEqual({ fyCode: { in: ['2627', '2526'] }, NOT: { fyCode: { in: ['2526'] }, status: { notIn: ['B', 'A', 'H', 'PE'] } } });
    });
  });

  describe('permissions', () => {
    it('Accounts soft closes and exports; hard close and re-open stay with Admin; the Owner reads', () => {
      const keys = ALL_PERMISSIONS.filter((k) => k.startsWith('acc.year_close.'));
      expect(keys).toHaveLength(6);
      expect(keys.every((k) => defaultRolePermissions('admin').includes(k))).toBe(true);
      expect(defaultRolePermissions('accounts').filter((k) => k.startsWith('acc.year_close.'))).toEqual(['acc.year_close.view', 'acc.year_close.create', 'acc.year_close.export', 'acc.year_close.print']);
      expect(defaultRolePermissions('owner').filter((k) => k.startsWith('acc.year_close.'))).toEqual(['acc.year_close.view']);
    });
  });
});
