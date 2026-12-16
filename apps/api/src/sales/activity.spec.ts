import { activityCloseRefusal, ALL_PERMISSIONS, DEFAULT_SERIES, defaultRolePermissions, handoffRefusal, linesToQuote, linesToService, nextActionRefusal } from '@erp/shared';

/** Phase 5f rules: inquiries and visit reports (packages/shared activity.ts). */
describe('sales activity (5f)', () => {
  const line = { seq: 1, quotationRequired: true, quotationId: null as string | null, serviceRequired: true, serviceRequestId: null as string | null };
  it('lines wait until they have what they ask for', () => {
    const lines = [line, { ...line, seq: 2, quotationId: 'q' }, { ...line, seq: 3, quotationRequired: false, serviceRequired: false }];
    expect(linesToQuote(lines).map((l) => l.seq)).toEqual([1]);
    expect(linesToService(lines).map((l) => l.seq)).toEqual([1, 2]);
  });
  it('hands off only while active, for a customer in Party Master, with a waiting line', () => {
    const a = { status: 'OP', partyId: 'p', waiting: 1, what: 'quotation' as const, label: 'Inquiry' };
    expect(handoffRefusal(a)).toBeNull();
    expect(handoffRefusal({ ...a, status: 'CL' })).toMatch(/Inquiry is Closed/);
    expect(handoffRefusal({ ...a, partyId: null })).toMatch(/prospect/);
    expect(handoffRefusal({ ...a, waiting: 0 })).toMatch(/No line asks/);
  });
  it('closes with remarks once nothing waits', () => {
    expect(activityCloseRefusal({ closeRemarks: ' ', lines: [] })).toMatch(/closing remarks/);
    expect(activityCloseRefusal({ closeRemarks: 'ok', lines: [line] })).toMatch(/2 hand-off/);
    expect(activityCloseRefusal({ closeRemarks: 'ok', lines: [{ ...line, quotationId: 'q', serviceRequestId: 's' }] })).toBeNull();
  });
  it('the next action goes with its date', () => {
    expect(nextActionRefusal('2026-08-01', 'Call', null)).toMatch(/both/);
    expect(nextActionRefusal('2026-08-01', 'Call', '2026-07-31')).toMatch(/before/);
    expect(nextActionRefusal('2026-08-01', null, null)).toBeNull();
  });
  it('series; Sales works both kinds, Service writes visits and reads inquiries', () => {
    expect([DEFAULT_SERIES.INQ, DEFAULT_SERIES.VR]).toEqual(['{T}/INQ/{N:4}/{FY}', '{T}/VR/{N:4}/{FY}']);
    for (const k of ['sal.inquiry.create', 'sal.visit.create', 'ser.service_request.view']) { expect(ALL_PERMISSIONS).toContain(k); expect(defaultRolePermissions('sales')).toContain(k); }
    expect(defaultRolePermissions('service')).toEqual(expect.arrayContaining(['sal.visit.create', 'sal.inquiry.view']));
    expect(defaultRolePermissions('service')).not.toContain('sal.inquiry.create');
  });
});
