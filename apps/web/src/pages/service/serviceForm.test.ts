import { describe, expect, it } from 'vitest';
import { canWorkVisits, emptyServiceRequest, emptyVisit, formCharges, serviceActions, serviceFormError, servicePayload } from './serviceForm';

/** Service Request form rules (5a). Invented sample data. */
describe('service request form', () => {
  const base = () => ({ ...emptyServiceRequest('2026-08-01'), partyId: 'p-1', serialId: 's-1', itemId: 'i-1', invoiceId: 'inv-1', complaint: 'Sample pump noise', serviceById: 'u-9' });

  it('needs the customer, a machine or product, the complaint and the engineer', () => {
    expect(serviceFormError(base())).toBeNull();
    expect(serviceFormError({ ...base(), partyId: null })).toMatch(/customer/);
    expect(serviceFormError({ ...base(), serialId: null, itemId: null })).toMatch(/product/);
    expect(serviceFormError({ ...base(), complaint: ' ' })).toMatch(/complaint/);
    expect(serviceFormError({ ...base(), serviceById: null })).toMatch(/engineer/);
  });

  it('no charges on a non-chargeable request; visits in order and not before the request', () => {
    expect(serviceFormError({ ...base(), serviceType: 'NON_CHARGEABLE', lumpSum: '100' })).toMatch(/no charges/);
    expect(serviceFormError({ ...base(), visits: [{ ...emptyVisit('2026-08-03'), toDate: '2026-08-02' }] })).toMatch(/Visit 1: .*end before/);
    expect(serviceFormError({ ...base(), visits: [emptyVisit('2026-07-30')] })).toMatch(/before the request/);
  });

  it('shows the estimated charges the approval is judged on', () => {
    const f = { ...base(), perDayCharges: '1500', travelCharges: '300', visits: [{ ...emptyVisit('2026-08-03'), toDate: '2026-08-04' }] };
    expect(formCharges(f)).toBe(3300);
  });

  it('a serial brings its product and invoice, so they are not sent; a non-chargeable request sends no charges', () => {
    const p = servicePayload({ ...base(), perDayCharges: '1500', complaintBy: ' ', teamIds: ['u-2'] });
    expect(p).toMatchObject({ serialId: 's-1', itemId: null, invoiceId: null, perDayCharges: 1500, lumpSum: 0, complaintBy: undefined, teamIds: ['u-2'] });
    expect(servicePayload({ ...base(), serialId: null })).toMatchObject({ itemId: 'i-1', invoiceId: 'inv-1' });
    expect(servicePayload({ ...base(), serviceType: 'NON_CHARGEABLE', perDayCharges: '5' })).not.toHaveProperty('perDayCharges');
  });

  it('the entry user cannot approve; others with the key can; visits and close while assigned', () => {
    const keys = { permissions: ['ser.service_request.edit', 'ser.service_request.approve', 'ser.service_request.cancel'], hiddenFields: [] };
    const d = { status: 'SB' as const, enteredBy: 'u1' };
    expect(serviceActions({ ...keys, userId: 'u1' }, d)).toEqual(['cancel']);
    expect(serviceActions({ ...keys, userId: 'u3' }, d)).toEqual(['approve', 'reject', 'cancel']);
    expect(serviceActions({ ...keys, userId: 'u3' }, { ...d, status: 'DR' })).toEqual(['submit', 'cancel']);
    expect(serviceActions({ ...keys, userId: 'u3' }, { ...d, status: 'CL' })).toEqual([]);
    expect(canWorkVisits(keys, { status: 'AS' })).toBe(true);
    expect(canWorkVisits(keys, { status: 'DR' })).toBe(false);
    expect(canWorkVisits({ permissions: ['ser.service_request.view'], hiddenFields: [] }, { status: 'AS' })).toBe(false);
  });
});
