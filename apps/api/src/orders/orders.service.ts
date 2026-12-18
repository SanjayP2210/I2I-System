import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { Prisma } from '@prisma/client';
import {
  advanceAmount, BLOCKING_STATUSES, blockablePending, BUSINESS_TERM_TYPES, childOrderNo, clearanceRefusal, lineTax, lineTaxTotals,
  ORDER_DOC, ORDER_STATUSES, OrderAction, orderActionRefusal, orderBomStatus, OrderStatus, PLAN_DATE_FIELDS, planDatesRefusal, round, splitRemainder, taxPanel,
} from '@erp/shared';
import { copyOrderBom } from '../production/order-bom-copy';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, loadAuthUser, WorkContext } from '../common/auth';
import { PENDING_STATUSES, yearScope } from '../common/year-scope';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, paging } from '../common/list';
import { partyScope, scopeUserIds } from '../common/sales-scope';
import { NumberingService } from '../numbering/numbering.service';
import { ApprovalService } from '../workflow/approval.service';
import { MasterApprovalService } from '../masters/master-approval';
import { hsnRateOn, lineTaxCategory } from '../masters/gst-rates';
import { QUOTATION_ACCEPTED, QuotationAcceptedEvent } from '../sales/sales-docs.service';
import { StockService } from './stock.service';
import { InvoiceClearanceService } from './invoice-clearance.service';
import type { ClearanceDto, OrderActDto, OrderDto, OrderListQuery, PlanDatesDto, ReleaseBlockDto, SplitDto, StockBlockDto, StockBlockListQuery } from './orders.dto';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
type Row = Record<string, any> & { id: string };

export { ORDER_CONFIRMED } from './order-events';
import { ORDER_CONFIRMED, OrderConfirmedEvent } from './order-events';
export type { OrderConfirmedEvent };

/** Order input: a draft from the hand-off may lack the PO and delivery date; booking needs them. */
export type OrderInput = Omit<OrderDto, 'poNo' | 'poDate' | 'deliveryDate'> & { poNo?: string; poDate?: string; deliveryDate?: string };
/** Status actions handled by act(); split, clear and block have their own bodies. */
export type OrderStatusAction = Extract<OrderAction, 'book' | 'approve' | 'hold' | 'release' | 'cancel' | 'finish' | 'plan'>;

const STOCK_BLOCK = 'ord.stock_block';
const fail = (code: string, message: string, field?: string) => new BadRequestException({ code, message, ...(field ? { fieldErrors: [{ field, message }] } : {}) });
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const day = (d: string | Date) => new Date(String(d instanceof Date ? d.toISOString() : d).slice(0, 10));
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const LINE_INCLUDE = {
  item: { select: { id: true, code: true, name: true } },
  uom: { select: { id: true, code: true } },
  hsn: { select: { id: true, code: true } },
} as const;

/** The money columns of a line from its quantity, rates, GST rate and tax category (the shared line tax, 01 #41). */
function lineMoney(l: { qty: number; listRate: number; discPct: number; gstRate: number; taxCategory?: string | null }, intraState: boolean) {
  const t = lineTax(l, intraState);
  return { gstRate: t.gstRate, taxCategory: t.taxCategory, rate: t.rate, amount: t.amount, cgstAmount: t.cgstAmount, sgstAmount: t.sgstAmount, igstAmount: t.igstAmount };
}

/** A quotation's term name as one of the 30 order term types; unknown names become General with the name kept. */
export function orderTerm(t: { term: string; text: string }): { term: string; text: string } {
  const name = t.term.trim().toLowerCase();
  const hit = BUSINESS_TERM_TYPES.find((x) => x.toLowerCase() === name) ?? BUSINESS_TERM_TYPES.find((x) => x.toLowerCase().startsWith(name) && name.length >= 3);
  return hit ? { term: hit, text: t.text } : { term: 'General', text: `${t.term}: ${t.text}`.slice(0, 500) };
}

/**
 * Order Entry, Order Clearance and Order Stock Block (Phase 2b). An order is a branch document: listed and opened in
 * the request's branch and year, numbered from the OP series in the save's transaction (a split child keeps the
 * parent's number), approved through ApprovalService (maker-checker, limits, Approval Rules), saved with rowVersion
 * and audited in the same transaction. Sales' own-party scope applies to every read and write. Status changes follow
 * ORDER_TRANSITIONS (packages/shared); a refused change is logged.
 */
@Injectable()
export class OrdersService {
  constructor(
    private prisma: PrismaService, private audit: AuditService, private numbering: NumberingService, private approvals: ApprovalService,
    private masters: MasterApprovalService, private events: EventEmitter2, private stock: StockService, private invoiceClearance: InvoiceClearanceService,
  ) {}

  // ---------------------------------------------------------------- reads

  private async where(u: AuthUser, ctx: WorkContext, extra: object = {}) {
    const scope = await scopeUserIds(this.prisma, u);
    return { tenantId: u.tenantId, branchId: ctx.branchId, ...yearScope(ctx, PENDING_STATUSES.order), ...(scope ? { party: partyScope(scope) } : {}), ...extra };
  }

  async listWhere(u: AuthUser, ctx: WorkContext, q: OrderListQuery) {
    return this.where(u, ctx, {
      ...(q.status ? { status: q.status } : {}),
      ...(q.partyId ? { partyId: q.partyId } : {}),
      ...(q.orderType ? { orderType: q.orderType } : {}),
      ...(q.draft ? { draft: q.draft === 'true' } : {}),
      ...(q.isActive ? { isActive: q.isActive === 'true' } : {}),
      ...(q.clearance === 'pending' ? { status: 'A', clearedAt: null, draft: false } : q.clearance === 'cleared' ? { clearedAt: { not: null } } : {}),
      ...(q.planning === 'true' ? { planningReleasedAt: { not: null }, status: { in: ['A', 'PE', 'H'] } } : {}),
      ...(q.q ? { OR: [{ docNo: { contains: q.q, mode: 'insensitive' } }, { poNo: { contains: q.q, mode: 'insensitive' } }, { party: { name: { contains: q.q, mode: 'insensitive' } } }] } : {}),
    });
  }

  private readonly listInclude = {
    party: { select: { id: true, code: true, name: true } },
    lines: { select: { itemId: true } },
    orderBom: { select: { id: true, lines: { select: { productItemId: true } } } },
    _count: { select: { prodOrders: { where: { status: { not: 'CN' } } } } },
  } as const;

  /** A list row with its BOM status (red when no BOM exists: 12 Stores reference, Order BOM PO) and production orders. */
  private listRow<T extends { lines: { itemId: string }[]; orderBom: { lines: { productItemId: string }[] } | null; _count: { prodOrders: number } }>({ lines, orderBom, _count, ...r }: T) {
    return { ...r, bomStatus: orderBomStatus(lines.map((l) => l.itemId), orderBom?.lines.map((l) => l.productItemId) ?? []), prodOrders: _count.prodOrders };
  }

  async list(u: AuthUser, ctx: WorkContext, q: OrderListQuery) {
    const p = paging(q);
    const where = await this.listWhere(u, ctx, q);
    const [items, total] = await Promise.all([
      this.prisma.order.findMany({ where, orderBy: [{ docDate: 'desc' }, { docNo: 'desc' }], include: this.listInclude, take: p.take, skip: p.skip }),
      this.prisma.order.count({ where }),
    ]);
    return listPage(items.map((r) => this.listRow(r)), total, p);
  }

  async rows(u: AuthUser, ctx: WorkContext, q: OrderListQuery, take: number) {
    const rows = await this.prisma.order.findMany({ where: await this.listWhere(u, ctx, q), orderBy: [{ docDate: 'desc' }, { docNo: 'desc' }], include: this.listInclude, take });
    return rows.map((r) => this.listRow(r));
  }

  /** An order of the request's branch and year, inside the user's party scope; otherwise 404 as if it did not exist. */
  private async load(db: Db, u: AuthUser, ctx: WorkContext, id: string): Promise<Row> {
    const row = await db.order.findFirst({ where: { id, ...(await this.where(u, ctx)) } });
    if (!row) throw new NotFoundException('Order not found');
    return row;
  }

  async get(u: AuthUser, ctx: WorkContext, id: string, db: Db = this.prisma) {
    await this.load(db, u, ctx, id);
    const row = await db.order.findFirstOrThrow({
      where: { tenantId: u.tenantId, id },
      include: {
        party: { select: { id: true, code: true, name: true, gstin: true, state: { select: { name: true, gstStateCode: true } } } },
        invoiceTo: { select: { id: true, code: true, name: true } },
        paymentTerm: { select: { id: true, code: true, name: true, advancePct: true, days: true } },
        branch: { select: { id: true, code: true, name: true } },
        quotation: { select: { id: true, docNo: true, revision: true } },
        parent: { select: { id: true, docNo: true } },
        children: { select: { id: true, docNo: true, status: true, grandTotal: true }, orderBy: { splitNo: 'asc' } },
        orderBy: { select: { id: true, fullName: true } },
        orderBy2: { select: { id: true, fullName: true } },
        lines: { include: { ...LINE_INCLUDE, blocks: { where: { status: 'ACTIVE' }, select: { qty: true } } }, orderBy: { seq: 'asc' } },
        stockBlocks: { include: { item: { select: { code: true, name: true } }, line: { select: { seq: true } } }, orderBy: { createdAt: 'desc' } },
        orderBom: { select: { id: true, lines: { select: { productItemId: true } } } },
        prodOrders: { select: { id: true, docNo: true, status: true, qty: true, completedQty: true, item: { select: { code: true, name: true } } }, orderBy: { docNo: 'asc' } },
        invoices: { select: { id: true, docNo: true, docDate: true, invoiceType: true, status: true, invoiceTotal: true }, orderBy: { createdAt: 'asc' } },
        // 5b: the free-replacement request this order came from (FRNo on Order Entry, 12 Sales 3).
        freeReplacement: { select: { id: true, docNo: true } },
        invoiceClearance: { select: { id: true, status: true, releasedAt: true, override: true, overrideReason: true, productionCompletedAt: true } },
      },
    });
    const ids = [row.enteredBy, row.authBy, row.clearedBy, row.planningReleasedBy, ...row.stockBlocks.map((b) => b.createdBy)].filter(Boolean) as string[];
    const users = ids.length ? await db.user.findMany({ where: { tenantId: u.tenantId, id: { in: ids } }, select: { id: true, fullName: true } }) : [];
    const name = (uid: string | null) => users.find((x) => x.id === uid)?.fullName ?? null;
    const available = await this.stock.availableMany(u.tenantId, row.branchId, row.lines.map((l) => l.itemId), db);
    const lines = row.lines.map(({ blocks, ...l }) => {
      const blocked = round(blocks.reduce((s, b) => s + num(b.qty), 0), 4);
      return {
        ...l, blocked, pendingToBlock: blockablePending(num(l.qty), blocked),
        available: available.get(l.itemId) ?? 0,
        // margin is a hideable field like cost_price: HiddenFieldsInterceptor removes both for roles that hide them.
        margin: lineTax({ qty: num(l.qty), listRate: num(l.listRate), discPct: num(l.discPct), gstRate: num(l.gstRate), costPrice: num(l.costPrice), taxCategory: l.taxCategory }, row.intraState).margin,
      };
    });
    const { orderBom, ...rest } = row;
    return {
      ...rest, lines, orderBomId: orderBom?.id ?? null,
      bomStatus: orderBomStatus(row.lines.map((l) => l.itemId), orderBom?.lines.map((l) => l.productItemId) ?? []),
      taxPanel: taxPanel(row.lines.map((l) => ({ qty: num(l.qty), listRate: num(l.listRate), discPct: num(l.discPct), gstRate: num(l.gstRate), taxCategory: l.taxCategory })), row.intraState),
      stockBlocks: row.stockBlocks.map((b) => ({ ...b, blockedByName: name(b.createdBy), releasedByName: name(b.releasedBy) })),
      enteredByName: name(row.enteredBy), authByName: name(row.authBy), clearedByName: name(row.clearedBy), planningReleasedByName: name(row.planningReleasedBy),
    };
  }

  // ---------------------------------------------------------------- writes

  /**
   * Checks an order's parties, terms and lines and works out its lines and totals. Customer and billing party and
   * items must be approved, active masters of the company and the customer inside the user's scope. Each line takes
   * its unit and HSN code from the item and the GST rate in force on the order date. CGST and SGST when the customer
   * is in the branch's state, else IGST. Advance and credit days default from the payment term.
   */
  private async prepare(tx: Tx, u: AuthUser, ctx: WorkContext, dto: OrderInput) {
    const { tenantId } = u;
    await this.masters.assertUsable(tx, 'party', tenantId, dto.partyId);
    const scope = await scopeUserIds(tx, u);
    const party = await tx.party.findFirstOrThrow({ where: { tenantId: u.tenantId, id: dto.partyId }, select: { stateId: true, marketingUserId: true, type: true } });
    if (scope && (!party.marketingUserId || !scope.includes(party.marketingUserId))) throw new NotFoundException('party not found');
    if (party.type === 'VENDOR') throw fail('PARTY_NOT_CUSTOMER', 'The party is a vendor only: orders come from customers', 'partyId');
    if (!party.stateId) throw fail('PARTY_STATE_REQUIRED', 'The party has no state (or GSTIN): it decides CGST and SGST or IGST. Add it in Party Master', 'partyId');
    if (dto.invoiceToId && dto.invoiceToId !== dto.partyId) {
      await this.masters.assertUsable(tx, 'party', tenantId, dto.invoiceToId);
      const billTo = await tx.party.findFirstOrThrow({ where: { tenantId: u.tenantId, id: dto.invoiceToId }, select: { type: true } });
      if (billTo.type === 'VENDOR') throw fail('PARTY_NOT_CUSTOMER', 'Invoice to: the party is a vendor only', 'invoiceToId');
    }
    const branch = await tx.branch.findFirstOrThrow({ where: { tenantId: u.tenantId, id: ctx.branchId }, select: { stateId: true, code: true } });
    if (!branch.stateId) throw fail('BRANCH_STATE_REQUIRED', `Branch ${branch.code} has no state: add it in Branches`);
    const intraState = branch.stateId === party.stateId;
    const term = dto.paymentTermId ? await tx.paymentTerm.findFirst({ where: { id: dto.paymentTermId, tenantId, isActive: true } }) : null;
    if (dto.paymentTermId && !term) throw new NotFoundException('Payment term not found');
    for (const [field, uid] of [['orderById', dto.orderById], ['orderBy2Id', dto.orderBy2Id]] as const) {
      if (uid && !(await tx.user.count({ where: { id: uid, tenantId, isActive: true } }))) throw new NotFoundException(`${field === 'orderById' ? 'Order by' : 'Order by 2'}: user not found`);
    }
    const docDate = dto.docDate.slice(0, 10);
    if (dto.deliveryDate && dto.deliveryDate.slice(0, 10) < docDate) throw fail('DELIVERY_BEFORE_DATE', 'The delivery date must be on or after the order date', 'deliveryDate');

    const out: Record<string, unknown>[] = [];
    for (const [i, l] of dto.lines.entries()) {
      await this.masters.assertUsable(tx, 'item', tenantId, l.itemId);
      const item = await tx.item.findFirstOrThrow({ where: { id: l.itemId, tenantId }, select: { code: true, uomId: true, hsnId: true, salesRate: true, purchaseRate: true, taxCategory: true } });
      if (!item.hsnId) throw fail('ITEM_HSN_REQUIRED', `Item ${item.code} has no HSN/SAC code, so its GST rate is unknown: add it in Item Master`);
      const { tax } = await hsnRateOn(tx, tenantId, item.hsnId, docDate);
      // 01 #41: the shared line tax: a line that is not Taxable carries 0% GST, as on the quotation and the invoice.
      const input = { qty: l.qty, listRate: l.listRate ?? num(item.salesRate), discPct: l.discPct ?? 0, gstRate: num(tax.rate), taxCategory: await lineTaxCategory(tx, tenantId, item.hsnId, item.taxCategory) };
      out.push({
        tenantId, seq: i + 1, itemId: l.itemId, description: l.description ?? null, remarks: l.remarks ?? null, uomId: item.uomId, hsnId: item.hsnId,
        ...input, costPrice: l.costPrice ?? num(item.purchaseRate), ...lineMoney(input, intraState), createdBy: u.userId, updatedBy: u.userId,
      });
    }
    const totals = lineTaxTotals(out.map((l) => ({ qty: l.qty as number, listRate: l.listRate as number, discPct: l.discPct as number, gstRate: l.gstRate as number, taxCategory: l.taxCategory as string })), intraState);
    const advancePct = dto.advancePct ?? num(term?.advancePct);
    const data: Record<string, unknown> = {
      docDate: day(docDate), deliveryDate: dto.deliveryDate ? day(dto.deliveryDate) : null, partyId: dto.partyId, invoiceToId: dto.invoiceToId ?? null,
      deliveryAddress: dto.deliveryAddress ?? null, invoiceAddress: dto.invoiceAddress ?? null, poNo: dto.poNo?.trim() || null, poDate: dto.poDate ? day(dto.poDate) : null,
      orderType: dto.orderType, dispatchRemarks: dto.dispatchRemarks ?? null, orderById: dto.orderById ?? u.userId, orderBy2Id: dto.orderBy2Id ?? null,
      paymentTermId: dto.paymentTermId ?? null, advancePct, advanceAmount: advanceAmount(totals.grandTotal, advancePct), creditDays: dto.creditDays ?? term?.days ?? 0,
      terms: dto.terms ?? [], notes: dto.notes ?? null, intraState, ...totals, totalQty: round(dto.lines.reduce((s, l) => s + l.qty, 0), 4),
    };
    return { data, lines: out };
  }

  create(u: AuthUser, ctx: WorkContext, dto: OrderInput, extra: Record<string, unknown> = {}, opts: { draft?: boolean } = {}) {
    return this.prisma.$transaction((tx) => this.createIn(tx, u, ctx, dto, extra, opts));
  }

  /**
   * Creates an order in the caller's transaction: After-sales (Phase 5) makes the order of an approved document with
   * it, so the document and its order commit together. `enteredBy` names the order's maker when that is not the user
   * running the hand-off (the source document's entry user).
   */
  async createIn(tx: Tx, u: AuthUser, ctx: WorkContext, dto: OrderInput, extra: Record<string, unknown> = {}, opts: { draft?: boolean; enteredBy?: string | null } = {}) {
    const draft = !!opts.draft;
    const { data, lines } = await this.prepare(tx, u, ctx, dto);
    const first = draft ? null : await this.approvals.nextApprover(u.tenantId, ORDER_DOC.docType, String(data.grandTotal));
    const docNo = await this.numbering.next({ tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode }, ORDER_DOC.series, tx);
    const row = await tx.order.create({
      data: {
        ...(data as Prisma.OrderUncheckedCreateInput), ...extra, tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, docNo, status: 'B', draft,
        enteredBy: draft ? null : opts.enteredBy ?? u.userId, submittedAt: draft ? null : new Date(), approvalStep: first?.step ?? null, createdBy: u.userId, updatedBy: u.userId,
      },
    });
    await tx.orderLine.createMany({ data: lines.map((l) => ({ ...l, docId: row.id })) as Prisma.OrderLineCreateManyInput[] });
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: ORDER_DOC.docType, entityId: row.id, after: { docNo, draft, ...data, ...extra, lines } }, tx);
    return this.get(u, ctx, row.id, tx);
  }

  /** Logs a refused change (06: refused by the server and logged) and refuses it. */
  private async refuse(u: AuthUser, row: Row, action: OrderAction) {
    const why = orderActionRefusal({ status: row.status as OrderStatus, draft: row.draft, authBy: row.authBy, clearedAt: row.clearedAt, planningReleasedAt: row.planningReleasedAt }, action);
    if (!why) return;
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'STATUS_REFUSED', entity: ORDER_DOC.docType, entityId: row.id, before: { status: row.status }, after: { action }, reason: why });
    throw fail('INVALID_STATUS', why);
  }

  private snapshot(before: Row, lines: Row[], u: AuthUser) {
    return {
      revision: before.revision, at: new Date(), by: u.userId, status: before.status, grandTotal: before.grandTotal,
      lines: lines.map((l) => ({ itemId: l.itemId, qty: l.qty, listRate: l.listRate, discPct: l.discPct, gstRate: l.gstRate, amount: l.amount })),
    };
  }

  /**
   * Changes a draft, a booked order or one held before approval. A booked order keeps its earlier version as a
   * revision (revision + 1, same number) and waits for approval again; the user saving it becomes its maker.
   */
  async update(u: AuthUser, ctx: WorkContext, id: string, { rowVersion, ...dto }: OrderDto & { rowVersion: number }) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, 'edit');
      if (before.parentId && dto.partyId !== before.partyId) throw fail('PARTY_FIXED', 'A split order keeps the customer of its parent', 'partyId');
      if (await tx.prodOrder.count({ where: { orderId: id, status: { not: 'CN' } } })) throw fail('PRODUCTION_STARTED', 'The order has production orders: cancel them before changing the order');
      if (await tx.invoice.count({ where: { orderId: id } })) throw fail('INVOICED', 'The order has invoices: it can no longer be changed');
      const { data, lines } = await this.prepare(tx, u, ctx, dto);
      const old = await tx.orderLine.findMany({ where: { docId: id }, orderBy: { seq: 'asc' } });
      const first = before.draft ? null : await this.approvals.nextApprover(u.tenantId, ORDER_DOC.docType, String(data.grandTotal));
      const revise = before.draft ? {} : { revision: before.revision + 1, revisions: [...(before.revisions as object[]), this.snapshot(before, old, u)] };
      // The edit path of an authorised order (hold, edit, approve again): the change voids its authorisation, clearance
      // and planning, so it waits (still held) for approval, then clearance again. Its order BOM is kept for Design.
      const reauthorise = before.authBy ? {
        authBy: null, authAt: null, paymentTermsConfirmed: false, advanceReceived: 0, confirmedAmount: 0, clearanceRemarks: null, clearedBy: null, clearedAt: null,
        planningReleasedAt: null, planningReleasedBy: null,
      } : {};
      const res = await tx.order.updateMany({
        where: { id, tenantId: u.tenantId, rowVersion, status: before.status },
        data: { ...(data as Prisma.OrderUncheckedUpdateManyInput), ...revise, ...reauthorise, ...(before.draft ? {} : { enteredBy: u.userId, submittedAt: new Date() }), approvalStep: first?.step ?? null, approverIds: [], ...versionBump(u) },
      });
      assertVersionMatched(res.count);
      // A change voids the release for invoicing too (gate 2 is passed again after gate 1).
      if (before.authBy) await this.invoiceClearance.reset(tx, u, id);
      await tx.orderLine.deleteMany({ where: { docId: id } });
      await tx.orderLine.createMany({ data: lines.map((l) => ({ ...l, docId: id })) as Prisma.OrderLineCreateManyInput[] });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: ORDER_DOC.docType, entityId: id, before, after: { ...data, ...('revision' in revise ? { revision: revise.revision } : {}), ...(before.authBy ? { authorisationVoided: true, clearanceVoided: !!before.clearedAt } : {}), lines } }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /**
   * Book, approve, hold, release, cancel, finish, or move to planning. Each checks the status rules (refusals are
   * logged), the rowVersion the client loaded (409 when stale), and is audited with the status before and after.
   * Hold and cancel need a reason and release the order's stock blocks. Approve goes through ApprovalService.
   */
  async act(u: AuthUser, ctx: WorkContext, id: string, action: OrderStatusAction, dto: OrderActDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, action);
      const reason = dto.reason?.trim() || null;
      if ((action === 'hold' || action === 'cancel') && !reason) {
        throw new BadRequestException({ code: 'REASON_REQUIRED', message: `Give a reason to ${action} the order`, fieldErrors: [{ field: 'reason', message: 'Required' }] });
      }
      const now = new Date();
      let data: Record<string, unknown>;
      let auditAction = action.toUpperCase();
      switch (action) {
        case 'book': {
          const missing = (['poNo', 'poDate', 'deliveryDate'] as const).filter((k) => !before[k]);
          if (missing.length) throw new BadRequestException({ code: 'BOOKING_INCOMPLETE', message: 'Enter the customer PO number and date and the delivery date before booking', fieldErrors: missing.map((field) => ({ field, message: 'Required' })) });
          const first = await this.approvals.nextApprover(u.tenantId, ORDER_DOC.docType, before.grandTotal.toString());
          data = { draft: false, enteredBy: u.userId, submittedAt: now, approvalStep: first?.step ?? null, approverIds: [] };
          break;
        }
        case 'approve': {
          const d = await this.approvals.approve(u, { docType: ORDER_DOC.docType, docId: id, amount: before.grandTotal.toString(), entryUserId: before.enteredBy, atStep: before.approvalStep, approvedBy: before.approverIds }, tx);
          const approverIds = [...before.approverIds, u.userId];
          data = d.outcome === 'APPROVED' ? { status: 'A', authBy: u.userId, authAt: now, approverIds, reason: null } : { approvalStep: d.nextStep, approverIds };
          auditAction = d.outcome === 'APPROVED' ? 'AUTHORISE' : 'NEXT_STEP';
          break;
        }
        case 'hold': data = { status: 'H', reason }; break;
        case 'release': data = { status: 'A', reason: null }; break;
        case 'cancel': data = { status: 'X', reason }; break;
        case 'finish': data = { status: 'F' }; break;
        case 'plan': data = { planningReleasedAt: now, planningReleasedBy: u.userId }; break;
      }
      const res = await tx.order.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: before.status }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      const status = (data.status ?? before.status) as OrderStatus;
      // Authorised: the master BOMs are copied into the order BOM (06 Hybrid BOM model), in the same transaction.
      if (action === 'approve' && status === 'A') await copyOrderBom(tx, this.audit, u.tenantId, u.userId, id);
      await this.audit.log({
        tenantId: u.tenantId, userId: u.userId, action: auditAction, entity: ORDER_DOC.docType, entityId: id,
        before: { status: before.status }, after: { status, revision: before.revision, ...(data.approvalStep ? { approvalStep: data.approvalStep } : {}) }, reason: reason ?? undefined,
      }, tx);
      // Stock stays blocked only while the order is live (06: released on hold or cancel).
      if (!BLOCKING_STATUSES.includes(status)) await this.releaseBlocks(tx, u, id, `Order ${ORDER_STATUSES[status].toLowerCase()}${reason ? `: ${reason}` : ''}`);
      return this.get(u, ctx, id, tx);
    });
  }

  /** Releases an order's active blocks (all, or those of some lines), each audited. */
  private async releaseBlocks(tx: Tx, u: AuthUser, orderId: string, reason: string, lineIds?: string[]) {
    const blocks = await tx.stockBlock.findMany({ where: { tenantId: u.tenantId, orderId, status: 'ACTIVE', ...(lineIds ? { lineId: { in: lineIds } } : {}) } });
    if (!blocks.length) return;
    await tx.stockBlock.updateMany({
      where: { tenantId: u.tenantId, id: { in: blocks.map((b) => b.id) } },
      data: { status: 'RELEASED', releasedAt: new Date(), releasedBy: u.userId, releaseReason: reason, ...versionBump(u) },
    });
    for (const b of blocks) {
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'RELEASE', entity: STOCK_BLOCK, entityId: b.id, before: { status: 'ACTIVE', qty: b.qty }, after: { status: 'RELEASED' }, reason }, tx);
    }
  }

  /** Re-works an order's totals and advance from its lines. */
  private async retotal(tx: Tx, tenantId: string, orderId: string) {
    const o = await tx.order.findFirstOrThrow({ where: { id: orderId, tenantId }, select: { intraState: true, advancePct: true } });
    const lines = await tx.orderLine.findMany({ where: { docId: orderId } });
    const totals = lineTaxTotals(lines.map((l) => ({ qty: num(l.qty), listRate: num(l.listRate), discPct: num(l.discPct), gstRate: num(l.gstRate), taxCategory: l.taxCategory })), o.intraState);
    await tx.order.update({
      where: { id: orderId, tenantId },
      data: { ...totals, totalQty: round(lines.reduce((s, l) => s + num(l.qty), 0), 4), advanceAmount: advanceAmount(totals.grandTotal, num(o.advancePct)) },
    });
  }

  /**
   * Split (06 rule 6): moves quantities of some lines to a new linked child order that keeps the parent's number
   * with its split number (OP/00012/2627-1), customer, PO and terms, and the parent's approval. Each part is cleared
   * on its own, so only an order not yet cleared is split. Blocks of the moved lines are released.
   */
  async split(u: AuthUser, ctx: WorkContext, id: string, dto: SplitDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, 'split');
      const lines = await tx.orderLine.findMany({ where: { docId: id }, orderBy: { seq: 'asc' } });
      const r = splitRemainder(lines.map((l) => ({ id: l.id, qty: num(l.qty) })), dto.lines);
      if ('error' in r) throw fail('INVALID_SPLIT', r.error);
      const guard = await tx.order.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: before.status }, data: versionBump(u) });
      assertVersionMatched(guard.count);
      await this.releaseBlocks(tx, u, id, 'Line moved to a split order', dto.lines.map((m) => m.lineId));

      const rootId = before.parentId ?? before.id;
      const root = before.parentId ? await tx.order.findUniqueOrThrow({ where: { tenantId: u.tenantId, id: rootId }, select: { docNo: true } }) : before;
      const last = await tx.order.aggregate({ where: { parentId: rootId }, _max: { splitNo: true } });
      const splitNo = (last._max.splitNo ?? 0) + 1;
      const docNo = childOrderNo(root.docNo, splitNo);
      const copy = [
        'branchId', 'fyCode', 'docDate', 'deliveryDate', 'partyId', 'invoiceToId', 'deliveryAddress', 'invoiceAddress', 'poNo', 'poDate', 'orderType', 'quotationId',
        'dispatchRemarks', 'orderById', 'orderBy2Id', 'paymentTermId', 'advancePct', 'creditDays', 'terms', 'notes', 'intraState', 'status', 'enteredBy',
        'submittedAt', 'approvalStep', 'approverIds', 'authBy', 'authAt',
      ] as const;
      const child = await tx.order.create({
        data: { ...(Object.fromEntries(copy.map((k) => [k, before[k]])) as Prisma.OrderUncheckedCreateInput), tenantId: u.tenantId, docNo, parentId: rootId, splitNo, createdBy: u.userId, updatedBy: u.userId },
      });
      for (const [i, m] of dto.lines.entries()) {
        const src = lines.find((l) => l.id === m.lineId)!;
        const money = (qty: number) => ({ qty, ...lineMoney({ qty, listRate: num(src.listRate), discPct: num(src.discPct), gstRate: num(src.gstRate), taxCategory: src.taxCategory }, before.intraState) });
        if (r.remaining[src.id] === 0) {
          // The whole line moves: re-pointed, so its block history stays with it.
          await tx.orderLine.update({ where: { tenantId: u.tenantId, id: src.id }, data: { docId: child.id, seq: i + 1, ...versionBump(u) } });
        } else {
          const { id: _id, docId: _d, seq: _s, createdAt: _c, updatedAt: _u, rowVersion: _r, ...rest } = src;
          await tx.orderLine.create({ data: { ...rest, docId: child.id, seq: i + 1, ...money(m.qty), createdBy: u.userId, updatedBy: u.userId } });
          await tx.orderLine.update({ where: { tenantId: u.tenantId, id: src.id }, data: { ...money(r.remaining[src.id]), ...versionBump(u) } });
        }
      }
      await this.retotal(tx, u.tenantId, id);
      await this.retotal(tx, u.tenantId, child.id);
      if (before.status === 'A') await copyOrderBom(tx, this.audit, u.tenantId, u.userId, child.id);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'SPLIT', entity: ORDER_DOC.docType, entityId: id, before: { lines: lines.map((l) => ({ id: l.id, qty: l.qty })) }, after: { childId: child.id, childNo: docNo, moved: dto.lines } }, tx);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: ORDER_DOC.docType, entityId: child.id, after: { docNo, splitFrom: id, moved: dto.lines } }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /**
   * Order Clearance (gate 1): order control confirms the payment terms and the advance and records the confirmed
   * amount, who cleared it and when. Someone other than the order's maker clears it. Raises order.confirmed after
   * the commit. Only a cleared order moves to planning.
   */
  async clear(u: AuthUser, ctx: WorkContext, id: string, dto: ClearanceDto) {
    let confirmed: OrderConfirmedEvent | null = null;
    const result = await this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, 'clear');
      if (before.enteredBy === u.userId) {
        await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CLEAR_REFUSED', entity: ORDER_DOC.docType, entityId: id, reason: 'maker cannot clear own order' });
        throw new ForbiddenException({ code: 'MAKER_CHECKER', message: 'You entered this order, so another user must clear it' });
      }
      const why = clearanceRefusal({ grandTotal: num(before.grandTotal), advanceAmount: num(before.advanceAmount), ...dto });
      if (why) throw fail(why.code, why.message);
      const data = {
        paymentTermsConfirmed: dto.paymentTermsConfirmed, advanceReceived: dto.advanceReceived, confirmedAmount: dto.confirmedAmount,
        clearanceRemarks: dto.remarks?.trim() || null, clearedBy: u.userId, clearedAt: new Date(),
      };
      const res = await tx.order.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: before.status, clearedAt: null }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CLEAR', entity: ORDER_DOC.docType, entityId: id, before: { clearedAt: null }, after: data }, tx);
      confirmed = { tenantId: u.tenantId, orderId: id, docNo: before.docNo, branchId: before.branchId, confirmedAmount: dto.confirmedAmount.toFixed(2), clearedBy: u.userId };
      return this.get(u, ctx, id, tx);
    });
    if (confirmed) await this.events.emitAsync(ORDER_CONFIRMED, confirmed);
    return result;
  }

  /**
   * Order Stock Block: reserves stock for lines of an authorised order. Each quantity may not exceed what the line
   * still needs, nor the stock free in the branch (StockService: usable stock from the stock ledger, less other blocks). Blocks of
   * the same item are taken one at a time (an advisory lock per item), so two orders never hold the same stock.
   */
  async block(u: AuthUser, ctx: WorkContext, id: string, dto: StockBlockDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, 'block');
      const guard = await tx.order.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: before.status }, data: versionBump(u) });
      assertVersionMatched(guard.count);
      for (const m of dto.lines) {
        const line = await tx.orderLine.findFirst({ where: { tenantId: u.tenantId, id: m.lineId, docId: id }, include: { item: { select: { code: true } } } });
        if (!line) throw new NotFoundException('Order line not found');
        await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`${u.tenantId}:${line.itemId}`}))`;
        const held = await tx.stockBlock.aggregate({ where: { lineId: line.id, status: 'ACTIVE' }, _sum: { qty: true } });
        const pending = blockablePending(num(line.qty), num(held._sum.qty));
        if (m.qty > pending) throw fail('BLOCK_ABOVE_PENDING', `Line ${line.seq} (${line.item.code}) needs ${pending} more; ${m.qty} cannot be blocked`);
        const free = await this.stock.available(u.tenantId, before.branchId, line.itemId, tx);
        if (m.qty > free) throw fail('STOCK_NOT_AVAILABLE', `Only ${free} of ${line.item.code} is free to block in this branch`);
        const b = await tx.stockBlock.create({ data: { tenantId: u.tenantId, orderId: id, lineId: line.id, itemId: line.itemId, qty: m.qty, remarks: dto.remarks?.trim() || null, createdBy: u.userId, updatedBy: u.userId } });
        await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: STOCK_BLOCK, entityId: b.id, after: { orderId: id, lineId: line.id, itemId: line.itemId, qty: m.qty } }, tx);
      }
      return this.get(u, ctx, id, tx);
    });
  }

  /** Releases one block by hand, with a reason. */
  async releaseBlock(u: AuthUser, ctx: WorkContext, blockId: string, dto: ReleaseBlockDto) {
    return this.prisma.$transaction(async (tx) => {
      const b = await tx.stockBlock.findFirst({ where: { id: blockId, tenantId: u.tenantId, order: await this.where(u, ctx) } });
      if (!b) throw new NotFoundException('Stock block not found');
      if (b.status !== 'ACTIVE') throw fail('ALREADY_RELEASED', 'This block is already released');
      const reason = dto.reason.trim();
      if (!reason) throw new BadRequestException({ code: 'REASON_REQUIRED', message: 'Give a reason to release the block', fieldErrors: [{ field: 'reason', message: 'Required' }] });
      const res = await tx.stockBlock.updateMany({
        where: { tenantId: u.tenantId, id: blockId, rowVersion: dto.rowVersion, status: 'ACTIVE' },
        data: { status: 'RELEASED', releasedAt: new Date(), releasedBy: u.userId, releaseReason: reason, ...versionBump(u) },
      });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'RELEASE', entity: STOCK_BLOCK, entityId: blockId, before: { status: 'ACTIVE', qty: b.qty }, after: { status: 'RELEASED' }, reason }, tx);
      return tx.stockBlock.findUniqueOrThrow({ where: { tenantId: u.tenantId, id: blockId } });
    });
  }

  /**
   * Production Planning: design, purchase and production dates of an order in planning (cleared and moved to
   * planning, not finished). Each end on or after its start. Audited with the dates before and after.
   */
  async planDates(u: AuthUser, ctx: WorkContext, id: string, { rowVersion, ...dto }: PlanDatesDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      if (!before.planningReleasedAt || !['A', 'PE', 'H'].includes(before.status)) throw fail('NOT_IN_PLANNING', 'Only an order in planning (cleared and moved to planning) gets planning dates');
      const merged = Object.fromEntries(PLAN_DATE_FIELDS.map((k) => [k, k in dto ? dto[k] ?? null : before[k] ? ymd(before[k]) : null]));
      const why = planDatesRefusal(merged);
      if (why) throw fail('INVALID_DATES', why.message, why.field);
      const data = Object.fromEntries(PLAN_DATE_FIELDS.map((k) => [k, merged[k] ? day(merged[k] as string) : null]));
      const res = await tx.order.updateMany({ where: { id, tenantId: u.tenantId, rowVersion }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'PLAN_DATES', entity: ORDER_DOC.docType, entityId: id, before: Object.fromEntries(PLAN_DATE_FIELDS.map((k) => [k, before[k]])), after: merged }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  async listBlocks(u: AuthUser, ctx: WorkContext, q: StockBlockListQuery) {
    const p = paging(q);
    const where = {
      tenantId: u.tenantId, order: await this.where(u, ctx), ...(q.status ? { status: q.status } : {}), ...(q.orderId ? { orderId: q.orderId } : {}),
      ...(q.q ? { OR: [{ order: { docNo: { contains: q.q, mode: 'insensitive' as const } } }, { item: { name: { contains: q.q, mode: 'insensitive' as const } } }, { item: { code: { contains: q.q, mode: 'insensitive' as const } } }] } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.stockBlock.findMany({
        where, orderBy: { createdAt: 'desc' }, take: p.take, skip: p.skip,
        include: { order: { select: { id: true, docNo: true, party: { select: { name: true } } } }, item: { select: { code: true, name: true } }, line: { select: { seq: true, qty: true } } },
      }),
      this.prisma.stockBlock.count({ where }),
    ]);
    return listPage(items, total, p);
  }

  // ---------------------------------------------------------------- hand-off

  /**
   * quotation.accepted (04 Events): a draft order from the accepted quotation in its branch, dated today in the open
   * year that holds today (else on the quotation's own date and year). Copies items, quantities, rates, discounts,
   * cost, terms and the payment term; the GST rate is the one in force on the order date. The PO comes from a
   * proforma of the quotation when it has one; the delivery date from the longest line delivery time.
   */
  async draftFromQuotation(e: QuotationAcceptedEvent) {
    const u = await loadAuthUser(this.prisma, e.acceptedBy, e.tenantId);
    if (!u) throw new Error('accepting user not found');
    const q = await this.prisma.quotation.findFirstOrThrow({
      where: { id: e.quotationId, tenantId: e.tenantId },
      include: { lines: { orderBy: { seq: 'asc' } }, branch: { select: { code: true } }, proformas: { where: { status: { not: 'CN' }, poNo: { not: null } }, orderBy: { docNo: 'asc' }, take: 1 } },
    });
    const today = ymd(new Date());
    const fy = await this.prisma.financialYear.findFirst({ where: { tenantId: e.tenantId, isOpen: true, startDate: { lte: day(today) }, endDate: { gte: day(today) } } });
    const docDate = fy ? today : ymd(q.docDate);
    const ctx: WorkContext = { tenantId: e.tenantId, branchId: q.branchId, branchCode: q.branch.code, fyCode: fy?.code ?? q.fyCode, fyOpen: true };
    const days = Math.max(0, ...q.lines.map((l) => l.deliveryDays ?? 0));
    const pro = q.proformas[0];
    const dto: OrderInput = {
      docDate, partyId: q.partyId, orderType: 'PR_STD', paymentTermId: q.paymentTermId ?? undefined, orderById: q.quoteById ?? undefined,
      deliveryDate: days ? ymd(new Date(day(docDate).getTime() + days * 86_400_000)) : undefined,
      poNo: pro?.poNo ?? undefined, poDate: pro?.poDate ? ymd(pro.poDate) : undefined,
      terms: ((q.terms ?? []) as { term: string; text: string }[]).map(orderTerm), notes: q.notes ?? undefined,
      lines: q.lines.map((l) => ({ itemId: l.itemId, qty: num(l.qty), listRate: num(l.listRate), discPct: num(l.discPct), description: l.description ?? undefined, costPrice: num(l.costPrice) })),
    };
    return this.create(u, ctx, dto, { quotationId: q.id }, { draft: true });
  }
}

/** Listens for quotation.accepted and makes the draft order. A failure never undoes the acceptance; it is logged. */
@Injectable()
export class QuotationHandoff {
  private readonly log = new Logger('QuotationHandoff');
  constructor(private orders: OrdersService, private audit: AuditService) {}

  @OnEvent(QUOTATION_ACCEPTED)
  async onAccepted(e: QuotationAcceptedEvent) {
    try {
      await this.orders.draftFromQuotation(e);
    } catch (err) {
      const message = (err as { response?: { message?: string }; message?: string }).response?.message ?? (err as Error).message;
      this.log.warn(`No draft order from quotation ${e.docNo}: ${message}`);
      await this.audit.log({ tenantId: e.tenantId, userId: e.acceptedBy, action: 'HANDOFF_FAILED', entity: ORDER_DOC.docType, entityId: e.quotationId, reason: `From quotation ${e.docNo}: ${message}` }).catch(() => undefined);
    }
  }
}
