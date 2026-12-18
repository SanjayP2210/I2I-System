import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { orderBomDiff, orderBomEditRefusal, orderBomLinesRefusal, orderBomStatus, OrderStatus, requiredQty } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { PENDING_STATUSES, yearScope } from '../common/year-scope';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, paging } from '../common/list';
import { partyScope, scopeUserIds } from '../common/sales-scope';
import { MasterApprovalService } from '../masters/master-approval';
import { BOM_LINE_INCLUDE, fail, withCost } from './bom.service';
import { copyOrderBom } from './order-bom-copy';
import type { CopyMasterDto, OrderBomDto, OrderBomListQuery } from './production.dto';

type Db = Prisma.TransactionClient | PrismaService;
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const ENTITY = 'prd.order_bom';

/** Orders of the request's branch and year inside the user's party scope (Sales scope), as Order Entry lists them. */
export async function orderScope(db: Db, u: AuthUser, ctx: WorkContext): Promise<Prisma.OrderWhereInput> {
  const scope = await scopeUserIds(db, u);
  return { tenantId: u.tenantId, branchId: ctx.branchId, ...yearScope(ctx, PENDING_STATUSES.order), ...(scope ? { party: partyScope(scope) } : {}) };
}

/**
 * Order BOM (06 Hybrid BOM model): the copy of the master BOMs made when an order is authorised. Design adds, removes
 * or changes lines for that customer's order only; the master BOMs are never touched. Lines are per one unit of the
 * product; the quantity to issue is that times the ordered quantity plus scrap. Orders follow Order Entry's scope
 * (branch, year, Sales' own parties). Every change carries the order BOM's rowVersion and is audited.
 */
@Injectable()
export class OrderBomService {
  constructor(private prisma: PrismaService, private audit: AuditService, private masters: MasterApprovalService) {}

  /** Authorised, held or in-production orders with their BOM status; missing=true: those with no BOM lines yet. */
  async list(u: AuthUser, ctx: WorkContext, q: OrderBomListQuery) {
    const p = paging(q);
    const where: Prisma.OrderWhereInput = {
      ...(await orderScope(this.prisma, u, ctx)), status: { in: ['A', 'H', 'PE'] },
      ...(q.missing ? { OR: [{ orderBom: null }, { orderBom: { lines: { none: {} } } }] } : {}),
      ...(q.q ? { AND: [{ OR: [{ docNo: { contains: q.q, mode: 'insensitive' } }, { party: { name: { contains: q.q, mode: 'insensitive' } } }] }] } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.order.findMany({
        where, orderBy: [{ docDate: 'desc' }, { docNo: 'desc' }], take: p.take, skip: p.skip,
        select: {
          id: true, docNo: true, docDate: true, status: true, deliveryDate: true, orderType: true, party: { select: { name: true } },
          lines: { select: { itemId: true, item: { select: { code: true, name: true } } }, orderBy: { seq: 'asc' } },
          orderBom: { select: { id: true, updatedAt: true, lines: { select: { productItemId: true } } } },
        },
      }),
      this.prisma.order.count({ where }),
    ]);
    return listPage(rows.map(({ lines, orderBom, ...o }) => ({
      ...o, products: lines.map((l) => l.item), orderBomId: orderBom?.id ?? null, bomLines: orderBom?.lines.length ?? 0,
      bomStatus: orderBomStatus(lines.map((l) => l.itemId), orderBom?.lines.map((l) => l.productItemId) ?? []),
    })), total, p);
  }

  private async order(db: Db, u: AuthUser, ctx: WorkContext, orderId: string) {
    const o = await db.order.findFirst({
      where: { id: orderId, ...(await orderScope(db, u, ctx)) },
      select: { id: true, docNo: true, status: true, docDate: true, deliveryDate: true, party: { select: { id: true, name: true } }, lines: { select: { itemId: true, qty: true, item: { select: { id: true, code: true, name: true } } }, orderBy: { seq: 'asc' } } },
    });
    if (!o) throw new NotFoundException('Order not found');
    return o;
  }

  async get(u: AuthUser, ctx: WorkContext, orderId: string, db: Db = this.prisma) {
    const o = await this.order(db, u, ctx, orderId);
    const bom = await db.orderBom.findUnique({ where: { orderId }, include: { lines: { include: { ...BOM_LINE_INCLUDE, productItem: { select: { id: true, code: true, name: true } } }, orderBy: { seq: 'asc' } } } });
    // Ordered quantity of each product (an item on several lines counts once, summed).
    const ordered = new Map<string, number>();
    for (const l of o.lines) ordered.set(l.itemId, (ordered.get(l.itemId) ?? 0) + num(l.qty));
    const products = [...new Map(o.lines.map((l) => [l.itemId, { ...l.item, orderQty: ordered.get(l.itemId)! }])).values()];
    const costed = bom ? withCost(bom.lines) : null;
    return {
      order: { id: o.id, docNo: o.docNo, status: o.status, docDate: o.docDate, deliveryDate: o.deliveryDate, party: o.party },
      products, bomStatus: orderBomStatus(o.lines.map((l) => l.itemId), bom?.lines.map((l) => l.productItemId) ?? []),
      orderBom: bom && costed ? {
        id: bom.id, remarks: bom.remarks, rowVersion: bom.rowVersion, updatedAt: bom.updatedAt, costPrice: costed.costPrice,
        lines: costed.lines.map((l) => ({ ...l, requiredQty: requiredQty(num(l.qty), num(l.scrapPct), ordered.get(l.productItemId) ?? 0) })),
      } : null,
    };
  }

  /**
   * Design's change to an order BOM: the full list of lines (kept lines by id, new ones without). Only while the order
   * is authorised, held or in production; products on the order; approved, active items; checked per product as a BOM.
   */
  async update(u: AuthUser, ctx: WorkContext, orderId: string, dto: OrderBomDto) {
    return this.prisma.$transaction(async (tx) => {
      const o = await this.order(tx, u, ctx, orderId);
      const why = orderBomEditRefusal(o.status as OrderStatus);
      if (why) throw fail('INVALID_STATUS', why);
      const bom = await tx.orderBom.findUnique({ where: { orderId }, include: { lines: { orderBy: { seq: 'asc' } } } });
      if (!bom) throw new NotFoundException('The order has no BOM yet: copy it from the master first');
      const existing = bom.lines.map((l) => ({ id: l.id, productItemId: l.productItemId, itemId: l.itemId, qty: num(l.qty), scrapPct: num(l.scrapPct), origin: l.origin as 'MASTER' | 'ADDED', changed: l.changed }));
      const bad = orderBomLinesRefusal(o.lines.map((l) => l.itemId), dto.lines, existing);
      if (bad) throw fail('INVALID_BOM', bad);
      const { kept, removed } = orderBomDiff(dto.lines, existing);
      const prior = new Map(bom.lines.map((l) => [l.id, l]));
      const lines: Prisma.OrderBomLineCreateManyInput[] = [];
      for (const [i, k] of kept.entries()) {
        await this.masters.assertUsable(tx, 'item', u.tenantId, k.line.itemId);
        const item = await tx.item.findFirstOrThrow({ where: { id: k.line.itemId, tenantId: u.tenantId }, select: { uomId: true } });
        const was = k.line.id ? prior.get(k.line.id) : undefined;
        lines.push({
          tenantId: u.tenantId, orderBomId: bom.id, seq: i + 1, productItemId: k.line.productItemId, itemId: k.line.itemId, qty: k.line.qty, uomId: item.uomId,
          scrapPct: k.line.scrapPct ?? 0, remarks: k.line.remarks?.trim() || null, origin: k.origin, changed: k.changed,
          masterBomId: was?.masterBomId ?? null, masterRevision: was?.masterRevision ?? null, createdBy: was?.createdBy ?? u.userId, updatedBy: u.userId,
        });
      }
      const res = await tx.orderBom.updateMany({ where: { id: bom.id, tenantId: u.tenantId, rowVersion: dto.rowVersion }, data: { remarks: dto.remarks?.trim() || null, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await tx.orderBomLine.deleteMany({ where: { orderBomId: bom.id } });
      await tx.orderBomLine.createMany({ data: lines });
      await this.audit.log({
        tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: ENTITY, entityId: bom.id,
        before: { orderId, lines: existing }, after: { orderId, lines: lines.map(({ productItemId, itemId, qty, scrapPct, origin, changed }) => ({ productItemId, itemId, qty, scrapPct, origin, changed })), removed: removed.map((r) => r.id) },
      }, tx);
      return this.get(u, ctx, orderId, tx);
    });
  }

  /**
   * Copies authorised master BOMs for the order's products not yet in its order BOM (a master approved after the
   * order, or an order authorised before 2c). Makes the order BOM when it has none.
   */
  async copyMaster(u: AuthUser, ctx: WorkContext, orderId: string, dto: CopyMasterDto) {
    return this.prisma.$transaction(async (tx) => {
      const o = await this.order(tx, u, ctx, orderId);
      const why = orderBomEditRefusal(o.status as OrderStatus);
      if (why) throw fail('INVALID_STATUS', why);
      const bom = await tx.orderBom.findUnique({ where: { orderId }, select: { id: true, rowVersion: true } });
      if (bom) {
        const res = await tx.orderBom.updateMany({ where: { tenantId: u.tenantId, id: bom.id, rowVersion: dto.rowVersion ?? -1 }, data: versionBump(u) });
        assertVersionMatched(res.count);
      }
      await copyOrderBom(tx, this.audit, u.tenantId, u.userId, orderId);
      return this.get(u, ctx, orderId, tx);
    });
  }
}
