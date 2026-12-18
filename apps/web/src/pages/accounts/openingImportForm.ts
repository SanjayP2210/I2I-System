/** The answer of POST /accounts/opening-balances/import (dry run or import). */
export interface OpeningImportReport {
  dryRun: boolean; total: number; valid: number; created: number; docId: string | null;
  errors: { row: number; message: string }[];
  branchId: string; fyCode: string;
  breakdown: { ledgerLines: number; customerLines: number; vendorLines: number; totalDebit: number; totalCredit: number; suspense: number };
}

/** The import is all or nothing: it may be confirmed only after a clean dry run of the same file. */
export const canConfirm = (r: OpeningImportReport | null): boolean => !!r && r.dryRun && r.errors.length === 0 && r.valid > 0;

/** Row 0 is a problem of the entry as a whole (one live entry per branch and year, year closed), not of one row. */
export const rowLabel = (row: number): string => (row === 0 ? 'Whole file' : String(row));

/** The error list as a CSV file (with a BOM, so Excel reads it as UTF-8). */
export function errorCsv(errors: OpeningImportReport['errors']): string {
  const cell = (c: string) => (/[",\r\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c);
  const rows = [['row', 'message'], ...errors.map((e) => [rowLabel(e.row), e.message])];
  return `\uFEFF${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}

/** "Dr" or "Cr" with the amount of the suspense difference, or "Balanced". */
export const suspenseText = (n: number, fmt: (v: number) => string): string => (n === 0 ? 'Balanced' : `${fmt(Math.abs(n))} ${n > 0 ? 'Dr' : 'Cr'}`);
