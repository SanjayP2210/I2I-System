import {
  ALL_PERMISSIONS, DEFAULT_SERIES, DEFAULT_SETTINGS, defaultRolePermissions, serviceCharges, serviceChargesRefusal, serviceCloseRefusal, serviceRequestActionRefusal,
  visitDays, visitRefusal, warrantyEnd, warrantyMonthsFor, warrantyStatus,
} from '@erp/shared';
import { WarrantyService } from './warranty.service';

/** Phase 5a rules: warranty from serials, and Service Request. Invented sample data. */
describe('warranty', () => {
  it('runs from the invoice date for the months, ending the day before', () => {
    expect(warrantyEnd('2026-07-20', 12)).toBe('2027-07-19');
    expect(warrantyEnd('2026-07-01', 18)).toBe('2027-12-31');
    expect(warrantyEnd(new Date('2026-04-15T00:00:00Z'), 1)).toBe('2026-05-14');
  });
  it('a start on a day the end month lacks runs to that month\'s end, less a day (as Postgres in the backfill)', () => {
    expect(warrantyEnd('2026-01-31', 1)).toBe('2026-02-27');
    expect(warrantyEnd('2027-01-31', 13)).toBe('2028-02-28'); // leap year: 29 Feb less a day
  });
  it('zero months: no warranty', () => {
    expect(warrantyEnd('2026-07-20', 0)).toBeNull();
  });
  it('the item\'s months, else the company default; never negative', () => {
    expect(warrantyMonthsFor(18, 12)).toBe(18);
    expect(warrantyMonthsFor(null, 12)).toBe(12);
    expect(warrantyMonthsFor(0, 12)).toBe(0);
    expect(warrantyMonthsFor(null, -3)).toBe(0);
    expect(DEFAULT_SETTINGS.defaultWarrantyMonths).toBe(12);
  });
  it('in warranty to the last day inclusive; unknown with no end', () => {
    expect(warrantyStatus('2027-07-19', '2027-07-19')).toBe('IN_WARRANTY');
    expect(warrantyStatus('2027-07-19', '2027-07-20')).toBe('OUT_OF_WARRANTY');
    expect(warrantyStatus(null, '2027-07-20')).toBe('UNKNOWN');
  });
});

describe('service request', () => {
  it('steps: edit and submit a draft or rejected one; approve a submitted one; visits and close while assigned', () => {
    expect(serviceRequestActionRefusal('DR', 'edit')).toBeNull();
    expect(serviceRequestActionRefusal('RJ', 'submit')).toBeNull();
    expect(serviceRequestActionRefusal('SB', 'edit')).toMatch(/Pending authorisation/);
    expect(serviceRequestActionRefusal('SB', 'approve')).toBeNull();
    expect(serviceRequestActionRefusal('DR', 'approve')).toMatch(/submitted/);
    expect(serviceRequestActionRefusal('AS', 'visits')).toBeNull();
    expect(serviceRequestActionRefusal('DR', 'visits')).toMatch(/assigned/);
    expect(serviceRequestActionRefusal('AS', 'close')).toBeNull();
    expect(serviceRequestActionRefusal('CL', 'close')).toMatch(/Closed/);
    expect(serviceRequestActionRefusal('CL', 'cancel')).toMatch(/no longer/);
    expect(serviceRequestActionRefusal('AS', 'cancel')).toBeNull();
  });

  it('visits: dates in order, not before the request', () => {
    expect(visitRefusal({ fromDate: '2026-08-02', toDate: '2026-08-03' }, '2026-08-01')).toBeNull();
    expect(visitRefusal({ fromDate: '2026-08-03', toDate: '2026-08-02' }, '2026-08-01')).toMatch(/end before/);
    expect(visitRefusal({ fromDate: '2026-07-30', toDate: '2026-08-02' }, '2026-08-01')).toMatch(/before the request/);
    expect(visitRefusal({ fromDate: '2026-08-02', toDate: '2026-08-02', status: 'LATER' }, '2026-08-01')).toMatch(/Assigned or Done/);
  });

  it('estimated charges: per day times days on site, plus lump sum, travel and boarding', () => {
    const visits = [{ fromDate: '2026-08-02', toDate: '2026-08-03' }, { fromDate: '2026-08-10', toDate: '2026-08-10' }];
    expect(visitDays(visits)).toBe(3);
    expect(serviceCharges({ perDayCharges: 1500.5, lumpSum: 200, travelCharges: 350.25, boardingCharges: 400 }, visits)).toBe(5451.75);
    expect(serviceCharges({}, [])).toBe(0);
  });

  it('charges: never negative; none on a non-chargeable request', () => {
    expect(serviceChargesRefusal('CHARGEABLE', { perDayCharges: 100 })).toBeNull();
    expect(serviceChargesRefusal('CHARGEABLE', { lumpSum: -1 })).toMatch(/negative/);
    expect(serviceChargesRefusal('NON_CHARGEABLE', { travelCharges: 10 })).toMatch(/no charges/);
    expect(serviceChargesRefusal('NON_CHARGEABLE', {})).toBeNull();
  });

  it('close: remarks, a date from the request to today, every visit done', () => {
    const base = { closingRemarks: 'Bearing replaced', closedOn: '2026-08-05', requestDate: '2026-08-01', today: '2026-08-10', visits: [{ status: 'DONE' }] };
    expect(serviceCloseRefusal(base)).toBeNull();
    expect(serviceCloseRefusal({ ...base, closingRemarks: ' ' })).toMatch(/closing remarks/);
    expect(serviceCloseRefusal({ ...base, closedOn: '2026-07-31' })).toMatch(/before the request/);
    expect(serviceCloseRefusal({ ...base, closedOn: '2026-08-11' })).toMatch(/future/);
    expect(serviceCloseRefusal({ ...base, visits: [{ status: 'DONE' }, { status: 'ASSIGNED' }] })).toMatch(/1 visit/);
  });

  it('SR series; keys in the catalog, Admin holds all, Service works them, Sales reads the register, nobody else approves', () => {
    expect(DEFAULT_SERIES.SR).toBe('{T}/SR/{N:5}/{FY}');
    const keys = ['ser.warranty.view', 'ser.warranty.export', 'ser.warranty.print', 'ser.service_request.approve'];
    for (const k of keys) expect(ALL_PERMISSIONS).toContain(k);
    expect(defaultRolePermissions('admin')).toEqual(expect.arrayContaining(keys));
    expect(defaultRolePermissions('service')).toEqual(expect.arrayContaining(['ser.service_request.create', 'ser.warranty.view', 'mst.party.view', 'mst.item.view']));
    expect(defaultRolePermissions('service')).not.toContain('ser.service_request.approve');
    expect(defaultRolePermissions('sales')).toContain('ser.warranty.view');
    expect(defaultRolePermissions('stores')).not.toContain('ser.warranty.view');
  });
});

describe('invoice.issued: WarrantyService (5a)', () => {
  const issued = { tenantId: 't1', invoiceId: 'i1', docNo: 'INV/2627/0001', orderId: 'o1', branchId: 'b1', gstin: 'G', invoiceTotal: '1180.00', issuedBy: 'u1' };
  const make = (stamp: jest.Mock) => {
    const tx = {};
    const prisma = { $transaction: jest.fn((fn: (t: unknown) => unknown) => fn(tx)) };
    const audit = { log: jest.fn().mockResolvedValue({}) };
    return { svc: new WarrantyService(prisma as never, audit as never, { stampWarranty: stamp } as never), audit, tx };
  };

  it('stamps the invoice\'s serials and audits how many, in the same transaction', async () => {
    const { svc, audit, tx } = make(jest.fn().mockResolvedValue(2));
    await expect(svc.onInvoiceIssued(issued)).resolves.toBe(2);
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'WARRANTY_STARTED', entityId: 'i1', after: { serials: 2 } }), tx);
  });
  it('no serials: nothing audited', async () => {
    const { svc, audit } = make(jest.fn().mockResolvedValue(0));
    await svc.onInvoiceIssued(issued);
    expect(audit.log).not.toHaveBeenCalled();
  });
  it('a failure is audited WARRANTY_FAILED and never thrown back to the issue', async () => {
    const { svc, audit } = make(jest.fn().mockRejectedValue(new Error('gone')));
    await expect(svc.onInvoiceIssued(issued)).resolves.toBe(0);
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'WARRANTY_FAILED', reason: 'Invoice INV/2627/0001: gone' }));
  });
});
