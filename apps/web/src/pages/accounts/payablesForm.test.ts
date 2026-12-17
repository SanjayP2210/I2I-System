import { describe, expect, it } from 'vitest';
import type { BillableLine } from '@/lib/types';
import {
  billLinesFromBillable, emptyNoteForm, emptyOpeningLine, emptyVendorBillForm, noteBody, noteProblem, noteQcOf, noteRejectedIncluded, openingBody, openingProblem, openingTotals, paymentNet, TDS_NONE,
  TDS_VENDOR, vendorBillBody,
} from './payablesForm';

/** Phase 4b form helpers, with invented sample figures. */
const billable = (over: Partial<BillableLine> = {}) => ({
  grnLineId: 'g1', grnNo: 'GRN/1', poNo: 'PO/1', itemCode: 'BOLT', itemName: 'Sample Bolt', uom: 'NOS', receivedQty: '10', acceptedQty: '8', billedQty: 2, toBill: 6, poRate: 100, grnRate: 100, ...over,
}) as unknown as BillableLine;

describe('vendor bill form', () => {
  it('pulls what QC accepted and is not billed yet, at the PO rate; nothing to bill is left out', () => {
    const lines = billLinesFromBillable([billable(), billable({ grnLineId: 'g2', toBill: 0 } as Partial<BillableLine>)]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ grnLineId: 'g1', qty: '6', rate: '100', toBill: 6 });
  });
  it('keeps what was typed on a line pulled again, and no rate when rates are hidden', () => {
    const first = billLinesFromBillable([billable()]);
    const again = billLinesFromBillable([billable()], [{ ...first[0], qty: '4', rate: '95' }]);
    expect(again[0]).toMatchObject({ qty: '4', rate: '95' });
    expect(billLinesFromBillable([billable()], [], true)[0].rate).toBe('');
  });
  it('sends the TDS choice: the vendor\'s (left out), none (null) or a section; rates only when shown', () => {
    const f = { ...emptyVendorBillForm('2026-07-10'), vendorId: 'v', billNo: ' INV-1 ', billDate: '2026-07-08', lines: billLinesFromBillable([billable()]) };
    expect(vendorBillBody({ ...f, tdsChoice: TDS_VENDOR })).not.toHaveProperty('tdsSectionId');
    expect(vendorBillBody({ ...f, tdsChoice: TDS_NONE }).tdsSectionId).toBeNull();
    expect(vendorBillBody({ ...f, tdsChoice: 's1' }).tdsSectionId).toBe('s1');
    const body = vendorBillBody({ ...f, tdsChoice: TDS_VENDOR }, { rowVersion: 3 });
    expect(body).toMatchObject({ billNo: 'INV-1', rowVersion: 3, lines: [{ grnLineId: 'g1', qty: 6, rate: 100 }] });
    expect(vendorBillBody({ ...f, tdsChoice: TDS_VENDOR }, { ratesHidden: true }).lines[0]).not.toHaveProperty('rate');
  });
});

describe('payment form', () => {
  it('pays the gross less TDS', () => {
    expect(paymentNet(10000, 1)).toEqual({ tds: 100, net: 9900 });
    expect(paymentNet(500)).toEqual({ tds: 0, net: 500 });
  });
  it('takes TDS in whole rupees, as the shared rule does: 50 paise or more goes up', () => {
    expect(paymentNet(12345, 1)).toEqual({ tds: 123, net: 12222 }); // 123.45
    expect(paymentNet(12350, 1)).toEqual({ tds: 124, net: 12226 }); // 123.50
    expect(paymentNet(333.33, 1)).toEqual({ tds: 3, net: 330.33 });
  });
});

describe('credit note of a sales return', () => {
  const qc = noteQcOf({ salesReturn: { id: 'r1', docNo: 'SRT/1', lines: [{ sourceLineId: 'a', accepted: 3, rejected: 1 }] } });
  const form = (qty: string, over: object = {}) => ({
    ...emptyNoteForm('CREDIT', '2026-09-02'), sourceId: 'inv', qcRejectedReason: '', ...over,
    lines: [{ sourceLineId: 'a', qty, rate: '250', rejectionMemoId: '', remarks: '' }, { sourceLineId: 'b', qty: '', rate: '100', rejectionMemoId: '', remarks: '' }],
  });
  const source = [{ id: 'a', itemId: 'i', qty: 10, rate: 250, gstRate: 18, taxCategory: 'TAXABLE', noted: 0, room: 10, rejectionMemos: [] }];
  it('reads the QC result per source line, and nothing for a note that is not a return\'s', () => {
    expect(qc?.get('a')).toEqual({ accepted: 3, rejected: 1 });
    expect(noteQcOf({ salesReturn: null })).toBeUndefined();
    expect(noteQcOf(null)).toBeUndefined();
  });
  it('up to what QC accepted needs no reason; above it, the rejected goods need one; never more than came back', () => {
    expect(noteProblem(form('3'), source, qc)).toBeNull();
    expect(noteProblem(form('2'), source, qc)).toBeNull();
    expect(noteProblem(form('4'), source, qc)).toMatch(/give the reason/);
    expect(noteProblem(form('4', { qcRejectedReason: 'Sample: goodwill' }), source, qc)).toBeNull();
    expect(noteProblem(form('5', { qcRejectedReason: 'Sample: goodwill' }), source, qc)).toMatch(/more than the 4 that came back/);
    expect(noteProblem(form('4'), source)).toBeNull(); // a note that is not a return's has no QC rule
  });
  it('counts the rejected goods taken in and sends the reason only when typed', () => {
    expect([noteRejectedIncluded(form('4'), qc), noteRejectedIncluded(form('3'), qc), noteRejectedIncluded(form('4'))]).toEqual([1, 0, 0]);
    expect(noteBody(form('4', { qcRejectedReason: '  Sample: goodwill ' }))).toMatchObject({ qcRejectedReason: 'Sample: goodwill', lines: [{ sourceLineId: 'a', qty: 4 }] });
    expect(noteBody(form('3'))).not.toHaveProperty('qcRejectedReason');
  });
});

describe('opening balance form', () => {
  const line = (over: Partial<ReturnType<typeof emptyOpeningLine>>) => ({ ...emptyOpeningLine(), ...over });
  it('totals debits and credits and the suspense difference', () => {
    const f = { remarks: '', lines: [line({ ledgerId: 'cash', debit: '5000' }), line({ partyId: 'v', partyType: 'VENDOR', refNo: 'B1', credit: '700' })] };
    expect(openingTotals(f)).toEqual({ debit: 5000, credit: 700, suspense: 4300 });
    expect(openingProblem(f)).toBeNull();
  });
  it('refuses a customer credit, a vendor debit, a missing bill number and a ledger twice', () => {
    expect(openingProblem({ remarks: '', lines: [line({ partyId: 'c', partyType: 'CUSTOMER', refNo: 'I1', credit: '5' })] })).toMatch(/customer/);
    expect(openingProblem({ remarks: '', lines: [line({ partyId: 'v', partyType: 'VENDOR', refNo: 'B1', debit: '5' })] })).toMatch(/vendor/);
    expect(openingProblem({ remarks: '', lines: [line({ partyId: 'v', partyType: 'VENDOR', credit: '5' })] })).toMatch(/number/);
    expect(openingProblem({ remarks: '', lines: [line({ ledgerId: 'a', debit: '1' }), line({ ledgerId: 'a', credit: '1' })] })).toMatch(/already/);
  });
  it('sends a party line with its bill and the party as the ledger stand-in', () => {
    const b = openingBody({ remarks: '', lines: [line({ partyId: 'v', partyType: 'VENDOR', refNo: ' B1 ', refDate: '2026-02-10', credit: '700' })] }, 2);
    expect(b).toEqual({ rowVersion: 2, lines: [{ ledgerId: 'v', debit: 0, credit: 700, partyId: 'v', refNo: 'B1', refDate: '2026-02-10' }] });
  });
});
