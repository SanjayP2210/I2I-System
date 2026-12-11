import { can, PermissionHolder } from '@/lib/permissions';
import type { InvoiceClearanceRow } from '@/lib/types';

const BASIS = { ADVANCE: 'Advance', CREDIT: 'Credit', FREE_REPLACEMENT: 'Free replacement' } as const;

/** How the order is paid for, as the page header shows it: Advance, Credit with its days, or Free replacement. */
export const clearanceBasisText = (r: Pick<InvoiceClearanceRow, 'basis'> & { order: { creditDays: number } }) =>
  `${BASIS[r.basis]}${r.basis === 'CREDIT' ? `, ${r.order.creditDays} days` : ''}`;

/**
 * What a pending clearance offers this user: Release while the rule holds (no stop), Override only when the rule
 * stops it. Nothing once released. The server checks again, and refuses the user who entered the order.
 */
export function clearanceControls(user: PermissionHolder | null | undefined, r: Pick<InvoiceClearanceRow, 'status' | 'stop'>) {
  const pending = r.status === 'PENDING';
  const release = pending && can(user, 'ord.invoice_clearance.approve');
  const override = pending && can(user, 'ord.invoice_clearance.override');
  return { show: release || override, release, releaseEnabled: release && !r.stop, override: override && !!r.stop };
}

/** The payment marker (01 #40) is changed only on a live order (authorised or part executed) by a holder of ord.payment_status.edit. */
export const paymentMarkerEditable = (user: PermissionHolder | null | undefined, orderStatus: string) =>
  can(user, 'ord.payment_status.edit') && (orderStatus === 'A' || orderStatus === 'PE');
