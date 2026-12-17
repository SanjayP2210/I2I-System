import {
  ALL_PERMISSIONS, DEFAULT_SERIES, DEFAULT_SETTINGS, defaultRolePermissions, issueCost, isUsableStock, locationParentRefusal, openingStockActionRefusal,
  STANDARD_VOUCHER_TYPES, StockMove, valuate, VOUCHER, withoutReversed,
} from '@erp/shared';
import { StockLedgerService } from './stock-ledger.service';

const mv = (id: string, qtyIn: number, qtyOut: number, rate: number, reversesId?: string): StockMove => ({ id, qtyIn, qtyOut, rate, reversesId });

describe('stock valuation', () => {
  // Invented sample: 10 at 100, 10 at 130, then 15 out.
  const moves = [mv('a', 10, 0, 100), mv('b', 10, 0, 130)];

  it('FIFO takes issues from the oldest receipts', () => {
    expect(issueCost('FIFO', moves, 15)).toEqual({ rate: 110, value: 1650 }); // 10 x 100 + 5 x 130
    const after = [...moves, mv('c', 0, 15, 110)];
    expect(valuate('FIFO', after)).toEqual({ qty: 5, value: 650, rate: 130 });
  });

  it('weighted average issues at the running average and receipts move it', () => {
    expect(issueCost('WEIGHTED_AVG', moves, 15)).toEqual({ rate: 115, value: 1725 });
    const after = [...moves, mv('c', 0, 15, 115), mv('d', 5, 0, 145)];
    expect(valuate('WEIGHTED_AVG', after)).toEqual({ qty: 10, value: 1300, rate: 130 }); // 5 x 115 + 5 x 145
  });

  it('a reversing row and the row it reverses drop out of valuation', () => {
    const rev = [mv('a', 10, 0, 100), mv('b', 10, 0, 130), mv('r', 0, 10, 100, 'a')];
    expect(withoutReversed(rev).map((m) => m.id)).toEqual(['b']);
    expect(valuate('FIFO', rev)).toEqual({ qty: 10, value: 1300, rate: 130 });
    expect(valuate('WEIGHTED_AVG', rev)).toEqual({ qty: 10, value: 1300, rate: 130 });
  });

  it('stock below zero is owed at the last rate and settled by the next receipt (FIFO)', () => {
    const neg = [mv('a', 5, 0, 100), mv('b', 0, 8, 100)];
    expect(valuate('FIFO', neg)).toEqual({ qty: -3, value: -300, rate: 100 });
    expect(valuate('FIFO', [...neg, mv('c', 10, 0, 120)])).toEqual({ qty: 7, value: 840, rate: 120 });
  });

  it('no stock: zero quantity and value', () => {
    expect(valuate('FIFO', [])).toEqual({ qty: 0, value: 0, rate: 0 });
    expect(issueCost('WEIGHTED_AVG', [], 0)).toEqual({ rate: 0, value: 0 });
  });
});

describe('stock types and locations', () => {
  it('only fresh stock outside a rejected-stock location is usable', () => {
    expect(isUsableStock('FRESH', false)).toBe(true);
    expect(isUsableStock('FRESH', true)).toBe(false);
    expect(isUsableStock('QC_HOLD', false)).toBe(false);
    expect(isUsableStock('REJECTED', false)).toBe(false);
  });

  it('a location parent is in the same godown and never makes a loop', () => {
    expect(locationParentRefusal({ godownId: 'g1' }, null, [])).toBeNull();
    expect(locationParentRefusal({ godownId: 'g1' }, { id: 'p', godownId: 'g2' }, [])).toMatch(/same godown/);
    expect(locationParentRefusal({ id: 'x', godownId: 'g1' }, { id: 'x', godownId: 'g1' }, [])).toMatch(/itself/);
    expect(locationParentRefusal({ id: 'x', godownId: 'g1' }, { id: 'c', godownId: 'g1' }, ['x'])).toMatch(/itself/);
    expect(locationParentRefusal({ id: 'x', godownId: 'g1' }, { id: 'p', godownId: 'g1' }, ['root'])).toBeNull();
  });
});

describe('voucher types are data', () => {
  const effect = (code: string) => STANDARD_VOUCHER_TYPES.find((v) => v.code === code)?.stockEffect;

  it('seeds the standard stock voucher types with their stock effect (06 "Stock effect is data")', () => {
    for (const c of ['GRN', 'OS', 'IR', 'PR']) expect(effect(c)).toBe('1');
    for (const c of ['ISP', 'RGP', 'NGP', 'DC', 'SI']) expect(effect(c)).toBe('-1');
    expect(effect('AD')).toBe('ADJ');
    expect(effect('RJC')).toBe('0');
    expect(effect('SSI')).toBe('0');
  });

  it('every standard series exists and the documents post through seeded codes', () => {
    for (const v of STANDARD_VOUCHER_TYPES) if (v.seriesCode) expect(DEFAULT_SERIES[v.seriesCode]).toBeDefined();
    for (const code of Object.values(VOUCHER)) expect(STANDARD_VOUCHER_TYPES.some((v) => v.code === code)).toBe(true);
  });

  it('new keys are in the catalog; Stores works with locations and opening stock but does not approve it', () => {
    for (const k of ['sys.voucher_type.view', 'sto.location.create', 'sto.opening_stock.approve', 'sto.opening_stock.cancel']) expect(ALL_PERMISSIONS).toContain(k);
    const stores = defaultRolePermissions('stores');
    expect(stores).toEqual(expect.arrayContaining(['sto.location.create', 'sto.opening_stock.create', 'sto.opening_stock.edit', 'sys.voucher_type.view']));
    expect(stores).not.toContain('sto.opening_stock.approve');
    expect(stores).not.toContain('sys.voucher_type.edit');
  });

  it('negative stock is off by default', () => {
    expect(DEFAULT_SETTINGS.allowNegativeStock).toBe(false);
  });
});

describe('opening stock actions', () => {
  it('drafts are edited and submitted, submitted ones approved, posted ones only cancelled', () => {
    expect(openingStockActionRefusal('DR', 'submit')).toBeNull();
    expect(openingStockActionRefusal('SB', 'approve')).toBeNull();
    expect(openingStockActionRefusal('AU', 'edit')).toMatch(/only a draft/);
    expect(openingStockActionRefusal('DR', 'approve')).toMatch(/only a submitted/);
    expect(openingStockActionRefusal('AU', 'cancel')).toBeNull();
    expect(openingStockActionRefusal('CN', 'cancel')).toMatch(/already/);
  });
});

/** A fake transaction: the voucher type, the ledger rows written so far, and settings. */
function fakeTx(effect: string, method: 'FIFO' | 'WEIGHTED_AVG' = 'FIFO') {
  const rows: any[] = [];
  let seq = 0;
  const tx: any = {
    $queryRaw: jest.fn().mockResolvedValue([]),
    tenant: { findUniqueOrThrow: jest.fn().mockResolvedValue({ settings: { stockValuation: method } }) },
    voucherType: { findFirst: jest.fn().mockResolvedValue({ id: 'vt', code: 'X', name: 'X', stockEffect: effect, isActive: true }) },
    auditLog: { create: jest.fn().mockResolvedValue({ id: 'a' }) },
    financialYear: { findMany: jest.fn().mockResolvedValue([]) }, // no closed year (6a)
    location: { findMany: jest.fn().mockResolvedValue([]) },
    stockLedger: {
      create: jest.fn(async ({ data }) => { const r = { id: `r${++seq}`, seq, ...data }; rows.push(r); return r; }),
      findMany: jest.fn(async ({ where }) => rows.filter((r) => r.itemId === where.itemId).map((r) => ({ id: r.id, qtyIn: r.qtyIn, qtyOut: r.qtyOut, rate: r.rate, reversesId: r.reversesId ?? null }))),
      groupBy: jest.fn(async () => {
        const m = new Map<string, any>();
        for (const r of rows) {
          const k = [r.itemId, r.godownId, r.locationId, r.stockType].join('|');
          const g = m.get(k) ?? { itemId: r.itemId, godownId: r.godownId, locationId: r.locationId, stockType: r.stockType, _sum: { qtyIn: 0, qtyOut: 0 } };
          g._sum.qtyIn += Number(r.qtyIn); g._sum.qtyOut += Number(r.qtyOut);
          m.set(k, g);
        }
        return [...m.values()];
      }),
    },
  };
  return { tx, rows };
}

describe('StockLedgerService posting and balances', () => {
  const u: any = { tenantId: 't1', userId: 'u1', hiddenFields: [] };
  const audit: any = { log: jest.fn().mockResolvedValue({ id: 'a' }) };
  const base = { branchId: 'b1', fyCode: '2627', txnDate: new Date('2026-04-01'), voucherCode: 'X', docType: 'test', docId: 'd1', docNo: 'N1' };

  it('a +1 voucher posts receipts at their rate', async () => {
    const { tx, rows } = fakeTx('1');
    const svc = new StockLedgerService(tx, audit);
    await svc.post(tx, u, { ...base, lines: [{ itemId: 'i1', godownId: 'g1', qty: 10, rate: 100 }] });
    expect(rows).toEqual([expect.objectContaining({ qtyIn: 10, qtyOut: 0, rate: 100, value: 1000, stockType: 'FRESH' })]);
  });

  it('a -1 voucher posts issues at the FIFO cost; a 0 voucher posts nothing', async () => {
    const { tx, rows } = fakeTx('1');
    const svc = new StockLedgerService(tx, audit);
    await svc.post(tx, u, { ...base, lines: [{ itemId: 'i1', godownId: 'g1', qty: 10, rate: 100 }, { itemId: 'i1', godownId: 'g1', qty: 10, rate: 130 }] });
    tx.voucherType.findFirst.mockResolvedValue({ id: 'vt2', code: 'DC', name: 'DC', stockEffect: '-1', isActive: true });
    await svc.post(tx, u, { ...base, docId: 'd2', lines: [{ itemId: 'i1', godownId: 'g1', qty: 15, rate: 999 }] });
    expect(rows[2]).toEqual(expect.objectContaining({ qtyIn: 0, qtyOut: 15, rate: 110, value: 1650 }));
    tx.voucherType.findFirst.mockResolvedValue({ id: 'vt3', code: 'RJC', name: 'RJC', stockEffect: '0', isActive: true });
    expect(await svc.post(tx, u, { ...base, docId: 'd3', lines: [{ itemId: 'i1', godownId: 'g1', qty: 1 }] })).toEqual([]);
    expect(rows).toHaveLength(3);
  });

  it('an adjusting voucher needs each line\'s direction', async () => {
    const { tx } = fakeTx('ADJ');
    const svc = new StockLedgerService(tx, audit);
    await expect(svc.post(tx, u, { ...base, lines: [{ itemId: 'i1', godownId: 'g1', qty: 1 }] })).rejects.toMatchObject({ response: { code: 'DIRECTION_REQUIRED' } });
  });

  it('balances group by item, godown, location and stock type; QC hold stock is not usable', async () => {
    const { tx } = fakeTx('1');
    const svc = new StockLedgerService(tx, audit);
    await svc.post(tx, u, { ...base, lines: [
      { itemId: 'i1', godownId: 'g1', qty: 4, rate: 10 }, { itemId: 'i1', godownId: 'g1', qty: 6, rate: 10, stockType: 'QC_HOLD' },
      { itemId: 'i1', godownId: 'g1', qty: 2, rate: 10 },
    ] });
    const bal = await svc.balances('t1', 'b1', {}, tx);
    expect(bal).toEqual(expect.arrayContaining([
      expect.objectContaining({ stockType: 'FRESH', qty: 6, usable: true }),
      expect.objectContaining({ stockType: 'QC_HOLD', qty: 6, usable: false }),
    ]));
  });

  it('an inactive voucher type refuses to post', async () => {
    const { tx } = fakeTx('1');
    tx.voucherType.findFirst.mockResolvedValue({ id: 'vt', code: 'OS', name: 'Opening stock', stockEffect: '1', isActive: false });
    const svc = new StockLedgerService(tx, audit);
    await expect(svc.post(tx, u, { ...base, lines: [{ itemId: 'i1', godownId: 'g1', qty: 1 }] })).rejects.toMatchObject({ response: { code: 'VOUCHER_TYPE_INACTIVE' } });
  });
});
