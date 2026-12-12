import { describe, expect, it } from 'vitest';
import { landingPath, navItemFor, visibleNav } from '@/lib/nav';
import { BOOKS_FILTER_KEYS, checkBadge, LEDGER_GROUP_OPTIONS, monthLabel, nonZero, resultWord, scopeText } from './booksView';

/** Phase 4c-2 books pages: helpers and their place in the sidebar. Sample values only. */
describe('books of account pages', () => {
  const scope = { fyCode: '2627', from: '2026-04-01', to: '2027-03-31', allBranches: false, withOpening: true };
  const fmt = (d: string) => d.split('-').reverse().join('/');

  it('say what a report covers, and when openings are hidden from the role', () => {
    expect(scopeText(scope, fmt)).toBe('01/04/2026 to 31/03/2027 · year 2627 · this branch');
    expect(scopeText({ ...scope, allBranches: true, withOpening: false }, fmt, '2026-09-30')).toBe('As on 30/09/2026 · year 2627 · all your branches · opening balances hidden for your role');
  });

  it('show a check in words as well as colour', () => {
    expect(checkBadge({ pass: true })).toEqual({ tone: 'success', label: 'Agrees' });
    expect(checkBadge({ pass: false })).toEqual({ tone: 'danger', label: 'Does not agree' });
  });

  it('keep the shared filters, offer the four ledger groups, and format cells', () => {
    expect([...BOOKS_FILTER_KEYS]).toEqual(['from', 'to', 'ledgerGroup', 'allBranches']);
    expect(LEDGER_GROUP_OPTIONS.map(([v]) => v)).toEqual(['ASSET', 'LIABILITY', 'INCOME', 'EXPENSE']);
    expect(nonZero(0)).toBeNull();
    expect(nonZero(12.5)).toBe(12.5);
    expect(monthLabel('2026-08')).toBe('Aug 2026');
    expect(monthLabel('bad')).toBe('bad');
    expect([resultWord(10), resultWord(-1)]).toEqual(['Profit', 'Loss']);
  });

  it('each page behind its own right: the owner sees the statements, not the day book', () => {
    expect(navItemFor('/accounts/trial-balance')?.label).toBe('Trial Balance');
    expect(navItemFor('/accounts/books-check')?.label).toBe('Books Check');
    const owner = { permissions: ['acc.trial_balance.view', 'acc.profit_loss.view', 'acc.balance_sheet.view', 'acc.gst_summary.view', 'acc.books_check.view'], hiddenFields: [] };
    expect(visibleNav(owner).flatMap((g) => g.items.map((i) => i.path))).toEqual([
      '/accounts/trial-balance', '/accounts/profit-loss', '/accounts/balance-sheet', '/accounts/gst-summary', '/accounts/books-check',
    ]);
    expect(landingPath(owner, '/accounts/day-book')).toBe('/');
    expect(landingPath(owner, '/accounts/balance-sheet')).toBe('/accounts/balance-sheet');
  });
});
