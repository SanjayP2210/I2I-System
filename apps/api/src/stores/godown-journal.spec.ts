import {
  ALL_PERMISSIONS, blocksRestorable, blockUse, defaultDispatchGodown, defaultRolePermissions, journalTotals, STANDARD_VOUCHER_TYPES, STOCK_JOURNAL_DOC,
  stockJournalActionRefusal, VOUCHER, withRunningBalance,
} from '@erp/shared';
import { StockLedgerService } from './stock-ledger.service';

/** Phase 3a-2 rules: dispatch godown, block use and restore, stock journal, item ledger balance. Invented sample data. */
describe('dispatch godown rules', () => {
  const g = (id: string, code: string, isActive = true) => ({ id, code, isActive });

  it('a line starts with the branch main godown, else the first active godown by code', () => {
    expect(defaultDispatchGodown('g2', [g('g1', 'A'), g('g2', 'B')])).toBe('g2');
    expect(defaultDispatchGodown(null, [g('g2', 'B'), g('g1', 'A')])).toBe('g1');
    expect(defaultDispatchGodown('g2', [g('g1', 'A'), g('g2', 'B', false)])).toBe('g1'); // an inactive main godown is skipped
    expect(defaultDispatchGodown('gx', [])).toBeNull();
  });

  it('a dispatch uses blocks oldest first; the last one may be used in part', () => {
    expect(blockUse([{ id: 'a', qty: 3 }, { id: 'b', qty: 4 }], 5)).toEqual([{ id: 'a', used: 3 }, { id: 'b', used: 2 }]);
    expect(blockUse([{ id: 'a', qty: 3 }], 10)).toEqual([{ id: 'a', used: 3 }]);
    expect(blockUse([{ id: 'a', qty: 3 }, { id: 'b', qty: 4 }], 2)).toEqual([{ id: 'a', used: 2 }, { id: 'b', used: 0 }]);
  });

  it('a cancelled dispatch blocks again only for an order that may hold blocks', () => {
    expect(blocksRestorable('A')).toBe(true);
    expect(blocksRestorable('PE')).toBe(true);
    expect(blocksRestorable('H')).toBe(false);
    expect(blocksRestorable('X')).toBe(false);
  });
});

describe('stock journal rules', () => {
  it('posts through the adjusting voucher type AD', () => {
    expect(STOCK_JOURNAL_DOC.voucher).toBe(VOUCHER.STOCK_JOURNAL);
    expect(STANDARD_VOUCHER_TYPES.find((v) => v.code === 'AD')).toMatchObject({ stockEffect: 'ADJ', docType: 'sto.stock_journal' });
  });

  it('totals: quantity in, quantity out and the value moved either way', () => {
    expect(journalTotals([{ direction: 1, qty: 10, value: 500 }, { direction: -1, qty: 1.5, value: 150 }, { direction: 1, qty: 2, value: 0 }]))
      .toEqual({ totalIn: 12, totalOut: 1.5, totalValue: 650 });
  });

  it('status rules follow opening stock, with the journal\'s name', () => {
    expect(stockJournalActionRefusal('DR', 'submit')).toBeNull();
    expect(stockJournalActionRefusal('SB', 'edit')).toMatch(/^Stock journal is Submitted/);
    expect(stockJournalActionRefusal('AU', 'cancel')).toBeNull();
    expect(stockJournalActionRefusal('CN', 'cancel')).toMatch(/already/);
  });

  it('permission keys: Admin has them all; Stores works on journals but does not approve or cancel them', () => {
    const keys = ALL_PERMISSIONS.filter((k) => k.startsWith('sto.stock_journal.'));
    expect(keys.sort()).toEqual(['approve', 'cancel', 'create', 'edit', 'export', 'print', 'view'].map((a) => `sto.stock_journal.${a}`));
    expect(defaultRolePermissions('admin')).toEqual(expect.arrayContaining(keys));
    const stores = defaultRolePermissions('stores');
    expect(stores).toEqual(expect.arrayContaining(['sto.stock_journal.view', 'sto.stock_journal.create', 'sto.stock_journal.edit']));
    expect(stores).not.toContain('sto.stock_journal.approve');
    expect(stores).not.toContain('sto.stock_journal.cancel');
  });
});

describe('item ledger balance', () => {
  it('each row carries the balance after it, from the opening balance', () => {
    const rows = withRunningBalance([{ qtyIn: 5, qtyOut: 0 }, { qtyIn: 0, qtyOut: 2 }, { qtyIn: 0.5, qtyOut: 0 }], 10);
    expect(rows.map((r) => r.balance)).toEqual([15, 13, 13.5]);
    expect(withRunningBalance([], 3)).toEqual([]);
  });
});

describe('StockLedgerService godown checks and block restore', () => {
  const u: any = { tenantId: 't1', userId: 'u1', hiddenFields: [] };
  const audit: any = { log: jest.fn().mockResolvedValue({ id: 'a' }) };

  it('a dispatch place must be a godown of the branch and a usable location in it', async () => {
    const db: any = {
      godown: { findFirst: jest.fn(async ({ where }) => ({ g1: { id: 'g1', code: 'A', branchId: 'b1', isActive: true }, g2: { id: 'g2', code: 'F', branchId: 'b2', isActive: true } } as any)[where.id] ?? null) },
      location: { findFirst: jest.fn(async ({ where }) => ({ l1: { id: 'l1', code: 'R', godownId: 'g1', isActive: true, isRejected: true }, l2: { id: 'l2', code: 'S', godownId: 'g9', isActive: true, isRejected: false } } as any)[where.id] ?? null) },
    };
    const svc = new StockLedgerService(db, audit);
    await expect(svc.assertPlace(db, 't1', 'b1', 'g2', null, 'Line 1')).rejects.toMatchObject({ response: { code: 'GODOWN_NOT_IN_BRANCH' } });
    await expect(svc.assertPlace(db, 't1', 'b1', 'g1', 'l2', 'Line 1')).rejects.toMatchObject({ response: { code: 'LOCATION_NOT_IN_GODOWN' } });
    await expect(svc.assertPlace(db, 't1', 'b1', 'g1', 'l1', 'Line 1', true)).rejects.toMatchObject({ response: { code: 'LOCATION_REJECTED' } });
    await expect(svc.assertPlace(db, 't1', 'b1', 'g1', 'l1', 'Line 1')).resolves.toMatchObject({ location: { id: 'l1' } }); // a journal may use it
    await expect(svc.assertPlace(db, 't1', 'b1', 'gx', null, 'Line 1')).rejects.toThrow(/godown not found/);
  });

  it('restores the used quantity line by line, once, and skips a held order', async () => {
    const used = [
      { id: 'k1', orderId: 'o1', lineId: 'L1', itemId: 'i1', usedQty: 2, order: { status: 'A' } },
      { id: 'k2', orderId: 'o1', lineId: 'L1', itemId: 'i1', usedQty: 1, order: { status: 'A' } },
      { id: 'k3', orderId: 'o2', lineId: 'L2', itemId: 'i1', usedQty: 4, order: { status: 'H' } },
    ];
    const created: any[] = [];
    const tx: any = {
      stockBlock: {
        findMany: jest.fn().mockResolvedValueOnce(used).mockResolvedValueOnce([]),
        updateMany: jest.fn().mockResolvedValue({ count: 3 }),
        create: jest.fn(async ({ data }) => { created.push(data); return { id: `n${created.length}`, ...data }; }),
      },
    };
    const svc = new StockLedgerService(tx, audit);
    const made = await svc.restoreBlocks(tx, u, 'dis.challan', 'd1', 'Challan cancelled');
    expect(made).toHaveLength(1);
    expect(created).toEqual([expect.objectContaining({ orderId: 'o1', lineId: 'L1', qty: 3 })]);
    expect(tx.stockBlock.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { in: ['k1', 'k2', 'k3'] }, tenantId: 't1' }, data: expect.objectContaining({ restoredAt: expect.any(Date) }) }));
    expect(tx.stockBlock.findMany.mock.calls[0][0].where).toMatchObject({ tenantId: 't1', usedDocType: 'dis.challan', usedDocId: 'd1', restoredAt: null });
    expect(await svc.restoreBlocks(tx, u, 'dis.challan', 'd1', 'again')).toEqual([]); // once only
  });
});
