import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  CHALLAN_DOC, ChallanAction, challanActionRefusal, ChallanStatus, challanToInvoiceRefusal, ChallanType, invoiceablePending, invoiceQtyRefusal, round, VOUCHER,
  challanReturnDateRefusal, CHALLAN_RETURN_STATES, CHALLAN_TYPES, challanReturnState, ChallanReturnState, parseSerials, RETURNABLE_CHALLAN_TYPES,
} from '@erp/shared';
import { GrnService } from '../stores/grn.service';
import { ExportColumn } from '../common/list-tools';
import type { ChallanReceiveDto, ChallanReturnQuery } from './dispatch.dto';
import { StockLedgerService } from '../stores/stock-ledger.service';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, paging } from '../common/list';
import { partyScope, scopeUserIds } from '../common/sales-scope';
import { NumberingService } from '../numbering/numbering.service';
import { ApprovalService } from '../workflow/approval.service';
import { MasterApprovalService } from '../masters/master-approval';
import { dispatchFail as fail, releasedOrder } from './order-gate';
import { SerialService } from './serial.service';
import type { ChallanDto, ChallanListQuery, InvoiceActDto, SerialsDto } from './dispatch.dto';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
/** The godown and location a line's goods leave from (3a-2). */
const PLACE = { godown: { select: { id: true, code: true, name: true } }, location: { select: { id: true, code: true, name: true } } } as const;
export type ChallanStatusAction = Exclude<ChallanAction, 'edit'>;

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const day = (d: string) => new Date(d.slice(0, 10));
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const LIVE_INVOICE: Prisma.InvoiceWhereInput = { status: { not: 'CN' } };
const lineKey = (l: { orderLineId: string | null; itemId: string }) => l.orderLineId ?? `item:${l.itemId}`;

export interface ChallanReturnRow {
  id: string; challanId: string; docNo: string | null; docDate: Date; typeLabel: string; partyName: string; item: string; uom: string; qty: number; returned: number; out: number;
  expectedReturnDate: Date | null; state: ChallanReturnState; stateLabel: string; daysLate: number;
}

/**
 * Dispatch Challan (08, 10 Dispatch Challan; 01 #8 and #14): the delivery document for goods that leave before the
 * invoice (against an order released by Invoice Clearance) or without a sale (sample, returnable, repair return).
 * A challan against an order takes order lines within the quantity not on another live challan; one click makes it
 * from a released order and one click makes its invoice. The DC number is given on the last approval
 * (ApprovalService, doc type dis.challan, maker-checker), so drafts leave no gap. Cancel needs a reason and releases
 * its serials; a challan with a live invoice is not cancelled. Branch, year and Sales scope; rowVersion on every
 * change; audited in the same transaction.
 */
@Injectable()
export class ChallanService {
  constructor(
    private prisma: PrismaService, readonly audit: AuditService, private numbering: NumberingService, private approvals: ApprovalService,
    private masters: MasterApprovalService, private serials: SerialService, private stock: StockLedgerService, private grns: GrnService,
  ) {}

  private async scopeIds(db: Db, u: AuthUser) { return scopeUserIds(db, u); }

  private async where(db: Db, u: AuthUser, ctx: WorkContext, extra: Prisma.ChallanWhereInput = {}): Promise<Prisma.ChallanWhereInput> {
    const ids = await this.scopeIds(db, u);
    return { tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, ...(ids ? { party: partyScope(ids) } : {}), ...extra };
  }

  async list(u: AuthUser, ctx: WorkContext, q: ChallanListQuery) {
    const p = paging(q);
    const where = await this.where(this.prisma, u, ctx, {
      ...(q.status ? { status: q.status } : {}), ...(q.challanType ? { challanType: q.challanType } : {}), ...(q.orderId ? { orderId: q.orderId } : {}),
      ...(q.q ? { OR: [{ docNo: { contains: q.q, mode: 'insensitive' } }, { order: { docNo: { contains: q.q, mode: 'insensitive' } } }, { party: { name: { contains: q.q, mode: 'insensitive' } } }, { vehicleNo: { contains: q.q, mode: 'insensitive' } }] } : {}),
    });
    const [items, total] = await Promise.all([
      this.prisma.challan.findMany({
        where, orderBy: [{ docDate: 'desc' }, { createdAt: 'desc' }], take: p.take, skip: p.skip,
        include: { party: { select: { id: true, code: true, name: true } }, order: { select: { id: true, docNo: true } }, invoices: { where: LIVE_INVOICE, select: { id: true, docNo: true, status: true } } },
      }),
      this.prisma.challan.count({ where }),
    ]);
    return listPage(items, total, p);
  }

  async load(db: Db, u: AuthUser, ctx: WorkContext, id: string) {
    const row = await db.challan.findFirst({ where: { id, ...(await this.where(db, u, ctx)) } });
    if (!row) throw new NotFoundException('Challan not found');
    return row;
  }

  async get(u: AuthUser, ctx: WorkContext, id: string, db: Db = this.prisma) {
    // 5e: goods still out carry over the year, so an issued returnable or sample challan of an earlier year is read too.
    const { fyCode, ...scope } = await this.where(db, u, ctx);
    const seen = await db.challan.count({ where: { id, ...scope, OR: [{ fyCode }, { status: 'AU', challanType: { in: [...RETURNABLE_CHALLAN_TYPES] } }] } });
    if (!seen) throw new NotFoundException('Challan not found');
    const row = await db.challan.findFirstOrThrow({
      where: { tenantId: u.tenantId, id },
      include: {
        party: { select: { id: true, code: true, name: true, gstin: true } }, branch: { select: { id: true, code: true, name: true } },
        order: { select: { id: true, docNo: true, status: true } }, invoices: { select: { id: true, docNo: true, status: true }, orderBy: { createdAt: 'desc' } },
        lines: { include: { item: { select: { id: true, code: true, name: true } }, uom: { select: { code: true } }, orderLine: { select: { seq: true, qty: true } }, ...PLACE }, orderBy: { seq: 'asc' } },
      },
    });
    const serials = await this.serials.ofLines(db, 'challan', row.lines.map((l) => l.id));
    const ids = [row.enteredBy, row.authBy].filter(Boolean) as string[];
    const users = ids.length ? await db.user.findMany({ where: { tenantId: u.tenantId, id: { in: ids } }, select: { id: true, fullName: true } }) : [];
    const name = (uid: string | null) => users.find((x) => x.id === uid)?.fullName ?? null;
    const back = await this.returned(db, u.tenantId, row.lines.map((l) => l.id));
    return {
      ...row, enteredByName: name(row.enteredBy), authByName: name(row.authBy),
      lines: row.lines.map((l) => ({ ...l, serials: serials.get(l.id) ?? [], returned: back.received(l.id), returning: back.live(l.id) })), returnGrns: back.grns,
      liveInvoice: row.invoices.find((i) => i.status !== 'CN') ?? null,
    };
  }

  /** Quantity of each order line on live challans (optionally without one challan, the one being changed). */
  /**
   * Quantity of each order line already sent: on live challans (optionally without one challan, the one being changed)
   * plus on live invoices made without a challan (setting off), so goods are never dispatched twice.
   */
  private async challanQty(db: Db, orderLineIds: string[], exceptId?: string) {
    const [onChallans, invoicedDirect] = await Promise.all([
      db.challanLine.groupBy({
        by: ['orderLineId'], _sum: { qty: true },
        where: { orderLineId: { in: orderLineIds }, doc: { status: { not: 'CN' }, ...(exceptId ? { id: { not: exceptId } } : {}) } },
      }),
      db.invoiceLine.groupBy({
        by: ['orderLineId'], _sum: { qty: true },
        where: { orderLineId: { in: orderLineIds }, challanLineId: null, doc: { status: { not: 'CN' } } },
      }),
    ]);
    const out = new Map<string, number>();
    for (const r of [...onChallans, ...invoicedDirect]) out.set(r.orderLineId as string, (out.get(r.orderLineId as string) ?? 0) + num(r._sum.qty));
    return out;
  }

  /** A released order's lines and what is left to put on a challan: the new-challan form. */
  async fromOrder(u: AuthUser, ctx: WorkContext, orderId: string) {
    const ids = await this.scopeIds(this.prisma, u);
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, tenantId: u.tenantId, branchId: ctx.branchId, ...(ids ? { party: partyScope(ids) } : {}) },
      include: { party: { select: { id: true, code: true, name: true } }, invoiceClearance: { select: { status: true } }, lines: { include: { item: { select: { code: true, name: true } }, uom: { select: { code: true } } }, orderBy: { seq: 'asc' } } },
    });
    if (!order) throw new NotFoundException('Order not found');
    const held = await this.challanQty(this.prisma, order.lines.map((l) => l.id));
    return {
      id: order.id, docNo: order.docNo, status: order.status, party: order.party, deliveryAddress: order.deliveryAddress,
      released: ['RELEASED', 'OVERRIDDEN'].includes(order.invoiceClearance?.status ?? ''),
      lines: order.lines.map((l) => ({ id: l.id, seq: l.seq, itemId: l.itemId, item: l.item, uom: l.uom, qty: l.qty, rate: l.rate, onChallan: held.get(l.id) ?? 0, pending: invoiceablePending(num(l.qty), held.get(l.id) ?? 0) })),
    };
  }

  /** Released orders of the branch with quantity left to put on a challan: the order picker. */
  async eligible(u: AuthUser, ctx: WorkContext) {
    const ids = await this.scopeIds(this.prisma, u);
    const orders = await this.prisma.order.findMany({
      where: { tenantId: u.tenantId, branchId: ctx.branchId, status: { in: ['A', 'PE'] }, invoiceClearance: { status: { in: ['RELEASED', 'OVERRIDDEN'] } }, ...(ids ? { party: partyScope(ids) } : {}) },
      select: { id: true, docNo: true, party: { select: { id: true, code: true, name: true } }, lines: { select: { id: true, qty: true } } },
      orderBy: { docNo: 'asc' }, take: 500,
    });
    const held = await this.challanQty(this.prisma, orders.flatMap((o) => o.lines.map((l) => l.id)));
    return orders.filter((o) => o.lines.some((l) => invoiceablePending(num(l.qty), held.get(l.id) ?? 0) > 0)).map(({ lines: _l, ...o }) => o);
  }

  /** Checks a challan and works out its lines: the order gate, approved masters, the date, the quantities. */
  private async prepare(tx: Tx, u: AuthUser, ctx: WorkContext, dto: ChallanDto, exceptId?: string) {
    const { tenantId } = u;
    const type = dto.challanType as ChallanType;
    const fy = await tx.financialYear.findFirst({ where: { tenantId, code: ctx.fyCode } });
    const docDate = dto.docDate.slice(0, 10);
    if (fy && (docDate < ymd(fy.startDate) || docDate > ymd(fy.endDate))) throw fail('DATE_OUTSIDE_YEAR', `The challan date must be in the financial year ${fy.code}`, 'docDate');
    const dateWhy = challanReturnDateRefusal(type, docDate, dto.expectedReturnDate);
    if (dateWhy) throw fail('EXPECTED_RETURN_DATE', dateWhy, 'expectedReturnDate');
    const out: Record<string, unknown>[] = [];
    let partyId: string;
    let orderId: string | null = null;
    let shipTo: string | null = null;
    if (type === 'AGAINST_ORDER') {
      if (!dto.orderId) throw fail('ORDER_REQUIRED', 'A challan against an order needs the order', 'orderId');
      const ids = await this.scopeIds(tx, u);
      const order = await releasedOrder(tx, u, ctx, dto.orderId, ids ? { party: partyScope(ids) } : {});
      if (docDate < ymd(order.docDate)) throw fail('DATE_BEFORE_ORDER', 'The challan date cannot be before the order date', 'docDate');
      partyId = order.partyId;
      orderId = order.id;
      shipTo = order.deliveryAddress;
      const orderLines = await tx.orderLine.findMany({ where: { docId: order.id } });
      const held = await this.challanQty(tx, orderLines.map((l) => l.id), exceptId);
      const seen = new Set<string>();
      for (const [i, l] of dto.lines.entries()) {
        const ol = orderLines.find((x) => x.id === l.orderLineId);
        if (!ol) throw fail('LINE_NOT_ON_ORDER', `Line ${i + 1} is not a line of order ${order.docNo}`);
        if (seen.has(ol.id)) throw fail('LINE_TWICE', `Order line ${ol.seq} appears twice: put it on one line`);
        seen.add(ol.id);
        const why = invoiceQtyRefusal(l.qty, invoiceablePending(num(ol.qty), held.get(ol.id) ?? 0));
        if (why) throw fail('QTY_ABOVE_PENDING', `Order line ${ol.seq}: ${why.replace('invoice', 'dispatch')}`);
        await this.masters.assertUsable(tx, 'item', tenantId, ol.itemId);
        out.push({ tenantId, seq: i + 1, orderLineId: ol.id, itemId: ol.itemId, uomId: ol.uomId, qty: l.qty, ...(await this.stock.dispatchPlace(tx, tenantId, ctx.branchId, l, `Line ${i + 1}`)), rate: num(ol.rate), amount: round(l.qty * num(ol.rate), 2), description: l.description ?? ol.description ?? null, remarks: l.remarks ?? null, createdBy: u.userId, updatedBy: u.userId });
      }
    } else {
      if (dto.orderId) throw fail('ORDER_NOT_ALLOWED', 'Only a challan against an order names an order', 'orderId');
      if (!dto.partyId) throw fail('PARTY_REQUIRED', 'Choose the party the goods go to', 'partyId');
      await this.masters.assertUsable(tx, 'party', tenantId, dto.partyId);
      partyId = dto.partyId;
      for (const [i, l] of dto.lines.entries()) {
        if (!l.itemId || l.orderLineId) throw fail('ITEM_REQUIRED', `Line ${i + 1}: choose an item (no order line on this challan type)`);
        await this.masters.assertUsable(tx, 'item', tenantId, l.itemId);
        const item = await tx.item.findFirstOrThrow({ where: { id: l.itemId, tenantId }, select: { uomId: true, salesRate: true } });
        const rate = l.rate ?? num(item.salesRate);
        out.push({ tenantId, seq: i + 1, orderLineId: null, itemId: l.itemId, uomId: item.uomId, qty: l.qty, ...(await this.stock.dispatchPlace(tx, tenantId, ctx.branchId, l, `Line ${i + 1}`)), rate, amount: round(l.qty * rate, 2), description: l.description ?? null, remarks: l.remarks ?? null, createdBy: u.userId, updatedBy: u.userId });
      }
    }
    const data = {
      challanType: type, orderId, partyId, docDate: day(docDate), shipToAddress: dto.shipToAddress ?? shipTo, transporterName: dto.transporterName ?? null,
      vehicleNo: dto.vehicleNo ?? null, lrNo: dto.lrNo ?? null, lrDate: dto.lrDate ? day(dto.lrDate) : null, ewayNo: dto.ewayNo ?? null, remarks: dto.remarks ?? null, expectedReturnDate: dto.expectedReturnDate ? day(dto.expectedReturnDate) : null,
      totalQty: round(dto.lines.reduce((s, l) => s + l.qty, 0), 4), totalValue: round(out.reduce((s, l) => s + (l.amount as number), 0), 2),
    };
    return { data, lines: out };
  }

  create(u: AuthUser, ctx: WorkContext, dto: ChallanDto) { return this.prisma.$transaction((tx) => this.createIn(tx, u, ctx, dto)); }

  /** Creates a draft challan in the caller's transaction (5c: the repair return of a job card). */
  async createIn(tx: Tx, u: AuthUser, ctx: WorkContext, dto: ChallanDto, extra: { repairJobcardId?: string } = {}) {
    const { data: base, lines } = await this.prepare(tx, u, ctx, dto);
    const data = { ...base, ...extra };
    const row = await tx.challan.create({ data: { ...data, tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, status: 'DR', enteredBy: u.userId, createdBy: u.userId, updatedBy: u.userId } });
    await tx.challanLine.createMany({ data: lines.map((l) => ({ ...l, docId: row.id })) as Prisma.ChallanLineCreateManyInput[] });
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: CHALLAN_DOC.docType, entityId: row.id, after: { ...data, lines } }, tx);
    return this.get(u, ctx, row.id, tx);
  }

  /** One click from a released order: a draft challan with every line's quantity still to dispatch, dated today. */
  async createFromOrder(u: AuthUser, ctx: WorkContext, orderId: string) {
    const src = await this.fromOrder(u, ctx, orderId);
    const lines = src.lines.filter((l) => l.pending > 0).map((l) => ({ orderLineId: l.id, qty: l.pending }));
    if (!lines.length) throw fail('NOTHING_TO_DISPATCH', `Every line of order ${src.docNo} is already on a challan`);
    return this.create(u, ctx, { challanType: 'AGAINST_ORDER', orderId, docDate: new Date().toISOString().slice(0, 10), lines });
  }

  private async refuse(u: AuthUser, row: { id: string; status: string }, action: ChallanAction, hasLiveInvoice = false) {
    const why = challanActionRefusal(row.status as ChallanStatus, action, hasLiveInvoice);
    if (!why) return;
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'STATUS_REFUSED', entity: CHALLAN_DOC.docType, entityId: row.id, before: { status: row.status }, after: { action }, reason: why });
    throw fail('INVALID_STATUS', why);
  }

  /** Changes a draft or rejected challan (back to draft). Its type and order stay; its serials follow their lines. */
  async update(u: AuthUser, ctx: WorkContext, id: string, { rowVersion, ...dto }: ChallanDto & { rowVersion: number }) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, 'edit');
      if (dto.challanType !== before.challanType || (dto.orderId ?? null) !== before.orderId) throw fail('ORDER_FIXED', 'A challan keeps its type and order: cancel it and make a new one', 'orderId');
      const { data, lines } = await this.prepare(tx, u, ctx, dto, id);
      if (before.repairJobcardId) {
        const was = await tx.challanLine.findMany({ where: { docId: id } });
        const same = data.partyId === before.partyId && was.length === lines.length && was.every((w, i) => w.itemId === lines[i].itemId && num(w.qty) === lines[i].qty);
        if (!same) throw fail('REPAIR_RETURN_FIXED', 'A repair return sends back exactly the machine of its job card: change only the transport details', 'lines');
      }
      const res = await tx.challan.updateMany({ where: { id, tenantId: u.tenantId, rowVersion, status: before.status }, data: { ...data, status: 'DR', approvalStep: null, approverIds: [], ...versionBump(u) } });
      assertVersionMatched(res.count);
      const reattach = await this.serials.holdForReplace(tx, u, { kind: 'challan', id, branchId: before.branchId, fyCode: before.fyCode, partyId: data.partyId }, lineKey);
      await tx.challanLine.deleteMany({ where: { docId: id } });
      await tx.challanLine.createMany({ data: lines.map((l) => ({ ...l, docId: id })) as Prisma.ChallanLineCreateManyInput[] });
      await reattach(await tx.challanLine.findMany({ where: { docId: id } }));
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: CHALLAN_DOC.docType, entityId: id, before, after: { ...data, status: 'DR', lines } }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /** Submit, approve (the last approval numbers and issues it), reject or cancel (both with a reason). */
  async act(u: AuthUser, ctx: WorkContext, id: string, action: ChallanStatusAction, dto: InvoiceActDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      const liveInvoice = await tx.invoice.count({ where: { challanId: id, ...LIVE_INVOICE } });
      await this.refuse(u, before, action, liveInvoice > 0);
      if (action === 'cancel' && before.status === 'AU') {
        const grn = await tx.grnLine.findFirst({ where: { tenantId: u.tenantId, challanLine: { docId: id }, doc: { status: { not: 'CN' } } }, select: { doc: { select: { docNo: true } } } });
        if (grn) throw fail('CHALLAN_RETURNED', `Goods came back against challan ${before.docNo} on GRN ${grn.doc.docNo}: cancel the GRN first`);
      }
      const reason = dto.reason?.trim() || null;
      if ((action === 'reject' || action === 'cancel') && !reason) {
        throw new BadRequestException({ code: 'REASON_REQUIRED', message: `Give a reason to ${action} the challan`, fieldErrors: [{ field: 'reason', message: 'Required' }] });
      }
      const now = new Date();
      let data: Prisma.ChallanUncheckedUpdateManyInput;
      let auditAction = action.toUpperCase();
      const recheck = async () => {
        if (before.orderId) { const ids = await this.scopeIds(tx, u); await releasedOrder(tx, u, ctx, before.orderId, ids ? { party: partyScope(ids) } : {}); }
      };
      switch (action) {
        case 'submit': {
          await recheck();
          const first = await this.approvals.nextApprover(u.tenantId, CHALLAN_DOC.docType, before.totalValue.toString());
          data = { status: 'SB', enteredBy: u.userId, submittedAt: now, approvalStep: first?.step ?? null, approverIds: [], reason: null };
          break;
        }
        case 'approve': {
          const d = await this.approvals.approve(u, { docType: CHALLAN_DOC.docType, docId: id, amount: before.totalValue.toString(), entryUserId: before.enteredBy, atStep: before.approvalStep, approvedBy: before.approverIds }, tx);
          const approverIds = [...before.approverIds, u.userId];
          if (d.outcome !== 'APPROVED') { data = { approvalStep: d.nextStep, approverIds }; auditAction = 'NEXT_STEP'; break; }
          await recheck();
          const docNo = await this.numbering.next({ tenantId: u.tenantId, branchId: before.branchId, fyCode: before.fyCode }, CHALLAN_DOC.series, tx);
          // Stock leaves through the challan's voucher type (DC): refused beyond the usable stock unless negative stock is allowed.
          const lines = await tx.challanLine.findMany({ where: { docId: id }, orderBy: { seq: 'asc' } });
          if (before.repairJobcardId) await this.repairReturn(tx, u, before, docNo, lines);
          else await this.stock.dispatch(tx, u, {
            branchId: before.branchId, fyCode: before.fyCode, txnDate: before.docDate, voucherCode: VOUCHER.CHALLAN, docType: CHALLAN_DOC.docType, docId: id, docNo, orderId: before.orderId,
            lines: lines.map((l) => ({ lineId: l.id, itemId: l.itemId, qty: num(l.qty), orderLineId: l.orderLineId, godownId: l.godownId, locationId: l.locationId })),
          });
          data = { status: 'AU', docNo, authBy: u.userId, authAt: now, approverIds, reason: null };
          auditAction = 'ISSUE';
          break;
        }
        case 'reject':
          await this.approvals.assertCanReject(u, { docType: CHALLAN_DOC.docType, docId: id, entryUserId: before.enteredBy });
          data = { status: 'RJ', reason }; break;
        case 'cancel':
          // An issued challan's goods come back into stock (reversing rows).
          // and the order's blocks it used up are blocked again (3a-2).
          if (before.status === 'AU') {
            await this.stock.reverse(tx, u, CHALLAN_DOC.docType, id, `Challan ${before.docNo} cancelled: ${reason}`);
            await this.stock.restoreBlocks(tx, u, CHALLAN_DOC.docType, id, `Challan ${before.docNo} cancelled: ${reason}`);
          }
          data = { status: 'CN', reason };
          break;
      }
      const res = await tx.challan.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: before.status }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      if (action === 'cancel') await this.serials.release(tx, u, 'challan', id, `Challan cancelled: ${reason}`);
      await this.audit.log({
        tenantId: u.tenantId, userId: u.userId, action: auditAction, entity: CHALLAN_DOC.docType, entityId: id,
        before: { status: before.status }, after: { status: data.status ?? before.status, ...(data.docNo ? { docNo: data.docNo } : {}), ...(data.approvalStep ? { approvalStep: data.approvalStep } : {}) }, reason: reason ?? undefined,
      }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /** What came back against challan lines: on authorised GRNs (received), on any live one (live), and those GRNs (5e). */
  private async returned(db: Db, tenantId: string, lineIds: string[]) {
    const rows = await db.grnLine.findMany({ where: { tenantId, challanLineId: { in: lineIds }, doc: { status: { not: 'CN' } } }, select: { challanLineId: true, qty: true, doc: { select: { id: true, docNo: true, status: true } } } });
    const sum = (id: string, only?: string) => round(rows.filter((r) => r.challanLineId === id && (!only || r.doc.status === only)).reduce((s, r) => s + num(r.qty), 0), 4);
    return { received: (id: string) => sum(id, 'AU'), live: (id: string) => sum(id), grns: [...new Map(rows.map((r) => [r.doc.id, r.doc])).values()] };
  }

  private returnsWhere(u: AuthUser, ctx: WorkContext, ids: string[] | null, q: ChallanReturnQuery): Prisma.ChallanLineWhereInput {
    const text = q.q?.trim();
    const has = { contains: text, mode: 'insensitive' as const };
    return {
      tenantId: u.tenantId,
      doc: { branchId: ctx.branchId, status: 'AU', challanType: { in: [...RETURNABLE_CHALLAN_TYPES] }, ...(q.partyId ? { partyId: q.partyId } : {}), ...(ids ? { party: partyScope(ids) } : {}) },
      ...(text ? { OR: [{ doc: { docNo: has } }, { doc: { party: { name: has } } }, { item: { code: has } }, { item: { name: has } }, { serials: { some: { serialNo: has } } }] } : {}),
    };
  }

  /** Challan Returns (5e): the branch's issued returnable and sample challans of any year, line by line, with what is still out; overdue first. */
  async returnRows(u: AuthUser, ctx: WorkContext, q: ChallanReturnQuery): Promise<ChallanReturnRow[]> {
    const lines = await this.prisma.challanLine.findMany({
      where: this.returnsWhere(u, ctx, await this.scopeIds(this.prisma, u), q), orderBy: [{ doc: { docDate: 'asc' } }, { seq: 'asc' }], take: 5000,
      include: { item: { select: { code: true, name: true } }, uom: { select: { code: true } }, doc: { select: { id: true, docNo: true, docDate: true, challanType: true, expectedReturnDate: true, party: { select: { name: true } } } } },
    });
    const back = await this.returned(this.prisma, u.tenantId, lines.map((l) => l.id));
    const today = new Date().toISOString().slice(0, 10);
    const rank = { OVERDUE: 0, PENDING: 1, RETURNED: 2 };
    return lines.map((l) => {
      const returned = back.received(l.id);
      const expected = l.doc.expectedReturnDate ? ymd(l.doc.expectedReturnDate) : null;
      const state = challanReturnState({ qty: num(l.qty), returned, expected }, today);
      return {
        id: l.id, challanId: l.doc.id, docNo: l.doc.docNo, docDate: l.doc.docDate, typeLabel: CHALLAN_TYPES[l.doc.challanType as ChallanType], partyName: l.doc.party.name, item: `${l.item.code} ${l.item.name}`, uom: l.uom.code,
        qty: num(l.qty), returned, out: round(num(l.qty) - returned, 4), expectedReturnDate: l.doc.expectedReturnDate, state, stateLabel: CHALLAN_RETURN_STATES[state],
        daysLate: state === 'OVERDUE' ? Math.round((Date.parse(today) - Date.parse(expected!)) / 86_400_000) : 0,
      };
    }).filter((r) => !q.state || r.state === q.state || (q.state === 'PENDING' && r.state === 'OVERDUE')).sort((a, b) => rank[a.state] - rank[b.state] || b.daysLate - a.daysLate);
  }

  async returns(u: AuthUser, ctx: WorkContext, q: ChallanReturnQuery) {
    const p = paging(q);
    const rows = await this.returnRows(u, ctx, q);
    return listPage(rows.slice(p.skip, p.skip + p.take), rows.length, p);
  }

  readonly returnColumns: ExportColumn<ChallanReturnRow>[] = [
    { header: 'Challan no', field: 'docNo' }, { header: 'Date', field: 'docDate' }, { header: 'Type', field: 'typeLabel' }, { header: 'Party', field: 'partyName' }, { header: 'Item', field: 'item' }, { header: 'Unit', field: 'uom' },
    { header: 'Sent', field: 'qty' }, { header: 'Returned', field: 'returned' }, { header: 'Still out', field: 'out' }, { header: 'Expected back', field: 'expectedReturnDate' }, { header: 'Days late', field: 'daysLate' }, { header: 'State', field: 'stateLabel' },
  ];

  /**
   * Goods come back against an issued returnable or sample challan of the branch, any year (5e): a draft challan
   * return GRN (voucher CHR), which another user authorises onto QC hold at the cost the goods left at.
   */
  receive(u: AuthUser, ctx: WorkContext, id: string, dto: ChallanReceiveDto) {
    return this.prisma.$transaction(async (tx) => {
      const ids = await this.scopeIds(tx, u);
      const c = await tx.challan.findFirst({ where: { id, tenantId: u.tenantId, branchId: ctx.branchId, ...(ids ? { party: partyScope(ids) } : {}) }, include: { lines: true } });
      if (!c) throw new NotFoundException('Challan not found');
      const lines = [];
      for (const [i, l] of dto.lines.entries()) {
        const cl = c.lines.find((x) => x.id === l.challanLineId);
        if (!cl) throw fail('LINE_NOT_ON_CHALLAN', `Line ${i + 1} is not a line of this challan`);
        const wanted = parseSerials(l.serialNos ?? []).serials;
        const serials = wanted.length ? await tx.dispatchSerial.findMany({ where: { tenantId: u.tenantId, challanLineId: cl.id, status: 'LIVE', serialNo: { in: wanted } }, select: { id: true, serialNo: true } }) : [];
        const missing = wanted.filter((w) => !serials.some((x) => x.serialNo === w));
        if (missing.length) throw fail('SERIAL_NOT_OUT', `${missing.join(', ')} is not out on challan ${c.docNo}`, `lines.${i}.serialNos`);
        lines.push({ itemId: cl.itemId, receivedQty: l.qty, challanLineId: cl.id, serialIds: serials.map((x) => x.id), remarks: wanted.join(', ').slice(0, 500) || undefined });
      }
      const fy = await tx.financialYear.findFirst({ where: { tenantId: u.tenantId, code: ctx.fyCode } });
      const today = new Date().toISOString().slice(0, 10);
      const inYear = fy && today > ymd(fy.endDate) ? ymd(fy.endDate) : today;
      const grn = await this.grns.createIn(tx, u, ctx, {
        docDate: inYear < ymd(c.docDate) ? ymd(c.docDate) : inYear, voucher: VOUCHER.CHALLAN_RETURN, vendorId: c.partyId, godownId: dto.godownId, refNo: c.docNo ?? undefined, refDate: ymd(c.docDate), remarks: `Returned against challan ${c.docNo}`, lines,
      });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'RECEIVE', entity: CHALLAN_DOC.docType, entityId: id, after: { grnId: grn.id, lines: dto.lines } }, tx);
      return { grnId: grn.id, grnNo: grn.docNo };
    });
  }

  /** The customer's machine leaves QC hold, from the godown and location its repair GRN put it in (5c). */
  private async repairReturn(tx: Tx, u: AuthUser, c: { id: string; branchId: string; fyCode: string; docDate: Date; repairJobcardId: string | null }, docNo: string, lines: { id: string; itemId: string; qty: Prisma.Decimal }[]) {
    const jc = await tx.repairJobcard.findFirstOrThrow({ where: { id: c.repairJobcardId!, tenantId: u.tenantId }, include: { grnLine: { select: { locationId: true, doc: { select: { godownId: true } } } } } });
    if (jc.status !== 'RD') throw fail('JOB_CARD_NOT_DONE', `Repair job card ${jc.docNo} is not ready to return`);
    const place = { godownId: jc.grnLine.doc.godownId, locationId: jc.grnLine.locationId, stockType: 'QC_HOLD' as const };
    for (const l of lines) {
      await this.stock.lockItem(tx, u.tenantId, l.itemId);
      const have = await this.stock.bucketQty(tx, u.tenantId, { branchId: c.branchId, itemId: l.itemId, ...place });
      if (have < num(l.qty)) throw fail('STOCK_NOT_AVAILABLE', `Only ${have} of the machine is on hold in its godown`);
    }
    await this.stock.post(tx, u, {
      branchId: c.branchId, fyCode: c.fyCode, txnDate: c.docDate, voucherCode: VOUCHER.CHALLAN, docType: CHALLAN_DOC.docType, docId: c.id, docNo, remarks: `Repair job card ${jc.docNo}`,
      lines: lines.map((l) => ({ lineId: l.id, itemId: l.itemId, qty: num(l.qty), ...place })),
    });
  }

  /** Records the serial numbers of the challan's lines (dis.serial.create); any status but cancelled. */
  async recordSerials(u: AuthUser, ctx: WorkContext, id: string, dto: SerialsDto) {
    return this.prisma.$transaction(async (tx) => {
      const c = await this.load(tx, u, ctx, id);
      if (c.status === 'CN') throw fail('INVALID_STATUS', 'Challan is Cancelled: its serial numbers are released');
      const res = await tx.challan.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion }, data: versionBump(u) });
      assertVersionMatched(res.count);
      const lines = await tx.challanLine.findMany({ where: { docId: id } });
      await this.serials.record(tx, u, { kind: 'challan', id, docLabel: `challan ${c.docNo ?? '(draft)'}`, branchId: c.branchId, fyCode: c.fyCode, partyId: c.partyId, lines }, dto.lines);
      return this.get(u, ctx, id, tx);
    });
  }

  /** What the invoice made from this challan needs, after the checks (one click: challan to invoice). */
  async forInvoice(u: AuthUser, ctx: WorkContext, id: string) {
    const c = await this.get(u, ctx, id);
    const why = challanToInvoiceRefusal({ status: c.status as ChallanStatus, challanType: c.challanType as ChallanType, hasLiveInvoice: !!c.liveInvoice });
    if (why) throw fail('CHALLAN_NOT_INVOICEABLE', why);
    return c;
  }
}
