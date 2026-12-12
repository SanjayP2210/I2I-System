import { describe, expect, it } from 'vitest';
import { emptyIssueForm, emptyReturnForm, issueActions, issueBody, issueFormProblem, lineFromPending, linesFromIssue, linesFromJobCard, returnActions, returnBody, returnFormProblem } from './issueForm';

const user = (permissions: string[]) => ({ permissions, hiddenFields: [] }) as never;
const item = { id: 'i1', code: 'SF-GEAR', name: 'Sample Drive Gear' };

describe('issue form (3f-1)', () => {
  it('needs a godown, a purpose and a line within what was asked', () => {
    const f = emptyIssueForm('2026-07-22');
    expect(issueFormProblem(f)).toMatch(/godown/);
    expect(issueFormProblem({ ...f, godownId: 'g' })).toMatch(/what the material is for/);
    const ok = { ...f, godownId: 'g', jobCardId: 'jc', lines: [{ ...f.lines[0], itemId: 'i1', requestedQty: '8', qty: '8' }] };
    expect(issueFormProblem(ok)).toBeNull();
    expect(issueFormProblem({ ...ok, lines: [{ ...ok.lines[0], qty: '9' }] })).toMatch(/above what was asked/);
  });

  it('pending requisition and job card lines carry their link and issue what stock covers', () => {
    const l = lineFromPending({ requisitionId: 'r', requisitionNo: 'REQ/1', requisitionLineId: 'rl', itemId: 'i1', itemCode: 'SF-GEAR', itemName: 'Gear', uom: 'NOS', pending: 8, usable: 5, godownId: null, jobCardId: null, prodOrderId: null, department: null });
    expect(l).toMatchObject({ requisitionLineId: 'rl', requestedQty: '8', qty: '5' });
    expect(linesFromJobCard([{ id: 'm1', itemId: 'i1', pendingQty: 4, item }, { id: 'm2', itemId: 'i2', pendingQty: 0, item }])).toEqual([expect.objectContaining({ jobCardLineId: 'm1', qty: '4' })]);
  });

  it('sends only what is filled in', () => {
    const f = { ...emptyIssueForm('2026-07-22'), godownId: 'g', jobCardId: 'jc', issueTo: ' Line 1 ', lines: [{ ...linesFromJobCard([{ id: 'm1', itemId: 'i1', pendingQty: 4, item }])[0] }] };
    expect(issueBody(f, 3)).toEqual({ docDate: '2026-07-22', godownId: 'g', jobCardId: 'jc', issueTo: 'Line 1', department: 'Production', rowVersion: 3, lines: [{ itemId: 'i1', qty: 4, requestedQty: 4, jobCardLineId: 'm1' }] });
  });

  it('offers actions by status and right; a posted issue with returns is not cancelled', () => {
    const line = { qty: '8', returnedQty: '0', returnable: 8 } as never;
    expect(issueActions(user(['sto.issue.edit']), { status: 'DR', lines: [line] })).toEqual(['submit']);
    expect(issueActions(user(['sto.issue.approve']), { status: 'SB', lines: [line] })).toEqual(['approve', 'reject']);
    expect(issueActions(user(['sto.issue.cancel']), { status: 'AU', lines: [line] })).toEqual(['cancel']);
    expect(issueActions(user(['sto.issue.cancel']), { status: 'AU', lines: [{ qty: '8', returnedQty: '2', returnable: 6 } as never] })).toEqual([]);
  });
});

describe('return form (3f-1)', () => {
  it('an issue return needs the issue and stays within what is out', () => {
    const f = emptyReturnForm('IR', '2026-07-23');
    expect(returnFormProblem(f)).toMatch(/issue/);
    const lines = linesFromIssue([{ id: 'l1', itemId: 'i1', qty: '8', returnable: 6, item } as never, { id: 'l2', itemId: 'i2', qty: '2', returnable: 0, item } as never]);
    expect(lines).toEqual([expect.objectContaining({ issueLineId: 'l1', max: 6 })]);
    expect(returnFormProblem({ ...f, issueId: 'x', lines: [{ ...lines[0], qty: '7' }] })).toMatch(/more than is still out/);
    expect(returnBody({ ...f, issueId: 'x', lines: [{ ...lines[0], qty: '2' }] })).toEqual({ kind: 'IR', docDate: '2026-07-23', issueId: 'x', lines: [{ purpose: 'MATERIAL', qty: 2, issueLineId: 'l1' }] });
  });

  it('a production return names its job card; a posted finished-goods return is not cancelled', () => {
    const f = emptyReturnForm('PR', '2026-07-24');
    expect(returnFormProblem({ ...f, lines: [{ ...f.lines[0], qty: '1' }] })).toMatch(/job card or production order/);
    expect(returnFormProblem({ ...f, jobCardId: 'jc', lines: [{ ...f.lines[0], qty: '1' }] })).toBeNull();
    expect(returnActions(user(['sto.issue_return.cancel']), { status: 'AU', lines: [{ purpose: 'FINISHED' } as never] })).toEqual([]);
    expect(returnActions(user(['sto.issue_return.cancel']), { status: 'AU', lines: [{ purpose: 'SCRAP' } as never] })).toEqual(['cancel']);
  });
});
