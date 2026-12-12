import { describe, expect, it } from 'vitest';
import { canReopen, canReturn, emptyQcForm, FromGrn, linesFromGrn, memoActions, qcActions, qcBody, qcFormProblem } from './qcForm';

const user = (perms: string[]) => ({ permissions: perms }) as never;
const grn: FromGrn = {
  grnId: 'g1', grnNo: 'GR/1', grnDate: '2026-07-20', refNo: null, vendor: { id: 'v', code: 'V', name: 'Sample Vendor' }, godown: { id: 'm', code: 'M', name: 'Main' },
  rejectedLocations: [{ id: 'rej', code: 'REJ', name: 'Rejected bay' }],
  lines: [
    { grnLineId: 'l1', seq: 1, item: { id: 'i1', code: 'GEAR', name: 'Gear' }, uom: 'NOS', location: null, grnQty: 10, qcAcceptedQty: 0, qcRejectedQty: 0, waiting: 10 },
    { grnLineId: 'l2', seq: 2, item: { id: 'i2', code: 'BOLT', name: 'Bolt' }, uom: 'NOS', location: null, grnQty: 5, qcAcceptedQty: 0, qcRejectedQty: 0, waiting: 5 },
  ],
};

describe('QC inward form', () => {
  it('starts from the GRN accepting all that waits, with the first rejected-stock location', () => {
    const f = linesFromGrn(emptyQcForm('', '2026-07-22'), grn);
    expect(f.lines.map((l) => [l.grnLineId, l.acceptedQty, l.rejectedQty])).toEqual([['l1', '10', '0'], ['l2', '5', '0']]);
    expect(f.rejectedLocationId).toBe('rej');
    expect(qcFormProblem(f)).toBeNull();
  });

  it('accepted plus rejected may not pass what waits; a rejection needs a reason and a rejected-stock location', () => {
    const f = linesFromGrn(emptyQcForm(), grn);
    const over = { ...f, lines: [{ ...f.lines[0], acceptedQty: '8', rejectedQty: '3', rejectionReasonId: 'r' }] };
    expect(qcFormProblem(over)).toMatch(/Only 10/);
    const noReason = { ...f, lines: [{ ...f.lines[0], acceptedQty: '6', rejectedQty: '4' }] };
    expect(qcFormProblem(noReason)).toMatch(/reason/);
    const noBin = { ...f, rejectedLocationId: '', lines: [{ ...f.lines[0], acceptedQty: '6', rejectedQty: '4', rejectionReasonId: 'r' }] };
    expect(qcFormProblem(noBin)).toMatch(/rejected-stock location/);
  });

  it('partial inspection: lines left at zero stay on QC hold and are not sent; no location without a rejection', () => {
    const f = linesFromGrn(emptyQcForm('', '2026-07-22'), grn);
    const partial = { ...f, lines: [{ ...f.lines[0], acceptedQty: '5', rejectedQty: '4', rejectionReasonId: 'r' }, { ...f.lines[1], acceptedQty: '0' }] };
    expect(qcBody(partial, 2)).toMatchObject({ grnId: 'g1', rejectedLocationId: 'rej', rowVersion: 2, lines: [{ grnLineId: 'l1', acceptedQty: 5, rejectedQty: 4, rejectionReasonId: 'r' }] });
    expect(qcBody({ ...f, lines: [f.lines[1]] }).rejectedLocationId).toBeNull();
    expect(qcFormProblem({ ...f, lines: f.lines.map((l) => ({ ...l, acceptedQty: '0' })) })).toMatch(/at least one line/);
  });

  it('offers actions by status and permission', () => {
    expect(qcActions(user(['qc.inward.edit']), { status: 'DR', rejectionMemos: [] })).toEqual(['submit']);
    expect(qcActions(user(['qc.inward.approve']), { status: 'SB', rejectionMemos: [] })).toEqual(['approve', 'reject']);
    expect(qcActions(user(['qc.inward.edit']), { status: 'SB', rejectionMemos: [] })).toEqual([]);
  });
});

describe('rejection memo record', () => {
  it('Stores returns goods while some is pending; the buyer reopens once, only against a PO', () => {
    expect(memoActions(user(['qc.rejection_memo.edit']), { status: 'DR' })).toEqual(['submit']);
    expect(canReturn(user(['sto.gate_pass.create']), { status: 'AU', pendingReturn: 4 })).toBe(true);
    expect(canReturn(user(['sto.gate_pass.create']), { status: 'AU', pendingReturn: 0 })).toBe(false);
    expect(canReturn(user(['qc.rejection_memo.edit']), { status: 'AU', pendingReturn: 4 })).toBe(false);
    expect(canReopen(user(['pur.po.edit']), { status: 'AU', poLineId: 'pl', reopenedQty: '0' })).toBe(true);
    expect(canReopen(user(['pur.po.edit']), { status: 'AU', poLineId: 'pl', reopenedQty: '4' })).toBe(false);
    expect(canReopen(user(['pur.po.edit']), { status: 'AU', poLineId: null, reopenedQty: '0' })).toBe(false);
    expect(canReopen(user(['qc.rejection_memo.edit']), { status: 'AU', poLineId: 'pl', reopenedQty: '0' })).toBe(false);
  });
});
