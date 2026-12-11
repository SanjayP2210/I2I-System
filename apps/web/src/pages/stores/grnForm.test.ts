import { describe, expect, it } from 'vitest';
import {
  emptyGatePassForm, emptyGrnForm, gatePassActions, gatePassBody, gatePassFormProblem, grnActions, grnBody, grnFormProblem, lineNet, linesFromGatePass, linesFromPo,
} from './grnForm';

const user = (perms: string[]) => ({ permissions: perms }) as never;

describe('gate pass form', () => {
  it('a returnable pass needs a return date; a non-returnable one never sends it', () => {
    const f = { ...emptyGatePassForm('RGP', '2026-07-01'), partyId: 'p', godownId: 'g', lines: [{ itemId: 'i', locationId: '', qty: '2', remarks: '' }] };
    expect(gatePassFormProblem(f)).toMatch(/expected back/);
    expect(gatePassFormProblem({ ...f, expectedReturnDate: '2026-07-10' })).toBeNull();
    expect(gatePassBody({ ...f, kind: 'NGP', expectedReturnDate: '2026-07-10' })).not.toHaveProperty('expectedReturnDate');
    expect(gatePassBody({ ...f, expectedReturnDate: '2026-07-10' }, 3)).toMatchObject({ kind: 'RGP', expectedReturnDate: '2026-07-10', lines: [{ itemId: 'i', qty: 2, locationId: null }], rowVersion: 3 });
  });
  it('offers actions by status and permission; no cancel once goods came back', () => {
    const lines = [{ returnedQty: '0' }] as never;
    expect(gatePassActions(user(['sto.gate_pass.edit']), { status: 'DR', lines })).toEqual(['submit']);
    expect(gatePassActions(user(['sto.gate_pass.cancel']), { status: 'AU', lines })).toEqual(['cancel']);
    expect(gatePassActions(user(['sto.gate_pass.cancel']), { status: 'AU', lines: [{ returnedQty: '1' }] as never })).toEqual([]);
  });
});

describe('GRN form', () => {
  const po = [{ poLineId: 'pl1', poNo: 'PO/1', itemId: 'i1', itemCode: 'B', itemName: 'Bolt', uom: 'NOS', qty: 100, pending: 40, dueDate: null, currencyId: null, rate: 4 }];

  it('Pending PO items fill lines with what is left, once each', () => {
    const f = linesFromPo(linesFromPo({ ...emptyGrnForm(), vendorId: 'v', godownId: 'g' }, po), po);
    expect(f.lines).toHaveLength(1);
    expect(f.lines[0]).toMatchObject({ itemId: 'i1', receivedQty: '40', poLineId: 'pl1', ref: 'PO/1' });
    expect(grnFormProblem(f)).toBeNull();
    const body = grnBody({ ...f, lines: [{ ...f.lines[0], rate: '9', rejectedQty: '2' }] }, false);
    expect(body.lines[0]).toEqual({ itemId: 'i1', locationId: null, receivedQty: 40, rejectedQty: 2, poLineId: 'pl1' });
    expect(lineNet({ ...f.lines[0], rejectedQty: '2' })).toBe(38);
  });

  it('a line without a PO needs the reason; its typed rate goes unless the role hides it', () => {
    const f = { ...emptyGrnForm(), vendorId: 'v', godownId: 'g', lines: [{ ...linesFromPo(emptyGrnForm(), po).lines[0], poLineId: '', rate: '5' }] };
    expect(grnFormProblem(f)).toMatch(/need a reason/);
    const ok = { ...f, noPoReason: 'Counter purchase' };
    expect(grnBody(ok, false)).toMatchObject({ noPoReason: 'Counter purchase', lines: [{ rate: 5 }] });
    expect(grnBody(ok, true).lines[0]).not.toHaveProperty('rate');
  });

  it('a return gate pass GRN takes its lines from Pending gate pass', () => {
    const f = linesFromGatePass({ ...emptyGrnForm(), voucher: 'GRG', vendorId: 'v', godownId: 'g' }, [{ gatePassLineId: 'gl', gatePassNo: 'RGP/1', itemId: 'i', itemCode: 'G', itemName: 'Gear', uom: 'NOS', qty: 4, pending: 3, expectedReturnDate: null }]);
    expect(grnFormProblem(f)).toBeNull();
    expect(grnBody(f, false).lines[0]).toMatchObject({ gatePassLineId: 'gl', receivedQty: 3 });
    expect(grnFormProblem({ ...f, lines: [...f.lines, { ...f.lines[0], gatePassLineId: '' }] })).toMatch(/Pending gate pass/);
  });

  it('no cancel once QC acted', () => {
    expect(grnActions(user(['sto.grn.cancel']), { status: 'AU', qcDone: false, billed: false })).toEqual(['cancel']);
    expect(grnActions(user(['sto.grn.cancel']), { status: 'AU', qcDone: true, billed: false })).toEqual([]);
    expect(grnActions(user(['sto.grn.edit', 'sto.grn.approve']), { status: 'SB', qcDone: false, billed: false })).toEqual(['approve', 'reject']);
  });
});
