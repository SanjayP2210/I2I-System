import { BadRequestException, Controller, Get, Injectable, Module, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { Type } from 'class-transformer';
import {
  AgeMove, consumption, CONSUMPTION_GROUPS, ConsumptionGroup, DEFAULT_NON_MOVING_DAYS, daysBetween, isNonMoving, lastMovement, MIN_MAX_STATUSES, minMaxPosition, MinMaxStatus,
  parseStockAgeBuckets, round, STOCK_VALUATION_LABEL, stockAgeBuckets, stockAgeing, valuate, valuationTotals,
} from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, Context, CurrentUser, RequirePerm, WorkContext } from '../common/auth';
import { ListQuery, listPage, paging } from '../common/list';
import { ExportColumn, exportList } from '../common/list-tools';
import { orderScope } from '../production/order-bom.service';
import { PurchaseModule } from '../purchase/purchase.module';
import { ShortageService } from '../purchase/shortage.service';
import { StoresModule } from './stores.module';
import { StockLedgerService } from './stock-ledger.service';
import { hidesCost } from './opening-stock.service';

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const day = (d: string) => new Date(d.slice(0, 10));
const today = () => new Date().toISOString().slice(0, 10);

/** Filters every stock report takes: godown, item group, item, as-on date, text. The branch is the working branch (X-Branch). */
export class StockReportQuery extends ListQuery {
  @IsOptional() @IsUUID() godownId?: string;
  @IsOptional() @IsString() @MaxLength(100) itemGroup?: string;
  @IsOptional() @IsUUID() itemId?: string;
  /** As on this date (default today). */
  @IsOptional() @IsDateString() asOf?: string;
  /** Ageing: bucket edges in days, e.g. 30,60,90,180. */
  @IsOptional() @IsString() @MaxLength(60) buckets?: string;
  /** Non-moving: no movement for at least this many days (default 90). */
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(3650) days?: number;
  /** Consumption: the period (default the working financial year up to the as-on date). */
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
  @IsOptional() @IsUUID() orderId?: string;
  @IsOptional() @IsUUID() jobCardId?: string;
  @IsOptional() @IsUUID() prodOrderId?: string;
  @IsOptional() @IsIn(CONSUMPTION_GROUPS) groupBy?: string;
  /** Min/Max: BELOW_MIN, ABOVE_MAX or OK. */
  @IsOptional() @IsIn(Object.keys(MIN_MAX_STATUSES)) status?: string;
}

interface ItemInfo { id: string; code: string; name: string; itemGroup: string | null; uom: { code: string } | null }
interface ItemCols { itemId: string; itemCode: string; itemName: string; itemGroup: string | null; uom: string | null }
const itemCols = (i: ItemInfo): ItemCols => ({ itemId: i.id, itemCode: i.code, itemName: i.name, itemGroup: i.itemGroup, uom: i.uom?.code ?? null });
const ITEM_HEAD: ExportColumn[] = [{ header: 'Item code', field: 'itemCode' }, { header: 'Item', field: 'itemName' }, { header: 'Item group', field: 'itemGroup' }, { header: 'UOM', field: 'uom' }];

export interface ValuationRow extends ItemCols { qty: number; usableQty: number; rate?: number; value?: number }
export interface AgeingRow extends ItemCols { qty: number; value?: number; oldestDays: number | null; buckets: Record<string, { qty: number; value?: number }> }
export interface NonMovingRow extends ItemCols { qty: number; rate?: number; value?: number; lastMove: string | null; lastIn: string | null; lastOut: string | null; daysIdle: number | null }
export interface ConsumptionRow extends ItemCols {
  key: string; jobCardId: string | null; jobCardNo: string | null; orderId: string | null; orderNo: string | null;
  issuedQty: number; returnedQty: number; consumedQty: number; issuedValue?: number; returnedValue?: number; value?: number; rate?: number;
}
export interface MinMaxRow extends ItemCols {
  godownId: string | null; godownCode: string | null; minQty: number; maxQty: number; batchQty: number; stock: number; onOrder: number; onIndent: number;
  status: MinMaxStatus; statusLabel: string; suggestedQty: number; excessQty: number; indentKey: string; rate?: number; stockValue?: number;
}

/**
 * Stock reports (3f-2; 07 D "Item Consumption", "Min and Max Report"; 12 Stores "Stock Reports hub": valuation, age,
 * non-moving; "Item Master With Min/Max Qty"). All read from the append-only stock ledger (or the posted issues and
 * returns for consumption) of the working branch, never from stored balances. Each takes the filters godown, item
 * group, item and as-on date, has totals and an export, and hides rates and values from roles that hide the purchase
 * rate (also in the export). Stock Statement, Item Ledger and Stock in WIP were built before (3a, 3a-2, 3f-1).
 */
@Injectable()
export class StockReportsService {
  constructor(private prisma: PrismaService, private ledger: StockLedgerService, private shortage: ShortageService, readonly audit: AuditService) {}

  /** Items matching the item filters; undefined = every item. */
  private async items(u: AuthUser, q: StockReportQuery): Promise<string[] | undefined> {
    const text = q.q?.trim();
    if (!q.itemId && !q.itemGroup && !text) return undefined;
    return (await this.prisma.item.findMany({
      where: {
        tenantId: u.tenantId, ...(q.itemId ? { id: q.itemId } : {}), ...(q.itemGroup ? { itemGroup: { equals: q.itemGroup, mode: 'insensitive' } } : {}),
        ...(text ? { OR: [{ code: { contains: text, mode: 'insensitive' } }, { name: { contains: text, mode: 'insensitive' } }] } : {}),
      },
      select: { id: true }, take: 5000,
    })).map((i) => i.id);
  }

  private itemInfo(tenantId: string, ids: string[]) {
    return this.prisma.item.findMany({ where: { tenantId, id: { in: ids } }, select: { id: true, code: true, name: true, itemGroup: true, uom: { select: { code: true } } } });
  }

  private async assertGodown(u: AuthUser, ctx: WorkContext, godownId?: string) {
    if (!godownId) return;
    const g = await this.prisma.godown.findFirst({ where: { id: godownId, tenantId: u.tenantId }, select: { branchId: true } });
    if (!g || g.branchId !== ctx.branchId) throw new BadRequestException({ code: 'GODOWN_NOT_IN_BRANCH', message: 'Choose a godown of the working branch', fieldErrors: [{ field: 'godownId', message: 'Not in this branch' }] });
  }

  /** Ledger rows of the branch up to the as-on date, grouped by item, in posting order. */
  private async moves(u: AuthUser, ctx: WorkContext, q: StockReportQuery, opts: { godown?: boolean } = {}) {
    await this.assertGodown(u, ctx, q.godownId);
    const itemIds = await this.items(u, q);
    if (itemIds && !itemIds.length) return new Map<string, (AgeMove & { godownId: string; usable: boolean })[]>();
    const rows = await this.prisma.stockLedger.findMany({
      where: {
        tenantId: u.tenantId, branchId: ctx.branchId, txnDate: { lte: day(q.asOf ?? today()) },
        ...(itemIds ? { itemId: { in: itemIds } } : {}), ...(opts.godown && q.godownId ? { godownId: q.godownId } : {}),
      },
      orderBy: [{ txnDate: 'asc' }, { seq: 'asc' }],
      select: { id: true, itemId: true, godownId: true, docId: true, txnDate: true, qtyIn: true, qtyOut: true, rate: true, reversesId: true, stockType: true, location: { select: { isRejected: true } } },
    });
    const by = new Map<string, (AgeMove & { godownId: string; usable: boolean })[]>();
    for (const r of rows) {
      const list = by.get(r.itemId) ?? [];
      list.push({ id: r.id, docId: r.docId, txnDate: r.txnDate, qtyIn: num(r.qtyIn), qtyOut: num(r.qtyOut), rate: num(r.rate), reversesId: r.reversesId, godownId: r.godownId, usable: r.stockType === 'FRESH' && !r.location?.isRejected });
      by.set(r.itemId, list);
    }
    return by;
  }

  private page<T>(q: StockReportQuery, all: T[], summary: object) {
    const p = paging(q);
    return { ...listPage(all.slice(p.skip, p.skip + p.take), all.length, p), summary };
  }

  // ---------------------------------------------------------------- valuation

  /** Stock Valuation: per item, quantity (all stock types; usable apart) at the company's valuation method as on the date. */
  async valuationRows(u: AuthUser, ctx: WorkContext, q: StockReportQuery): Promise<ValuationRow[]> {
    const by = await this.moves(u, ctx, q);
    const method = (await this.ledger.settings(this.prisma, u.tenantId)).stockValuation;
    const info = await this.itemInfo(u.tenantId, [...by.keys()]);
    const show = !hidesCost(u);
    const out: ValuationRow[] = [];
    for (const [itemId, moves] of by) {
      const v = valuate(method, moves);
      const mine = q.godownId ? moves.filter((m) => m.godownId === q.godownId) : moves;
      const qty = round(mine.reduce((s, m) => s + m.qtyIn - m.qtyOut, 0), 4);
      if (qty === 0) continue;
      const usableQty = round(mine.filter((m) => m.usable).reduce((s, m) => s + m.qtyIn - m.qtyOut, 0), 4);
      out.push({ ...itemCols(info.find((i) => i.id === itemId)!), qty, usableQty, ...(show ? { rate: v.rate, value: q.godownId ? round(qty * v.rate, 2) : v.value } : {}) });
    }
    return out.sort((a, b) => a.itemCode.localeCompare(b.itemCode));
  }

  async valuation(u: AuthUser, ctx: WorkContext, q: StockReportQuery) {
    const all = await this.valuationRows(u, ctx, q);
    const t = valuationTotals(all);
    const method = (await this.ledger.settings(this.prisma, u.tenantId)).stockValuation;
    return this.page(q, all, { method, methodLabel: STOCK_VALUATION_LABEL[method] ?? method, asOf: q.asOf ?? today(), totalQty: t.totalQty, usableQty: round(all.reduce((s, r) => s + r.usableQty, 0), 4), ...(hidesCost(u) ? {} : { totalValue: t.totalValue }) });
  }

  valuationColumns(u: AuthUser): ExportColumn<ValuationRow>[] {
    const cols: ExportColumn<ValuationRow>[] = [...ITEM_HEAD, { header: 'Quantity', field: 'qty' }, { header: 'Usable', field: 'usableQty' }];
    return hidesCost(u) ? cols : [...cols, { header: 'Rate', field: 'rate' }, { header: 'Value', field: 'value' }];
  }

  // ---------------------------------------------------------------- ageing

  private edges(q: StockReportQuery) {
    const e = parseStockAgeBuckets(q.buckets);
    if (!e) throw new BadRequestException({ code: 'INVALID_BUCKETS', message: 'Buckets: 1 to 6 rising whole numbers of days, e.g. 30,60,90,180', fieldErrors: [{ field: 'buckets', message: 'Invalid' }] });
    return e;
  }

  /** Stock Ageing: the stock held on the date, aged from its receipts (oldest goes out first), by bucket. */
  async ageingRows(u: AuthUser, ctx: WorkContext, q: StockReportQuery): Promise<AgeingRow[]> {
    const edges = this.edges(q);
    const by = await this.moves(u, ctx, q, { godown: true });
    const info = await this.itemInfo(u.tenantId, [...by.keys()]);
    const show = !hidesCost(u);
    const out: AgeingRow[] = [];
    for (const [itemId, moves] of by) {
      const a = stockAgeing(moves, q.asOf ?? today(), edges);
      if (!(a.qty > 0)) continue;
      const buckets = Object.fromEntries(Object.entries(a.buckets).map(([k, b]) => [k, show ? b : { qty: b.qty }]));
      out.push({ ...itemCols(info.find((i) => i.id === itemId)!), qty: a.qty, ...(show ? { value: a.value } : {}), oldestDays: a.oldestDays, buckets });
    }
    return out.sort((a, b) => (b.oldestDays ?? 0) - (a.oldestDays ?? 0) || a.itemCode.localeCompare(b.itemCode));
  }

  async ageing(u: AuthUser, ctx: WorkContext, q: StockReportQuery) {
    const all = await this.ageingRows(u, ctx, q);
    const show = !hidesCost(u);
    const buckets = stockAgeBuckets(this.edges(q)).map((b) => ({
      ...b, qty: round(all.reduce((s, r) => s + r.buckets[b.key].qty, 0), 4), ...(show ? { value: round(all.reduce((s, r) => s + (r.buckets[b.key].value ?? 0), 0), 2) } : {}),
    }));
    return this.page(q, all, { asOf: q.asOf ?? today(), buckets, totalQty: round(all.reduce((s, r) => s + r.qty, 0), 4), ...(show ? { totalValue: round(all.reduce((s, r) => s + (r.value ?? 0), 0), 2) } : {}) });
  }

  ageingColumns(u: AuthUser, q: StockReportQuery): ExportColumn<AgeingRow>[] {
    const show = !hidesCost(u);
    const cols: ExportColumn<AgeingRow>[] = [...ITEM_HEAD, { header: 'Quantity', field: 'qty' }, ...(show ? [{ header: 'Value', field: 'value' }] : []), { header: 'Oldest (days)', field: 'oldestDays' }];
    for (const b of stockAgeBuckets(this.edges(q))) {
      cols.push({ header: `${b.label} qty`, field: `buckets.${b.key}.qty`, value: (r) => r.buckets[b.key]?.qty ?? 0 });
      if (show) cols.push({ header: `${b.label} value`, field: `buckets.${b.key}.value`, value: (r) => r.buckets[b.key]?.value ?? 0, money: true });
    }
    return cols;
  }

  // ---------------------------------------------------------------- non-moving

  /** Non-moving Stock: items with stock on the date and no movement for at least N days (moves within one document do not count). */
  async nonMovingRows(u: AuthUser, ctx: WorkContext, q: StockReportQuery): Promise<NonMovingRow[]> {
    const days = q.days ?? DEFAULT_NON_MOVING_DAYS;
    const asOf = q.asOf ?? today();
    const by = await this.moves(u, ctx, q);
    const method = (await this.ledger.settings(this.prisma, u.tenantId)).stockValuation;
    const info = await this.itemInfo(u.tenantId, [...by.keys()]);
    const show = !hidesCost(u);
    const out: NonMovingRow[] = [];
    for (const [itemId, moves] of by) {
      const mine = q.godownId ? moves.filter((m) => m.godownId === q.godownId) : moves;
      const qty = round(mine.reduce((s, m) => s + m.qtyIn - m.qtyOut, 0), 4);
      const last = lastMovement(mine, asOf);
      if (!isNonMoving(qty, last.date, asOf, days)) continue;
      const rate = valuate(method, moves).rate;
      out.push({ ...itemCols(info.find((i) => i.id === itemId)!), qty, ...(show ? { rate, value: round(qty * rate, 2) } : {}), lastMove: last.date, lastIn: last.lastIn, lastOut: last.lastOut, daysIdle: last.date ? daysBetween(last.date, asOf) : null });
    }
    return out.sort((a, b) => (b.daysIdle ?? 99999) - (a.daysIdle ?? 99999) || a.itemCode.localeCompare(b.itemCode));
  }

  async nonMoving(u: AuthUser, ctx: WorkContext, q: StockReportQuery) {
    const all = await this.nonMovingRows(u, ctx, q);
    const t = valuationTotals(all);
    return this.page(q, all, { asOf: q.asOf ?? today(), days: q.days ?? DEFAULT_NON_MOVING_DAYS, items: all.length, totalQty: t.totalQty, ...(hidesCost(u) ? {} : { totalValue: t.totalValue }) });
  }

  nonMovingColumns(u: AuthUser): ExportColumn<NonMovingRow>[] {
    const cols: ExportColumn<NonMovingRow>[] = [...ITEM_HEAD, { header: 'Quantity', field: 'qty' }, { header: 'Last movement', field: 'lastMove' }, { header: 'Last receipt', field: 'lastIn' }, { header: 'Last issue', field: 'lastOut' }, { header: 'Days without movement', field: 'daysIdle' }];
    return hidesCost(u) ? cols : [...cols, { header: 'Rate', field: 'rate' }, { header: 'Value', field: 'value' }];
  }

  // ---------------------------------------------------------------- consumption

  /** The period of the consumption report: from and to as given, else the working year's start to the as-on date. */
  private async period(u: AuthUser, ctx: WorkContext, q: StockReportQuery) {
    const fy = await this.prisma.financialYear.findFirst({ where: { tenantId: u.tenantId, code: ctx.fyCode }, select: { startDate: true } });
    const from = q.from ? day(q.from) : fy?.startDate ?? day(today());
    const to = day(q.to ?? q.asOf ?? today());
    if (from > to) throw new BadRequestException({ code: 'INVALID_PERIOD', message: 'From must not be after To', fieldErrors: [{ field: 'from', message: 'After To' }] });
    return { from, to };
  }

  /**
   * Item Consumption: material issued to production (posted issues dated in the period) less what came back unused
   * (posted issue returns dated in the period), at the cost it went out at; by item, by job card and item, or by order
   * and item. Order scope as Stock in WIP.
   */
  async consumptionRows(u: AuthUser, ctx: WorkContext, q: StockReportQuery): Promise<ConsumptionRow[]> {
    await this.assertGodown(u, ctx, q.godownId);
    const { from, to } = await this.period(u, ctx, q);
    const itemIds = await this.items(u, q);
    if (itemIds && !itemIds.length) return [];
    const { tenantId: _t, branchId: _b, fyCode: _f, ...scope } = await orderScope(this.prisma, u, ctx);
    const src = {
      ...(q.jobCardId ? { jobCardId: q.jobCardId } : {}), ...(q.prodOrderId ? { prodOrderId: q.prodOrderId } : {}), ...(q.orderId ? { orderId: q.orderId } : {}),
      ...(q.godownId ? { godownId: q.godownId } : {}), ...(Object.keys(scope).length ? { order: scope } : {}),
    };
    const item = itemIds ? { itemId: { in: itemIds } } : {};
    const [issued, returned] = await Promise.all([
      this.prisma.issueLine.findMany({
        where: { tenantId: u.tenantId, qty: { gt: 0 }, ...item, doc: { tenantId: u.tenantId, branchId: ctx.branchId, status: 'AU', docDate: { gte: from, lte: to }, ...src } as Prisma.IssueWhereInput },
        select: { itemId: true, qty: true, value: true, doc: { select: { jobCardId: true, orderId: true } } },
      }),
      this.prisma.issueReturnLine.findMany({
        where: { tenantId: u.tenantId, purpose: 'MATERIAL', ...item, doc: { tenantId: u.tenantId, branchId: ctx.branchId, status: 'AU', kind: 'IR', docDate: { gte: from, lte: to } }, issueLine: { doc: src as Prisma.IssueWhereInput } },
        select: { itemId: true, qty: true, value: true, issueLine: { select: { doc: { select: { jobCardId: true, orderId: true } } } } },
      }),
    ]);
    const group = (q.groupBy ?? 'item') as ConsumptionGroup;
    const keyOf = (itemId: string, d: { jobCardId: string | null; orderId: string | null }) =>
      group === 'jobCard' ? `${d.jobCardId ?? '-'}|${itemId}` : group === 'order' ? `${d.orderId ?? '-'}|${itemId}` : itemId;
    const acc = new Map<string, { itemId: string; jobCardId: string | null; orderId: string | null; iq: number; iv: number; rq: number; rv: number }>();
    const bucket = (itemId: string, d: { jobCardId: string | null; orderId: string | null }) => {
      const k = keyOf(itemId, d);
      const b = acc.get(k) ?? { itemId, jobCardId: group === 'jobCard' ? d.jobCardId : null, orderId: group === 'order' ? d.orderId : null, iq: 0, iv: 0, rq: 0, rv: 0 };
      acc.set(k, b);
      return b;
    };
    for (const l of issued) { const b = bucket(l.itemId, l.doc); b.iq += num(l.qty); b.iv += num(l.value); }
    for (const l of returned) { if (!l.issueLine) continue; const b = bucket(l.itemId, l.issueLine.doc); b.rq += num(l.qty); b.rv += num(l.value); }
    const list = [...acc.entries()];
    const [info, cards, orders] = await Promise.all([
      this.itemInfo(u.tenantId, [...new Set(list.map(([, b]) => b.itemId))]),
      this.prisma.jobCard.findMany({ where: { tenantId: u.tenantId, id: { in: list.map(([, b]) => b.jobCardId).filter(Boolean) as string[] } }, select: { id: true, docNo: true } }),
      this.prisma.order.findMany({ where: { tenantId: u.tenantId, id: { in: list.map(([, b]) => b.orderId).filter(Boolean) as string[] } }, select: { id: true, docNo: true } }),
    ]);
    const show = !hidesCost(u);
    return list.map(([key, b]): ConsumptionRow => {
      const c = consumption({ qty: b.iq, value: b.iv }, { qty: b.rq, value: b.rv });
      return {
        key, ...itemCols(info.find((i) => i.id === b.itemId)!), jobCardId: b.jobCardId, jobCardNo: cards.find((x) => x.id === b.jobCardId)?.docNo ?? null,
        orderId: b.orderId, orderNo: orders.find((x) => x.id === b.orderId)?.docNo ?? null,
        issuedQty: round(b.iq, 4), returnedQty: round(b.rq, 4), consumedQty: c.qty,
        ...(show ? { issuedValue: round(b.iv, 2), returnedValue: round(b.rv, 2), value: c.value, rate: c.rate } : {}),
      };
    }).sort((a, b) => (a.jobCardNo ?? a.orderNo ?? '').localeCompare(b.jobCardNo ?? b.orderNo ?? '') || a.itemCode.localeCompare(b.itemCode));
  }

  async consumption(u: AuthUser, ctx: WorkContext, q: StockReportQuery) {
    const all = await this.consumptionRows(u, ctx, q);
    const { from, to } = await this.period(u, ctx, q);
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    return this.page(q, all, {
      from: iso(from), to: iso(to), groupBy: q.groupBy ?? 'item',
      issuedQty: round(all.reduce((s, r) => s + r.issuedQty, 0), 4), returnedQty: round(all.reduce((s, r) => s + r.returnedQty, 0), 4), consumedQty: round(all.reduce((s, r) => s + r.consumedQty, 0), 4),
      ...(hidesCost(u) ? {} : { value: round(all.reduce((s, r) => s + (r.value ?? 0), 0), 2) }),
    });
  }

  consumptionColumns(u: AuthUser, q: StockReportQuery): ExportColumn<ConsumptionRow>[] {
    const head: ExportColumn<ConsumptionRow>[] = q.groupBy === 'jobCard' ? [{ header: 'Job card', field: 'jobCardNo' }] : q.groupBy === 'order' ? [{ header: 'Order', field: 'orderNo' }] : [];
    const cols: ExportColumn<ConsumptionRow>[] = [...head, ...ITEM_HEAD, { header: 'Issued', field: 'issuedQty' }, { header: 'Returned', field: 'returnedQty' }, { header: 'Consumed', field: 'consumedQty' }];
    return hidesCost(u) ? cols : [...cols, { header: 'Rate', field: 'rate' }, { header: 'Value', field: 'value' }];
  }

  // ---------------------------------------------------------------- min and max

  /**
   * Min/Max reorder report: items with stock levels in the branch's godowns (per godown when a godown is chosen, else the
   * godowns' levels added up per item, as the Material Shortage List does), usable stock on the date, what is already
   * on open POs and indents for stock (not for an order), the status (below minimum, above maximum) and the suggested
   * order quantity (up to the maximum in whole batches). `indentKey` raises a minimum-stock indent on the shortage list.
   */
  async minMaxRows(u: AuthUser, ctx: WorkContext, q: StockReportQuery): Promise<MinMaxRow[]> {
    await this.assertGodown(u, ctx, q.godownId);
    const itemIds = await this.items(u, q);
    if (itemIds && !itemIds.length) return [];
    const levels = await this.prisma.itemStockLevel.findMany({
      where: { tenantId: u.tenantId, isActive: true, godown: { branchId: ctx.branchId, isActive: true }, ...(q.godownId ? { godownId: q.godownId } : {}), ...(itemIds ? { itemId: { in: itemIds } } : {}) },
      select: { itemId: true, godownId: true, minQty: true, maxQty: true, batchQty: true, godown: { select: { code: true } } },
    });
    if (!levels.length) return [];
    const ids = [...new Set(levels.map((l) => l.itemId))];
    const asOf = day(q.asOf ?? today());
    const [bal, pos, indents, info, settings] = await Promise.all([
      this.ledger.balances(u.tenantId, ctx.branchId, { itemIds: ids, stockType: 'FRESH', asOf }),
      this.shortage.openPurchaseOrders(this.prisma, u.tenantId, ctx.branchId, ids),
      this.shortage.openIndents(this.prisma, u.tenantId, ctx.branchId, ids),
      this.itemInfo(u.tenantId, ids),
      this.ledger.settings(this.prisma, u.tenantId),
    ]);
    const forStock = (list: { itemId: string; orderId: string | null; qty: number }[], itemId: string) => round(list.filter((s) => s.itemId === itemId && !s.orderId).reduce((s, x) => s + Math.max(0, x.qty), 0), 4);
    const stockOf = (itemId: string, godownId?: string) => round(bal.filter((b) => b.usable && b.itemId === itemId && (!godownId || b.godownId === godownId)).reduce((s, b) => s + b.qty, 0), 4);
    const groups = new Map<string, { itemId: string; godownId: string | null; godownCode: string | null; minQty: number; maxQty: number; batchQty: number }>();
    for (const l of levels) {
      const k = q.godownId ? `${l.itemId}|${l.godownId}` : l.itemId;
      const g = groups.get(k) ?? { itemId: l.itemId, godownId: q.godownId ? l.godownId : null, godownCode: q.godownId ? l.godown.code : null, minQty: 0, maxQty: 0, batchQty: 0 };
      g.minQty = round(g.minQty + num(l.minQty), 4); g.maxQty = round(g.maxQty + num(l.maxQty), 4); g.batchQty = Math.max(g.batchQty, num(l.batchQty));
      groups.set(k, g);
    }
    const show = !hidesCost(u);
    const rates = new Map<string, number>();
    if (show) for (const id of ids) rates.set(id, (await this.ledger.valuation(u.tenantId, ctx.branchId, id, this.prisma, settings.stockValuation)).rate);
    const out: MinMaxRow[] = [];
    for (const g of groups.values()) {
      const stock = stockOf(g.itemId, g.godownId ?? undefined);
      const onOrder = forStock(pos, g.itemId);
      const onIndent = forStock(indents, g.itemId);
      const p = minMaxPosition({ minQty: g.minQty, maxQty: g.maxQty, batchQty: g.batchQty, stock, onOrder, onIndent });
      if (q.status && p.status !== q.status) continue;
      const rate = rates.get(g.itemId) ?? 0;
      out.push({
        ...itemCols(info.find((i) => i.id === g.itemId)!), godownId: g.godownId, godownCode: g.godownCode, minQty: g.minQty, maxQty: g.maxQty, batchQty: g.batchQty,
        stock, onOrder, onIndent, status: p.status, statusLabel: MIN_MAX_STATUSES[p.status], suggestedQty: p.suggested, excessQty: p.excess, indentKey: `MIN:${g.itemId}`,
        ...(show ? { rate, stockValue: round(stock * rate, 2) } : {}),
      });
    }
    const rank: Record<MinMaxStatus, number> = { BELOW_MIN: 0, ABOVE_MAX: 1, OK: 2 };
    return out.sort((a, b) => rank[a.status] - rank[b.status] || a.itemCode.localeCompare(b.itemCode) || (a.godownCode ?? '').localeCompare(b.godownCode ?? ''));
  }

  async minMax(u: AuthUser, ctx: WorkContext, q: StockReportQuery) {
    const all = await this.minMaxRows(u, ctx, q);
    return this.page(q, all, {
      asOf: q.asOf ?? today(), items: all.length, belowMin: all.filter((r) => r.status === 'BELOW_MIN').length, aboveMax: all.filter((r) => r.status === 'ABOVE_MAX').length,
      suggestedQty: round(all.reduce((s, r) => s + r.suggestedQty, 0), 4), ...(hidesCost(u) ? {} : { stockValue: round(all.reduce((s, r) => s + (r.stockValue ?? 0), 0), 2) }),
    });
  }

  minMaxColumns(u: AuthUser): ExportColumn<MinMaxRow>[] {
    const cols: ExportColumn<MinMaxRow>[] = [
      ...ITEM_HEAD, { header: 'Godown', field: 'godownCode' }, { header: 'Minimum', field: 'minQty' }, { header: 'Maximum', field: 'maxQty' }, { header: 'Batch', field: 'batchQty' },
      { header: 'Stock', field: 'stock' }, { header: 'On PO', field: 'onOrder' }, { header: 'On indent', field: 'onIndent' }, { header: 'Status', field: 'statusLabel' },
      { header: 'Suggested order', field: 'suggestedQty' }, { header: 'Above maximum by', field: 'excessQty' },
    ];
    return hidesCost(u) ? cols : [...cols, { header: 'Rate', field: 'rate' }, { header: 'Stock value', field: 'stockValue' }];
  }
}

@ApiTags('stores')
@Controller('stores/stock')
export class StockReportsController {
  constructor(private svc: StockReportsService) {}

  /** ?godownId=&itemGroup=&itemId=&asOf=&q= */
  @Get('valuation') @RequirePerm('sto.stock_report.view') valuation(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: StockReportQuery) { return this.svc.valuation(u, ctx, q); }
  @Get('valuation/export') @RequirePerm('sto.stock_report.export')
  valuationExport(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: StockReportQuery) { return exportList<ValuationRow>(this.svc.audit, u, 'stock-valuation', this.svc.valuationColumns(u), async () => this.svc.valuationRows(u, ctx, q), q); }

  /** ... &buckets=30,60,90,180 */
  @Get('ageing') @RequirePerm('sto.stock_report.view') ageing(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: StockReportQuery) { return this.svc.ageing(u, ctx, q); }
  @Get('ageing/export') @RequirePerm('sto.stock_report.export')
  ageingExport(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: StockReportQuery) { return exportList<AgeingRow>(this.svc.audit, u, 'stock-ageing', this.svc.ageingColumns(u, q), async () => this.svc.ageingRows(u, ctx, q), q); }

  /** ... &days=90 */
  @Get('non-moving') @RequirePerm('sto.stock_report.view') nonMoving(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: StockReportQuery) { return this.svc.nonMoving(u, ctx, q); }
  @Get('non-moving/export') @RequirePerm('sto.stock_report.export')
  nonMovingExport(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: StockReportQuery) { return exportList<NonMovingRow>(this.svc.audit, u, 'non-moving-stock', this.svc.nonMovingColumns(u), async () => this.svc.nonMovingRows(u, ctx, q), q); }

  /** ... &from=&to=&orderId=&jobCardId=&prodOrderId=&groupBy=item|jobCard|order */
  @Get('consumption') @RequirePerm('sto.stock_report.view') consumption(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: StockReportQuery) { return this.svc.consumption(u, ctx, q); }
  @Get('consumption/export') @RequirePerm('sto.stock_report.export')
  consumptionExport(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: StockReportQuery) { return exportList<ConsumptionRow>(this.svc.audit, u, 'item-consumption', this.svc.consumptionColumns(u, q), async () => this.svc.consumptionRows(u, ctx, q), q); }

  /** ... &status=BELOW_MIN|ABOVE_MAX|OK */
  @Get('min-max') @RequirePerm('sto.stock_report.view') minMax(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: StockReportQuery) { return this.svc.minMax(u, ctx, q); }
  @Get('min-max/export') @RequirePerm('sto.stock_report.export')
  minMaxExport(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: StockReportQuery) { return exportList<MinMaxRow>(this.svc.audit, u, 'min-max', this.svc.minMaxColumns(u), async () => this.svc.minMaxRows(u, ctx, q), q); }
}

/** StockReportsModule (3f-2): the stock reports, read from the stock ledger (StoresModule) and open POs and indents (PurchaseModule). */
@Module({
  imports: [StoresModule, PurchaseModule],
  providers: [StockReportsService],
  controllers: [StockReportsController],
})
export class StockReportsModule {}
