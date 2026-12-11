import { describe, expect, it } from 'vitest';
import { clearanceBasisText, clearanceControls, paymentMarkerEditable } from './invoiceClearanceRules';

const holder = (...permissions: string[]) => ({ permissions, hiddenFields: [] });
const stop = { code: 'PAYMENT_NOT_RECEIVED', message: 'Advance client: the payment is not confirmed as received' };

describe('Invoice Clearance page', () => {
  it('names the basis, with the credit days for a credit client', () => {
    expect(clearanceBasisText({ basis: 'ADVANCE', order: { creditDays: 0 } })).toBe('Advance');
    expect(clearanceBasisText({ basis: 'CREDIT', order: { creditDays: 30 } })).toBe('Credit, 30 days');
    expect(clearanceBasisText({ basis: 'FREE_REPLACEMENT', order: { creditDays: 0 } })).toBe('Free replacement');
  });

  it('release is enabled only when the rule holds; override is offered only when it stops', () => {
    const both = holder('ord.invoice_clearance.approve', 'ord.invoice_clearance.override');
    expect(clearanceControls(both, { status: 'PENDING', stop: null })).toEqual({ show: true, release: true, releaseEnabled: true, override: false });
    expect(clearanceControls(both, { status: 'PENDING', stop })).toEqual({ show: true, release: true, releaseEnabled: false, override: true });
  });

  it('a user with only one right sees only that control; a released request shows none', () => {
    expect(clearanceControls(holder('ord.invoice_clearance.override'), { status: 'PENDING', stop })).toMatchObject({ show: true, release: false, override: true });
    expect(clearanceControls(holder('ord.invoice_clearance.view'), { status: 'PENDING', stop })).toMatchObject({ show: false, release: false, override: false });
    const both = holder('ord.invoice_clearance.approve', 'ord.invoice_clearance.override');
    for (const status of ['RELEASED', 'OVERRIDDEN'] as const) expect(clearanceControls(both, { status, stop: null }).show).toBe(false);
  });

  it('the payment marker is changed only on a live order by a holder of ord.payment_status.edit', () => {
    const acc = holder('ord.payment_status.edit');
    expect(paymentMarkerEditable(acc, 'A')).toBe(true);
    expect(paymentMarkerEditable(acc, 'PE')).toBe(true);
    for (const s of ['DR', 'SB', 'H', 'CN', 'E']) expect(paymentMarkerEditable(acc, s)).toBe(false);
    expect(paymentMarkerEditable(holder('ord.order.view'), 'A')).toBe(false);
  });
});
