import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { Prisma } from '@prisma/client';
import {
  advanceRequired, clearancePaymentBasis, CreditPosition, INVOICE_CLEARANCE_DOC, InvoiceClearanceInput, invoiceClearanceRefusal, isCreditClient, isFreeReplacementOrder, ORDER_DOC, OrderStatus, PaymentStatus,
  RECEIPT_ALLOCATED,
} from '@erp/shared';
import { OpenItemService, ReceiptAllocatedEvent } from '../accounts/open-items.service';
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
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

type OrderPay = {
  status: string; orderType: string; clearedAt: Date | null; creditDays: number; paymentStatus: string;
  advanceAmount: Prisma.Decimal; advancePct: Prisma.Decimal; confirmedAmount: Prisma.Decimal; grandTotal: Prisma.Decimal; receiptsCovered: Prisma.Decimal;
};
/** The gate's input for an order (4a: an advance client's required amount and what receipts cover; 4b: a credit client's position). */
const gateInput = (o: OrderPay, covered = num(o.receiptsCovered), credit?: CreditPosition): InvoiceClearanceInput => ({
  ...(credit ? { credit } : {}),
  orderStatus: o.status as OrderStatus, orderType: o.orderType, orderCleared: !!o.clearedAt, creditDays: o.creditDays, paymentStatus: o.paymentStatus as PaymentStatus,
  advanceRequired: advanceRequired({ advanceAmount: num(o.advanceAmount), advancePct: num(o.advancePct), confirmedAmount: num(o.confirmedAmount), grandTotal: num(o.grandTotal) }),
  advanceCovered: covered,
});

/**
 * Invoice Clearance (gate 2, 06 step 9): the hard stop before invoicing. Each cleared order has one request, made by
 * order.confirmed (or by the migration for orders cleared before this slice). Order control releases it when the
 * payment rule holds: an advance client has paid, a credit client meets its credit terms (invoiceClearanceRefusal).
 * Since Phase 4a an advance client's payment is met by posted receipts (allocated to the order's bills or held as its
 * advance) covering what the order needs (advanceRequired); the payment status set by hand (ord.payment_status.edit) is
 * kept only as a labelled, audited fallback. The basis used is recorded on the release (payment_basis). Only ord.invoice_clearance.override passes the stop, with a reason written to
 * sys_override_log. The releaser is another user than the order's maker. Raises invoice.cleared after the commit.
 */
@Injectable()
export class InvoiceClearanceService {
  constructor(private prisma: PrismaService, private audit: AuditService, private events: EventEmitter2, private openItems: OpenItemService) {}

  private readonly include = {
    order: {
      select: {
        id: true, docNo: true, docDate: true, deliveryDate: true, status: true, orderType: true, dispatchRemarks: true, creditDays: true, advancePct: true,
        advanceAmount: true, receiptsCovered: true, invoiceToId: true, receiptsCoveredAt: true, grandTotal: true, confirmedAmount: true, clearedAt: true, paymentStatus: true, paymentStatusAt: true, paymentStatusRemarks: true, enteredBy: true, rowVersion: true,
        party: { select: { id: true, code: true, name: true, creditLimit: true } }, orderBy: { select: { fullName: true } },
        invoices: { where: { status: 'AU' }, select: { invoiceTotal: true } },
      },
    },
  } as const;

  /** A worklist row: the order, its payment basis, what invoiced so far, and why it cannot be released yet (or null). */
  private row(r: Prisma.InvoiceClearanceGetPayload<{ include: InvoiceClearanceService['include'] }>, credit?: CreditPosition) {
    const { invoices, ...order } = r.order;
    const invoiced = invoices.reduce((s, i) => s.add(i.invoiceTotal), new Prisma.Decimal(0));
    const g = gateInput(order, undefined, credit);
    const stop = r.status === 'PENDING' ? invoiceClearanceRefusal(g) : null;
    return {
      ...r, order, invoicedTotal: invoiced.toFixed(2),
      basis: isFreeReplacementOrder(order.orderType) ? 'FREE_REPLACEMENT' : isCreditClient(order.creditDays) ? 'CREDIT' : 'ADVANCE',
      stop,
      // 4a: receipts are the source for an advance client; the manual marker is the fallback.
      payment: { required: (g.advanceRequired ?? 0).toFixed(2), covered: (g.advanceCovered ?? 0).toFixed(2), coveredAt: order.receiptsCoveredAt, wouldPassBy: clearancePaymentBasis(g) },
      // 4b: a credit client's overdue bills, what it owes, its limit and what this order adds.
      credit: credit ?? null,
    };
  }

  /**
   * A credit client's position (4b): its open receivable bills in every branch (overdue: past their due date, which
   * the payment term or credit days set), what it owes, its credit limit (Party Master) and the order's value not
   * invoiced yet. Null for an advance client or a free replacement.
   */
  async creditPosition(db: Tx | PrismaService, tenantId: string, o: { orderType: string; creditDays: number; partyId?: string; invoiceToId: string | null; party: { id: string; creditLimit: Prisma.Decimal | null }; grandTotal: Prisma.Decimal; confirmedAmount: Prisma.Decimal; invoices: { invoiceTotal: Prisma.Decimal }[] }): Promise<CreditPosition | undefined> {
    if (isFreeReplacementOrder(o.orderType) || !isCreditClient(o.creditDays)) return undefined;
    const partyId = o.invoiceToId ?? o.party.id;
    const items = await db.openItem.findMany({ where: { tenantId, partyId, side: 'R', status: 'OPEN' }, select: { amount: true, settledAmount: true, dueDate: true } });
    const today = new Date().toISOString().slice(0, 10);
    const owe = (i: { amount: Prisma.Decimal; settledAmount: Prisma.Decimal }) => num(i.amount) - num(i.settledAmount);
    const overdue = items.filter((i) => i.dueDate.toISOString().slice(0, 10) < today);
    const limitParty = partyId === o.party.id ? o.party : await db.party.findFirst({ where: { id: partyId, tenantId }, select: { creditLimit: true } });
    const value = num(o.confirmedAmount) > 0 ? num(o.confirmedAmount) : num(o.grandTotal);
    const invoiced = o.invoices.reduce((s, i) => s + num(i.invoiceTotal), 0);
    const r2 = (n: number) => Math.round(n * 100) / 100;
    return {
      overdueBills: overdue.length, overdue: r2(overdue.reduce((s, i) => s + owe(i), 0)), outstanding: r2(items.reduce((s, i) => s + owe(i), 0)),
      creditLimit: limitParty?.creditLimit === null || limitParty?.creditLimit === undefined ? null : num(limitParty.creditLimit), orderPending: r2(Math.max(0, value - invoiced)),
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
    const rows = [];
    for (const r of items) rows.push(this.row(r, r.status === 'PENDING' ? await this.creditPosition(this.prisma, u.tenantId, r.order) : undefined));
    return listPage(rows, total, p);
  }

  /** The request of an order of the request's branch and year, in the user's scope; 404 otherwise. */
  private async load(db: Tx | PrismaService, u: AuthUser, ctx: WorkContext, id: string) {
    const r = await db.invoiceClearance.findFirst({ where: { id, tenantId: u.tenantId, order: await orderScope(db, u, ctx) }, include: this.include });
    if (!r) throw new NotFoundException('Invoice clearance not found');
    return r;
  }

  /** One request, with what receipts cover worked out now. */
  async get(u: AuthUser, ctx: WorkContext, id: string) {
    const r = await this.load(this.prisma, u, ctx, id);
    const covered = await this.openItems.coverage(this.prisma, u.tenantId, r.orderId);
    return this.row({ ...r, order: { ...r.order, receiptsCovered: new Prisma.Decimal(covered) } }, await this.creditPosition(this.prisma, u.tenantId, r.order));
  }

  /** Works out what receipts cover for an order and keeps it on the order (no new rowVersion: a derived figure). */
  async refreshCover(db: Tx | PrismaService, tenantId: string, orderId: string): Promise<{ before: number; covered: number }> {
    const o = await db.order.findFirst({ where: { id: orderId, tenantId }, select: { receiptsCovered: true } });
    if (!o) return { before: 0, covered: 0 };
    const covered = await this.openItems.coverage(db, tenantId, orderId);
    if (covered !== num(o.receiptsCovered)) await db.order.update({ where: { tenantId: tenantId, id: orderId }, data: { receiptsCovered: covered, receiptsCoveredAt: new Date() } });
    return { before: num(o.receiptsCovered), covered };
  }

  /** The payment status of an order (until Phase 4 receipts): set by a user with ord.payment_status.edit, audited. */
  async setPaymentStatus(u: AuthUser, ctx: WorkContext, orderId: string, dto: PaymentStatusDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.order.findFirst({ where: { id: orderId, ...(await orderScope(tx, u, ctx)) } });
      if (!before) throw new NotFoundException('Order not found');
      if (before.status !== 'A' && before.status !== 'PE') throw fail('ORDER_NOT_LIVE', 'The payment status is set on an authorised or part-executed order');
      const data = { paymentStatus: dto.paymentStatus, paymentStatusBy: u.userId, paymentStatusAt: new Date(), paymentStatusRemarks: dto.remarks?.trim() || null };
      const res = await tx.order.updateMany({ where: { id: orderId, tenantId: u.tenantId, rowVersion: dto.rowVersion }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'PAYMENT_STATUS', entity: ORDER_DOC.docType, entityId: orderId, before: { paymentStatus: before.paymentStatus }, after: { ...data, source: 'MANUAL_MARKER' }, reason: 'Manual marker (fallback): posted receipts are the source of Invoice Clearance' }, tx);
      return tx.order.findUniqueOrThrow({ where: { tenantId: u.tenantId, id: orderId }, select: { id: true, paymentStatus: true, paymentStatusAt: true, paymentStatusRemarks: true, rowVersion: true } });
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
      // 4a: what posted receipts cover now (kept on the order too).
      const { covered } = await this.refreshCover(tx, u.tenantId, o.id);
      // 4b: a credit client is stopped by overdue bills or its credit limit (only the override passes).
      const g = gateInput(o, covered, await this.creditPosition(tx, u.tenantId, o));
      const why = invoiceClearanceRefusal(g, { override });
      if (why) {
        await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'RELEASE_REFUSED', entity: INVOICE_CLEARANCE_DOC.docType, entityId: id, reason: why.message });
        throw fail(why.code, why.message);
      }
      const now = new Date();
      // An override is recorded as such only when the payment rule would have stopped the order.
      const stopped = !!invoiceClearanceRefusal(g);
      const overridden = override && stopped;
      const data = {
        status: overridden ? 'OVERRIDDEN' : 'RELEASED', releasedBy: u.userId, releasedAt: now, override: overridden, paymentBasis: overridden ? null : clearancePaymentBasis(g),
        overrideReason: overridden ? reason : null, remarks: (override ? null : reason) ?? dto.remarks?.trim() ?? null,
      };
      const res = await tx.invoiceClearance.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: 'PENDING' }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      if (overridden) {
        await tx.overrideLog.create({ data: { tenantId: u.tenantId, rule: 'invoice_clearance', entity: ORDER_DOC.docType, entityId: o.id, docNo: o.docNo, approverId: u.userId, reason: reason!, at: now, createdBy: u.userId, updatedBy: u.userId } });
      }
      await this.audit.log({
        tenantId: u.tenantId, userId: u.userId, action: overridden ? 'OVERRIDE' : 'RELEASE', entity: INVOICE_CLEARANCE_DOC.docType, entityId: id,
        before: { status: 'PENDING', paymentStatus: o.paymentStatus }, after: { ...data, orderId: o.id, orderNo: o.docNo, advanceRequired: g.advanceRequired, receiptsCovered: covered }, reason: reason ?? undefined,
      }, tx);
      const branch = await tx.order.findUniqueOrThrow({ where: { tenantId: u.tenantId, id: o.id }, select: { branchId: true } });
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
    await tx.invoiceClearance.update({ where: { tenantId: u.tenantId, id: r.id }, data: { status: 'PENDING', releasedBy: null, releasedAt: null, override: false, overrideReason: null, ...versionBump(u) } });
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
  constructor(private svc: InvoiceClearanceService, private prisma: PrismaService, private audit?: AuditService) {}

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
      await this.prisma.invoiceClearance.update({ where: { id: r.id, tenantId: e.tenantId }, data: { productionCompletedAt: new Date() } });
    } catch (err) {
      this.log.warn(`Invoice clearance not marked for ${e.orderNo}: ${(err as Error).message}`);
    }
  }

  /**
   * receipt.allocated (4a): what posted receipts cover for each order touched is worked out again and kept on the
   * order (audited RECEIPTS_COVERED). Invoice Clearance reads it on its lists and works it out again on release.
   */
  @OnEvent(RECEIPT_ALLOCATED)
  async onReceiptAllocated(e: ReceiptAllocatedEvent) {
    for (const orderId of e.orderIds) {
      try {
        const { before, covered } = await this.svc.refreshCover(this.prisma, e.tenantId, orderId);
        if (before !== covered) await this.audit?.log({ tenantId: e.tenantId, userId: e.userId, action: 'RECEIPTS_COVERED', entity: ORDER_DOC.docType, entityId: orderId, before: { receiptsCovered: before }, after: { receiptsCovered: covered, receipts: e.receiptIds }, reason: `Receipts ${e.reason.toLowerCase().replace('_', ' ')}` });
      } catch (err) {
        this.log.warn(`Receipt cover not updated for order ${orderId}: ${(err as Error).message}`);
      }
    }
  }
}
