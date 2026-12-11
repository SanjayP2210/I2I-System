import { describe, expect, it } from 'vitest';
import { emptyOpeningForm, hidesCost, openingActions, openingBody } from './openingStockForm';

const user = (permissions: string[], hiddenFields: string[] = []) => ({ permissions, hiddenFields });

describe('opening stock form', () => {
  it('sends complete lines only, with a blank rate left to the server', () => {
    const f = emptyOpeningForm('2026-04-01');
    f.lines = [
      { itemId: 'i1', godownId: 'g1', locationId: '', stockType: 'FRESH', qty: '5', rate: '' },
      { itemId: 'i2', godownId: 'g1', locationId: 'l1', stockType: 'QC_HOLD', qty: '2', rate: '75.5' },
      { itemId: '', godownId: 'g1', locationId: '', stockType: 'FRESH', qty: '3', rate: '1' },
      { itemId: 'i3', godownId: 'g1', locationId: '', stockType: 'FRESH', qty: '0', rate: '1' },
    ];
    expect(openingBody(f, false, 3)).toEqual({
      docDate: '2026-04-01', rowVersion: 3,
      lines: [
        { itemId: 'i1', godownId: 'g1', locationId: null, stockType: 'FRESH', qty: 5 },
        { itemId: 'i2', godownId: 'g1', locationId: 'l1', stockType: 'QC_HOLD', qty: 2, rate: 75.5 },
      ],
    });
  });

  it('never sends a rate for a role that hides the purchase rate', () => {
    const f = emptyOpeningForm('2026-04-01');
    f.lines = [{ itemId: 'i1', godownId: 'g1', locationId: '', stockType: 'FRESH', qty: '1', rate: '99' }];
    expect(openingBody(f, true).lines[0]).not.toHaveProperty('rate');
    expect(hidesCost(user([], ['purchase_rate']))).toBe(true);
    expect(hidesCost(user([]))).toBe(false);
  });

  it('shows the actions the status and the user allow', () => {
    const stores = user(['sto.opening_stock.view', 'sto.opening_stock.edit']);
    const head = user(['sto.opening_stock.approve', 'sto.opening_stock.cancel']);
    expect(openingActions(stores, 'DR')).toEqual(['submit']);
    expect(openingActions(stores, 'SB')).toEqual([]);
    expect(openingActions(head, 'SB')).toEqual(['approve', 'reject', 'cancel']);
    expect(openingActions(head, 'AU')).toEqual(['cancel']);
    expect(openingActions(head, 'CN')).toEqual([]);
  });
});
