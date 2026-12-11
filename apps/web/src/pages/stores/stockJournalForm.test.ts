import { describe, expect, it } from 'vitest';
import { emptyJournalForm, emptyJournalLine, journalActions, journalBody, journalFormProblem } from './stockJournalForm';

const user = (permissions: string[]) => ({ permissions, hiddenFields: [] }) as never;

describe('stock journal form', () => {
  const form = {
    ...emptyJournalForm('2026-07-15'), adjustReason: ' Count difference ',
    lines: [
      { ...emptyJournalLine('g1', '1'), itemId: 'i1', qty: '10', rate: '50' },
      { ...emptyJournalLine('g1', '-1'), itemId: 'i2', qty: '2', rate: '999', remarks: ' broken ' },
      { ...emptyJournalLine('g1'), itemId: 'i3', qty: '0' }, // incomplete: left out
    ],
  };

  it('sends complete lines with their direction; a rate only with an increase', () => {
    expect(journalBody(form, false)).toEqual({
      docDate: '2026-07-15', adjustReason: 'Count difference',
      lines: [
        { itemId: 'i1', godownId: 'g1', locationId: null, stockType: 'FRESH', direction: 1, qty: 10, rate: 50 },
        { itemId: 'i2', godownId: 'g1', locationId: null, stockType: 'FRESH', direction: -1, qty: 2, remarks: 'broken' },
      ],
    });
  });

  it('sends no rate when the role hides the purchase rate', () => {
    expect(journalBody(form, true, 3).lines[0]).not.toHaveProperty('rate');
    expect(journalBody(form, true, 3).rowVersion).toBe(3);
  });

  it('needs a reason and one complete line', () => {
    expect(journalFormProblem({ ...form, adjustReason: ' ' })).toMatch(/why/);
    expect(journalFormProblem({ ...form, lines: [emptyJournalLine()] })).toMatch(/at least one line/);
    expect(journalFormProblem(form)).toBeNull();
  });

  it('actions follow the status and the permission keys', () => {
    expect(journalActions(user(['sto.stock_journal.edit']), 'DR')).toEqual(['submit']);
    expect(journalActions(user(['sto.stock_journal.approve']), 'SB')).toEqual(['approve', 'reject']);
    expect(journalActions(user(['sto.stock_journal.cancel']), 'AU')).toEqual(['cancel']);
    expect(journalActions(user([]), 'SB')).toEqual([]);
  });
});
