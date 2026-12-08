import { invalidApprovalLimit, missingAdminRights, withinApprovalLimit } from './roles.module';

describe('invalidApprovalLimit', () => {
  it('accepts missing limits and valid rupee amounts', () => {
    expect(invalidApprovalLimit(undefined)).toBeNull();
    expect(invalidApprovalLimit({ 'ord.order.approve': 50000, 'dis.invoice.approve': 1500.5, 'dis.challan.approve': 0, 'ser.sales_return.approve': 0.07 })).toBeNull();
  });
  it('rejects negative, fractional-paise, non-numeric and non-Approve limits', () => {
    expect(invalidApprovalLimit({ 'ord.order.approve': -1 })).toMatch(/0 or more/);
    expect(invalidApprovalLimit({ 'ord.order.approve': 10.001 })).toMatch(/2 decimals/);
    expect(invalidApprovalLimit({ 'ord.order.approve': '500' })).toMatch(/amount/);
    expect(invalidApprovalLimit({ 'ord.order.edit': 500 })).toMatch(/not an Approve/);
    expect(invalidApprovalLimit([1])).toMatch(/object/);
  });
});

describe('withinApprovalLimit', () => {
  it('allows any amount when no limit is configured', () => {
    expect(withinApprovalLimit(null, 99999999)).toBe(true);
  });
  it('allows an amount equal to the limit', () => {
    expect(withinApprovalLimit(50000, 50000)).toBe(true);
  });
  it('blocks an amount above the limit', () => {
    expect(withinApprovalLimit(50000, 50000.01)).toBe(false);
  });
});

describe('Admin role locked rights', () => {
  it('reports Role Master: Edit and Users: Edit when they are missing', () => {
    expect(missingAdminRights(['sys.role.view', 'sys.user.view'])).toEqual(['sys.role.edit', 'sys.user.edit']);
    expect(missingAdminRights(['sys.role.edit'])).toEqual(['sys.user.edit']);
  });
  it('is satisfied when both are present, whatever else is removed', () => {
    expect(missingAdminRights(['sys.role.edit', 'sys.user.edit'])).toEqual([]);
  });
});
