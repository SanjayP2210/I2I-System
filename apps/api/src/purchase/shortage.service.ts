import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Prisma } from '@prisma/client';
import {
  computeShortage, OPEN_INDENT_STATUSES, openPoSupply, requiredQty, round, SHORTAGE_CALCULATED, SHORTAGE_STATUSES, ShortageDemand, ShortageLevel, ShortageLine, ShortageStatus, ShortageSupply,
} from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { listPage, paging } from '../common/list';
import { ExportColumn } from '../common/list-tools';
import { scopeUserIds } from '../common/sales-scope';
import { StockLedgerService } from '../stores/stock-ledger.service';
import { hidesCost } from '../stores/opening-stock.service';
import type { ShortageQuery } from './purchase.dto';

type Db = Prisma.TransactionClient | PrismaService;
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const ymd = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

/** Orders whose BOM lines make demand: authorised or in production (held, cancelled and closed orders need nothing). */
export const DEMAND_ORDER_STATUSES = ['A', 'PE'];

/** Raised after a shortage calculation (04 Events). On an order's confirmation the listener raises draft indents for its short lines. */
export interface ShortageCalculatedEvent {
  tenantId: string; branchId: string; fyCode: string; userId: string; trigger: 'LIST' | 'ORDER_CONFIRMED'; orderId: string | null;
  short: { key: string; source: ShortageLine['source']; itemId: string; orderId: string | null; prodOrderId: string | null; shortage: number }[];
}

export interface ShortageRow extends ShortageLine {
  orderNo: string | null; orderDate: string | null; deliveryDate: string | null; partyName: string | null; orderFy: string | null;
  prodOrderNo: string | null; productCode: string | null;
  itemCode: string; itemName: string; uom: string | null; uomId: string; statusLabel: string;
  rate?: number; value?: number;
}

export interface CalcOptions {
  /** Leave this indent's lines out of "on indent" (checking an indent being edited). */
  excludeIndentId?: string;
}

/**
 * Material Shortage List (08, 06 Purchase step 1). Reads what the orders of the branch still need from their order BOMs
 * (authorised or in production; required = quantity per unit x the product quantity not yet produced, plus scrap), usable
 * stock from the stock ledger less active order blocks, open purchase orders (authorised, not yet received; 3c),
 * open indents (draft, submitted or authorised, less what is on authorised POs), and the minimum stock levels of the
 * branch's godowns, and works the list out with computeShortage. Stock is shared across all open orders of the branch;
 * the list shows the working year's orders in the user's scope.
 */
@Injectable()
export class ShortageService {
  constructor(private prisma: PrismaService, private ledger: StockLedgerService, readonly audit: AuditService, private events: EventEmitter2) {}

  /**
   * Quantity on open purchase orders by item and order (3c): lines of authorised POs of the branch not yet fully
   * received (qty - grn_qty), plus what authorised GRNs took in against them that still waits for QC (3e: a QC
   * rejection takes it off, so the order shows short again; a reopen puts it back on order), through openPoSupply. A line from an indent is for the indent's order (a
   * minimum-stock line for stock); a line added by hand is for the PO's order, or for stock.
   */
  async openPurchaseOrders(db: Db, tenantId: string, branchId: string, itemIds: string[]): Promise<ShortageSupply[]> {
    if (!itemIds.length) return [];
    const lines = await db.purchaseOrderLine.findMany({
      where: { tenantId, itemId: { in: itemIds }, doc: { branchId, status: { in: ['AU', 'CL'] } } },
      select: {
        itemId: true, qty: true, grnQty: true, doc: { select: { status: true, orderId: true } }, indentLine: { select: { source: true, doc: { select: { orderId: true } } } },
        grnLines: { where: { doc: { status: 'AU' } }, select: { qty: true, qcAcceptedQty: true, qcRejectedQty: true } },
      },
    });
    return openPoSupply(lines.map((l) => ({
      itemId: l.itemId, qty: num(l.qty), grnQty: num(l.grnQty), status: l.doc.status,
      qcPending: round(l.grnLines.reduce((s, g) => s + Math.max(0, num(g.qty) - num(g.qcAcceptedQty) - num(g.qcRejectedQty)), 0), 4),
      orderId: l.indentLine ? (l.indentLine.source === 'MIN_STOCK' ? null : l.indentLine.doc.orderId) : l.doc.orderId,
    })));
  }

  /**
   * Quantity on open indents (draft, submitted, authorised) not yet on an authorised purchase order, by item and order.
   * A draft or submitted PO does not take it off the indent yet: until the PO is authorised it stays "on indent".
   */
  async openIndents(db: Db, tenantId: string, branchId: string, itemIds: string[], excludeIndentId?: string): Promise<ShortageSupply[]> {
    if (!itemIds.length) return [];
    const lines = await db.indentLine.findMany({
      where: { tenantId, itemId: { in: itemIds }, doc: { branchId, status: { in: [...OPEN_INDENT_STATUSES] }, ...(excludeIndentId ? { id: { not: excludeIndentId } } : {}) } },
      select: { itemId: true, qty: true, poAuthQty: true, source: true, doc: { select: { orderId: true } } },
    });
    // A minimum-stock line is for stock, not for the indent's order.
    return lines.map((l) => ({ itemId: l.itemId, orderId: l.source === 'MIN_STOCK' ? null : l.doc.orderId, qty: round(num(l.qty) - num(l.poAuthQty), 4) }));
  }

  /** Usable stock by item in the branch, less active order blocks (stock already promised). */
  async freeStock(db: Db, tenantId: string, branchId: string, itemIds: string[]): Promise<Record<string, number>> {
    if (!itemIds.length) return {};
    const [bal, blocks] = await Promise.all([
      this.ledger.balances(tenantId, branchId, { itemIds, stockType: 'FRESH' }, db),
      db.stockBlock.groupBy({ by: ['itemId'], where: { tenantId, itemId: { in: itemIds }, status: 'ACTIVE', order: { branchId } }, _sum: { qty: true } }),
    ]);
    const out: Record<string, number> = {};
    for (const b of bal) if (b.usable) out[b.itemId] = round((out[b.itemId] ?? 0) + b.qty, 4);
    for (const b of blocks) out[b.itemId] = round((out[b.itemId] ?? 0) - num(b._sum.qty), 4);
    return out;
  }

  /** Minimum stock levels of the branch's godowns, added up per item. */
  async levels(db: Db, tenantId: string, branchId: string): Promise<ShortageLevel[]> {
    const rows = await db.itemStockLevel.findMany({ where: { tenantId, isActive: true, godown: { branchId, isActive: true } }, select: { itemId: true, minQty: true, maxQty: true, batchQty: true } });
    const by = new Map<string, ShortageLevel>();
    for (const r of rows) {
      const l = by.get(r.itemId) ?? { itemId: r.itemId, minQty: 0, maxQty: 0, batchQty: 0 };
      l.minQty = round(l.minQty + num(r.minQty), 4);
      l.maxQty = round(l.maxQty + num(r.maxQty), 4);
      l.batchQty = Math.max(l.batchQty, num(r.batchQty));
      by.set(r.itemId, l);
    }
    return [...by.values()];
  }

  /** What every open order of the branch still needs, one demand per order BOM line. */
  private async demands(db: Db, tenantId: string, branchId: string) {
    const orders = await db.order.findMany({
      where: { tenantId, branchId, status: { in: DEMAND_ORDER_STATUSES } },
      select: {
        id: true, docNo: true, docDate: true, deliveryDate: true, fyCode: true, party: { select: { name: true, marketingUserId: true } },
        lines: { select: { itemId: true, qty: true } },
        orderBom: { select: { lines: { orderBy: { seq: 'asc' }, select: { id: true, productItemId: true, itemId: true, qty: true, scrapPct: true, uomId: true } } } },
        prodOrders: { where: { status: { not: 'CN' } }, orderBy: { docNo: 'asc' }, select: { id: true, docNo: true, itemId: true, completedQty: true } },
      },
    });
    const demands: ShortageDemand[] = [];
    for (const o of orders) {
      const ordered = new Map<string, number>();
      for (const l of o.lines) ordered.set(l.itemId, round((ordered.get(l.itemId) ?? 0) + num(l.qty), 4));
      for (const b of o.orderBom?.lines ?? []) {
        const pos = o.prodOrders.filter((p) => p.itemId === b.productItemId);
        const pending = Math.max(0, round((ordered.get(b.productItemId) ?? 0) - pos.reduce((s, p) => s + num(p.completedQty), 0), 4));
        if (!(pending > 0)) continue;
        demands.push({ key: b.id, itemId: b.itemId, orderId: o.id, prodOrderId: pos[0]?.id ?? null, required: requiredQty(num(b.qty), num(b.scrapPct), pending), needBy: ymd(o.deliveryDate) ?? ymd(o.docDate) });
      }
    }
    return { orders, demands };
  }

  /** The whole shortage of a branch (all open orders and minimum stock levels). */
  async calculate(db: Db, tenantId: string, branchId: string, opts: CalcOptions = {}) {
    const { orders, demands } = await this.demands(db, tenantId, branchId);
    const levels = await this.levels(db, tenantId, branchId);
    const itemIds = [...new Set([...demands.map((d) => d.itemId), ...levels.map((l) => l.itemId)])];
    const [stock, openPos, openIndents] = await Promise.all([
      this.freeStock(db, tenantId, branchId, itemIds),
      this.openPurchaseOrders(db, tenantId, branchId, itemIds),
      this.openIndents(db, tenantId, branchId, itemIds, opts.excludeIndentId),
    ]);
    return { orders, lines: computeShortage({ demands, stock, openPos, openIndents, levels }) };
  }

  /** The list's rows: the user's scope (working year, Sales' own parties) and filters, with names; rate and value unless hidden. */
  async rows(u: AuthUser, ctx: WorkContext, q: ShortageQuery): Promise<ShortageRow[]> {
    const { tenantId } = u;
    const { orders, lines } = await this.calculate(this.prisma, tenantId, ctx.branchId);
    const scope = await scopeUserIds(this.prisma, u);
    const visible = new Set(orders.filter((o) => o.fyCode === ctx.fyCode && (!scope || (o.party.marketingUserId && scope.includes(o.party.marketingUserId)))).map((o) => o.id));
    let out = lines.filter((l) => (l.orderId ? visible.has(l.orderId) : !q.orderId && !q.from && !q.to));
    if (q.orderId) out = out.filter((l) => l.orderId === q.orderId);
    if (q.itemId) out = out.filter((l) => l.itemId === q.itemId);
    if (q.status) out = out.filter((l) => l.status === q.status);
    if (q.source) out = out.filter((l) => l.source === q.source);
    const order = new Map(orders.map((o) => [o.id, o]));
    if (q.from) out = out.filter((l) => l.orderId && ymd(order.get(l.orderId)!.docDate)! >= q.from!.slice(0, 10));
    if (q.to) out = out.filter((l) => l.orderId && ymd(order.get(l.orderId)!.docDate)! <= q.to!.slice(0, 10));
    const text = q.q?.trim().toLowerCase();
    const items = await this.prisma.item.findMany({ where: { tenantId, id: { in: [...new Set(out.map((l) => l.itemId))] } }, select: { id: true, code: true, name: true, purchaseRate: true, uomId: true, uom: { select: { code: true } } } });
    const prodIds = [...new Set(out.map((l) => l.prodOrderId).filter(Boolean))] as string[];
    const prods = prodIds.length ? await this.prisma.prodOrder.findMany({ where: { tenantId, id: { in: prodIds } }, select: { id: true, docNo: true, item: { select: { code: true } } } }) : [];
    const showCost = !hidesCost(u);
    const rows = out.map((l): ShortageRow => {
      const it = items.find((i) => i.id === l.itemId)!;
      const o = l.orderId ? order.get(l.orderId) : undefined;
      const p = l.prodOrderId ? prods.find((x) => x.id === l.prodOrderId) : undefined;
      const rate = num(it.purchaseRate);
      return {
        ...l, orderNo: o?.docNo ?? null, orderDate: ymd(o?.docDate), deliveryDate: ymd(o?.deliveryDate), partyName: o?.party.name ?? null, orderFy: o?.fyCode ?? null,
        prodOrderNo: p?.docNo ?? null, productCode: p?.item.code ?? null,
        itemCode: it.code, itemName: it.name, uom: it.uom?.code ?? null, uomId: it.uomId, statusLabel: SHORTAGE_STATUSES[l.status as ShortageStatus],
        ...(showCost ? { rate, value: round(l.shortage * rate, 2) } : {}),
      };
    });
    const found = text ? rows.filter((r) => [r.itemCode, r.itemName, r.orderNo ?? '', r.prodOrderNo ?? '', r.partyName ?? ''].some((s) => s.toLowerCase().includes(text))) : rows;
    return found.sort((a, b) => (a.status === 'SHORT' ? 0 : 1) - (b.status === 'SHORT' ? 0 : 1) || (a.deliveryDate ?? '9999').localeCompare(b.deliveryDate ?? '9999') || (a.orderNo ?? '~').localeCompare(b.orderNo ?? '~') || a.itemCode.localeCompare(b.itemCode));
  }

  async list(u: AuthUser, ctx: WorkContext, q: ShortageQuery) {
    const p = paging(q);
    const all = await this.rows(u, ctx, q);
    const short = all.filter((r) => r.shortage > 0);
    this.events.emit(SHORTAGE_CALCULATED, {
      tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, userId: u.userId, trigger: 'LIST', orderId: q.orderId ?? null,
      short: short.map((r) => ({ key: r.key, source: r.source, itemId: r.itemId, orderId: r.orderId, prodOrderId: r.prodOrderId, shortage: r.shortage })),
    } satisfies ShortageCalculatedEvent);
    const summary = {
      shortLines: short.length, shortQty: round(short.reduce((s, r) => s + r.shortage, 0), 4),
      ...(hidesCost(u) ? {} : { shortValue: round(short.reduce((s, r) => s + (r.value ?? 0), 0), 2) }),
    };
    return { ...listPage(all.slice(p.skip, p.skip + p.take), all.length, p), summary };
  }

  columns(u: AuthUser): ExportColumn<ShortageRow>[] {
    const cols: ExportColumn<ShortageRow>[] = [
      { header: 'Order', field: 'orderNo', value: (r) => r.orderNo ?? 'Minimum stock' }, { header: 'Delivery date', field: 'deliveryDate' }, { header: 'Party', field: 'partyName' },
      { header: 'Production order', field: 'prodOrderNo' }, { header: 'Item code', field: 'itemCode' }, { header: 'Item', field: 'itemName' }, { header: 'UOM', field: 'uom' },
      { header: 'Required', field: 'required' }, { header: 'Stock', field: 'stock' }, { header: 'On order', field: 'onOrder' }, { header: 'On indent', field: 'onIndent' },
      { header: 'Shortage', field: 'shortage' }, { header: 'Status', field: 'statusLabel' },
    ];
    return hidesCost(u) ? cols : [...cols, { header: 'Purchase rate', field: 'rate' }, { header: 'Shortage value', field: 'value' }];
  }
}
