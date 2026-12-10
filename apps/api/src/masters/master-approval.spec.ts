import { isUsableMaster, masterDecisionRefusal, masterStatusOnSave } from '@erp/shared';

describe('Master approval rules', () => {
  it('with master approval off (the default) every save is approved, as before', () => {
    expect(masterStatusOnSave({ approvalOn: false })).toBe('APPROVED');
    expect(masterStatusOnSave({ approvalOn: false, draft: true })).toBe('APPROVED');
  });

  it('with it on, a new or changed master is submitted, or kept as a draft when asked', () => {
    expect(masterStatusOnSave({ approvalOn: true })).toBe('SUBMITTED');
    expect(masterStatusOnSave({ approvalOn: true, draft: true })).toBe('DRAFT');
  });

  const waiting = { status: 'SUBMITTED' as const, enteredBy: 'maker', userId: 'checker' };

  it('another user may approve or reject a submitted master', () => {
    expect(masterDecisionRefusal(waiting)).toBeNull();
    expect(masterDecisionRefusal({ ...waiting, reject: true, reason: 'Wrong GSTIN' })).toBeNull();
  });

  it('maker-checker: the user who entered or last changed it may not decide it', () => {
    expect(masterDecisionRefusal({ ...waiting, userId: 'maker' })?.code).toBe('MAKER_CHECKER');
    expect(masterDecisionRefusal({ ...waiting, userId: 'maker', reject: true, reason: 'x' })?.code).toBe('MAKER_CHECKER');
  });

  it('only a submitted master can be decided', () => {
    for (const status of ['DRAFT', 'APPROVED', 'REJECTED'] as const) expect(masterDecisionRefusal({ ...waiting, status })?.code).toBe('NOT_SUBMITTED');
  });

  it('a reject needs a reason', () => {
    for (const reason of [undefined, null, '', '   ']) expect(masterDecisionRefusal({ ...waiting, reject: true, reason })?.code).toBe('REASON_REQUIRED');
  });

  it('only approved, active masters can be used on documents', () => {
    expect(isUsableMaster({ approvalStatus: 'APPROVED', isActive: true })).toBe(true);
    expect(isUsableMaster({ approvalStatus: 'APPROVED', isActive: false })).toBe(false);
    for (const s of ['DRAFT', 'SUBMITTED', 'REJECTED']) expect(isUsableMaster({ approvalStatus: s, isActive: true })).toBe(false);
  });
});
