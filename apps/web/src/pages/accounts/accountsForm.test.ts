import { describe, expect, it } from 'vitest';
import {
  accActions, allocationLines, allocationProblem, allocationSplit, draftFromReceipt, emptyJournalForm, emptyJournalLine, emptyReceiptForm, journalBody,
  journalProblem, journalTotals, mappingBody, oldestFirstDraft, receiptBody, receiptProblem,
} from './accountsForm';
import type { OpenBill } from '@/lib/types';

const user = (permissions: string[]) => ({ permissions, hiddenFields: [] }) as never;
const bill = (id: string, dueDate: string, outstanding: number): OpenBill => ({
  id, docNo: `INV-${id}`, docDate: dueDate, dueDate, amount: String(outstanding), settledAmount: '0', outstanding: outstanding.toFixed(2), orderId: null,
});
// Listed newest first: the allocation still goes oldest first.
const bills = [bill('c', '2026-09-01', 500), bill('a', '2026-07-01', 1000), bill('b', '2026-08-01', 750)];

describe('receipt allocation', () => {
  it('prefills oldest first, part-paying the last bill, and keeps the rest as an advance', () => {
    expect(oldestFirstDraft(1500, bills)).toEqual({ a: '1000', b: '500' });
    expect(allocationSplit(1500, oldestFirstDraft(1500, bills))).toEqual({ allocated: 1500, remaining: 0 });
    const all = oldestFirstDraft(3000, bills);
    expect(all).toEqual({ a: '1000', b: '750', c: '500' });
    expect(allocationSplit(3000, all)).toEqual({ allocated: 2250, remaining: 750 });
  });

  it('sends only the amounts typed above zero', () => {
    expect(allocationLines({ a: '200.5', b: '', c: '0' })).toEqual([{ openItemId: 'a', amount: 200.5 }]);
  });

  it('refuses more than a bill owes and more than the receipt', () => {
    expect(allocationProblem(5000, { a: '1200' }, bills)).toMatch(/more than the 1000.00 still owed/);
    expect(allocationProblem(800, { a: '600', b: '300' }, bills)).toMatch(/more than the 800.00 available/);
    expect(allocationProblem(800, { a: '-5' }, bills)).toMatch(/above zero/);
    expect(allocationProblem(800, { a: '600' }, bills)).toBeNull();
  });

  it('needs the party, a bank or cash ledger and an amount', () => {
    const f = { ...emptyReceiptForm('2026-10-01'), partyId: 'p1', ledgerId: 'l1', amount: '1500' };
    expect(receiptProblem(f, {}, bills)).toBeNull();
    expect(receiptProblem({ ...f, partyId: '' }, {}, bills)).toMatch(/party/);
    expect(receiptProblem({ ...f, ledgerId: '' }, {}, bills)).toMatch(/bank or cash/);
    expect(receiptProblem({ ...f, amount: '0' }, {}, bills)).toMatch(/above zero/);
    expect(receiptProblem({ ...f, amount: '10.123' }, {}, bills)).toMatch(/paise/);
  });

  it('builds the body: allocations always sent, bank details only when given and shown', () => {
    const f = { ...emptyReceiptForm('2026-10-01'), partyId: 'p1', ledgerId: 'l1', amount: '1500', instrumentNo: ' 000123 ', remarks: ' Sample ' };
    expect(receiptBody(f, { a: '1000' }, { rowVersion: 2 })).toEqual({
      docDate: '2026-10-01', partyId: 'p1', ledgerId: 'l1', amount: 1500, mode: 'NEFT', orderId: null,
      bankDetails: { instrumentNo: '000123', instrumentDate: undefined, bankName: undefined }, remarks: 'Sample',
      allocations: [{ openItemId: 'a', amount: 1000 }], rowVersion: 2,
    });
    expect(receiptBody(f, {}, { bankHidden: true })).not.toHaveProperty('bankDetails');
    expect(receiptBody(f, {}).allocations).toEqual([]); // all of it an advance
  });

  it('a saved receipt reopens with its allocations, released ones left out', () => {
    expect(draftFromReceipt({ allocations: [
      { id: '1', openItemId: 'a', amount: '400.00', status: 'PLANNED', openItem: {} as never },
      { id: '2', openItemId: 'b', amount: '100.00', status: 'RELEASED', openItem: {} as never },
    ] })).toEqual({ a: '400' });
  });
});

describe('receipt and journal actions', () => {
  it('shows the actions the status allows and the user holds', () => {
    expect(accActions(user(['acc.receipt.edit']), 'acc.receipt', 'Receipt', 'DR')).toEqual(['submit']);
    expect(accActions(user(['acc.receipt.edit', 'acc.receipt.cancel']), 'acc.receipt', 'Receipt', 'DR')).toEqual(['submit', 'cancel']);
    expect(accActions(user(['acc.receipt.approve', 'acc.receipt.cancel']), 'acc.receipt', 'Receipt', 'SB')).toEqual(['approve', 'reject', 'cancel']);
    expect(accActions(user(['acc.journal.approve', 'acc.journal.cancel']), 'acc.journal', 'Journal', 'AU')).toEqual(['cancel']);
    expect(accActions(user(['acc.receipt.approve']), 'acc.journal', 'Journal', 'SB')).toEqual([]);
    expect(accActions(user(['acc.journal.cancel']), 'acc.journal', 'Journal', 'CN')).toEqual([]);
  });
});

describe('journal form', () => {
  const form = {
    ...emptyJournalForm('2026-10-01'), adjustReason: ' Write off small balance ',
    lines: [{ ledgerId: 'l1', debit: '250.50', credit: '', remarks: '' }, { ledgerId: 'l2', debit: '', credit: '250.50', remarks: ' Sample ' }],
  };

  it('starts with one debit and one credit line', () => {
    expect(emptyJournalForm('2026-10-01').lines).toEqual([emptyJournalLine(), emptyJournalLine()]);
  });

  it('totals the sides and shows the difference', () => {
    expect(journalTotals(form)).toEqual({ debit: 250.5, credit: 250.5, difference: 0 });
    const off = { ...form, lines: [...form.lines, { ...emptyJournalLine(), ledgerId: 'l3', debit: '10' }] };
    expect(journalTotals(off)).toEqual({ debit: 260.5, credit: 250.5, difference: 10 });
    expect(journalProblem(off)).toMatch(/must be equal/);
  });

  it('refuses no reason, a line without a ledger, or a line with both sides', () => {
    expect(journalProblem(form)).toBeNull();
    expect(journalProblem({ ...form, adjustReason: ' ' })).toMatch(/reason/);
    expect(journalProblem({ ...form, lines: [form.lines[0], { ...form.lines[1], ledgerId: '' }] })).toMatch(/Line 2: choose the ledger/);
    expect(journalProblem({ ...form, lines: [{ ...form.lines[0], credit: '1' }, form.lines[1]] })).toMatch(/not both/);
  });

  it('builds the body with numbers and trimmed text', () => {
    expect(journalBody(form, 3)).toEqual({
      docDate: '2026-10-01', adjustReason: 'Write off small balance', rowVersion: 3,
      lines: [{ ledgerId: 'l1', debit: 250.5, credit: 0 }, { ledgerId: 'l2', debit: 0, credit: 250.5, remarks: 'Sample' }],
    });
  });
});

describe('ledger mapping', () => {
  it('sends blanks as null and the bank and cash lists without blanks or repeats', () => {
    const f = {
      salesLedgerId: 's', cgstLedgerId: '', sgstLedgerId: '', igstLedgerId: 'i', roundOffLedgerId: '', receivableLedgerId: 'r',
      purchaseLedgerId: 'p', cgstInLedgerId: '', sgstInLedgerId: '', igstInLedgerId: '', payableLedgerId: 'c', tdsPayableLedgerId: 't', openingSuspenseLedgerId: '', reservesLedgerId: '', closingStockLedgerId: 'cs', stockChangeLedgerId: '',
      bankLedgerIds: ['b1', '', 'b1', 'b2'], cashLedgerIds: [''], lockedUntil: '',
    };
    expect(mappingBody(f, 4)).toEqual({
      rowVersion: 4, salesLedgerId: 's', cgstLedgerId: null, sgstLedgerId: null, igstLedgerId: 'i', roundOffLedgerId: null, receivableLedgerId: 'r',
      purchaseLedgerId: 'p', cgstInLedgerId: null, sgstInLedgerId: null, igstInLedgerId: null, payableLedgerId: 'c', tdsPayableLedgerId: 't', openingSuspenseLedgerId: null, reservesLedgerId: null, closingStockLedgerId: 'cs', stockChangeLedgerId: null,
      bankLedgerIds: ['b1', 'b2'], cashLedgerIds: [], lockedUntil: null,
    });
  });
});
