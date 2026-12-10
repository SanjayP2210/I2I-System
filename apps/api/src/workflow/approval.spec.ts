import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ApprovalInput, ChainStep, decideApproval } from './approval.service';

const D = (v: number | string) => new Prisma.Decimal(v);
const step = (n: number, roleId: string, roleName = roleId): ChainStep => ({ ruleId: `r${n}`, step: n, roleId, roleName, minAmount: D(0), maxAmount: null });
const P = 'sal.quotation.approve';
/** Sales Manager approves up to 1,00,000 at step 1; the Director, with no limit, at step 2. */
const chain = [step(1, 'mgr', 'Sales Manager'), step(2, 'dir', 'Director')];
const input = (over: Partial<ApprovalInput>): ApprovalInput => ({
  chain, grants: [{ roleId: 'mgr', approvalLimit: D(100000) }], amount: D(50000), permission: P, userId: 'u-approver', entryUserId: 'u-maker', ...over,
});
const code = (fn: () => unknown) => {
  try { fn(); } catch (e) { return ((e as ForbiddenException).getResponse() as { code?: string }).code ?? 'FORBIDDEN'; }
  throw new Error('expected a refusal');
};

describe('Approval rules (decideApproval)', () => {
  it('maker-checker: the user who entered the document cannot approve it, whatever the limit', () => {
    expect(() => decideApproval(input({ entryUserId: 'u-approver', grants: [{ roleId: 'mgr', approvalLimit: null }] }))).toThrow(ForbiddenException);
    expect(code(() => decideApproval(input({ entryUserId: 'u-approver' })))).toBe('MAKER_CHECKER');
  });

  it('one person approves one step only', () => {
    expect(code(() => decideApproval(input({ atStep: 2, approvedBy: ['u-approver'], grants: [{ roleId: 'dir', approvalLimit: null }] })))).toBe('MAKER_CHECKER');
  });

  it('within the approver\'s limit the document is approved at that step (limit inclusive)', () => {
    expect(decideApproval(input({}))).toEqual({ outcome: 'APPROVED', step: 1 });
    expect(decideApproval(input({ amount: D('100000.00') }))).toEqual({ outcome: 'APPROVED', step: 1 });
  });

  it('above the approver\'s limit the document moves to the next step and its role', () => {
    expect(decideApproval(input({ amount: D('100000.01') }))).toEqual({ outcome: 'NEXT_STEP', step: 1, nextStep: 2, nextRoleId: 'dir', nextRoleName: 'Director' });
  });

  it('the next step\'s approver with no limit approves any amount', () => {
    expect(decideApproval(input({ atStep: 2, amount: D(9e9), grants: [{ roleId: 'dir', approvalLimit: null }] }))).toEqual({ outcome: 'APPROVED', step: 2 });
  });

  it('above the limit at the last step is refused, naming the Approval Rules page', () => {
    const e = (() => { try { decideApproval(input({ chain: [chain[0]], amount: D(200000) })); } catch (x) { return x as ForbiddenException; } })();
    expect(e).toBeInstanceOf(ForbiddenException);
    expect(e!.message).toMatch(/above your approval limit of 100000\.00 and no higher step/);
  });

  it('only the role of the step the document waits at may approve it', () => {
    expect(code(() => decideApproval(input({ atStep: 2 })))).toBe('NOT_STEP_APPROVER');
    expect(() => decideApproval(input({ grants: [{ roleId: 'dir', approvalLimit: null }] }))).toThrow(/Step 1 is approved by the Sales Manager role/);
  });

  it('a user with several roles uses the highest limit; any role with no limit means no limit', () => {
    const grants = [{ roleId: 'mgr', approvalLimit: D(100000) }, { roleId: 'other', approvalLimit: D(500000) }];
    expect(decideApproval(input({ grants, amount: D(400000) }))).toEqual({ outcome: 'APPROVED', step: 1 });
    expect(decideApproval(input({ grants: [...grants, { roleId: 'x', approvalLimit: null }], amount: D(9e9) }))).toEqual({ outcome: 'APPROVED', step: 1 });
  });

  it('a user without the approve permission is refused', () => {
    expect(() => decideApproval(input({ grants: [] }))).toThrow(/Missing permission sal.quotation.approve/);
  });

  it('a step not in the chain is a bad request', () => {
    expect(() => decideApproval(input({ atStep: 7 }))).toThrow(BadRequestException);
  });

  it('with no rules for the amount, the limit alone decides (single step)', () => {
    expect(decideApproval(input({ chain: [] }))).toEqual({ outcome: 'APPROVED', step: null });
    expect(code(() => decideApproval(input({ chain: [], amount: D(150000) })))).toBe('ABOVE_LIMIT');
  });

  it('steps are taken in step order whatever order the rules come in', () => {
    expect(decideApproval(input({ chain: [chain[1], chain[0]], amount: D(150000) }))).toMatchObject({ outcome: 'NEXT_STEP', step: 1, nextStep: 2 });
  });
});
