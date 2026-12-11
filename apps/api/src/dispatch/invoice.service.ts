import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Prisma } from '@prisma/client';
import {
  DEFAULT_SETTINGS, GST_INVOICE_NO_MAX, INVOICE_DOC, INVOICE_TYPES, InvoiceAction, invoiceActionRefusal, invoiceCancelRefusal, invoiceablePending, invoiceQtyRefusal,
  InvoiceStatus, invoiceTotals, effectiveTaxCategory, TaxCategory, InvoiceType, invoiceTypeRefusal, lineTax, ORDER_DOC, ORDER_STATUSES, orderStatusAfterInvoice, OrderStatus, round, TenantSettings,
} from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, paging } from '../common/list';
import { partyScope, scopeUserIds } from '../common/sales-scope';
import { NumberingService } from '../numbering/numbering.service';
import { ApprovalService } from '../workflow/approval.service';
import { MasterApprovalService } from '../masters/master-approval';
import { hsnRateOn } from '../masters/gst-rates';
import type { InvoiceActDto, InvoiceDto, InvoiceListQuery } from './dispatch.dto';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;

/** Raised after the commit when an invoice is issued (approved and numbered) (04 Events); Phase 4 posts the receivable. */
export const INVOICE_ISSUED = 'invoice.issued';
export interface InvoiceIssuedEvent { tenantId: string; invoiceId: string; docNo: string; orderId: string; branchId: string; gstin: string; invoiceTotal: string; issuedBy: string }

export type InvoiceStatusAction = Extract<InvoiceAction, 'submit' | 'approve' | 'reject' | 'cancel'>;

const fail = (code: string, message: string, field?: string) => new BadRequestException({ code, message, ...(field ? { fieldErrors: [{ field, message }] } : {}) });
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const day = (d: string | Date) => new Date(String(d instanceof Date ? d.toISOString() : d).slice(0, 10));
const ymd = (d: Date) => d.toISOString().slice(0, 10);
/** Live invoices hold order quantity; a cancelled one gives it back. */
const LIVE: Prisma.InvoiceWhereInput = { status: { not: 'CN' } };

/**
 * Invoice Entry (06 step 10, 08 Invoice Entry): goods, service and free-replacement invoices made from an order that
 * Invoice Clearance released (the hard stop). Lines come from the order lines, within the quantity not yet on another
 * live invoice; the GST rate is the one in force on the invoice date; CGST and SGST in the branch's state, else IGST;
 * totals rounded to the rupee when the company rounds (setting invoiceRoundOff). The number is given on approval,
 * from the invoice series of the branch's GSTIN and year (no branch code, at most 16 characters), so drafts and
 * rejected invoices leave no gap. Approval goes through ApprovalService (maker-checker, limits, Approval Rules).
 * An issued invoice moves its order A to PE, and PE to E once every line is invoiced. Branch, year and Sales scope
 * apply as on orders; every save takes rowVersion and is audited in the same transaction.
 */
@Injectable()
export class InvoiceService {
  constructor(
    private prisma: PrismaService, private audit: AuditService, private numbering: NumberingService, private approvals: ApprovalService,
    private masters: MasterApprovalService, private events: EventEmitter2,
  ) {}

  // ---------------------------------------------------------------- reads

  private async scope(db: Db, u: AuthUser) {
    const ids = await scopeUserIds(db, u);
    return ids ? { order: { party: partyScope(ids) } } : {};
  }

  private async where(db: Db, u: AuthUser, ctx: WorkContext, extra: Prisma.InvoiceWhereInput = {}): Promise<Prisma.InvoiceWhereInput> {
    return { tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, ...(await this.scope(db, u)), ...extra };
  }

  async list(u: AuthUser, ctx: WorkContext, q: InvoiceListQuery) {
    const p = paging(q);
    const where = await this.where(this.prisma, u, ctx, {
      ...(q.status ? { status: q.status } : {}), ...(q.invoiceType ? { invoiceType: q.invoiceType } : {}), ...(q.orderId ? { orderId: q.orderId } : {}),
      ...(q.q ? { OR: [{ docNo: { contains: q.q, mode: 'insensitive' } }, { order: { docNo: { contains: q.q, mode: 'insensitive' } } }, { party: { name: { contains: q.q, mode: 'insensitive' } } }] } : {}),
    });
    const [items, total] = await Promise.all([
      this.prisma.invoice.findMany({
        where, orderBy: [{ docDate: 'desc' }, { createdAt: 'desc' }], take: p.take, skip: p.skip,
        include: { party: { select: { id: true, code: true, name: true } }, order: { select: { id: true, docNo: true } } },
      }),
      this.prisma.invoice.count({ where }),
    ]);
    return listPage(items, total, p);
  }

  private async load(db: Db, u: AuthUser, ctx: WorkContext, id: string) {
    const row = await db.invoice.findFirst({ where: { id, ...(await this.where(db, u, ctx)) } });
    if (!row) throw new NotFoundException('Invoice not found');
    return row;
  }

  async get(u: AuthUser, ctx: WorkContext, id: string, db: Db = this.prisma) {
    await this.load(db, u, ctx, id);
    const row = await db.invoice.findFirstOrThrow({
      where: { id },
      include: {
        party: { select: { id: true, code: true, name: true, gstin: true, state: { select: { name: true, gstStateCode: true } } } },
        shipTo: { select: { id: true, code: true, name: true, gstin: true } },
        branch: { select: { id: true, code: true, name: true, gstin: true } },
        order: { select: { id: true, docNo: true, status: true, orderType: true, poNo: true } },
        lines: { include: { item: { select: { id: true, code: true, name: true } }, uom: { select: { code: true } }, hsn: { select: { code: true } }, orderLine: { select: { seq: true, qty: true } } }, orderBy: { seq: 'asc' } },
      },
    });
    const ids = [row.enteredBy, row.authBy].filter(Boolean) as string[];
    const users = ids.length ? await db.user.findMany({ where: { tenantId: u.tenantId, id: { in: ids } }, select: { id: true, fullName: true } }) : [];
    const name = (uid: string | null) => users.find((x) => x.id === uid)?.fullName ?? null;
    return { ...row, enteredByName: name(row.enteredBy), authByName: name(row.authBy) };
  }

  /** What an order may still be invoiced with: its lines and the quantity left, and whether it is released. For the new-invoice form. */
  async fromOrder(u: AuthUser, ctx: WorkContext, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, tenantId: u.tenantId, branchId: ctx.branchId, ...(await this.scope(this.prisma, u)).order },
      include: {
        party: { select: { id: true, code: true, name: true } }, invoiceTo: { select: { id: true, code: true, name: true } }, invoiceClearance: { select: { status: true } },
        lines: { include: { item: { select: { code: true, name: true, taxCategory: true } }, uom: { select: { code: true } }, hsn: { select: { code: true, taxCategory: true } } }, orderBy: { seq: 'asc' } },
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    const held = await this.invoicedQty(this.prisma, order.lines.map((l) => l.id));
    return {
      id: order.id, docNo: order.docNo, status: order.status, orderType: order.orderType, intraState: order.intraState, party: order.party, invoiceTo: order.invoiceTo,
      invoiceAddress: order.invoiceAddress, deliveryAddress: order.deliveryAddress, released: ['RELEASED', 'OVERRIDDEN'].includes(order.invoiceClearance?.status ?? ''),
      suggestedType: order.orderType === 'PR_FR' || order.orderType === 'PR_WEB_FR' ? 'FREE_REPLACEMENT' : order.orderType === 'BUS_SUP' ? 'GST_SERVICE' : order.intraState ? 'GST_TAX' : 'GST_OGS',
      lines: order.lines.map((l) => ({
        id: l.id, seq: l.seq, item: { code: l.item.code, name: l.item.name }, uom: l.uom, hsn: { code: l.hsn.code }, qty: l.qty, listRate: l.listRate, discPct: l.discPct, rate: l.rate,
        taxCategory: effectiveTaxCategory(l.hsn.taxCategory, l.item.taxCategory),
        invoiced: held.get(l.id) ?? 0, pending: invoiceablePending(num(l.qty), held.get(l.id) ?? 0),
      })),
    };
  }

  /** Live orders of the branch released by Invoice Clearance (released or overridden) with quantity left to invoice. */
  async eligible(u: AuthUser, ctx: WorkContext) {
    const orders = await this.prisma.order.findMany({
      where: { tenantId: u.tenantId, branchId: ctx.branchId, status: { in: ['A', 'PE'] }, invoiceClearance: { status: { in: ['RELEASED', 'OVERRIDDEN'] } }, ...(await this.scope(this.prisma, u)).order },
      select: { id: true, docNo: true, orderType: true, intraState: true, party: { select: { id: true, code: true, name: true } }, lines: { select: { id: true, qty: true } } },
      orderBy: { docNo: 'asc' }, take: 500,
    });
    const held = await this.invoicedQty(this.prisma, orders.flatMap((o) => o.lines.map((l) => l.id)));
    return orders
      .filter((o) => o.lines.some((l) => invoiceablePending(num(l.qty), held.get(l.id) ?? 0) > 0))
      .map(({ lines: _l, ...o }) => o);
  }

  /** Quantity of each order line on live invoices (optionally without one invoice, the one being changed). */
  private async invoicedQty(db: Db, orderLineIds: string[], exceptInvoiceId?: string, issuedOnly = false) {
    const rows = await db.invoiceLine.groupBy({
      by: ['orderLineId'], _sum: { qty: true },
      where: { orderLineId: { in: orderLineIds }, doc: issuedOnly ? { status: 'AU' } : { ...LIVE, ...(exceptInvoiceId ? { id: { not: exceptInvoiceId } } : {}) } },
    });
    return new Map(rows.map((r) => [r.orderLineId, num(r._sum.qty)]));
  }

  // ---------------------------------------------------------------- writes

  private async settings(db: Db, tenantId: string): Promise<TenantSettings> {
    const t = await db.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } });
    return { ...DEFAULT_SETTINGS, ...(t.settings as Partial<TenantSettings>) };
  }

  /** The order an invoice is made from, locked for the save; the hard stop and the live-order check. */
  private async orderFor(tx: Tx, u: AuthUser, ctx: WorkContext, orderId: string) {
    const order = await tx.order.findFirst({ where: { id: orderId, tenantId: u.tenantId, branchId: ctx.branchId, ...(await this.scope(tx, u)).order }, include: { invoiceClearance: true } });
    if (!order) throw new NotFoundException('Order not found');
    // One save at a time per order, so two invoices never take the same quantity.
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`inv:${order.id}`}))`;
    if (order.status !== 'A' && order.status !== 'PE') throw fail('ORDER_NOT_LIVE', `Order is ${ORDER_STATUSES[order.status as OrderStatus]}: only an authorised or part-executed order is invoiced`);
    if (!order.invoiceClearance || !['RELEASED', 'OVERRIDDEN'].includes(order.invoiceClearance.status)) {
      throw fail('INVOICE_NOT_CLEARED', 'Invoice Clearance has not released this order: payment received (advance) or credit terms met first');
    }
    return order;
  }

  /**
   * Checks an invoice and works out its lines and totals: bill-to party (the order's invoice-to party, else its
   * customer), ship-to and items approved and active; the type fits the order and the place of supply; the date in the
   * year and not before the order; each line an order line once, within what is left to invoice.
   */
  private async prepare(tx: Tx, u: AuthUser, ctx: WorkContext, dto: InvoiceDto, exceptInvoiceId?: string) {
    const { tenantId } = u;
    const order = await this.orderFor(tx, u, ctx, dto.orderId);
    const partyId = order.invoiceToId ?? order.partyId;
    await this.masters.assertUsable(tx, 'party', tenantId, partyId);
    if (dto.shipToId) await this.masters.assertUsable(tx, 'party', tenantId, dto.shipToId);
    const [party, branch, fy] = await Promise.all([
      tx.party.findFirstOrThrow({ where: { id: partyId }, select: { stateId: true } }),
      tx.branch.findFirstOrThrow({ where: { id: ctx.branchId }, select: { stateId: true, code: true, gstin: true } }),
      tx.financialYear.findFirst({ where: { tenantId, code: ctx.fyCode } }),
    ]);
    if (!branch.gstin) throw fail('GSTIN_REQUIRED', `Branch ${branch.code} has no GSTIN: add it in Branches before issuing invoices`);
    if (!party.stateId || !branch.stateId) throw fail('PARTY_STATE_REQUIRED', 'The bill-to party and the branch need a state: it decides CGST and SGST or IGST');
    const intraState = party.stateId === branch.stateId;
    const typeWhy = invoiceTypeRefusal(dto.invoiceType as InvoiceType, { orderType: order.orderType, intraState });
    if (typeWhy) throw fail('INVALID_INVOICE_TYPE', typeWhy, 'invoiceType');
    const docDate = dto.docDate.slice(0, 10);
    if (docDate < ymd(order.docDate)) throw fail('DATE_BEFORE_ORDER', 'The invoice date cannot be before the order date', 'docDate');
    if (fy && (docDate < ymd(fy.startDate) || docDate > ymd(fy.endDate))) throw fail('DATE_OUTSIDE_YEAR', `The invoice date must be in the financial year ${fy.code}`, 'docDate');

    const orderLines = await tx.orderLine.findMany({ where: { docId: order.id } });
    const held = await this.invoicedQty(tx, orderLines.map((l) => l.id), exceptInvoiceId);
    const seen = new Set<string>();
    const out: Record<string, unknown>[] = [];
    for (const [i, l] of dto.lines.entries()) {
      const ol = orderLines.find((x) => x.id === l.orderLineId);
      if (!ol) throw fail('LINE_NOT_ON_ORDER', `Line ${i + 1} is not a line of order ${order.docNo}`);
      if (seen.has(ol.id)) throw fail('LINE_TWICE', `Order line ${ol.seq} appears twice: invoice it on one line`);
      seen.add(ol.id);
      const why = invoiceQtyRefusal(l.qty, invoiceablePending(num(ol.qty), held.get(ol.id) ?? 0));
      if (why) throw fail('QTY_ABOVE_PENDING', `Order line ${ol.seq}: ${why}`);
      await this.masters.assertUsable(tx, 'item', tenantId, ol.itemId);
      const { tax } = await hsnRateOn(tx, tenantId, ol.hsnId, docDate);
      // 01 #41: the item's tax category overrides its HSN code's; a line that is not Taxable carries 0% GST.
      const [hsn, item] = await Promise.all([
        tx.hsn.findFirstOrThrow({ where: { id: ol.hsnId, tenantId }, select: { taxCategory: true } }),
        tx.item.findFirstOrThrow({ where: { id: ol.itemId, tenantId }, select: { taxCategory: true } }),
      ]);
      const taxCategory = effectiveTaxCategory(hsn.taxCategory, item.taxCategory);
      const t = lineTax({ qty: l.qty, listRate: num(ol.listRate), discPct: num(ol.discPct), gstRate: num(tax.rate), taxCategory }, intraState);
      const input = { qty: l.qty, listRate: num(ol.listRate), discPct: num(ol.discPct), gstRate: t.gstRate };
      out.push({
        tenantId, seq: i + 1, orderLineId: ol.id, itemId: ol.itemId, uomId: ol.uomId, hsnId: ol.hsnId, description: l.description ?? ol.description ?? null,
        serialNos: l.serialNos?.trim() || null, remarks: l.remarks ?? null, taxCategory, ...input, rate: t.rate, amount: t.amount, cgstAmount: t.cgstAmount, sgstAmount: t.sgstAmount, igstAmount: t.igstAmount,
        createdBy: u.userId, updatedBy: u.userId,
      });
    }
    const { roundOff, invoiceTotal, ...totals } = invoiceTotals(out.map((l) => ({ qty: l.qty as number, listRate: l.listRate as number, discPct: l.discPct as number, gstRate: l.gstRate as number, taxCategory: l.taxCategory as TaxCategory })), intraState, (await this.settings(tx, tenantId)).invoiceRoundOff);
    const data = {
      orderId: order.id, invoiceType: dto.invoiceType, docDate: day(docDate), partyId, gstin: branch.gstin.toUpperCase(), intraState,
      billToAddress: dto.billToAddress ?? order.invoiceAddress ?? null, shipToId: dto.shipToId ?? null, shipToAddress: dto.shipToAddress ?? order.deliveryAddress ?? null,
      poNo: order.poNo, poDate: order.poDate, transporterName: dto.transporterName ?? null, transporterGstin: dto.transporterGstin ?? null, transportMode: dto.transportMode ?? null,
      vehicleNo: dto.vehicleNo ?? null, lrNo: dto.lrNo ?? null, lrDate: dto.lrDate ? day(dto.lrDate) : null, remarks: dto.remarks ?? null,
      ...totals, roundOff, invoiceTotal, totalQty: round(dto.lines.reduce((s, l) => s + l.qty, 0), 4),
    };
    return { data, lines: out };
  }

  async create(u: AuthUser, ctx: WorkContext, dto: InvoiceDto) {
    return this.prisma.$transaction(async (tx) => {
      const { data, lines } = await this.prepare(tx, u, ctx, dto);
      const row = await tx.invoice.create({ data: { ...data, tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, status: 'DR', enteredBy: u.userId, createdBy: u.userId, updatedBy: u.userId } });
      await tx.invoiceLine.createMany({ data: lines.map((l) => ({ ...l, docId: row.id })) as Prisma.InvoiceLineCreateManyInput[] });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: INVOICE_DOC.docType, entityId: row.id, after: { ...data, lines } }, tx);
      return this.get(u, ctx, row.id, tx);
    });
  }

  private async refuse(u: AuthUser, row: { id: string; status: string }, action: InvoiceAction, orderStatus?: OrderStatus) {
    const why = invoiceActionRefusal(row.status as InvoiceStatus, action) ?? (action === 'cancel' && orderStatus ? invoiceCancelRefusal(row.status as InvoiceStatus, orderStatus) : null);
    if (!why) return;
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'STATUS_REFUSED', entity: INVOICE_DOC.docType, entityId: row.id, before: { status: row.status }, after: { action }, reason: why });
    throw fail('INVALID_STATUS', why);
  }

  /** Changes a draft or rejected invoice; it goes back to draft. The order cannot change. */
  async update(u: AuthUser, ctx: WorkContext, id: string, { rowVersion, ...dto }: InvoiceDto & { rowVersion: number }) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, 'edit');
      if (dto.orderId !== before.orderId) throw fail('ORDER_FIXED', 'An invoice keeps its order: cancel it and make a new one', 'orderId');
      const { data, lines } = await this.prepare(tx, u, ctx, dto, id);
      const res = await tx.invoice.updateMany({ where: { id, tenantId: u.tenantId, rowVersion, status: before.status }, data: { ...data, status: 'DR', approvalStep: null, approverIds: [], ...versionBump(u) } });
      assertVersionMatched(res.count);
      await tx.invoiceLine.deleteMany({ where: { docId: id } });
      await tx.invoiceLine.createMany({ data: lines.map((l) => ({ ...l, docId: id })) as Prisma.InvoiceLineCreateManyInput[] });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: INVOICE_DOC.docType, entityId: id, before, after: { ...data, status: 'DR', lines } }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /**
   * Submit, approve (issue), reject or cancel. Approve goes through ApprovalService; the last step numbers the
   * invoice from its GSTIN's series, re-checks the hard stop, moves the order along (A to PE, PE to E) and raises
   * invoice.issued after the commit. Reject and cancel need a reason.
   */
  async act(u: AuthUser, ctx: WorkContext, id: string, action: InvoiceStatusAction, dto: InvoiceActDto) {
    let issued: InvoiceIssuedEvent | null = null;
    const result = await this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      const order = await tx.order.findUniqueOrThrow({ where: { id: before.orderId }, select: { status: true } });
      await this.refuse(u, before, action, order.status as OrderStatus);
      const reason = dto.reason?.trim() || null;
      if ((action === 'reject' || action === 'cancel') && !reason) {
        throw new BadRequestException({ code: 'REASON_REQUIRED', message: `Give a reason to ${action} the invoice`, fieldErrors: [{ field: 'reason', message: 'Required' }] });
      }
      const now = new Date();
      let data: Prisma.InvoiceUncheckedUpdateManyInput;
      let auditAction = action.toUpperCase();
      switch (action) {
        case 'submit': {
          await this.orderFor(tx, u, ctx, before.orderId);
          const first = await this.approvals.nextApprover(u.tenantId, INVOICE_DOC.docType, before.invoiceTotal.toString());
          data = { status: 'SB', enteredBy: u.userId, submittedAt: now, approvalStep: first?.step ?? null, approverIds: [], reason: null };
          break;
        }
        case 'approve': {
          const d = await this.approvals.approve(u, { docType: INVOICE_DOC.docType, docId: id, amount: before.invoiceTotal.toString(), entryUserId: before.enteredBy, atStep: before.approvalStep, approvedBy: before.approverIds }, tx);
          const approverIds = [...before.approverIds, u.userId];
          if (d.outcome !== 'APPROVED') { data = { approvalStep: d.nextStep, approverIds }; auditAction = 'NEXT_STEP'; break; }
          await this.orderFor(tx, u, ctx, before.orderId); // the hard stop still holds at issue
          const series = INVOICE_TYPES[before.invoiceType as InvoiceType].series;
          const docNo = await this.numbering.next({ tenantId: u.tenantId, branchId: before.branchId, fyCode: before.fyCode }, series, tx);
          if (docNo.length > GST_INVOICE_NO_MAX) throw fail('INVOICE_NO_TOO_LONG', `Invoice number ${docNo} is longer than ${GST_INVOICE_NO_MAX} characters: shorten the ${series} pattern in Settings`);
          data = { status: 'AU', docNo, authBy: u.userId, authAt: now, approverIds, reason: null };
          auditAction = 'ISSUE';
          break;
        }
        case 'reject': data = { status: 'RJ', reason }; break;
        case 'cancel': data = { status: 'CN', reason }; break;
      }
      const res = await tx.invoice.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: before.status }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({
        tenantId: u.tenantId, userId: u.userId, action: auditAction, entity: INVOICE_DOC.docType, entityId: id,
        before: { status: before.status }, after: { status: data.status ?? before.status, ...(data.docNo ? { docNo: data.docNo } : {}), ...(data.approvalStep ? { approvalStep: data.approvalStep } : {}) }, reason: reason ?? undefined,
      }, tx);
      if (data.status === 'AU') {
        await this.moveOrder(tx, u, before.orderId, data.docNo as string);
        issued = { tenantId: u.tenantId, invoiceId: id, docNo: data.docNo as string, orderId: before.orderId, branchId: before.branchId, gstin: before.gstin, invoiceTotal: before.invoiceTotal.toFixed(2), issuedBy: u.userId };
      }
      return this.get(u, ctx, id, tx);
    });
    if (issued) await this.events.emitAsync(INVOICE_ISSUED, issued);
    return result;
  }

  /** After an issue: the order moves A to PE, and PE to E when every line is fully invoiced (allowed transitions only). */
  private async moveOrder(tx: Tx, u: AuthUser, orderId: string, invoiceNo: string) {
    const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { lines: { select: { id: true, qty: true } } } });
    const issued = await this.invoicedQty(tx, order.lines.map((l) => l.id), undefined, true);
    const full = order.lines.every((l) => (issued.get(l.id) ?? 0) >= num(l.qty));
    let from = order.status as OrderStatus;
    for (const to of orderStatusAfterInvoice(from, full)) {
      await tx.order.update({ where: { id: orderId }, data: { status: to, ...versionBump(u) } });
      await this.audit.log({
        tenantId: u.tenantId, userId: u.userId, action: to === 'E' ? 'EXECUTE' : 'PART_EXECUTE', entity: ORDER_DOC.docType, entityId: orderId,
        before: { status: from }, after: { status: to }, reason: `Invoice ${invoiceNo} issued`,
      }, tx);
      from = to;
    }
  }
}
