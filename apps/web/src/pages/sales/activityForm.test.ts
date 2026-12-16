import { describe, expect, it } from 'vitest';
import { activityFormError, activityPayload, activityRights, emptyActivity, emptyActivityLine } from './activityForm';

describe('inquiry and visit form (5f)', () => {
  const f = { ...emptyActivity('2026-09-01'), partyId: 'p' };
  it('a customer or a prospect; products complete; the next action with its date', () => {
    expect(activityFormError(emptyActivity('2026-09-01'))).toMatch(/customer/);
    expect(activityFormError({ ...f, prospect: true })).toMatch(/prospect/);
    expect(activityFormError({ ...f, lines: [emptyActivityLine()] })).toMatch(/Product 1/);
    expect(activityFormError({ ...f, nextAction: 'Call' })).toMatch(/both/);
    expect(activityFormError({ ...f, nextAction: 'Call', nextActionOn: '2026-08-01' })).toMatch(/before the date/);
    expect(activityFormError(f)).toBeNull();
  });
  it('an inquiry sends its source, a visit its type and inquiry; a prospect sends its name only', () => {
    expect(activityPayload('INQUIRY', { ...f, exhibition: 'Sample Expo' })).toMatchObject({ partyId: 'p', source: 'EMAIL', exhibition: undefined });
    expect(activityPayload('INQUIRY', f)).not.toHaveProperty('visitType');
    expect(activityPayload('VISIT', { ...f, inquiryId: 'q' })).toMatchObject({ visitType: 'SALES', inquiryId: 'q' });
    const p = activityPayload('INQUIRY', { ...f, prospect: true, prospectName: ' Sample Lead ' });
    expect(p).toMatchObject({ prospectName: 'Sample Lead' });
    expect(p).not.toHaveProperty('partyId');
  });
  it('hand-offs need a customer, a waiting line and the right to make the document; close waits for them', () => {
    const u = { permissions: ['sal.inquiry.edit', 'sal.quotation.create'], hiddenFields: [] } as never;
    const party = { id: 'p', code: 'C', name: 'N' };
    expect(activityRights(u, 'sal.inquiry', { status: 'OP', party, toQuote: 1, toService: 1 })).toEqual({ edit: true, cancel: false, close: false, quote: true, service: false });
    expect(activityRights(u, 'sal.inquiry', { status: 'OP', party: null, toQuote: 1, toService: 0 }).quote).toBe(false);
    expect(activityRights(u, 'sal.inquiry', { status: 'OP', party, toQuote: 0, toService: 0 }).close).toBe(true);
    expect(activityRights(u, 'sal.inquiry', { status: 'CL', party, toQuote: 0, toService: 0 }).edit).toBe(false);
  });
});
