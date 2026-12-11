import { describe, expect, it } from 'vitest';
import {
  emptyIndentForm, emptyIndentLine, emptyRequisitionForm, emptyRequisitionLine, indentActions, indentBody, indentFormProblem, raiseBody, raiseProblem,
  requisitionActions, requisitionBody, requisitionFormProblem,
} from './purchaseForm';

const user = (permissions: string[]) => ({ permissions, hiddenFields: [] }) as never;

describe('raise indent from the shortage list', () => {
  const rows = [{ key: 'a', shortage: 5, itemCode: 'BOLT' }, { key: 'b', shortage: 0, itemCode: 'SHAFT' }];

  it('sends the picked short lines; a blank quantity means the whole shortage', () => {
    expect(raiseBody(new Map([['a', ''], ['b', '1']]), rows, 'PURCHASE')).toEqual({ lines: [{ key: 'a' }], department: 'PURCHASE' });
    expect(raiseBody(new Map([['a', '2.5']]), rows)).toEqual({ lines: [{ key: 'a', qty: 2.5 }] });
  });

  it('refuses nothing picked, zero, or more than is short', () => {
    expect(raiseProblem(new Map(), rows)).toMatch(/Tick/);
    expect(raiseProblem(new Map([['a', '0']]), rows)).toMatch(/more than zero/);
    expect(raiseProblem(new Map([['a', '6']]), rows)).toMatch(/at most 5/);
    expect(raiseProblem(new Map([['a', '5']]), rows)).toBeNull();
  });
});

describe('indent form', () => {
  const form = {
    ...emptyIndentForm('2026-07-15'), orderId: 'o1', manualReason: ' Special flange ',
    lines: [
      { ...emptyIndentLine(), itemId: 'i1', qty: '2', requiredDate: '2026-08-01' },
      { ...emptyIndentLine(), newPart: true, newName: ' Flange 200 ', newUomId: 'u1', newGroup: '05', newType: 'CP', qty: '1' },
      { ...emptyIndentLine(), itemId: 'i9', qty: '' }, // incomplete: left out
    ],
  };

  it('sends items by id and new parts by name, unit, group and type', () => {
    expect(indentBody(form, 4)).toEqual({
      docDate: '2026-07-15', department: 'PRODUCTION', orderId: 'o1', prodOrderId: null, manualReason: 'Special flange', rowVersion: 4,
      lines: [
        { itemId: 'i1', qty: 2, source: 'MANUAL', requiredDate: '2026-08-01' },
        { newPart: { name: 'Flange 200', uomId: 'u1', itemGroup: '05', itemType: 'CP' }, qty: 1, source: 'MANUAL' },
      ],
    });
  });

  it('keeps the source and requisition link of raised lines', () => {
    const raised = { ...emptyIndentForm('2026-07-15'), lines: [{ ...emptyIndentLine(), itemId: 'i1', qty: '3', source: 'SHORTAGE' as const, requisitionLineId: 'r1' }] };
    expect(indentBody(raised).lines).toEqual([{ itemId: 'i1', qty: 3, source: 'SHORTAGE', requisitionLineId: 'r1' }]);
    expect(indentFormProblem(raised)).toBeNull(); // not manual: no reason or order needed
  });

  it('a manual line needs the reason and the order', () => {
    expect(indentFormProblem(form)).toBeNull();
    expect(indentFormProblem({ ...form, manualReason: '' })).toMatch(/why/);
    expect(indentFormProblem({ ...form, orderId: '' })).toMatch(/order/);
    expect(indentFormProblem({ ...form, lines: [emptyIndentLine()] })).toMatch(/at least one line/);
  });

  it('shows the actions the status allows and the user holds', () => {
    expect(indentActions(user(['pur.indent.edit']), 'DR')).toEqual(['submit']);
    expect(indentActions(user(['pur.indent.edit', 'pur.indent.approve', 'pur.indent.cancel']), 'SB')).toEqual(['approve', 'reject', 'cancel']);
    expect(indentActions(user(['pur.indent.edit', 'pur.indent.cancel']), 'AU')).toEqual(['cancel', 'revise']);
    expect(indentActions(user(['pur.indent.edit', 'pur.indent.cancel']), 'CN')).toEqual([]);
  });
});

describe('requisition form', () => {
  it('sends complete lines; it needs a purpose', () => {
    const f = { ...emptyRequisitionForm('2026-07-15'), jobCardNo: ' JC-7 ', lines: [{ ...emptyRequisitionLine(), itemId: 'i1', qty: '4' }, emptyRequisitionLine()] };
    expect(requisitionBody(f)).toEqual({ docDate: '2026-07-15', godownId: null, department: 'Production', orderId: null, prodOrderId: null, jobCardNo: 'JC-7', lines: [{ itemId: 'i1', qty: 4 }] });
    expect(requisitionFormProblem(f)).toBeNull();
    expect(requisitionFormProblem({ ...f, jobCardNo: '' })).toMatch(/what the material is for/);
  });

  it('Issue needs the issue right and Indent the indent right, on an open requisition', () => {
    expect(requisitionActions(user(['sto.requisition.edit', 'sto.requisition.cancel']), 'DR')).toEqual(['submit', 'cancel']);
    expect(requisitionActions(user(['sto.issue.create', 'sto.requisition.edit']), 'OP')).toEqual(['issue', 'close']);
    expect(requisitionActions(user(['pur.indent.create']), 'OP')).toEqual(['indent']);
  });
});
