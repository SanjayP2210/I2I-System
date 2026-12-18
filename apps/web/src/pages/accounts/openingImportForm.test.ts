import { describe, expect, it } from 'vitest';
import { canConfirm, errorCsv, OpeningImportReport, rowLabel, suspenseText } from './openingImportForm';

/** Opening balances import page: the confirm gate and the error file. Sample values only. */
const report = (over: Partial<OpeningImportReport> = {}): OpeningImportReport => ({
  dryRun: true, total: 3, valid: 3, created: 0, docId: null, errors: [], branchId: 'b1', fyCode: '2627',
  breakdown: { ledgerLines: 1, customerLines: 1, vendorLines: 1, totalDebit: 100, totalCredit: 60, suspense: 40 }, ...over,
});

describe('opening balances import', () => {
  it('confirms only after a clean dry run', () => {
    expect(canConfirm(null)).toBe(false);
    expect(canConfirm(report())).toBe(true);
    expect(canConfirm(report({ errors: [{ row: 2, message: 'Ledger "X" not found' }], valid: 0 }))).toBe(false);
    expect(canConfirm(report({ valid: 0, total: 0 }))).toBe(false);
    expect(canConfirm(report({ dryRun: false }))).toBe(false);
  });

  it('labels a whole-file problem and quotes CSV cells', () => {
    expect(rowLabel(0)).toBe('Whole file');
    expect(rowLabel(5)).toBe('5');
    const csv = errorCsv([{ row: 0, message: 'one entry, per year' }, { row: 3, message: 'say "hi"' }]);
    expect(csv.startsWith('\uFEFFrow,message\r\n')).toBe(true);
    expect(csv).toContain('Whole file,"one entry, per year"');
    expect(csv).toContain('3,"say ""hi"""');
  });

  it('names the side of the suspense difference', () => {
    const f = (n: number) => n.toFixed(2);
    expect(suspenseText(0, f)).toBe('Balanced');
    expect(suspenseText(40, f)).toBe('40.00 Dr');
    expect(suspenseText(-12.5, f)).toBe('12.50 Cr');
  });
});
