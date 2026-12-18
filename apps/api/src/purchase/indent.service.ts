import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { Prisma } from '@prisma/client';
import {
  INDENT_APPROVED, INDENT_DOC, IndentAction, indentActionRefusal, indentQtyRefusal, IndentSource, IndentStatus, manualIndentRefusal, round, SHORTAGE_CALCULATED, ShortageLine,
} from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { PENDING_STATUSES, yearScope } from '../common/year-scope';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, paging } from '../common/list';
import { NumberingService } from '../numbering/numbering.service';
import { ApprovalService } from '../workflow/approval.service';
import { MasterApprovalService } from '../masters/master-approval';
import { MastersService } from '../masters/masters.module';
import { orderScope } from '../production/order-bom.service';
import { ORDER_CONFIRMED, OrderConfirmedEvent } from '../orders/order-events';
import { hidesCost } from '../stores/opening-stock.service';
import { ShortageCalculatedEvent, ShortageService } from './shortage.service';
import type { ActDto, IndentDto, IndentLineDto, IndentListQuery, RaiseIndentDto, UpdateIndentDto } from './purchase.dto';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const day = (d: string) => new Date(d.slice(0, 10));
const DOC = INDENT_DOC.docType;
export const fail = (code: string, message: string, field?: string) => new BadRequestException({ code, message, ...(field ? { fieldErrors: [{ field, message }] } : {}) });

/** Raised after an indent's last approval commits (04 Events); Phase 3c groups approved indents by vendor into draft POs. */
export interface IndentApprovedEvent { tenantId: string; indentId: string; docNo: string; branchId: string; fyCode: string; orderId: string | null; approvedBy: string; lines: { itemId: string; qty: string }[] }

/** Who acts: a signed-in user, or the user whose action raised an event (order confirmation). */
export interface Actor { tenantId: string; userId: string; hideCost: boolean }
const actorOf = (u: AuthUser): Actor => ({ tenantId: u.tenantId, userId: u.userId, hideCost: hidesCost(u) });

interface Header { docDate: Date; department: string; orderId: string | null; prodOrderId: string | null; requisitionId?: string | null; machineDetails: string | null; manualReason: string | null; remarks: string | null }
interface LineIn { itemId: string; qty: number; requiredDate: Date | null; source: IndentSource; newPart: boolean; requisitionLineId: string | null; remarks: string | null }
type LineData = Omit<Prisma.IndentLineCreateManyInput, 'docId'>;

/**
 * Indent ({T}/{B}/IND/nnnnn/{FY}; 08 Indent List; 12 Stores "Item Indent"). Made from shortage lines (Raise indent),
 * from minimum stock levels, from a requisition, automatically on an order's confirmation (shortage.calculated), and by
 * hand by Production for customised parts only (a reason, the order, and a part Design added or changed in its BOM or a
 * new part code made here). Numbered on saving in the same transaction; approval through the Approval Rules (pur.indent,
 * maker-checker, limits on the value at purchase rates); reject and cancel need a reason; an authorised indent is revised
 * (revision + 1, number kept) while nothing is on a PO. indent.approved is raised after the last approval commits.
 * No duplicate: a line asks for at most what the shortage list still lacks with this indent left out. Branch and year
 * scope, rowVersion, hidden purchase rate, audit in the same transaction.
 */
@Injectable()
export class IndentService {
  private readonly log = new Logger(IndentService.name);
  constructor(
    private prisma: PrismaService, private audit: AuditService, private numbering: NumberingService, private approvals: ApprovalService,
    private masters: MasterApprovalService, private items: MastersService, private shortage: ShortageService, private events: EventEmitter2,
  ) {}

  private where(u: AuthUser, ctx: WorkContext, extra: Prisma.IndentWhereInput = {}): Prisma.IndentWhereInput {
    return { tenantId: u.tenantId, branchId: ctx.branchId, ...yearScope(ctx, PENDING_STATUSES.purchase), ...extra };
  }

  /** Strips rates and values for a role that hides the purchase rate. */
  private shape<T extends Record<string, unknown>>(u: AuthUser, row: T): T {
    if (!hidesCost(u)) return row;
    const { totalValue: _t, ...rest } = row as Record<string, unknown>;
    const lines = (rest.lines as Record<string, unknown>[] | undefined)?.map(({ rate: _x, ...l }) => l);
    return { ...rest, ...(lines ? { lines } : {}) } as unknown as T;
  }

  async list(u: AuthUser, ctx: WorkContext, q: IndentListQuery) {
    const p = paging(q);
    const text = q.q?.trim();
    const where = this.where(u, ctx, {
      ...(q.status ? { status: q.status } : {}), ...(q.orderId ? { orderId: q.orderId } : {}),
      ...(text ? { OR: [{ docNo: { contains: text, mode: 'insensitive' } }, { machineDetails: { contains: text, mode: 'insensitive' } }, { order: { docNo: { contains: text, mode: 'insensitive' } } }, { lines: { some: { item: { OR: [{ code: { contains: text, mode: 'insensitive' } }, { name: { contains: text, mode: 'insensitive' } }] } } } }] } : {}),
    });
    const [items, total] = await Promise.all([
      this.prisma.indent.findMany({
        where, orderBy: [{ docDate: 'desc' }, { docNo: 'desc' }], take: p.take, skip: p.skip,
        include: { order: { select: { id: true, docNo: true } }, prodOrder: { select: { id: true, docNo: true } }, _count: { select: { lines: true } } },
      }),
      this.prisma.indent.count({ where }),
    ]);
    const names = await this.names(this.prisma, u.tenantId, items.flatMap((r) => [r.enteredBy, r.authBy, r.createdBy]));
    return listPage(items.map((r) => this.shape(u, { ...r, revisions: undefined, enteredByName: names(r.enteredBy ?? r.createdBy), authByName: names(r.authBy) })), total, p);
  }

  private async names(db: Db, tenantId: string, ids: (string | null)[]) {
    const list = [...new Set(ids.filter(Boolean))] as string[];
    const users = list.length ? await db.user.findMany({ where: { tenantId, id: { in: list } }, select: { id: true, fullName: true } }) : [];
    return (id: string | null) => users.find((x) => x.id === id)?.fullName ?? null;
  }

  private async load(db: Db, u: AuthUser, ctx: WorkContext, id: string) {
    const row = await db.indent.findFirst({ where: { id, ...this.where(u, ctx) } });
    if (!row) throw new NotFoundException('Indent not found');
    return row;
  }

  async get(u: AuthUser, ctx: WorkContext, id: string, db: Db = this.prisma) {
    await this.load(db, u, ctx, id);
    const row = await db.indent.findFirstOrThrow({
      where: { id, ...this.where(u, ctx) },
      include: {
        branch: { select: { id: true, code: true, name: true } }, order: { select: { id: true, docNo: true, party: { select: { name: true } } } },
        prodOrder: { select: { id: true, docNo: true } }, requisition: { select: { id: true, docNo: true } },
        lines: { orderBy: { seq: 'asc' }, include: { item: { select: { id: true, code: true, name: true, approvalStatus: true } }, uom: { select: { id: true, code: true } } } },
      },
    });
    const name = await this.names(db, u.tenantId, [row.enteredBy, row.authBy, row.createdBy]);
    return this.shape(u, { ...row, enteredByName: name(row.enteredBy), authByName: name(row.authBy), createdByName: name(row.createdBy) });
  }

  // ---------------------------------------------------------------- checks

  /** The order (in the user's scope) and production order (of that order, in the branch) an indent names. */
  private async refs(tx: Tx, u: AuthUser, ctx: WorkContext, orderId?: string | null, prodOrderId?: string | null) {
    let order: { id: string; docNo: string } | null = null;
    if (orderId) {
      order = await tx.order.findFirst({ where: { id: orderId, ...(await orderScope(tx, u, ctx)) }, select: { id: true, docNo: true } });
      if (!order) throw new NotFoundException('Order not found');
    }
    if (prodOrderId) {
      const p = await tx.prodOrder.findFirst({ where: { id: prodOrderId, tenantId: u.tenantId, branchId: ctx.branchId }, select: { orderId: true } });
      if (!p) throw new NotFoundException('Production order not found');
      if (orderId && p.orderId !== orderId) throw fail('PROD_ORDER_NOT_OF_ORDER', 'The production order belongs to another order', 'prodOrderId');
      if (!orderId) order = await tx.order.findFirst({ where: { id: p.orderId, ...(await orderScope(tx, u, ctx)) }, select: { id: true, docNo: true } });
      if (!order) throw new NotFoundException('Order not found');
    }
    return order;
  }

  /**
   * One lock per branch for indent quantities: two saves cannot both take the same shortage. Then the no-duplicate
   * rule: lines for the indent's order (shortage and customised manual parts) may not ask for more than the order still
   * lacks of the item, and minimum-stock lines for more than the level lacks, with this indent left out. A new part code
   * made here is not on the list yet, so it is not checked. Requisition lines: at most what the requisition line asks less
   * other open indents.
   */
  private async checkCovered(tx: Tx, a: Actor, branchId: string, h: { orderId: string | null }, lines: LineIn[], excludeIndentId?: string) {
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`indent:${a.tenantId}:${branchId}`}))`;
    const plain = lines.filter((l) => !l.requisitionLineId && !l.newPart);
    if (plain.length) {
      const { lines: rows } = await this.shortage.calculate(tx, a.tenantId, branchId, { excludeIndentId });
      const want = new Map<string, { qty: number; seq: number; source: IndentSource }>();
      for (const [i, l] of plain.entries()) {
        const k = `${l.source === 'MIN_STOCK' ? 'MIN' : 'ORD'}|${l.itemId}`;
        const w = want.get(k) ?? { qty: 0, seq: i + 1, source: l.source };
        w.qty = round(w.qty + l.qty, 4);
        want.set(k, w);
      }
      for (const [k, w] of want) {
        const itemId = k.split('|')[1];
        let line: Pick<ShortageLine, 'shortage' | 'onIndent'> | undefined;
        if (w.source === 'MIN_STOCK') line = rows.find((r) => r.key === `MIN:${itemId}`);
        else if (h.orderId) {
          const mine = rows.filter((r) => r.source === 'SHORTAGE' && r.orderId === h.orderId && r.itemId === itemId);
          if (mine.length) line = { shortage: round(mine.reduce((s, r) => s + r.shortage, 0), 4), onIndent: round(mine.reduce((s, r) => s + r.onIndent, 0), 4) };
        }
        const why = indentQtyRefusal(w.qty, line);
        if (why) {
          const item = await tx.item.findFirst({ where: { id: itemId, tenantId: a.tenantId }, select: { code: true } });
          await this.audit.log({ tenantId: a.tenantId, userId: a.userId, action: 'DUPLICATE_REFUSED', entity: DOC, entityId: excludeIndentId ?? h.orderId ?? undefined, after: { itemId, qty: w.qty, source: w.source }, reason: why });
          throw fail('ALREADY_INDENTED', `${item?.code ?? 'Item'}: ${why}`);
        }
      }
    }
    const byReq = new Map<string, number>();
    for (const l of lines) if (l.requisitionLineId) byReq.set(l.requisitionLineId, round((byReq.get(l.requisitionLineId) ?? 0) + l.qty, 4));
    for (const [reqLineId, qty] of byReq) {
      const rl = await tx.requisitionLine.findFirst({ where: { id: reqLineId, tenantId: a.tenantId, doc: { branchId } }, select: { qty: true, issuedQty: true, item: { select: { code: true } } } });
      if (!rl) throw new NotFoundException('Requisition line not found');
      const other = await tx.indentLine.aggregate({ where: { requisitionLineId: reqLineId, doc: { status: { in: ['DR', 'SB', 'AU'] }, ...(excludeIndentId ? { id: { not: excludeIndentId } } : {}) } }, _sum: { qty: true } });
      const left = round(num(rl.qty) - num(rl.issuedQty) - num(other._sum.qty), 4);
      if (qty > left) throw fail('ALREADY_INDENTED', `${rl.item.code}: only ${Math.max(0, left)} of the requisition line is not on an open indent; ${qty} would indent it twice`);
    }
  }

  /** Works out the lines: approved items (a new part may wait for approval in a draft), unit, stock, levels and rate. */
  private async lineData(tx: Tx, a: Actor, branchId: string, lines: LineIn[], draftOnly: boolean): Promise<LineData[]> {
    const out: LineData[] = [];
    const stock = await this.shortage.freeStock(tx, a.tenantId, branchId, [...new Set(lines.map((l) => l.itemId))]);
    const levels = await this.shortage.levels(tx, a.tenantId, branchId);
    for (const [i, l] of lines.entries()) {
      if (!(l.newPart && draftOnly)) await this.masters.assertUsable(tx, 'item', a.tenantId, l.itemId);
      const item = await tx.item.findFirstOrThrow({ where: { id: l.itemId, tenantId: a.tenantId }, select: { uomId: true, purchaseRate: true } });
      const lv = levels.find((x) => x.itemId === l.itemId);
      out.push({
        tenantId: a.tenantId, seq: i + 1, itemId: l.itemId, uomId: item.uomId, requiredDate: l.requiredDate, qty: l.qty, stockQty: Math.max(0, stock[l.itemId] ?? 0),
        minQty: lv?.minQty ?? 0, maxQty: lv?.maxQty ?? 0, rate: num(item.purchaseRate), source: l.source, newPart: l.newPart, requisitionLineId: l.requisitionLineId,
        remarks: l.remarks, createdBy: a.userId, updatedBy: a.userId,
      });
    }
    return out;
  }

  private totals(lines: LineData[]) {
    return { totalQty: round(lines.reduce((s, l) => s + num(l.qty), 0), 4), totalValue: round(lines.reduce((s, l) => s + num(l.qty) * num(l.rate), 0), 2) };
  }

  /** The manual rule: a reason, the order, and customised parts (added or changed in the order BOM) or new part codes. */
  private async checkManual(tx: Tx, a: Actor, h: Header, lines: LineIn[]) {
    const manual = lines.map((l, i) => ({ ...l, seq: i + 1 })).filter((l) => l.source === 'MANUAL');
    if (!manual.length) return;
    const custom = h.orderId
      ? new Set((await tx.orderBomLine.findMany({ where: { tenantId: a.tenantId, orderBom: { orderId: h.orderId }, OR: [{ origin: 'ADDED' }, { changed: true }] }, select: { itemId: true } })).map((r) => r.itemId))
      : new Set<string>();
    const why = manualIndentRefusal({ reason: h.manualReason, orderId: h.orderId, lines: manual.map((l) => ({ seq: l.seq, customised: custom.has(l.itemId), newPart: l.newPart })) });
    if (why) {
      await this.audit.log({ tenantId: a.tenantId, userId: a.userId, action: 'MANUAL_REFUSED', entity: DOC, entityId: h.orderId ?? undefined, after: { lines: manual.map((l) => l.itemId) }, reason: why.message });
      throw fail(why.code, why.message, why.field);
    }
  }

  /** The lines a form sends: an item, or a new part code made now (manual lines only, needs mst.item.create). */
  private async formLines(tx: Tx, u: AuthUser, dto: IndentDto, before?: { lines: { itemId: string; newPart: boolean }[] }): Promise<LineIn[]> {
    const out: LineIn[] = [];
    for (const [i, l] of dto.lines.entries()) {
      const source = (l.source as IndentSource) ?? 'MANUAL';
      let itemId = l.itemId;
      let newPart = !!itemId && !!before?.lines.some((b) => b.itemId === itemId && b.newPart);
      if (l.newPart) {
        if (source !== 'MANUAL') throw fail('NEW_PART_MANUAL_ONLY', `Line ${i + 1}: a new part code is made on a manual line only`);
        if (!u.permissions.includes('mst.item.create')) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Making a part code needs the Item Master create permission (mst.item.create)' });
        const item = await this.items.createItemIn(tx, u, { ...l.newPart, uomId: l.newPart.uomId, source: 'BOUGHT_OUT' });
        itemId = item.id;
        newPart = true;
      }
      if (!itemId) throw fail('ITEM_REQUIRED', `Line ${i + 1}: choose the item or make a new part code`, `lines.${i}.itemId`);
      out.push(this.lineIn(l, itemId, source, newPart));
    }
    return out;
  }

  private lineIn(l: Pick<IndentLineDto, 'qty' | 'requiredDate' | 'requisitionLineId' | 'remarks'>, itemId: string, source: IndentSource, newPart: boolean): LineIn {
    return { itemId, qty: l.qty, requiredDate: l.requiredDate ? day(l.requiredDate) : null, source, newPart, requisitionLineId: l.requisitionLineId ?? null, remarks: l.remarks?.trim() || null };
  }

  private header(dto: IndentDto, order: { id: string } | null): Header {
    return {
      docDate: day(dto.docDate), department: dto.department, orderId: order?.id ?? null, prodOrderId: dto.prodOrderId ?? null,
      machineDetails: dto.machineDetails?.trim() || null, manualReason: dto.manualReason?.trim() || null, remarks: dto.remarks?.trim() || null,
    };
  }

  private async checkYear(tx: Tx, tenantId: string, fyCode: string, docDate: Date) {
    const fy = await tx.financialYear.findFirst({ where: { tenantId, code: fyCode } });
    if (fy && (docDate < fy.startDate || docDate > fy.endDate)) throw fail('DATE_OUTSIDE_YEAR', `The date must be in the financial year ${fy.code}`, 'docDate');
  }

  /** Creates a draft indent in a transaction: numbered from the IND series, lines checked, audited. */
  async createIn(tx: Tx, a: Actor, branchId: string, fyCode: string, h: Header, lines: LineIn[]) {
    await this.checkYear(tx, a.tenantId, fyCode, h.docDate);
    await this.checkManual(tx, a, h, lines);
    await this.checkCovered(tx, a, branchId, h, lines);
    const data = await this.lineData(tx, a, branchId, lines, true);
    const docNo = await this.numbering.next({ tenantId: a.tenantId, branchId, fyCode }, INDENT_DOC.series, tx);
    const row = await tx.indent.create({ data: { ...h, ...this.totals(data), tenantId: a.tenantId, branchId, fyCode, docNo, status: 'DR', createdBy: a.userId, updatedBy: a.userId } });
    await tx.indentLine.createMany({ data: data.map((l) => ({ ...l, docId: row.id })) });
    await this.audit.log({ tenantId: a.tenantId, userId: a.userId, action: 'CREATE', entity: DOC, entityId: row.id, after: { docNo, ...h, lines: a.hideCost ? data.map(({ rate: _r, ...l }) => l) : data } }, tx);
    return row;
  }

  async create(u: AuthUser, ctx: WorkContext, dto: IndentDto) {
    return this.prisma.$transaction(async (tx) => {
      const order = await this.refs(tx, u, ctx, dto.orderId, dto.prodOrderId);
      const lines = await this.formLines(tx, u, dto);
      const row = await this.createIn(tx, actorOf(u), ctx.branchId, ctx.fyCode, this.header(dto, order), lines);
      return this.get(u, ctx, row.id, tx);
    });
  }

  private async refuse(a: Actor, row: { id: string; status: string }, action: IndentAction) {
    const why = indentActionRefusal(row.status as IndentStatus, action);
    if (!why) return;
    await this.audit.log({ tenantId: a.tenantId, userId: a.userId, action: 'STATUS_REFUSED', entity: DOC, entityId: row.id, before: { status: row.status }, after: { action }, reason: why });
    throw fail('INVALID_STATUS', why);
  }

  async update(u: AuthUser, ctx: WorkContext, id: string, { rowVersion, ...dto }: UpdateIndentDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      const a = actorOf(u);
      await this.refuse(a, before, 'edit');
      const order = await this.refs(tx, u, ctx, dto.orderId, dto.prodOrderId);
      const old = await tx.indentLine.findMany({ where: { docId: id }, select: { itemId: true, newPart: true } });
      const lines = await this.formLines(tx, u, dto, { lines: old });
      const h = { ...this.header(dto, order), requisitionId: before.requisitionId };
      await this.checkYear(tx, u.tenantId, before.fyCode, h.docDate);
      await this.checkManual(tx, a, h, lines);
      await this.checkCovered(tx, a, before.branchId, h, lines, id);
      const data = await this.lineData(tx, a, before.branchId, lines, true);
      const res = await tx.indent.updateMany({ where: { id, tenantId: u.tenantId, rowVersion, status: before.status }, data: { ...h, ...this.totals(data), status: 'DR', approvalStep: null, approverIds: [], ...versionBump(u) } });
      assertVersionMatched(res.count);
      await tx.indentLine.deleteMany({ where: { docId: id } });
      await tx.indentLine.createMany({ data: data.map((l) => ({ ...l, docId: id })) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: DOC, entityId: id, before: this.shape(u, before as never), after: { ...h, status: 'DR', lines: a.hideCost ? data.map(({ rate: _r, ...l }) => l) : data } }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /** Submit, approve, reject, cancel (reasons for reject and cancel) and revise. indent.approved goes out after the commit. */
  async act(u: AuthUser, ctx: WorkContext, id: string, action: Exclude<IndentAction, 'edit'>, dto: ActDto) {
    let approved: IndentApprovedEvent | null = null;
    const result = await this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      const a = actorOf(u);
      await this.refuse(a, before, action);
      const reason = dto.reason?.trim() || null;
      if ((action === 'reject' || action === 'cancel') && !reason) {
        throw new BadRequestException({ code: 'REASON_REQUIRED', message: `Give a reason to ${action} the indent`, fieldErrors: [{ field: 'reason', message: 'Required' }] });
      }
      const lines = await tx.indentLine.findMany({ where: { docId: id }, orderBy: { seq: 'asc' } });
      const now = new Date();
      let data: Prisma.IndentUncheckedUpdateManyInput;
      let auditAction = action.toUpperCase();
      switch (action) {
        case 'submit': {
          for (const l of lines) await this.masters.assertUsable(tx, 'item', u.tenantId, l.itemId);
          // A rejected indent's quantity went back to the shortage list (it was not open): it may have been indented again since.
          if (before.status === 'RJ') {
            await this.checkCovered(tx, a, before.branchId, { orderId: before.orderId }, lines.map((l) => ({
              itemId: l.itemId, qty: num(l.qty), requiredDate: l.requiredDate, source: l.source as IndentSource, newPart: l.newPart, requisitionLineId: l.requisitionLineId, remarks: l.remarks,
            })), id);
          }
          const first = await this.approvals.nextApprover(u.tenantId, DOC, before.totalValue.toString());
          data = { status: 'SB', enteredBy: u.userId, submittedAt: now, approvalStep: first?.step ?? null, approverIds: [], reason: null };
          break;
        }
        case 'approve': {
          for (const l of lines) await this.masters.assertUsable(tx, 'item', u.tenantId, l.itemId);
          const d = await this.approvals.approve(u, { docType: DOC, docId: id, amount: before.totalValue.toString(), entryUserId: before.enteredBy, atStep: before.approvalStep, approvedBy: before.approverIds }, tx);
          const approverIds = [...before.approverIds, u.userId];
          if (d.outcome !== 'APPROVED') { data = { approvalStep: d.nextStep, approverIds }; auditAction = 'NEXT_STEP'; break; }
          data = { status: 'AU', authBy: u.userId, authAt: now, approverIds, reason: null };
          auditAction = 'AUTHORISE';
          approved = { tenantId: u.tenantId, indentId: id, docNo: before.docNo, branchId: before.branchId, fyCode: before.fyCode, orderId: before.orderId, approvedBy: u.userId, lines: lines.map((l) => ({ itemId: l.itemId, qty: l.qty.toString() })) };
          break;
        }
        case 'reject':
          if (before.enteredBy === u.userId) {
            await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'REJECT_REFUSED', entity: DOC, entityId: id, reason: 'maker cannot reject own document' });
            throw new ForbiddenException({ code: 'MAKER_CHECKER', message: 'You submitted this indent, so another user must reject it' });
          }
          data = { status: 'RJ', reason };
          break;
        case 'cancel':
          if (lines.some((l) => num(l.poQty) > 0)) throw fail('ON_PURCHASE_ORDER', 'Part of this indent is on a purchase order: cancel the purchase order lines first');
          data = { status: 'CN', reason };
          break;
        case 'revise': {
          if (lines.some((l) => num(l.poQty) > 0)) throw fail('ON_PURCHASE_ORDER', 'Part of this indent is on a purchase order: it can no longer be revised');
          const history = Array.isArray(before.revisions) ? (before.revisions as Prisma.JsonArray) : [];
          const snap = { revision: before.revision, at: now.toISOString(), by: u.userId, authBy: before.authBy, authAt: before.authAt?.toISOString() ?? null, totalQty: before.totalQty.toString(), lines: lines.map((l) => ({ seq: l.seq, itemId: l.itemId, qty: l.qty.toString(), source: l.source, requiredDate: l.requiredDate?.toISOString().slice(0, 10) ?? null })) };
          data = { status: 'DR', revision: before.revision + 1, revisions: [...history, snap] as Prisma.InputJsonValue, authBy: null, authAt: null, approvalStep: null, approverIds: [], enteredBy: null, submittedAt: null, reason: null };
          break;
        }
      }
      const res = await tx.indent.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: before.status }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({
        tenantId: u.tenantId, userId: u.userId, action: auditAction, entity: DOC, entityId: id,
        before: { status: before.status, revision: before.revision }, after: { status: data.status ?? before.status, ...(data.revision ? { revision: data.revision } : {}), ...(data.approvalStep ? { approvalStep: data.approvalStep } : {}) }, reason: reason ?? undefined,
      }, tx);
      return this.get(u, ctx, id, tx);
    });
    if (approved) await this.events.emitAsync(INDENT_APPROVED, approved);
    return result;
  }

  // ---------------------------------------------------------------- from the shortage list

  /**
   * Raise indent: the chosen shortage lines become draft indents, one per order and production order, and one for the
   * minimum-stock lines. Each line asks for its shortage (or less); the no-duplicate rule is checked again inside the
   * transaction with the branch's indent lock held.
   */
  async raise(u: AuthUser, ctx: WorkContext, dto: RaiseIndentDto) {
    return this.prisma.$transaction(async (tx) => {
      const rows = (await this.shortage.calculate(tx, u.tenantId, ctx.branchId)).lines;
      const visible = await tx.order.findMany({ where: { ...(await orderScope(tx, u, ctx)), id: { in: [...new Set(rows.map((r) => r.orderId).filter(Boolean))] as string[] } }, select: { id: true } });
      const seen = new Set(visible.map((o) => o.id));
      const picked: { line: ShortageLine; qty: number }[] = [];
      for (const p of dto.lines) {
        const line = rows.find((r) => r.key === p.key && (!r.orderId || seen.has(r.orderId)));
        if (!line) throw fail('SHORTAGE_LINE_NOT_FOUND', 'A chosen line is no longer on the shortage list: refresh the list');
        const qty = p.qty ?? line.shortage;
        const why = indentQtyRefusal(qty, line);
        if (why) throw fail('ALREADY_INDENTED', why);
        picked.push({ line, qty });
      }
      return this.createFromLines(tx, actorOf(u), ctx.branchId, ctx.fyCode, picked, { department: dto.department ?? 'PURCHASE', requiredDate: dto.requiredDate ? day(dto.requiredDate) : null, docDate: new Date() });
    });
  }

  /** Draft indents for shortage lines, grouped by order and production order (minimum stock: one indent without an order). */
  private async createFromLines(tx: Tx, a: Actor, branchId: string, fyCode: string, picked: { line: ShortageLine; qty: number }[], o: { department: string; requiredDate: Date | null; docDate: Date }) {
    const groups = new Map<string, { orderId: string | null; prodOrderId: string | null; lines: LineIn[] }>();
    for (const { line, qty } of picked) {
      const k = line.source === 'MIN_STOCK' ? 'MIN' : `${line.orderId}|${line.prodOrderId ?? ''}`;
      const g = groups.get(k) ?? { orderId: line.source === 'MIN_STOCK' ? null : line.orderId, prodOrderId: line.source === 'MIN_STOCK' ? null : line.prodOrderId, lines: [] };
      const same = g.lines.find((l) => l.itemId === line.itemId);
      if (same) same.qty = round(same.qty + qty, 4);
      else g.lines.push({ itemId: line.itemId, qty, requiredDate: o.requiredDate, source: line.source, newPart: false, requisitionLineId: null, remarks: null });
      groups.set(k, g);
    }
    // Today, kept inside the indent's financial year (the year's first or last day when today is outside it).
    const fy = await tx.financialYear.findFirst({ where: { tenantId: a.tenantId, code: fyCode } });
    const today = new Date(o.docDate.toISOString().slice(0, 10));
    const docDate = fy && today < fy.startDate ? fy.startDate : fy && today > fy.endDate ? fy.endDate : today;
    const made: { id: string; docNo: string }[] = [];
    for (const g of groups.values()) {
      const row = await this.createIn(tx, a, branchId, fyCode, { docDate, department: o.department, orderId: g.orderId, prodOrderId: g.prodOrderId, machineDetails: null, manualReason: null, remarks: null }, g.lines);
      made.push({ id: row.id, docNo: row.docNo });
    }
    return { indents: made };
  }

  /**
   * Automatic indents (06 target flow: shortage is calculated on confirmation and creates a draft indent): when an order
   * is confirmed, its shortage is worked out and shortage.calculated raised; the listener below makes draft indents for
   * the order's short lines, entered as the user who cleared the order. Failures are logged, never undo the clearance.
   */
  @OnEvent(ORDER_CONFIRMED)
  async onOrderConfirmed(e: OrderConfirmedEvent) {
    try {
      const order = await this.prisma.order.findFirst({ where: { id: e.orderId, tenantId: e.tenantId }, select: { fyCode: true } });
      if (!order) return;
      const { lines } = await this.shortage.calculate(this.prisma, e.tenantId, e.branchId);
      const short = lines.filter((l) => l.orderId === e.orderId && l.shortage > 0);
      await this.events.emitAsync(SHORTAGE_CALCULATED, {
        tenantId: e.tenantId, branchId: e.branchId, fyCode: order.fyCode, userId: e.clearedBy, trigger: 'ORDER_CONFIRMED', orderId: e.orderId,
        short: short.map((l) => ({ key: l.key, source: l.source, itemId: l.itemId, orderId: l.orderId, prodOrderId: l.prodOrderId, shortage: l.shortage })),
      } satisfies ShortageCalculatedEvent);
    } catch (err) {
      this.log.warn(`No shortage worked out for ${e.docNo}: ${(err as Error).message}`);
    }
  }

  @OnEvent(SHORTAGE_CALCULATED)
  async onShortageCalculated(e: ShortageCalculatedEvent) {
    if (e.trigger !== 'ORDER_CONFIRMED' || !e.short.length) return;
    try {
      await this.prisma.$transaction(async (tx) => {
        const rows = (await this.shortage.calculate(tx, e.tenantId, e.branchId)).lines.filter((l) => l.orderId === e.orderId && l.shortage > 0);
        if (!rows.length) return;
        const user = await tx.user.findFirst({ where: { id: e.userId, tenantId: e.tenantId }, select: { roles: { select: { role: { select: { hiddenFields: { select: { field: true } } } } } } } });
        const hideCost = !!user?.roles.some((r) => r.role.hiddenFields.some((f) => f.field === 'purchase_rate'));
        await this.createFromLines(tx, { tenantId: e.tenantId, userId: e.userId, hideCost }, e.branchId, e.fyCode, rows.map((line) => ({ line, qty: line.shortage })), { department: 'PURCHASE', requiredDate: null, docDate: new Date() });
      });
    } catch (err) {
      this.log.warn(`No draft indent for order ${e.orderId}: ${(err as Error).message}`);
    }
  }
}
