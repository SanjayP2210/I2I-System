import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Prisma } from '@prisma/client';
import { PROD_ORDER_DOC, ProdAction, prodActionRefusal, productionGateRefusal, ProdStatus, progressRefusal, round } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { PENDING_STATUSES, yearScope } from '../common/year-scope';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, paging } from '../common/list';
import { NumberingService } from '../numbering/numbering.service';
import { ApprovalService } from '../workflow/approval.service';
import { MasterApprovalService } from '../masters/master-approval';
import { fail } from './bom.service';
import { orderScope } from './order-bom.service';
import type { ActDto, ProdOrderDto, ProdOrderListQuery, ProgressDto, UpdateProdOrderDto } from './production.dto';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const day = (d: string) => new Date(d.slice(0, 10));
const DOC = PROD_ORDER_DOC.docType;

/** Raised when a production order has produced its full quantity (04 Events); invoice clearance will listen. */
export const PRODUCTION_COMPLETED = 'production.completed';
export interface ProductionCompletedEvent { tenantId: string; prodOrderId: string; docNo: string; orderId: string; orderNo: string; branchId: string; itemId: string; qty: string; completedBy: string }

/**
 * Production order (08 Prod. Order List): from a cleared order in planning, for one of its products, numbered from the
 * PROD series of the branch and year ({T}/{B}/PROD/nnnnn/{FY}) in the save's transaction. Its own approval through
 * ApprovalService (document type prd.order, maker-checker, limits on the value made, Approval Rules). Progress entries
 * on an authorised one: the first moves the order to Part Execute, the last completes it and raises
 * production.completed. Orders follow Order Entry's scope (branch, year, Sales' own parties). Every change carries
 * rowVersion and is audited; refused status changes are logged.
 */
@Injectable()
export class ProdOrderService {
  constructor(
    private prisma: PrismaService, private audit: AuditService, private numbering: NumberingService, private approvals: ApprovalService,
    private masters: MasterApprovalService, private events: EventEmitter2,
  ) {}

  private async where(db: Db, u: AuthUser, ctx: WorkContext): Promise<Prisma.ProdOrderWhereInput> {
    const { tenantId: _t, branchId: _b, fyCode: _f, NOT: _n, ...rest } = await orderScope(db, u, ctx);
    return { tenantId: u.tenantId, branchId: ctx.branchId, ...yearScope(ctx, PENDING_STATUSES.production), ...(Object.keys(rest).length ? { order: rest } : {}) };
  }

  async list(u: AuthUser, ctx: WorkContext, q: ProdOrderListQuery) {
    const p = paging(q);
    const where: Prisma.ProdOrderWhereInput = {
      ...(await this.where(this.prisma, u, ctx)), ...(q.status ? { status: q.status } : {}), ...(q.orderId ? { orderId: q.orderId } : {}),
      ...(q.q ? { OR: [{ docNo: { contains: q.q, mode: 'insensitive' } }, { order: { docNo: { contains: q.q, mode: 'insensitive' } } }, { item: { name: { contains: q.q, mode: 'insensitive' } } }] } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.prodOrder.findMany({
        where, orderBy: [{ docDate: 'desc' }, { docNo: 'desc' }], take: p.take, skip: p.skip,
        include: { order: { select: { id: true, docNo: true, status: true, party: { select: { name: true } } } }, item: { select: { code: true, name: true } }, uom: { select: { code: true } } },
      }),
      this.prisma.prodOrder.count({ where }),
    ]);
    return listPage(items, total, p);
  }

  /**
   * Orders a production order can be raised for: authorised or in production, cleared and in planning, in the
   * branch and year and the user's scope; each product with its ordered and still-to-produce quantity and BOM lines.
   */
  async eligible(u: AuthUser, ctx: WorkContext) {
    const orders = await this.prisma.order.findMany({
      where: { ...(await orderScope(this.prisma, u, ctx)), status: { in: ['A', 'PE'] }, clearedAt: { not: null }, planningReleasedAt: { not: null } },
      orderBy: [{ docDate: 'desc' }, { docNo: 'desc' }], take: 200,
      select: { id: true, docNo: true, productionStart: true, productionEnd: true, party: { select: { name: true } }, lines: { select: { itemId: true } } },
    });
    const out = [];
    for (const o of orders) out.push({ ...o, lines: undefined, products: await this.products(this.prisma, o.id) });
    return out;
  }

  /** Each product of an order: ordered quantity, quantity on live production orders, what is left, BOM lines. */
  private async products(db: Db, orderId: string, exclude?: string) {
    const [lines, made, bom] = await Promise.all([
      db.orderLine.findMany({ where: { docId: orderId }, orderBy: { seq: 'asc' }, select: { itemId: true, qty: true, rate: true, item: { select: { code: true, name: true } } } }),
      db.prodOrder.groupBy({ by: ['itemId'], where: { orderId, status: { not: 'CN' }, ...(exclude ? { id: { not: exclude } } : {}) }, _sum: { qty: true } }),
      db.orderBomLine.groupBy({ by: ['productItemId'], where: { orderBom: { orderId } }, _count: { _all: true } }),
    ]);
    const byItem = new Map<string, { itemId: string; code: string; name: string; orderQty: number; rate: number; onProduction: number; pendingQty: number; bomLines: number }>();
    for (const l of lines) {
      const p = byItem.get(l.itemId) ?? { itemId: l.itemId, code: l.item.code, name: l.item.name, orderQty: 0, rate: num(l.rate), onProduction: 0, pendingQty: 0, bomLines: 0 };
      p.orderQty = round(p.orderQty + num(l.qty), 4);
      byItem.set(l.itemId, p);
    }
    for (const p of byItem.values()) {
      p.onProduction = num(made.find((m) => m.itemId === p.itemId)?._sum.qty);
      p.pendingQty = Math.max(0, round(p.orderQty - p.onProduction, 4));
      p.bomLines = bom.find((b) => b.productItemId === p.itemId)?._count._all ?? 0;
    }
    return [...byItem.values()];
  }

  private async load(db: Db, u: AuthUser, ctx: WorkContext, id: string) {
    const row = await db.prodOrder.findFirst({ where: { id, ...(await this.where(db, u, ctx)) } });
    if (!row) throw new NotFoundException('Production order not found');
    return row;
  }

  async get(u: AuthUser, ctx: WorkContext, id: string, db: Db = this.prisma) {
    await this.load(db, u, ctx, id);
    const row = await db.prodOrder.findFirstOrThrow({
      where: { tenantId: u.tenantId, id },
      include: {
        order: { select: { id: true, docNo: true, status: true, clearedAt: true, planningReleasedAt: true, productionStart: true, productionEnd: true, party: { select: { id: true, name: true } } } },
        item: { select: { id: true, code: true, name: true } }, uom: { select: { code: true } }, branch: { select: { code: true, name: true } },
        progress: { orderBy: [{ entryDate: 'asc' }, { createdAt: 'asc' }] },
      },
    });
    const ids = [row.enteredBy, row.authBy, ...row.progress.map((p) => p.createdBy)].filter(Boolean) as string[];
    const users = ids.length ? await db.user.findMany({ where: { tenantId: u.tenantId, id: { in: ids } }, select: { id: true, fullName: true } }) : [];
    const name = (uid: string | null) => users.find((x) => x.id === uid)?.fullName ?? null;
    return {
      ...row, enteredByName: name(row.enteredBy), authByName: name(row.authBy),
      progress: row.progress.map((p) => ({ ...p, byName: name(p.createdBy) })),
      product: (await this.products(db, row.orderId, row.id)).find((p) => p.itemId === row.itemId) ?? null,
    };
  }

  /**
   * The gate (rules: no production order for an uncleared order; only approved items): the order is authorised or
   * in production, cleared and in planning; the product is an approved, active item on the order with order BOM
   * lines; the quantity fits what is still to be produced. The order row is locked so two saves cannot both take the
   * same pending quantity.
   */
  private async gate(tx: Tx, u: AuthUser, ctx: WorkContext, orderId: string, itemId: string, qty: number, exclude?: string) {
    const order = await tx.order.findFirst({ where: { id: orderId, ...(await orderScope(tx, u, ctx)) } });
    if (!order) throw new NotFoundException('Order not found');
    await tx.$queryRaw`SELECT 1 AS locked FROM "ord_order" WHERE "id" = ${orderId}::uuid FOR UPDATE`;
    await this.masters.assertUsable(tx, 'item', u.tenantId, itemId);
    const product = (await this.products(tx, orderId, exclude)).find((p) => p.itemId === itemId);
    if (!product) throw fail('NOT_ON_ORDER', 'The product is not on this order', 'itemId');
    const why = productionGateRefusal({ orderStatus: order.status as never, clearedAt: order.clearedAt, planningReleasedAt: order.planningReleasedAt, bomLines: product.bomLines, qty, pendingQty: product.pendingQty });
    if (why) {
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'GATE_REFUSED', entity: DOC, entityId: exclude ?? orderId, after: { orderId, itemId, qty }, reason: why.message });
      throw fail(why.code, why.message);
    }
    return { order, product };
  }

  private dates(dto: ProdOrderDto, order: { productionStart: Date | null; productionEnd: Date | null }) {
    const start = dto.plannedStart ? day(dto.plannedStart) : order.productionStart;
    const end = dto.plannedEnd ? day(dto.plannedEnd) : order.productionEnd;
    if (start && end && end < start) throw fail('INVALID_DATES', 'The planned end must be on or after the planned start', 'plannedEnd');
    return { plannedStart: start, plannedEnd: end };
  }

  async create(u: AuthUser, ctx: WorkContext, dto: ProdOrderDto) {
    return this.prisma.$transaction(async (tx) => {
      const { order } = await this.gate(tx, u, ctx, dto.orderId, dto.itemId, dto.qty);
      const item = await tx.item.findFirstOrThrow({ where: { tenantId: u.tenantId, id: dto.itemId }, select: { uomId: true } });
      const docNo = await this.numbering.next({ tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode }, PROD_ORDER_DOC.series, tx);
      const data = {
        docDate: day(dto.docDate), orderId: dto.orderId, itemId: dto.itemId, uomId: item.uomId, qty: dto.qty, remarks: dto.remarks?.trim() || null, ...this.dates(dto, order),
      };
      const row = await tx.prodOrder.create({ data: { ...data, tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, docNo, prodType: 'SO', status: 'DR', createdBy: u.userId, updatedBy: u.userId } });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: DOC, entityId: row.id, after: { docNo, ...data } }, tx);
      return this.get(u, ctx, row.id, tx);
    });
  }

  private async refuse(u: AuthUser, row: { id: string; status: string; completedQty: unknown }, action: ProdAction) {
    const why = prodActionRefusal({ status: row.status as ProdStatus, completedQty: num(row.completedQty) }, action);
    if (!why) return;
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'STATUS_REFUSED', entity: DOC, entityId: row.id, before: { status: row.status }, after: { action }, reason: why });
    throw fail('INVALID_STATUS', why);
  }

  async update(u: AuthUser, ctx: WorkContext, id: string, { rowVersion, ...dto }: UpdateProdOrderDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, 'edit');
      if (dto.orderId !== before.orderId) throw fail('ORDER_FIXED', 'A production order keeps its order', 'orderId');
      const { order } = await this.gate(tx, u, ctx, dto.orderId, dto.itemId, dto.qty, id);
      const item = await tx.item.findFirstOrThrow({ where: { tenantId: u.tenantId, id: dto.itemId }, select: { uomId: true } });
      const data = { docDate: day(dto.docDate), itemId: dto.itemId, uomId: item.uomId, qty: dto.qty, remarks: dto.remarks?.trim() || null, ...this.dates(dto, order) };
      const res = await tx.prodOrder.updateMany({ where: { id, tenantId: u.tenantId, rowVersion, status: before.status }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: DOC, entityId: id, before, after: data }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /** The value made, for approval limits and Approval Rules bands: quantity times the order's rate for the product. */
  private async value(db: Db, row: { orderId: string; itemId: string; qty: unknown }) {
    const line = await db.orderLine.findFirst({ where: { docId: row.orderId, itemId: row.itemId }, select: { rate: true } });
    return round(num(row.qty) * num(line?.rate), 2);
  }

  /** Submit, approve, reject or cancel. Each checks the status rules, the rowVersion, and is audited. */
  async act(u: AuthUser, ctx: WorkContext, id: string, action: 'submit' | 'approve' | 'reject' | 'cancel', dto: ActDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, action);
      const reason = dto.reason?.trim() || null;
      if ((action === 'reject' || action === 'cancel') && !reason) {
        throw new BadRequestException({ code: 'REASON_REQUIRED', message: `Give a reason to ${action} the production order`, fieldErrors: [{ field: 'reason', message: 'Required' }] });
      }
      const now = new Date();
      let data: Prisma.ProdOrderUncheckedUpdateManyInput;
      let auditAction = action.toUpperCase();
      switch (action) {
        case 'submit': {
          await this.gate(tx, u, ctx, before.orderId, before.itemId, num(before.qty), id);
          const first = await this.approvals.nextApprover(u.tenantId, DOC, await this.value(tx, before));
          data = { status: 'SB', enteredBy: u.userId, submittedAt: now, approvalStep: first?.step ?? null, approverIds: [], reason: null };
          break;
        }
        case 'approve': {
          await this.gate(tx, u, ctx, before.orderId, before.itemId, num(before.qty), id);
          const d = await this.approvals.approve(u, { docType: DOC, docId: id, amount: await this.value(tx, before), entryUserId: before.enteredBy, atStep: before.approvalStep, approvedBy: before.approverIds }, tx);
          const approverIds = [...before.approverIds, u.userId];
          data = d.outcome === 'APPROVED' ? { status: 'AU', authBy: u.userId, authAt: now, approverIds } : { approvalStep: d.nextStep, approverIds };
          auditAction = d.outcome === 'APPROVED' ? 'AUTHORISE' : 'NEXT_STEP';
          break;
        }
        case 'reject':
          if (before.enteredBy === u.userId) {
            await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'REJECT_REFUSED', entity: DOC, entityId: id, reason: 'maker cannot reject own document' });
            throw new ForbiddenException({ code: 'MAKER_CHECKER', message: 'You submitted this production order, so another user must reject it' });
          }
          data = { status: 'RJ', reason };
          break;
        case 'cancel': data = { status: 'CN', reason }; break;
      }
      const res = await tx.prodOrder.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: before.status }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: auditAction, entity: DOC, entityId: id, before: { status: before.status }, after: { status: data.status ?? before.status }, reason: reason ?? undefined }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /**
   * A progress entry: a quantity produced on a date, within what is left. The first entry starts production and
   * moves the order from Authorised to Part Execute (06 step 8); the entry that reaches the full quantity completes the
   * production order and raises production.completed after the commit. Refused while the order is held or cancelled.
   */
  async progress(u: AuthUser, ctx: WorkContext, id: string, dto: ProgressDto) {
    let completed: ProductionCompletedEvent | null = null;
    const result = await this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, 'progress');
      completed = await this.recordProgress(tx, u, before, { entryDate: day(dto.entryDate), qty: dto.qty, remarks: dto.remarks, rowVersion: dto.rowVersion });
      return this.get(u, ctx, id, tx);
    });
    if (completed) await this.events.emitAsync(PRODUCTION_COMPLETED, completed);
    return result;
  }

  /**
   * Records produced quantity on an authorised production order inside the caller's transaction (the Progress entry
   * and, from 3f-1, a posted production return of the finished item on its job card). Refused while the order is held
   * or cancelled, or beyond what is left. The first entry moves the order to Part Execute; the entry that reaches the
   * full quantity completes the production order and returns the production.completed event for the caller to raise
   * after the commit. Without a rowVersion the row is locked and taken as it is.
   */
  async recordProgress(tx: Tx, u: AuthUser, before: { id: string; docNo: string; branchId: string; itemId: string; status: string; qty: unknown; completedQty: unknown; startedAt: Date | null; orderId: string; rowVersion: number }, entry: { entryDate: Date; qty: number; remarks?: string | null; rowVersion?: number }): Promise<ProductionCompletedEvent | null> {
    const id = before.id;
    const dto = { qty: entry.qty, rowVersion: entry.rowVersion ?? before.rowVersion };
    if (entry.rowVersion === undefined) {
      await tx.$queryRaw`SELECT 1 AS locked FROM "prd_order" WHERE "id" = ${id}::uuid FOR UPDATE`;
      const fresh = await tx.prodOrder.findUniqueOrThrow({ where: { tenantId: u.tenantId, id } });
      Object.assign(before, { status: fresh.status, qty: fresh.qty, completedQty: fresh.completedQty, startedAt: fresh.startedAt });
      dto.rowVersion = fresh.rowVersion;
      await this.refuse(u, fresh, 'progress');
    }
    let completed: ProductionCompletedEvent | null = null;
    {
      const order = await tx.order.findUniqueOrThrow({ where: { tenantId: u.tenantId, id: before.orderId }, select: { id: true, docNo: true, status: true, rowVersion: true } });
      if (order.status !== 'A' && order.status !== 'PE') throw fail('ORDER_NOT_LIVE', 'The order is not authorised or in production (held or cancelled): progress waits until it is released');
      const why = progressRefusal(dto.qty, num(before.completedQty), num(before.qty));
      if (why) throw fail('INVALID_QTY', why, 'qty');
      const done = round(num(before.completedQty) + dto.qty, 4);
      const now = new Date();
      const finished = done >= num(before.qty);
      const res = await tx.prodOrder.updateMany({
        where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: 'AU' },
        data: { completedQty: done, ...(before.startedAt ? {} : { startedAt: now }), ...(finished ? { status: 'CL', completedAt: now } : {}), ...versionBump(u) },
      });
      assertVersionMatched(res.count);
      const row = await tx.prodProgress.create({ data: { tenantId: u.tenantId, prodOrderId: id, entryDate: entry.entryDate, qty: dto.qty, remarks: entry.remarks?.trim() || null, createdBy: u.userId, updatedBy: u.userId } });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'PROGRESS', entity: DOC, entityId: id, before: { completedQty: before.completedQty, status: before.status }, after: { entryId: row.id, qty: dto.qty, completedQty: done, status: finished ? 'CL' : 'AU' } }, tx);
      if (order.status === 'A') {
        // Production has started: the order moves A to PE (06 Allowed order transitions).
        await tx.order.update({ where: { tenantId: u.tenantId, id: order.id }, data: { status: 'PE', ...versionBump(u) } });
        await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'PART_EXECUTE', entity: 'ord.order', entityId: order.id, before: { status: 'A' }, after: { status: 'PE' }, reason: `Production started on ${before.docNo}` }, tx);
      }
      if (finished) {
        await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'COMPLETE', entity: DOC, entityId: id, before: { status: 'AU' }, after: { status: 'CL', completedQty: done } }, tx);
        completed = { tenantId: u.tenantId, prodOrderId: id, docNo: before.docNo, orderId: order.id, orderNo: order.docNo, branchId: before.branchId, itemId: before.itemId, qty: String(done), completedBy: u.userId };
      }
    }
    return completed;
  }
}
