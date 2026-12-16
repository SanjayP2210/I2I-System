import { canReceiveChallan, challanReceiveBody, challanReceiveError, receiveLines } from './challanForm';
import { describe, expect, it } from 'vitest';
import type { Challan } from '@/lib/types';
import { canInvoiceChallan, canRetryEinvoice, challanActions, challanBody, emptyChallanForm, formFromChallan, serialsFromText, serialsToText } from './challanForm';

const holder = (...permissions: string[]) => ({ permissions, hiddenFields: [] });

describe('Dispatch Challan page', () => {
  it('against an order sends order lines with a quantity; without an order, the party and item lines', () => {
    const f = { ...emptyChallanForm('2026-07-15'), challanType: 'AGAINST_ORDER', orderId: 'o1', vehicleNo: 'gj01ab1234', qty: { l1: '2', l2: '', l3: '0' } };
    expect(challanBody(f, 3)).toEqual({ challanType: 'AGAINST_ORDER', orderId: 'o1', docDate: '2026-07-15', vehicleNo: 'GJ01AB1234', lines: [{ orderLineId: 'l1', qty: 2 }], rowVersion: 3 });
    const s = { ...emptyChallanForm('2026-07-15'), partyId: 'p1', items: [{ itemId: 'i1', qty: '1', rate: '', godownId: '', locationId: '' }, { itemId: 'i2', qty: '2', rate: '99.5', godownId: 'g1', locationId: 'l1' }, { itemId: '', qty: '1', rate: '', godownId: '', locationId: '' }] };
    expect(challanBody(s)).toMatchObject({ challanType: 'SAMPLE', partyId: 'p1', lines: [{ itemId: 'i1', qty: 1 }, { itemId: 'i2', qty: 2, rate: 99.5, godownId: 'g1', locationId: 'l1' }] });
    expect(challanBody(s)).not.toHaveProperty('orderId');
    // A godown chosen for an order line goes with it; a blank one is the main godown (left to the server).
    expect(challanBody({ ...f, place: { l1: { godownId: 'g2', locationId: '' } } }).lines).toEqual([{ orderLineId: 'l1', qty: 2, godownId: 'g2', locationId: null }]);
  });

  it('a saved challan fills the form', () => {
    const c = {
      challanType: 'AGAINST_ORDER', orderId: 'o1', partyId: 'p1', docDate: '2026-07-15T00:00:00.000Z', lrDate: null, shipToAddress: null, transporterName: 'Sample Roadways',
      vehicleNo: null, lrNo: null, ewayNo: null, remarks: null, lines: [{ orderLineId: 'l1', qty: '2.0000', rate: '1000', item: { id: 'i1' }, godownId: 'g1', locationId: null }],
    } as unknown as Challan;
    expect(formFromChallan(c)).toMatchObject({ docDate: '2026-07-15', transporterName: 'Sample Roadways', qty: { l1: '2' }, place: { l1: { godownId: 'g1', locationId: '' } }, items: [] });
  });

  it('shows only the actions the status and the user allow; cancel waits for the invoice to be cancelled', () => {
    expect(challanActions(holder('dis.challan.edit'), 'DR', false)).toEqual(['submit']);
    expect(challanActions(holder('dis.challan.approve', 'dis.challan.cancel'), 'SB', false)).toEqual(['approve', 'reject', 'cancel']);
    expect(challanActions(holder('dis.challan.cancel'), 'AU', true)).toEqual([]);
    expect(challanActions(holder('dis.challan.cancel'), 'AU', false)).toEqual(['cancel']);
  });

  it('one click to the invoice only from an issued challan against an order without a live invoice', () => {
    const user = holder('dis.invoice.create');
    expect(canInvoiceChallan(user, { status: 'AU', challanType: 'AGAINST_ORDER', liveInvoice: null })).toBe(true);
    expect(canInvoiceChallan(user, { status: 'AU', challanType: 'SAMPLE', liveInvoice: null })).toBe(false);
    expect(canInvoiceChallan(user, { status: 'SB', challanType: 'AGAINST_ORDER', liveInvoice: null })).toBe(false);
    expect(canInvoiceChallan(user, { status: 'AU', challanType: 'AGAINST_ORDER', liveInvoice: { id: 'x', docNo: null, status: 'DR' } })).toBe(false);
    expect(canInvoiceChallan(holder(), { status: 'AU', challanType: 'AGAINST_ORDER', liveInvoice: null })).toBe(false);
  });

  it('serial numbers: one per line or comma-separated, in capitals, repeats reported', () => {
    expect(serialsFromText('sn-1\nsn-2, sn-3')).toEqual({ serials: ['SN-1', 'SN-2', 'SN-3'], problems: [] });
    expect(serialsFromText('a, A').problems).toEqual(['A is entered twice']);
    expect(serialsToText(['A', 'B'])).toBe('A\nB');
  });

  it('the e-invoice retry shows only for a failed job and a user with dis.einvoice.create', () => {
    expect(canRetryEinvoice(holder('dis.einvoice.create'), 'AU', 'FAILED')).toBe(true);
    expect(canRetryEinvoice(holder('dis.einvoice.view'), 'AU', 'FAILED')).toBe(false);
    expect(canRetryEinvoice(holder('dis.einvoice.create'), 'AU', 'GENERATED')).toBe(false);
    expect(canRetryEinvoice(holder('dis.einvoice.create'), 'CN', 'CANCEL_FAILED')).toBe(true);
  });
});

describe('goods back on a challan (5e)', () => {
  const item = { id: 'i', code: 'PUMP', name: 'Sample Pump' };
  const c = { status: 'AU', challanType: 'RETURNABLE', lines: [{ id: 'l1', item, qty: '3', returning: 1, serials: ['A', 'B'] }, { id: 'l2', item, qty: '2', returning: 2, serials: [] }] } as never;
  it('offers the lines still out to a user who makes GRNs', () => {
    expect(receiveLines(c)).toEqual([{ challanLineId: 'l1', label: 'PUMP · Sample Pump', out: 2, serialsOut: ['A', 'B'], qty: '', serials: [] }]);
    expect(canReceiveChallan({ permissions: ['sto.grn.create'], hiddenFields: [] } as never, c)).toBe(true);
    expect(canReceiveChallan({ permissions: [], hiddenFields: [] } as never, c)).toBe(false);
  });
  it('checks the quantity and serial numbers, and sends only what came back', () => {
    const [l] = receiveLines(c);
    expect(challanReceiveError(null, [l])).toMatch(/godown/);
    expect(challanReceiveError('g', [l])).toMatch(/what came back/);
    expect(challanReceiveError('g', [{ ...l, qty: '1' }])).toMatch(/Name the serial/);
    expect(challanReceiveError('g', [{ ...l, qty: '1', serials: ['A'] }])).toBeNull();
    expect(challanReceiveBody('g', [{ ...l, qty: '1', serials: ['A'] }, { ...l, challanLineId: 'x' }])).toEqual({ godownId: 'g', lines: [{ challanLineId: 'l1', qty: 1, serialNos: ['A'] }] });
  });
});
