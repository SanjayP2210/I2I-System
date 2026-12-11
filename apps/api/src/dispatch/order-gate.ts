import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ORDER_STATUSES, OrderStatus } from '@erp/shared';
import { AuthUser, WorkContext } from '../common/auth';

type Tx = Prisma.TransactionClient;
export const dispatchFail = (code: string, message: string, field?: string) => new BadRequestException({ code, message, ...(field ? { fieldErrors: [{ field, message }] } : {}) });

/**
 * The order a challan or an invoice is made from, locked for the save (06 step 10, the gate-2 hard stop): it must be
 * in the branch and the user's Sales scope, live (authorised or part executed) and released by Invoice Clearance
 * (released or overridden). Challans and invoices of one order take one lock, so two saves never take the same
 * quantity.
 */
export async function releasedOrder(tx: Tx, u: AuthUser, ctx: WorkContext, orderId: string, scope: Prisma.OrderWhereInput) {
  const order = await tx.order.findFirst({ where: { id: orderId, tenantId: u.tenantId, branchId: ctx.branchId, ...scope }, include: { invoiceClearance: true } });
  if (!order) throw new NotFoundException('Order not found');
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`inv:${order.id}`}))`;
  if (order.status !== 'A' && order.status !== 'PE') throw dispatchFail('ORDER_NOT_LIVE', `Order is ${ORDER_STATUSES[order.status as OrderStatus]}: only an authorised or part-executed order is dispatched or invoiced`);
  if (!order.invoiceClearance || !['RELEASED', 'OVERRIDDEN'].includes(order.invoiceClearance.status)) {
    throw dispatchFail('INVOICE_NOT_CLEARED', 'Invoice Clearance has not released this order: payment received (advance) or credit terms met first');
  }
  return order;
}
