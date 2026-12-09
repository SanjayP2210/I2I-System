/** Pure rules for choosing the branch and financial year after sign-in (kept apart from React for tests). */

export interface BranchChoice { id: string; code: string; name: string }
export interface YearChoice { id: string; code: string; startDate: string; endDate: string; isCurrent: boolean; isOpen: boolean }

/** 2627 is shown as 2026-27. */
export const fyLabel = (code: string) => (/^\d{4}$/.test(code) ? `20${code.slice(0, 2)}-${code.slice(2)}` : code);

/** What the choice page starts with: the first branch, and the current year (else the latest open one, else the latest). */
export function defaultChoice(branches: BranchChoice[], years: YearChoice[]): { branch?: string; fy?: string } {
  const year = years.find((y) => y.isCurrent) ?? years.find((y) => y.isOpen) ?? years[0];
  return { branch: branches[0]?.code, fy: year?.code };
}

/** Nothing to choose: one branch and a current year. Then the page is skipped and the defaults are used. */
export const canSkipChoice = (branches: BranchChoice[], years: YearChoice[]) => branches.length === 1 && years.some((y) => y.isCurrent);
