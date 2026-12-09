/**
 * Branch and financial year: chosen at login and sent on every request as the X-Branch and X-FY headers (the codes).
 * The server checks the branch against the user's branches (sys_user_branch) and the year against the company's years.
 */
export const BRANCH_HEADER = 'X-Branch';
export const FY_HEADER = 'X-FY';

/** Branch codes: letters, digits and dash, 1 to 10 characters, upper case (they appear in headers and in {B}). */
export const BRANCH_CODE_RE = /^[A-Z0-9-]{1,10}$/;
/** GST state code: two digits, the first two characters of a GSTIN. */
export const STATE_CODE_RE = /^[0-9]{2}$/;

/**
 * Financial years run from 1 April to 31 March (00_OVERVIEW glossary). The code is the two two-digit years, so the
 * year that starts on 2026-04-01 is 2627. Dates are ISO strings (YYYY-MM-DD).
 */
export function fyForStartYear(startYear: number): { code: string; startDate: string; endDate: string } {
  const yy = (n: number) => String(n % 100).padStart(2, '0');
  return { code: `${yy(startYear)}${yy(startYear + 1)}`, startDate: `${startYear}-04-01`, endDate: `${startYear + 1}-03-31` };
}

/** Why a financial year cannot be created as given, or null if it can. */
export function invalidFinancialYear(fy: { code: string; startDate: string; endDate: string }): string | null {
  const m = /^(\d{4})-04-01$/.exec(fy.startDate);
  if (!m) return 'A financial year starts on 1 April';
  const expected = fyForStartYear(Number(m[1]));
  if (fy.endDate !== expected.endDate) return `A financial year that starts on ${fy.startDate} ends on ${expected.endDate}`;
  if (fy.code !== expected.code) return `The code of the year starting ${fy.startDate} is ${expected.code}`;
  return null;
}
