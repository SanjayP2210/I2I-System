import { describe, expect, it } from 'vitest';
import type { OpenBill, VendorBill } from '@/lib/types';
import {
  canRetryNoteEinvoice, challanFormTotal, emptyExpenseLine, emptyTdsChallanForm, emptyVendorBillForm, expenseProblem, expenseValue, formFromVendorBill, noteApplyProblem, tdsChallanBody,
  tdsChallanProblem, vendorBillBody, vendorBillProblem,
} from './payablesForm';

/** Phase 4c-1 form helpers (expense lines, a note's leftover, credit note e-invoice retry, TDS challans), with invented sample figures. */
const freight = (over: Partial<ReturnType<typeof emptyExpenseLine>> = {}) => ({ ...emptyExpenseLine(), ledgerId: 'freight', description: 'Sample freight', hsnId: 'sac', qty: '1', rate: '2000', ...over });

describe('expense lines on a vendor bill', () => {
  it('an expense-only bill needs no GRN line; each line needs its ledger, description, rate and SAC (or a category other than Taxable)', () => {
    const f = { ...emptyVendorBillForm('2026-07-10'), vendorId: 'v', billNo: 'FRT-1', billDate: '2026-07-08', expenses: [freight()] };
    expect(vendorBillProblem(f)).toBeNull();
    expect(vendorBillProblem({ ...f, expenses: [] })).toMatch(/GRN lines to bill, or add an expense line/);
    expect(expenseProblem([freight({ ledgerId: '' })])).toMatch(/expense ledger/);
    expect(expenseProblem([freight({ description: ' ' })])).toMatch(/describe/);
    expect(expenseProblem([freight({ rate: '' })])).toMatch(/rate/);
    expect(expenseProblem([freight({ qty: '0' })])).toMatch(/quantity/);
    expect(expenseProblem([freight({ hsnId: '' })])).toMatch(/SAC/);
    expect(expenseProblem([freight({ hsnId: '', taxCategory: 'NON_GST' })])).toBeNull();
    expect(expenseProblem([freight()], true)).toMatch(/rates/);
  });

  it('sends expense lines after the GRN lines with their kind, ledger and tax; values the line before GST', () => {
    const f = { ...emptyVendorBillForm('2026-07-10'), vendorId: 'v', billNo: 'FRT-1', billDate: '2026-07-08', expenses: [freight({ discPct: '10', remarks: ' July ' })] };
    expect(vendorBillBody(f).lines).toEqual([{ kind: 'EXPENSE', ledgerId: 'freight', description: 'Sample freight', qty: 1, rate: 2000, hsnId: 'sac', discPct: 10, remarks: 'July' }]);
    expect(expenseValue(freight({ qty: '2', rate: '250', discPct: '10' }))).toBe(450);
  });

  it('a saved bill splits back into GRN lines and expense lines', () => {
    const d = {
      docDate: '2026-07-10', vendorId: 'v', poId: null, grnId: null, billNo: 'X', billDate: '2026-07-08', dueDate: '2026-08-07', roundOff: '0', tdsSectionId: null, remarks: null,
      lines: [
        { kind: 'GRN', grnLineId: 'g1', grnNo: 'GRN/1', poNo: null, item: { code: 'B', name: 'Bolt' }, uom: { code: 'NOS' }, acceptedQty: '8', billedElsewhere: '0', poRate: '100', qty: '8', rate: '100', discPct: '0', remarks: null },
        { kind: 'EXPENSE', grnLineId: null, ledgerId: 'freight', ledger: { id: 'freight', code: 'FRT', name: 'Freight' }, description: 'Sample freight', hsnId: 'sac', hsn: { code: '996511' }, item: null, uom: null, taxCategory: 'TAXABLE', qty: '1', rate: '500', discPct: '0', remarks: null },
      ],
    } as unknown as VendorBill;
    const f = formFromVendorBill(d);
    expect(f.lines.map((l) => l.grnLineId)).toEqual(['g1']);
    expect(f.expenses).toEqual([expect.objectContaining({ ledgerId: 'freight', ledgerName: 'FRT · Freight', hsnCode: '996511', rate: '500', qty: '1' })]);
  });
});

describe("a note's leftover", () => {
  const bills = [{ id: 'b1', outstanding: '400' }, { id: 'b2', outstanding: '250' }] as unknown as OpenBill[];
  it('is applied within what is left on the note and what each bill owes', () => {
    expect(noteApplyProblem(236, {}, bills)).toMatch(/at least one bill/);
    expect(noteApplyProblem(236, { b1: '100' }, bills)).toBeNull();
    expect(noteApplyProblem(236, { b1: '200', b2: '100' }, bills)).toMatch(/more than/);
    expect(noteApplyProblem(1000, { b2: '300' }, bills)).toMatch(/still owed/);
  });
});

describe('credit note e-invoice', () => {
  const user = (perms: string[]) => ({ permissions: perms, hiddenFields: [] });
  it('a failed job of a posted note is retried by a user with the right', () => {
    expect(canRetryNoteEinvoice(user(['acc.note_einvoice.create']), 'AU', 'FAILED')).toBe(true);
    expect(canRetryNoteEinvoice(user(['acc.note_einvoice.view']), 'AU', 'FAILED')).toBe(false);
    expect(canRetryNoteEinvoice(user(['acc.note_einvoice.create']), 'AU', 'GENERATED')).toBe(false);
  });
});

describe('TDS challan form', () => {
  const ok = { ...emptyTdsChallanForm('2026-08-05'), sectionCode: '194c', periodFrom: '2026-07-01', periodTo: '2026-07-31', challanNo: ' 00051 ', bsrCode: '0510308', tdsAmount: '20', interest: '1.5' };
  it('needs the section, period, number, a 7-digit BSR code and the TDS paid', () => {
    expect(tdsChallanProblem(ok)).toBeNull();
    expect(tdsChallanProblem({ ...ok, bsrCode: '05103' })).toMatch(/BSR/);
    expect(tdsChallanProblem({ ...ok, periodTo: '2026-06-30' })).toMatch(/period/);
    expect(tdsChallanProblem({ ...ok, tdsAmount: '0' })).toMatch(/TDS/);
    expect(tdsChallanProblem({ ...ok, fee: '-1' })).toMatch(/fee/);
    expect(tdsChallanProblem({ ...ok, paidOn: '2026-06-01' })).toMatch(/after the period/);
  });
  it('totals and sends the challan', () => {
    expect(challanFormTotal({ ...ok, fee: '200' })).toBe(221.5);
    expect(tdsChallanBody(ok, 4)).toEqual({
      sectionCode: '194C', periodFrom: '2026-07-01', periodTo: '2026-07-31', challanNo: '00051', challanDate: '2026-08-05', bsrCode: '0510308', paidOn: '2026-08-05', tdsAmount: 20, interest: 1.5, rowVersion: 4,
    });
  });
});
