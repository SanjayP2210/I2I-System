import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { Prisma } from '@prisma/client';
import { INVOICE_CLEARANCE_DOC, invoiceClearanceRefusal, isCreditClient, isFreeReplacementOrder, ORDER_DOC, OrderStatus, PaymentStatus } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, paging } from '../common/list';
import { orderScope } from '../production/order-bom.service';
import { PRODUCTION_COMPLETED, ProductionCompletedEvent } from '../production/prod-order.service';
import { ORDER_CONFIRMED, OrderConfirmedEvent } from './order-events';
import type { InvoiceClearanceActDto, InvoiceClearanceListQuery, PaymentStatusDto } from './orders.dto';

type Tx = Prisma.TransactionClient;

/** Raised after the commit when an order is released for invoicing (04 Events); Invoice Entry uses the release. */
export const INVOICE_CLEARED = 'invoice.cleared';
export interface InvoiceClearedEvent { tenantId: string; orderId: string; docNo: string; branchId: string; override: boolean; releasedBy: string }

const fail = (code: string, message: string, field?: string) => new BadRequestException({ code, message, ...(field ? { fieldErrors: [{ field, message }] } : {}) });

/**
 * Invoice Clearance (gate 2, 06 step 9): the hard stop before invoicing. Each cleared order has one request, made by
 * order.confirmed (or by the migration for orders cleared before this slice). Order control releases it when the
 * payment rule holds: an advance client has paid, a credit client meets its credit terms (invoiceClearanceRefusal).
 * Until Phase 4 brings receipts, the payment status is a field on the order set by an authorised user
 * (ord.payment_status.edit). Only ord.invoice_clearance.override passes the stop, with a reason written to
 * sys_override_log. The releaser is another user than the order's maker. Raises invoice.cleared after the commit.
 */
@Injectable()
export class InvoiceClearanceService {
  constructor(private prisma: PrismaService, private audit: AuditService, private events: EventEmitter2) {}

  private readonly include = {
    order: {
      select: {
        id: true, docNo: true, docDate: true, deliveryDate: true, status: true, orderType: true, dispatchRemarks: true, creditDays: true, advancePct: true,
        grandTotal: true, confirmedAmount: true, clearedAt: true, paymentStatus: true, paymentStatusAt: true, paymentStatusRemarks: true, enteredBy: true, rowVersion: true,
        party: { select: { id: true, code: true, name: true } }, orderBy: { select: { fullName: true } },
        invoices: { where: { status: 'AU' }, select: { invoiceTotal: true } },
      },
    },
  } as const;

  /** A worklist row: the order, its payment basis, what invoiced so far, and why it cannot be released yet (or null). */
  private row(r: Prisma.InvoiceClearanceGetPayload<{ include: InvoiceClearanceService['include'] }>) {
    const { invoices, ...order } = r.order;
    const invoiced = invoices.reduce((s, i) => s.add(i.invoiceTotal), new Prisma.Decimal(0));
    const stop = r.status === 'PENDING' ? invoiceClearanceRefusal({
      orderStatus: order.status as OrderStatus, orderType: order.orderType, orderCleared: !!order.clearedAt, creditDays: order.creditDays, paymentStatus: order.paymentStatus as PaymentStatus,
    }) : null;
    return {
      ...r, order, invoicedTotal: invoiced.toFixed(2),
      basis: isFreeReplacementOrder(order.orderType) ? 'FREE_REPLACEMENT' : isCreditClient(order.creditDays) ? 'CREDIT' : 'ADVANCE',
      stop,
    };
  }

  async list(u: AuthUser, ctx: WorkContext, q: InvoiceClearanceListQuery) {
    const p = paging(q);
    const where: Prisma.InvoiceClearanceWhereInput = {
      tenantId: u.tenantId, order: { ...(await orderScope(this.prisma, u, ctx)), ...(q.q ? { OR: [{ docNo: { contains: q.q, mode: 'insensitive' } }, { party: { name: { contains: q.q, mode: 'insensitive' } } }] } : {}) },
      ...(q.status === 'RELEASED' ? { status: { in: ['RELEASED', 'OVERRIDDEN'] } } : q.status ? { status: q.status } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.invoiceClearance.findMany({ where, include: this.include, orderBy: { requestedAt: 'asc' }, take: p.take, skip: p.skip }),
      this.prisma.invoiceClearance.count({ where }),
    ]);
    return listPage(items.map((r) => this.row(r)), total, p);
  }

  /** The request of an order of the request's branch and year, in the user's scope; 404 otherwise. */
  private async load(db: Tx | PrismaService, u: AuthUser, ctx: WorkContext, id: string) {
    const r = await db.invoiceClearance.findFirst({ where: { id, tenantId: u.tenantId, order: await orderScope(db, u, ctx) }, include: this.include });
    if (!r) throw new NotFoundException('Invoice clearance not found');
    return r;
  }

  async get(u: AuthUser, ctx: WorkContext, id: string) { return this.row(await this.load(this.prisma, u, ctx, id)); }

  /** The payment status of an order (until Phase 4 receipts): set by a user with ord.payment_status.edit, audited. */
  async setPaymentStatus(u: AuthUser, ctx: WorkContext, orderId: string, dto: PaymentStatusDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.order.findFirst({ where: { id: orderId, ...(await orderScope(tx, u, ctx)) } });
      if (!before) throw new NotFoundException('Order not found');
      if (before.status !== 'A' && before.status !== 'PE') throw fail('ORDER_NOT_LIVE', 'The payment status is set on an authorised or part-executed order');
      const data = { paymentStatus: dto.paymentStatus, paymentStatusBy: u.userId, paymentStatusAt: new Date(), paymentStatusRemarks: dto.remarks?.trim() || null };
      const res = await tx.order.updateMany({ where: { id: orderId, tenantId: u.tenantId, rowVersion: dto.rowVersion }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'PAYMENT_STATUS', entity: ORDER_DOC.docType, entityId: orderId, before: { paymentStatus: before.paymentStatus }, after: data }, tx);
      return tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { id: true, paymentStatus: true, paymentStatusAt: true, paymentStatusRemarks: true, rowVersion: true } });
    });
  }

  /** Release (approve) when the rule holds, or override the payment stop with a reason. */
  async release(u: AuthUser, ctx: WorkContext, id: string, dto: InvoiceClearanceActDto, override = false) {
    let cleared: InvoiceClearedEvent | null = null;
    const result = await this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      const reason = dto.reason?.trim() || null;
      if (override && !reason) throw new BadRequestException({ code: 'REASON_REQUIRED', message: 'Give a reason to override the invoice clearance', fieldErrors: [{ field: 'reason', message: 'Required' }] });
      if (before.status !== 'PENDING') throw fail('ALREADY_RELEASED', 'This order is already released for invoicing');
      if (before.order.enteredBy === u.userId) {
        await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'RELEASE_REFUSED', entity: INVOICE_CLEARANCE_DOC.docType, entityId: id, reason: 'maker cannot release own order' });
        throw new ForbiddenException({ code: 'MAKER_CHECKER', message: 'You entered this order, so another user must release it for invoicing' });
      }
      const o = before.order;
      const why = invoiceClearanceRefusal({ orderStatus: o.status as OrderStatus, orderType: o.orderType, orderCleared: !!o.clearedAt, creditDays: o.creditDays, paymentStatus: o.paymentStatus as PaymentStatus }, { override });
      if (why) {
        await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'RELEASE_REFUSED', entity: INVOICE_CLEARANCE_DOC.docType, entityId: id, reason: why.message });
        throw fail(why.code, why.message);
      }
      const now = new Date();
      // An override is recorded as such only when the payment rule would have stopped the order.
      const stopped = !!invoiceClearanceRefusal({ orderStatus: o.status as OrderStatus, orderType: o.orderType, orderCleared: !!o.clearedAt, creditDays: o.creditDays, paymentStatus: o.paymentStatus as PaymentStatus });
      const overridden = override && stopped;
      const data = {
        status: overridden ? 'OVERRIDDEN' : 'RELEASED', releasedBy: u.userId, releasedAt: now, override: overridden,
        overrideReason: overridden ? reason : null, remarks: (override ? null : reason) ?? dto.remarks?.trim() ?? null,
      };
      const res = await tx.invoiceClearance.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: 'PENDING' }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      if (overridden) {
        await tx.overrideLog.create({ data: { tenantId: u.tenantId, rule: 'invoice_clearance', entity: ORDER_DOC.docType, entityId: o.id, docNo: o.docNo, approverId: u.userId, reason: reason!, at: now, createdBy: u.userId, updatedBy: u.userId } });
      }
      await this.audit.log({
        tenantId: u.tenantId, userId: u.userId, action: overridden ? 'OVERRIDE' : 'RELEASE', entity: INVOICE_CLEARANCE_DOC.docType, entityId: id,
        before: { status: 'PENDING', paymentStatus: o.paymentStatus }, after: { ...data, orderId: o.id, orderNo: o.docNo }, reason: reason ?? undefined,
      }, tx);
      const branch = await tx.order.findUniqueOrThrow({ where: { id: o.id }, select: { branchId: true } });
      cleared = { tenantId: u.tenantId, orderId: o.id, docNo: o.docNo, branchId: branch.branchId, override: overridden, releasedBy: u.userId };
      return this.row(await this.load(tx, u, ctx, id));
    });
    if (cleared) await this.events.emitAsync(INVOICE_CLEARED, cleared);
    return result;
  }

  /** A request for the order (once): made when Order Clearance confirms it. */
  async request(tenantId: string, orderId: string, userId: string | null, db: Tx | PrismaService = this.prisma) {
    const existing = await db.invoiceClearance.findUnique({ where: { orderId } });
    if (existing) return existing;
    const r = await db.invoiceClearance.create({ data: { tenantId, orderId, requestedBy: userId, createdBy: userId, updatedBy: userId } });
    await this.audit.log({ tenantId, userId: userId ?? undefined, action: 'CREATE', entity: INVOICE_CLEARANCE_DOC.docType, entityId: r.id, after: { orderId, status: 'PENDING' } }, db as Tx);
    return r;
  }

  /** Voids a release when the order is changed again (hold, edit, approve): it waits for clearance once more. */
  async reset(tx: Tx, u: AuthUser, orderId: string) {
    const r = await tx.invoiceClearance.findUnique({ where: { orderId } });
    if (!r || r.status === 'PENDING') return;
    await tx.invoiceClearance.update({ where: { id: r.id }, data: { status: 'PENDING', releasedBy: null, releasedAt: null, override: false, overrideReason: null, ...versionBump(u) } });
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'RESET', entity: INVOICE_CLEARANCE_DOC.docType, entityId: r.id, before: { status: r.status }, after: { status: 'PENDING' }, reason: 'Order changed: clearance needed again' }, tx);
  }
}

/**
 * Listens for order.confirmed (the order enters the Invoice Clearance worklist) and production.completed (the request
 * shows production complete). A failure never undoes the event's own change; it is logged.
 */
@Injectable()
export class InvoiceClearanceListener {
  private readonly log = new Logger('InvoiceClearanceListener');
  constructor(private svc: InvoiceClearanceService, private prisma: PrismaService) {}

  @OnEvent(ORDER_CONFIRMED)
  async onConfirmed(e: OrderConfirmedEvent) {
    try { await this.svc.request(e.tenantId, e.orderId, e.clearedBy); } catch (err) { this.log.warn(`No invoice clearance request for ${e.docNo}: ${(err as Error).message}`); }
  }

  @OnEvent(PRODUCTION_COMPLETED)
  async onProductionCompleted(e: ProductionCompletedEvent) {
    try {
      // Complete when no production order of the order is still open.
      const open = await this.prisma.prodOrder.count({ where: { tenantId: e.tenantId, orderId: e.orderId, status: { notIn: ['CL', 'CN'] } } });
      if (open) return;
      const r = await this.svc.request(e.tenantId, e.orderId, e.completedBy);
      await this.prisma.invoiceClearance.update({ where: { id: r.id }, data: { productionCompletedAt: new Date() } });
    } catch (err) {
      this.log.warn(`Invoice clearance not marked for ${e.orderNo}: ${(err as Error).message}`);
    }
  }
}
