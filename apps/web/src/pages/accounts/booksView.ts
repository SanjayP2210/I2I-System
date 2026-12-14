import { LEDGER_GROUPS } from '@erp/shared';
import type { BooksCheckResult, BooksScopeSummary } from '@/lib/types';

/** The filters every books report keeps in the address bar (and sends to its export). */
export const BOOKS_FILTER_KEYS = ['from', 'to', 'ledgerGroup', 'allBranches'] as const;

export const LEDGER_GROUP_LABEL: Record<string, string> = { ASSET: 'Assets', LIABILITY: 'Liabilities and capital', INCOME: 'Income', EXPENSE: 'Expenses' };
export const LEDGER_GROUP_OPTIONS = LEDGER_GROUPS.map((g) => [g, LEDGER_GROUP_LABEL[g] ?? g] as const);

/** A check's word and tone (13: never colour alone). */
export function checkBadge(c: Pick<BooksCheckResult, 'pass'>): { tone: 'success' | 'danger'; label: string } {
  return c.pass ? { tone: 'success', label: 'Agrees' } : { tone: 'danger', label: 'Does not agree' };
}

/** What a report covers, in words: dates, branches, and whether openings are hidden from the role. */
export function scopeText(s: BooksScopeSummary, formatDate: (d: string) => string, asOn?: string): string {
  const when = asOn ? `As on ${formatDate(asOn)}` : `${formatDate(s.from)} to ${formatDate(s.to)}`;
  return [when, `year ${s.fyCode}`, s.allBranches ? 'all your branches' : 'this branch', ...(s.withOpening ? [] : ['opening balances hidden for your role'])].join(' · ');
}

/** A Dr/Cr pair as one figure for a cell: blank when zero. */
export const nonZero = (n: number | undefined | null) => (n ? n : null);

/** Month code 2026-08 as Aug 2026. */
export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  if (!y || !m) return month;
  return `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${y}`;
}

/** Profit (positive) or loss as the words a statement shows. */
export const resultWord = (n: number) => (n < 0 ? 'Loss' : 'Profit');
