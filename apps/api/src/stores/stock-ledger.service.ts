import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  blocksRestorable, blockUse, defaultDispatchGodown, DEFAULT_SETTINGS, issueCost, isUsableStock, round, STOCK_TYPES, StockEffect, StockMove, StockType, StockValuation, TenantSettings, valuate, Valuation,
} from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser } from '../common/auth';
import { assertYearTakes } from '../common/year-scope';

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

export interface DispatchLine { lineId: string; itemId: string; qty: number; orderLineId?: string | null; godownId?: string | null; locationId?: string | null }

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
    await assertYearTakes(tx, u.tenantId, input.fyCode, input.txnDate, input.docType);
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
    await assertYearTakes(tx, u.tenantId, rows[0].fyCode, txnDate, docType);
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
  async bucketQty(db: Db, tenantId: string, b: { branchId: string; itemId: string; godownId: string; locationId: string | null; stockType: string }) {
    const s = await db.stockLedger.aggregate({ where: { tenantId, branchId: b.branchId, itemId: b.itemId, godownId: b.godownId, locationId: b.locationId, stockType: b.stockType }, _sum: { qtyIn: true, qtyOut: true } });
    return round(num(s._sum.qtyIn) - num(s._sum.qtyOut), 4);
  }

  /** Posting and blocking of one item happen one at a time (the same lock as Order Stock Block). */
  lockItem(tx: Tx, tenantId: string, itemId: string) {
    return tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`${tenantId}:${itemId}`}))`;
  }

  /** Usable stock of an item in a branch (optionally one godown, or one location of it): fresh, outside rejected-stock locations. */
  async usable(tenantId: string, branchId: string, itemId: string, db: Db = this.prisma, godownId?: string, locationId?: string | null): Promise<number> {
    const s = await db.stockLedger.aggregate({
      where: { tenantId, branchId, itemId, ...(godownId ? { godownId } : {}), ...(locationId ? { locationId } : {}), ...USABLE },
      _sum: { qtyIn: true, qtyOut: true },
    });
    return round(num(s._sum.qtyIn) - num(s._sum.qtyOut), 4);
  }

  /** usable() of many items in one query (6f: the order page read it once per line). Items with no stock are 0. */
  async usableMany(tenantId: string, branchId: string, itemIds: string[], db: Db = this.prisma): Promise<Map<string, number>> {
    const out = new Map(itemIds.map((id) => [id, 0]));
    if (!itemIds.length) return out;
    const rows = await db.stockLedger.groupBy({ by: ['itemId'], where: { tenantId, branchId, itemId: { in: [...new Set(itemIds)] }, ...USABLE }, _sum: { qtyIn: true, qtyOut: true } });
    for (const r of rows) out.set(r.itemId, round(num(r._sum.qtyIn) - num(r._sum.qtyOut), 4));
    return out;
  }

  /**
   * Checks where a document line keeps or takes its stock: a godown of the document's branch (GODOWN_NOT_IN_BRANCH),
   * active, and a location of that godown (LOCATION_NOT_IN_GODOWN), active. `usableOnly` also refuses a rejected-stock
   * location (dispatch takes usable stock only).
   */
  async assertPlace(db: Db, tenantId: string, branchId: string, godownId: string, locationId: string | null | undefined, at: string, usableOnly = false) {
    const godown = await db.godown.findFirst({ where: { id: godownId, tenantId } });
    if (!godown) throw new NotFoundException(`${at}: godown not found`);
    if (godown.branchId !== branchId) throw fail('GODOWN_NOT_IN_BRANCH', `${at}: godown ${godown.code} belongs to another branch`);
    if (!godown.isActive) throw fail('GODOWN_INACTIVE', `${at}: godown ${godown.code} is inactive`);
    if (!locationId) return { godown, location: null };
    const location = await db.location.findFirst({ where: { id: locationId, tenantId } });
    if (!location) throw new NotFoundException(`${at}: location not found`);
    if (location.godownId !== godown.id) throw fail('LOCATION_NOT_IN_GODOWN', `${at}: location ${location.code} is not in godown ${godown.code}`);
    if (!location.isActive) throw fail('LOCATION_INACTIVE', `${at}: location ${location.code} is inactive`);
    if (usableOnly && location.isRejected) throw fail('LOCATION_REJECTED', `${at}: location ${location.code} holds rejected stock, which is never dispatched`);
    return { godown, location };
  }

  /**
   * The godown and location a dispatch line takes its goods from (3a-2): the ones chosen, checked (a godown of the
   * branch, a usable location in it), or the branch's main godown when none is chosen.
   */
  async dispatchPlace(db: Db, tenantId: string, branchId: string, l: { godownId?: string | null; locationId?: string | null }, at: string) {
    const godownId = l.godownId || (await this.mainGodown(db, tenantId, branchId));
    if (!godownId) {
      if (l.locationId) throw fail('GODOWN_REQUIRED', `${at}: choose the godown of the location`);
      return { godownId: null, locationId: null };
    }
    await this.assertPlace(db, tenantId, branchId, godownId, l.locationId, at, true);
    return { godownId, locationId: l.locationId || null };
  }

  /**
   * What a dispatch form needs to pick a godown (3a-2): the branch's main godown, its active godowns with their active
   * usable locations, and the usable stock of the items asked for by godown and location.
   */
  async places(tenantId: string, branchId: string, itemIds: string[] = []) {
    const [mainGodownId, godowns] = await Promise.all([
      this.mainGodown(this.prisma, tenantId, branchId),
      this.prisma.godown.findMany({
        where: { tenantId, branchId, isActive: true }, orderBy: { code: 'asc' },
        select: { id: true, code: true, name: true, locations: { where: { isActive: true, isRejected: false }, orderBy: { code: 'asc' }, select: { id: true, code: true, name: true } } },
      }),
    ]);
    const stock = itemIds.length
      ? (await this.balances(tenantId, branchId, { itemIds: itemIds.slice(0, 200), stockType: 'FRESH' })).filter((b) => b.usable).map((b) => ({ itemId: b.itemId, godownId: b.godownId, locationId: b.locationId, qty: b.qty }))
      : [];
    return { mainGodownId, godowns, stock };
  }

  /** The branch's main godown (Branches page), else its first active godown by code; null when it has none. */
  async mainGodown(db: Db, tenantId: string, branchId: string): Promise<string | null> {
    const [branch, godowns] = await Promise.all([
      db.branch.findFirst({ where: { id: branchId, tenantId }, select: { godownDefaultId: true } }),
      db.godown.findMany({ where: { tenantId, branchId, isActive: true }, select: { id: true, code: true, isActive: true } }),
    ]);
    return defaultDispatchGodown(branch?.godownDefaultId, godowns);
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
   * Dispatch of a challan or an invoice: when its voucher type reduces stock (-1), refuses to send more than the stock
   * free for it in the branch (STOCK_NOT_AVAILABLE: usable stock less other orders' blocks) and, for a line that names
   * its godown (3a-2), more than the usable stock in that godown or location (STOCK_NOT_AVAILABLE_IN_GODOWN), unless
   * the company allows negative stock. A line with a godown takes its goods there (from its location when given, else
   * from the godown's locations by code); a line saved before godowns were chosen takes them from the branch's godowns
   * by code, as in 3a. The order's blocks on the dispatched lines are used up: released and marked with the document
   * and the quantity used, with a new block for what is left. A voucher type with another effect posts nothing here.
   */
  async dispatch(tx: Tx, u: AuthUser, d: { branchId: string; fyCode: string; txnDate: Date; voucherCode: string; docType: string; docId: string; docNo: string; orderId?: string | null; lines: DispatchLine[] }) {
    const vt = await this.voucher(tx, u.tenantId, d.voucherCode);
    if (vt.stockEffect !== '-1' || !d.lines.length) return [];
    const allowNegative = (await this.settings(tx, u.tenantId)).allowNegativeStock;
    const post: PostLine[] = [];
    const code = async (itemId: string) => (await tx.item.findFirst({ where: { id: itemId, tenantId: u.tenantId }, select: { code: true } }))?.code ?? 'the item';
    // One item's lines together, so two lines of the same item are checked against the stock once.
    const byItem = new Map<string, DispatchLine[]>();
    for (const l of d.lines) byItem.set(l.itemId, [...(byItem.get(l.itemId) ?? []), l]);
    for (const [itemId, lines] of byItem) {
      await this.lockItem(tx, u.tenantId, itemId);
      const want = round(lines.reduce((s, l) => s + l.qty, 0), 4);
      const free = await this.freeFor(tx, u.tenantId, d.branchId, itemId, d.orderId);
      if (want > free && !allowNegative) throw fail('STOCK_NOT_AVAILABLE', `Only ${Math.max(0, free)} of ${await code(itemId)} is in usable stock for this dispatch; ${want} cannot be sent`);
      // Then by place: the godown and location each line names ('' for an older line without one).
      const byPlace = new Map<string, DispatchLine[]>();
      for (const l of lines) { const k = l.godownId ? `${l.godownId}|${l.locationId ?? ''}` : ''; byPlace.set(k, [...(byPlace.get(k) ?? []), l]); }
      for (const [place, group] of byPlace) {
        const need = round(group.reduce((s, l) => s + l.qty, 0), 4);
        let takes: { godownId: string; locationId: string | null; qty: number }[];
        let short: number;
        if (!place) {
          ({ takes, short } = await this.allocate(tx, u.tenantId, d.branchId, itemId, need));
          if (short > 0) {
            // Negative stock (allowed by the company): the rest goes out of the branch's main godown.
            const g = await this.mainGodown(tx, u.tenantId, d.branchId);
            if (!g) throw fail('NO_GODOWN', 'This branch has no godown: add one on the Godowns page');
            takes.push({ godownId: g, locationId: null, qty: short });
          }
        } else {
          const [godownId, loc] = place.split('|');
          const locationId = loc || null;
          if (locationId) {
            const have = Math.max(0, await this.usable(u.tenantId, d.branchId, itemId, tx, godownId, locationId));
            takes = have > 0 ? [{ godownId, locationId, qty: Math.min(have, need) }] : [];
            short = round(need - Math.min(have, need), 4);
          } else {
            ({ takes, short } = await this.allocate(tx, u.tenantId, d.branchId, itemId, need, godownId));
          }
          if (short > 0 && !allowNegative) {
            const g = await tx.godown.findFirst({ where: { id: godownId, tenantId: u.tenantId }, select: { code: true } });
            const l = locationId ? await tx.location.findFirst({ where: { id: locationId, tenantId: u.tenantId }, select: { code: true } }) : null;
            throw fail('STOCK_NOT_AVAILABLE_IN_GODOWN', `Only ${round(need - short, 4)} of ${await code(itemId)} is in usable stock in godown ${g?.code ?? ''}${l ? `, location ${l.code}` : ''}; ${need} cannot be sent from there`);
          }
          if (short > 0) takes.push({ godownId, locationId, qty: short });
        }
        // Spread the takes over the lines in order.
        let ti = 0;
        for (const l of group) {
          let left = l.qty;
          while (left > 0 && ti < takes.length) {
            const t = takes[ti];
            const q = round(Math.min(left, t.qty), 4);
            post.push({ lineId: l.lineId, itemId, godownId: t.godownId, locationId: t.locationId, stockType: 'FRESH', qty: q });
            t.qty = round(t.qty - q, 4);
            left = round(left - q, 4);
            if (t.qty <= 0) ti++;
          }
        }
      }
      for (const l of lines) if (l.orderLineId && d.orderId) await this.useBlocks(tx, u, d, l.orderLineId, l.qty);
    }
    return this.post(tx, u, { branchId: d.branchId, fyCode: d.fyCode, txnDate: d.txnDate, voucherCode: d.voucherCode, docType: d.docType, docId: d.docId, docNo: d.docNo, lines: post });
  }

  /**
   * Uses up an order line's active blocks by the quantity dispatched: they are released and marked with the document
   * and the quantity it used (so a cancellation can block it again), and what is left is blocked again.
   */
  private async useBlocks(tx: Tx, u: AuthUser, d: { orderId?: string | null; docType: string; docId: string; docNo: string }, lineId: string, qty: number) {
    const orderId = d.orderId as string;
    const reason = `Dispatched on ${d.docNo}`;
    const blocks = await tx.stockBlock.findMany({ where: { tenantId: u.tenantId, orderId, lineId, status: 'ACTIVE' }, orderBy: { createdAt: 'asc' } });
    if (!blocks.length) return;
    const held = round(blocks.reduce((s, b) => s + num(b.qty), 0), 4);
    const use = blockUse(blocks.map((b) => ({ id: b.id, qty: num(b.qty) })), qty);
    const now = new Date();
    for (const b of blocks) {
      const used = use.find((x) => x.id === b.id)?.used ?? 0;
      await tx.stockBlock.update({
        where: { tenantId: u.tenantId, id: b.id },
        data: {
          status: 'RELEASED', releasedAt: now, releasedBy: u.userId, releaseReason: reason, updatedBy: u.userId, rowVersion: { increment: 1 },
          ...(used > 0 ? { usedDocType: d.docType, usedDocId: d.docId, usedQty: used } : {}),
        },
      });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'RELEASE', entity: 'ord.stock_block', entityId: b.id, before: { status: 'ACTIVE', qty: b.qty }, after: { status: 'RELEASED', usedQty: used, usedBy: d.docNo }, reason }, tx);
    }
    const rest = round(held - qty, 4);
    if (rest > 0) {
      const first = blocks[0];
      const nb = await tx.stockBlock.create({ data: { tenantId: u.tenantId, orderId, lineId, itemId: first.itemId, qty: rest, remarks: `Rest of the block after: ${reason}`.slice(0, 500), createdBy: u.userId, updatedBy: u.userId } });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: 'ord.stock_block', entityId: nb.id, after: { orderId, lineId, itemId: first.itemId, qty: rest } }, tx);
    }
  }

  /**
   * A cancelled dispatch (3a-2): blocks again, line by line, the quantity of the order's blocks it used up, as new
   * active blocks, and stamps the used blocks as restored (once only). Skipped when the order may not hold blocks
   * now (held or cancelled). Returns the blocks made. Call it in the cancelling transaction, after the reversal.
   */
  async restoreBlocks(tx: Tx, u: AuthUser, docType: string, docId: string, reason: string) {
    const used = await tx.stockBlock.findMany({ where: { tenantId: u.tenantId, usedDocType: docType, usedDocId: docId, restoredAt: null }, orderBy: { createdAt: 'asc' }, include: { order: { select: { status: true } } } });
    if (!used.length) return [];
    const now = new Date();
    await tx.stockBlock.updateMany({ where: { tenantId: u.tenantId, id: { in: used.map((b) => b.id) } }, data: { restoredAt: now, updatedBy: u.userId, rowVersion: { increment: 1 } } });
    const byLine = new Map<string, typeof used>();
    for (const b of used) byLine.set(b.lineId, [...(byLine.get(b.lineId) ?? []), b]);
    const made = [];
    for (const [lineId, blocks] of byLine) {
      const first = blocks[0];
      if (!blocksRestorable(first.order.status)) continue;
      const qty = round(blocks.reduce((s, b) => s + num(b.usedQty), 0), 4);
      if (qty <= 0) continue;
      const nb = await tx.stockBlock.create({ data: { tenantId: u.tenantId, orderId: first.orderId, lineId, itemId: first.itemId, qty, remarks: `Blocked again: ${reason}`.slice(0, 500), createdBy: u.userId, updatedBy: u.userId } });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'RESTORE', entity: 'ord.stock_block', entityId: nb.id, after: { orderId: first.orderId, lineId, itemId: first.itemId, qty, from: blocks.map((b) => b.id) }, reason }, tx);
      made.push(nb);
    }
    return made;
  }

  /** Stock type label for messages and exports. */
  static typeLabel(t: string) { return STOCK_TYPES[t as StockType] ?? t; }
}
