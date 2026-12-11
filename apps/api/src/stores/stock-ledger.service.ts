import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  DEFAULT_SETTINGS, issueCost, isUsableStock, round, STOCK_TYPES, StockEffect, StockMove, StockType, StockValuation, TenantSettings, valuate, Valuation,
} from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser } from '../common/auth';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const fail = (code: string, message: string) => new BadRequestException({ code, message });
/** Usable stock: fresh, and not in a rejected-stock location (06 QC rejection handling). */
const USABLE: Prisma.StockLedgerWhereInput = { stockType: 'FRESH', OR: [{ locationId: null }, { location: { isRejected: false } }] };

export interface PostLine {
  lineId?: string | null;
  itemId: string;
  godownId: string;
  locationId?: string | null;
  stockType?: StockType;
  qty: number;
  /** Receipt rate. Issues go out at the valuation cost, whatever is given here. */
  rate?: number;
  /** Only for a voucher type that adjusts (ADJ): +1 adds, -1 reduces. */
  direction?: 1 | -1;
}

export interface PostInput {
  branchId: string; fyCode: string; txnDate: Date;
  /** The voucher type whose stock effect decides the direction (sys_voucher_type.code). */
  voucherCode: string;
  docType: string; docId: string; docNo?: string | null;
  lines: PostLine[];
  remarks?: string | null;
}

export interface DispatchLine { lineId: string; itemId: string; qty: number; orderLineId?: string | null }

export interface BalanceFilter { itemId?: string; godownId?: string; locationId?: string; stockType?: string; asOf?: Date; itemIds?: string[] }

/**
 * The stock ledger (sto_stock_ledger) and everything read from it. The ledger is append-only (a trigger refuses
 * UPDATE and DELETE): documents post rows through their voucher type's stock effect, and a cancelled document posts
 * reversing rows. Balances and values are always worked out from the rows, never stored. Every posting runs inside the
 * document's transaction, so the document, its stock and its audit rows commit together.
 */
@Injectable()
export class StockLedgerService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  async settings(db: Db, tenantId: string): Promise<TenantSettings> {
    const t = await db.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } });
    return { ...DEFAULT_SETTINGS, ...(t.settings as Partial<TenantSettings>) };
  }

  /** The voucher type of a code; refused when missing or inactive (a company may switch a type off). */
  async voucher(db: Db, tenantId: string, code: string) {
    const vt = await db.voucherType.findFirst({ where: { tenantId, code } });
    if (!vt) throw new NotFoundException({ code: 'VOUCHER_TYPE_NOT_FOUND', message: `Voucher type ${code} is not set up: add it on the Voucher Types page` });
    if (!vt.isActive) throw fail('VOUCHER_TYPE_INACTIVE', `Voucher type ${vt.name} (${code}) is inactive`);
    return vt;
  }

  /** One item's stock rows in a branch, in posting order, for valuation. */
  async moves(db: Db, tenantId: string, branchId: string, itemId: string): Promise<StockMove[]> {
    const rows = await db.stockLedger.findMany({
      where: { tenantId, branchId, itemId }, orderBy: [{ txnDate: 'asc' }, { seq: 'asc' }],
      select: { id: true, qtyIn: true, qtyOut: true, rate: true, reversesId: true },
    });
    return rows.map((r) => ({ id: r.id, qtyIn: num(r.qtyIn), qtyOut: num(r.qtyOut), rate: num(r.rate), reversesId: r.reversesId }));
  }

  /** Quantity, value and unit rate of an item in a branch, by the company's valuation method (FIFO or WEIGHTED_AVG). */
  async valuation(tenantId: string, branchId: string, itemId: string, db: Db = this.prisma, method?: StockValuation): Promise<Valuation> {
    const m = method ?? (await this.settings(db, tenantId)).stockValuation;
    return valuate(m, await this.moves(db, tenantId, branchId, itemId));
  }

  /**
   * Posts a document's lines through its voucher type: +1 receipts at their rate, -1 issues at the valuation cost,
   * ADJ by each line's direction, 0 nothing. Returns the rows written.
   */
  async post(tx: Tx, u: AuthUser, input: PostInput) {
    const vt = await this.voucher(tx, u.tenantId, input.voucherCode);
    const effect = vt.stockEffect as StockEffect;
    if (effect === '0' || !input.lines.length) return [];
    const method = (await this.settings(tx, u.tenantId)).stockValuation;
    const rows = [];
    for (const l of input.lines) {
      if (!(l.qty > 0)) throw fail('QTY_REQUIRED', 'A stock line needs a quantity above zero');
      const dir = effect === '1' ? 1 : effect === '-1' ? -1 : l.direction;
      if (dir !== 1 && dir !== -1) throw fail('DIRECTION_REQUIRED', `Voucher type ${vt.code} adjusts stock: each line must say whether it adds or reduces`);
      await this.lockItem(tx, u.tenantId, l.itemId);
      let rate = l.rate ?? 0;
      let value = round(l.qty * rate, 2);
      if (dir < 0) ({ rate, value } = issueCost(method, await this.moves(tx, u.tenantId, input.branchId, l.itemId), l.qty));
      rows.push(await tx.stockLedger.create({
        data: {
          tenantId: u.tenantId, branchId: input.branchId, fyCode: input.fyCode, txnDate: input.txnDate, voucherTypeId: vt.id,
          docType: input.docType, docId: input.docId, docLineId: l.lineId ?? null, docNo: input.docNo ?? null,
          itemId: l.itemId, godownId: l.godownId, locationId: l.locationId ?? null, stockType: l.stockType ?? 'FRESH',
          qtyIn: dir > 0 ? l.qty : 0, qtyOut: dir < 0 ? l.qty : 0, rate, value, remarks: input.remarks ?? null,
          createdBy: u.userId, updatedBy: u.userId,
        },
      }));
    }
    await this.audit.log({
      tenantId: u.tenantId, userId: u.userId, action: 'POST', entity: 'sto.stock_ledger', entityId: input.docId,
      after: { docType: input.docType, docNo: input.docNo ?? null, voucher: vt.code, effect, rows: rows.map((r) => ({ itemId: r.itemId, godownId: r.godownId, in: r.qtyIn, out: r.qtyOut, rate: r.rate })) },
    }, tx);
    return rows;
  }

  /**
   * Reverses every row a document posted that is not reversed yet: a new row with in and out swapped at the same rate,
   * dated `txnDate` (the cancellation). When `guard` is set, refuses a reversal that would take a stock bucket below
   * zero (the goods were already used) unless the company allows negative stock.
   */
  async reverse(tx: Tx, u: AuthUser, docType: string, docId: string, reason: string, opts: { txnDate?: Date; guard?: boolean } = {}) {
    const rows = await tx.stockLedger.findMany({ where: { tenantId: u.tenantId, docType, docId, reversesId: null, reversedBy: { none: {} } }, orderBy: { seq: 'asc' } });
    if (!rows.length) return [];
    if (opts.guard && !(await this.settings(tx, u.tenantId)).allowNegativeStock) {
      for (const r of rows.filter((x) => num(x.qtyIn) > 0)) {
        await this.lockItem(tx, u.tenantId, r.itemId);
        const have = await this.bucketQty(tx, u.tenantId, r);
        if (have < num(r.qtyIn)) throw fail('STOCK_IN_USE', `Only ${have} of this stock is left in its godown and location: it cannot be taken back`);
      }
    }
    const txnDate = opts.txnDate ?? new Date(new Date().toISOString().slice(0, 10));
    const out = [];
    for (const r of rows) {
      out.push(await tx.stockLedger.create({
        data: {
          tenantId: r.tenantId, branchId: r.branchId, fyCode: r.fyCode, txnDate, voucherTypeId: r.voucherTypeId, docType, docId, docLineId: r.docLineId, docNo: r.docNo,
          itemId: r.itemId, godownId: r.godownId, locationId: r.locationId, stockType: r.stockType,
          qtyIn: r.qtyOut, qtyOut: r.qtyIn, rate: r.rate, value: r.value, reversesId: r.id, remarks: `Reversal: ${reason}`.slice(0, 500),
          createdBy: u.userId, updatedBy: u.userId,
        },
      }));
    }
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'REVERSE', entity: 'sto.stock_ledger', entityId: docId, after: { docType, rows: out.length }, reason }, tx);
    return out;
  }

  /** Stock of one bucket (item, godown, location, stock type) in a branch. */
  private async bucketQty(db: Db, tenantId: string, b: { branchId: string; itemId: string; godownId: string; locationId: string | null; stockType: string }) {
    const s = await db.stockLedger.aggregate({ where: { tenantId, branchId: b.branchId, itemId: b.itemId, godownId: b.godownId, locationId: b.locationId, stockType: b.stockType }, _sum: { qtyIn: true, qtyOut: true } });
    return round(num(s._sum.qtyIn) - num(s._sum.qtyOut), 4);
  }

  /** Posting and blocking of one item happen one at a time (the same lock as Order Stock Block). */
  lockItem(tx: Tx, tenantId: string, itemId: string) {
    return tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`${tenantId}:${itemId}`}))`;
  }

  /** Usable stock of an item in a branch (optionally one godown): fresh, outside rejected-stock locations. */
  async usable(tenantId: string, branchId: string, itemId: string, db: Db = this.prisma, godownId?: string): Promise<number> {
    const s = await db.stockLedger.aggregate({ where: { tenantId, branchId, itemId, ...(godownId ? { godownId } : {}), ...USABLE }, _sum: { qtyIn: true, qtyOut: true } });
    return round(num(s._sum.qtyIn) - num(s._sum.qtyOut), 4);
  }

  /**
   * Balances by item, godown, location and stock type in a branch (rows with stock only), each with whether it is
   * usable. The stock statement and later slices read stock through this.
   */
  async balances(tenantId: string, branchId: string, f: BalanceFilter = {}, db: Db = this.prisma) {
    const groups = await db.stockLedger.groupBy({
      by: ['itemId', 'godownId', 'locationId', 'stockType'],
      where: {
        tenantId, branchId,
        ...(f.itemId ? { itemId: f.itemId } : f.itemIds ? { itemId: { in: f.itemIds } } : {}),
        ...(f.godownId ? { godownId: f.godownId } : {}), ...(f.locationId ? { locationId: f.locationId } : {}),
        ...(f.stockType ? { stockType: f.stockType } : {}), ...(f.asOf ? { txnDate: { lte: f.asOf } } : {}),
      },
      _sum: { qtyIn: true, qtyOut: true },
    });
    const locIds = [...new Set(groups.map((g) => g.locationId).filter(Boolean))] as string[];
    const rejected = new Set((locIds.length ? await db.location.findMany({ where: { tenantId, id: { in: locIds }, isRejected: true }, select: { id: true } }) : []).map((l) => l.id));
    return groups
      .map((g) => ({
        itemId: g.itemId, godownId: g.godownId, locationId: g.locationId, stockType: g.stockType as StockType,
        qty: round(num(g._sum.qtyIn) - num(g._sum.qtyOut), 4),
        usable: isUsableStock(g.stockType, !!g.locationId && rejected.has(g.locationId)),
      }))
      .filter((b) => b.qty !== 0);
  }

  /**
   * Where usable stock of an item is taken from: the branch's godowns (or the one given) by code, then their locations
   * by code (no location first). Returns the takes and what could not be found.
   */
  async allocate(tx: Tx, tenantId: string, branchId: string, itemId: string, qty: number, godownId?: string) {
    const buckets = (await this.balances(tenantId, branchId, { itemId, stockType: 'FRESH', ...(godownId ? { godownId } : {}) }, tx)).filter((b) => b.usable && b.qty > 0);
    const godowns = await tx.godown.findMany({ where: { tenantId, id: { in: [...new Set(buckets.map((b) => b.godownId))] } }, select: { id: true, code: true } });
    const locs = await tx.location.findMany({ where: { tenantId, id: { in: buckets.map((b) => b.locationId).filter(Boolean) as string[] } }, select: { id: true, code: true } });
    const code = (list: { id: string; code: string }[], id: string | null) => (id ? list.find((x) => x.id === id)?.code ?? '' : '');
    buckets.sort((a, b) => code(godowns, a.godownId).localeCompare(code(godowns, b.godownId)) || code(locs, a.locationId).localeCompare(code(locs, b.locationId)));
    const takes: { godownId: string; locationId: string | null; qty: number }[] = [];
    let left = qty;
    for (const b of buckets) {
      if (left <= 0) break;
      const take = round(Math.min(left, b.qty), 4);
      takes.push({ godownId: b.godownId, locationId: b.locationId, qty: take });
      left = round(left - take, 4);
    }
    return { takes, short: left };
  }

  /**
   * Stock of an item free for one dispatch: usable stock less what active blocks of other orders hold (a block of the
   * order being dispatched is that order's own stock).
   */
  async freeFor(tx: Tx, tenantId: string, branchId: string, itemId: string, orderId?: string | null) {
    const [usable, others] = await Promise.all([
      this.usable(tenantId, branchId, itemId, tx),
      tx.stockBlock.aggregate({ where: { tenantId, itemId, status: 'ACTIVE', order: { branchId }, ...(orderId ? { orderId: { not: orderId } } : {}) }, _sum: { qty: true } }),
    ]);
    return round(usable - num(others._sum.qty), 4);
  }

  /**
   * Dispatch of a challan or an invoice (Phase 3a): when its voucher type reduces stock (-1), refuses to send more
   * than the stock free for it (STOCK_NOT_AVAILABLE) unless the company allows negative stock, takes the goods from the
   * branch's usable stock and posts the rows. The order's blocks on the dispatched lines are used up: released, with a
   * new block for what is left. A voucher type with another effect posts nothing here.
   */
  async dispatch(tx: Tx, u: AuthUser, d: { branchId: string; fyCode: string; txnDate: Date; voucherCode: string; docType: string; docId: string; docNo: string; orderId?: string | null; lines: DispatchLine[] }) {
    const vt = await this.voucher(tx, u.tenantId, d.voucherCode);
    if (vt.stockEffect !== '-1' || !d.lines.length) return [];
    const allowNegative = (await this.settings(tx, u.tenantId)).allowNegativeStock;
    const post: PostLine[] = [];
    // One item's lines together, so two lines of the same item are checked against the stock once.
    const byItem = new Map<string, DispatchLine[]>();
    for (const l of d.lines) byItem.set(l.itemId, [...(byItem.get(l.itemId) ?? []), l]);
    for (const [itemId, lines] of byItem) {
      await this.lockItem(tx, u.tenantId, itemId);
      const want = round(lines.reduce((s, l) => s + l.qty, 0), 4);
      const free = await this.freeFor(tx, u.tenantId, d.branchId, itemId, d.orderId);
      if (want > free && !allowNegative) {
        const item = await tx.item.findFirst({ where: { id: itemId, tenantId: u.tenantId }, select: { code: true } });
        throw fail('STOCK_NOT_AVAILABLE', `Only ${Math.max(0, free)} of ${item?.code ?? 'the item'} is in usable stock for this dispatch; ${want} cannot be sent`);
      }
      const { takes, short } = await this.allocate(tx, u.tenantId, d.branchId, itemId, want);
      if (short > 0) {
        // Negative stock (allowed by the company): the rest goes out of the branch's first godown.
        const g = await tx.godown.findFirst({ where: { tenantId: u.tenantId, branchId: d.branchId, isActive: true }, orderBy: { code: 'asc' } });
        if (!g) throw fail('NO_GODOWN', 'This branch has no godown: add one on the Godowns page');
        takes.push({ godownId: g.id, locationId: null, qty: short });
      }
      // Spread the takes over the lines in order.
      let ti = 0;
      for (const l of lines) {
        let left = l.qty;
        while (left > 0 && ti < takes.length) {
          const t = takes[ti];
          const q = round(Math.min(left, t.qty), 4);
          post.push({ lineId: l.lineId, itemId, godownId: t.godownId, locationId: t.locationId, stockType: 'FRESH', qty: q });
          t.qty = round(t.qty - q, 4);
          left = round(left - q, 4);
          if (t.qty <= 0) ti++;
        }
        if (l.orderLineId && d.orderId) await this.useBlocks(tx, u, d.orderId, l.orderLineId, l.qty, `Dispatched on ${d.docNo}`);
      }
    }
    return this.post(tx, u, { branchId: d.branchId, fyCode: d.fyCode, txnDate: d.txnDate, voucherCode: d.voucherCode, docType: d.docType, docId: d.docId, docNo: d.docNo, lines: post });
  }

  /** Uses up an order line's active blocks by the quantity dispatched: they are released, and what is left is blocked again. */
  private async useBlocks(tx: Tx, u: AuthUser, orderId: string, lineId: string, qty: number, reason: string) {
    const blocks = await tx.stockBlock.findMany({ where: { tenantId: u.tenantId, orderId, lineId, status: 'ACTIVE' }, orderBy: { createdAt: 'asc' } });
    if (!blocks.length) return;
    const held = round(blocks.reduce((s, b) => s + num(b.qty), 0), 4);
    const now = new Date();
    await tx.stockBlock.updateMany({ where: { id: { in: blocks.map((b) => b.id) } }, data: { status: 'RELEASED', releasedAt: now, releasedBy: u.userId, releaseReason: reason, updatedBy: u.userId, rowVersion: { increment: 1 } } });
    for (const b of blocks) {
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'RELEASE', entity: 'ord.stock_block', entityId: b.id, before: { status: 'ACTIVE', qty: b.qty }, after: { status: 'RELEASED' }, reason }, tx);
    }
    const rest = round(held - qty, 4);
    if (rest > 0) {
      const first = blocks[0];
      const nb = await tx.stockBlock.create({ data: { tenantId: u.tenantId, orderId, lineId, itemId: first.itemId, qty: rest, remarks: `Rest of the block after: ${reason}`.slice(0, 500), createdBy: u.userId, updatedBy: u.userId } });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: 'ord.stock_block', entityId: nb.id, after: { orderId, lineId, itemId: first.itemId, qty: rest } }, tx);
    }
  }

  /** Stock type label for messages and exports. */
  static typeLabel(t: string) { return STOCK_TYPES[t as StockType] ?? t; }
}
