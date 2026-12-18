import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Prisma } from '@prisma/client';
import {
  DEFAULT_SETTINGS, EINVOICE_OPEN, GST_INVOICE_NO_MAX, invoiceChallanRefusal, INVOICE_DOC, INVOICE_TYPES, InvoiceAction, invoiceActionRefusal, invoiceCancelRefusal, invoiceablePending, invoiceQtyRefusal,
  RECEIPT_ALLOCATED, ChallanStatus, challanToInvoiceRefusal, ChallanType, InvoiceStatus, invoiceTotals, effectiveTaxCategory, TaxCategory, InvoiceType, invoiceTypeRefusal, lineTax, ORDER_DOC, orderStatusAfterInvoice, OrderStatus, round, TenantSettings, VOUCHER,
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
import type { InvoiceActDto, InvoiceDto, InvoiceListQuery, SerialsDto } from './dispatch.dto';
import { releasedOrder } from './order-gate';
import { SerialService } from './serial.service';
import { ChallanService } from './challan.service';
import { EinvoiceService, QueuedJob } from '../integrations/einvoice.service';
import { StockLedgerService } from '../stores/stock-ledger.service';
import { OpenItemService, ReceiptAllocatedEvent } from '../accounts/open-items.service';
import { INVOICE_ISSUED, InvoiceIssuedEvent } from './invoice-events';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
/** The godown and location a line's goods leave from (3a-2). */
const PLACE = { godown: { select: { id: true, code: true, name: true } }, location: { select: { id: true, code: true, name: true } } } as const;

export { INVOICE_ISSUED } from './invoice-events';
export type { InvoiceIssuedEvent } from './invoice-events';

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
    private masters: MasterApprovalService, private events: EventEmitter2, private serials: SerialService, private challans: ChallanService,
    private einvoice: EinvoiceService, private stock: StockLedgerService, private openItems: OpenItemService,
  ) {}

  // ---------------------------------------------------------------- reads

  private async scope(db: Db, u: AuthUser) {
    const ids = await scopeUserIds(db, u);
    return ids ? { order: { party: partyScope(ids) } } : {};
  }

  async where(db: Db, u: AuthUser, ctx: WorkContext, extra: Prisma.InvoiceWhereInput = {}): Promise<Prisma.InvoiceWhereInput> {
    return { tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, ...(await this.scope(db, u)), ...extra };
  }

  async list(u: AuthUser, ctx: WorkContext, q: InvoiceListQuery, extra: Prisma.InvoiceWhereInput = {}) {
    const p = paging(q);
    const where = await this.where(this.prisma, u, ctx, {
      ...extra,
      ...(q.status ? { status: q.status } : {}), ...(q.invoiceType ? { invoiceType: q.invoiceType } : {}), ...(q.orderId ? { orderId: q.orderId } : {}),
      ...(q.einvoiceStatus ? { einvoiceStatus: q.einvoiceStatus } : {}), ...(q.from || q.to ? { docDate: { ...(q.from ? { gte: new Date(q.from.slice(0, 10)) } : {}), ...(q.to ? { lte: new Date(q.to.slice(0, 10)) } : {}) } } : {}),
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

  /** 404 unless the invoice is in the user's branch, year and scope. */
  visible(u: AuthUser, ctx: WorkContext, id: string) { return this.load(this.prisma, u, ctx, id); }

  private async load(db: Db, u: AuthUser, ctx: WorkContext, id: string) {
    const row = await db.invoice.findFirst({ where: { id, ...(await this.where(db, u, ctx)) } });
    if (!row) throw new NotFoundException('Invoice not found');
    return row;
  }

  async get(u: AuthUser, ctx: WorkContext, id: string, db: Db = this.prisma) {
    await this.load(db, u, ctx, id);
    const row = await db.invoice.findFirstOrThrow({
      where: { tenantId: u.tenantId, id },
      include: {
        party: { select: { id: true, code: true, name: true, gstin: true, state: { select: { name: true, gstStateCode: true } } } },
        shipTo: { select: { id: true, code: true, name: true, gstin: true } },
        branch: { select: { id: true, code: true, name: true, gstin: true } },
        order: { select: { id: true, docNo: true, status: true, orderType: true, poNo: true } }, challan: { select: { id: true, docNo: true, status: true } },
        lines: { include: { item: { select: { id: true, code: true, name: true } }, uom: { select: { code: true } }, hsn: { select: { code: true } }, orderLine: { select: { seq: true, qty: true } }, ...PLACE }, orderBy: { seq: 'asc' } },
      },
    });
    const ids = [row.enteredBy, row.authBy].filter(Boolean) as string[];
    const users = ids.length ? await db.user.findMany({ where: { tenantId: u.tenantId, id: { in: ids } }, select: { id: true, fullName: true } }) : [];
    const name = (uid: string | null) => users.find((x) => x.id === uid)?.fullName ?? null;
    const serials = await this.serials.ofLines(db, 'invoice', row.lines.map((l) => l.id));
    return { ...row, enteredByName: name(row.enteredBy), authByName: name(row.authBy), lines: row.lines.map((l) => ({ ...l, serials: serials.get(l.id) ?? [] })) };
  }

  /** Issued and cancelled invoices of the branch and year whose IRN (or its cancellation) is pending or failed: the pending-IRN list. */
  async einvoicePending(u: AuthUser, ctx: WorkContext, q: InvoiceListQuery) {
    const { einvoiceStatus, ...rest } = q;
    return this.list(u, ctx, rest as InvoiceListQuery, { einvoiceStatus: einvoiceStatus ?? { in: [...EINVOICE_OPEN] } });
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
        id: l.id, seq: l.seq, itemId: l.itemId, item: { code: l.item.code, name: l.item.name }, uom: l.uom, hsn: { code: l.hsn.code }, qty: l.qty, listRate: l.listRate, discPct: l.discPct, rate: l.rate,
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
    // One save at a time per order (challans and invoices share the lock), so two documents never take the same quantity.
    return releasedOrder(tx, u, ctx, orderId, (await this.scope(tx, u)).order ?? {});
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
      tx.party.findFirstOrThrow({ where: { tenantId: u.tenantId, id: partyId }, select: { stateId: true } }),
      tx.branch.findFirstOrThrow({ where: { tenantId: u.tenantId, id: ctx.branchId }, select: { stateId: true, code: true, gstin: true } }),
      tx.financialYear.findFirst({ where: { tenantId, code: ctx.fyCode } }),
    ]);
    if (!branch.gstin) throw fail('GSTIN_REQUIRED', `Branch ${branch.code} has no GSTIN: add it in Branches before issuing invoices`);
    if (!party.stateId || !branch.stateId) throw fail('PARTY_STATE_REQUIRED', 'The bill-to party and the branch need a state: it decides CGST and SGST or IGST');
    const intraState = party.stateId === branch.stateId;
    const settings = await this.settings(tx, tenantId);
    // 01 #8 is about goods: a service invoice sends none, so it needs no challan (5c).
    const challanWhy = invoiceChallanRefusal(settings.challanRequiredBeforeInvoice && dto.invoiceType !== 'GST_SERVICE', !!dto.challanId);
    if (challanWhy) throw fail('CHALLAN_REQUIRED', challanWhy, 'challanId');
    let challanLines: { id: string; orderLineId: string | null; godownId: string | null; locationId: string | null }[] = [];
    if (dto.challanId) {
      const ch = await tx.challan.findFirst({ where: { id: dto.challanId, tenantId, branchId: ctx.branchId }, include: { lines: true } });
      if (!ch || ch.orderId !== order.id) throw fail('CHALLAN_NOT_ON_ORDER', `The challan is not a challan of order ${order.docNo}`, 'challanId');
      const live = await tx.invoice.count({ where: { challanId: ch.id, ...LIVE, ...(exceptInvoiceId ? { id: { not: exceptInvoiceId } } : {}) } });
      const why = challanToInvoiceRefusal({ status: ch.status as ChallanStatus, challanType: ch.challanType as ChallanType, hasLiveInvoice: live > 0 });
      if (why) throw fail('CHALLAN_NOT_INVOICEABLE', why, 'challanId');
      const same = ch.lines.length === dto.lines.length && ch.lines.every((cl) => dto.lines.some((l) => l.orderLineId === cl.orderLineId && Math.abs(l.qty - num(cl.qty)) < 1e-9));
      if (!same) throw fail('CHALLAN_LINES_DIFFER', `An invoice made from challan ${ch.docNo} has exactly its lines and quantities`);
      challanLines = ch.lines;
    }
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
      // Where the goods leave from: the challan's line when made from a challan (it sent them), else chosen or the main godown.
      const cl = challanLines.find((c) => c.orderLineId === ol.id);
      const place = cl ? { godownId: cl.godownId, locationId: cl.locationId } : await this.stock.dispatchPlace(tx, tenantId, ctx.branchId, l, `Line ${i + 1}`);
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
        serialNos: l.serialNos?.trim() || null, remarks: l.remarks ?? null, challanLineId: cl?.id ?? null, ...place, taxCategory, ...input, rate: t.rate, amount: t.amount, cgstAmount: t.cgstAmount, sgstAmount: t.sgstAmount, igstAmount: t.igstAmount,
        createdBy: u.userId, updatedBy: u.userId,
      });
    }
    const { roundOff, invoiceTotal, ...totals } = invoiceTotals(out.map((l) => ({ qty: l.qty as number, listRate: l.listRate as number, discPct: l.discPct as number, gstRate: l.gstRate as number, taxCategory: l.taxCategory as TaxCategory })), intraState, settings.invoiceRoundOff);
    const data = {
      orderId: order.id, challanId: dto.challanId ?? null, invoiceType: dto.invoiceType, docDate: day(docDate), partyId, gstin: branch.gstin.toUpperCase(), intraState,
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
      await this.serials.linkChallanSerials(tx, row.id);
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
      const reattach = await this.serials.holdForReplace(tx, u, { kind: 'invoice', id, branchId: before.branchId, fyCode: before.fyCode, partyId: data.partyId }, (l) => l.orderLineId as string);
      await tx.invoiceLine.deleteMany({ where: { docId: id } });
      await tx.invoiceLine.createMany({ data: lines.map((l) => ({ ...l, docId: id })) as Prisma.InvoiceLineCreateManyInput[] });
      await reattach(await tx.invoiceLine.findMany({ where: { docId: id, challanLineId: null } }));
      await this.serials.linkChallanSerials(tx, id);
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
    let released: ReceiptAllocatedEvent | null = null;
    let job: QueuedJob | null = null;
    const result = await this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      const order = await tx.order.findUniqueOrThrow({ where: { tenantId: u.tenantId, id: before.orderId }, select: { status: true } });
      await this.refuse(u, before, action, order.status as OrderStatus);
      const reason = dto.reason?.trim() || null;
      if ((action === 'reject' || action === 'cancel') && !reason) {
        throw new BadRequestException({ code: 'REASON_REQUIRED', message: `Give a reason to ${action} the invoice`, fieldErrors: [{ field: 'reason', message: 'Required' }] });
      }
      const now = new Date();
      let data: Prisma.InvoiceUncheckedUpdateManyInput;
      let auditAction = action.toUpperCase();
      const challanRule = async () => {
        const why = invoiceChallanRefusal((await this.settings(tx, u.tenantId)).challanRequiredBeforeInvoice && before.invoiceType !== 'GST_SERVICE', !!before.challanId);
        if (why) throw fail('CHALLAN_REQUIRED', why, 'challanId');
      };
      switch (action) {
        case 'submit': {
          await this.orderFor(tx, u, ctx, before.orderId);
          await challanRule();
          const first = await this.approvals.nextApprover(u.tenantId, INVOICE_DOC.docType, before.invoiceTotal.toString());
          data = { status: 'SB', enteredBy: u.userId, submittedAt: now, approvalStep: first?.step ?? null, approverIds: [], reason: null };
          break;
        }
        case 'approve': {
          const d = await this.approvals.approve(u, { docType: INVOICE_DOC.docType, docId: id, amount: before.invoiceTotal.toString(), entryUserId: before.enteredBy, atStep: before.approvalStep, approvedBy: before.approverIds }, tx);
          const approverIds = [...before.approverIds, u.userId];
          if (d.outcome !== 'APPROVED') { data = { approvalStep: d.nextStep, approverIds }; auditAction = 'NEXT_STEP'; break; }
          await this.orderFor(tx, u, ctx, before.orderId); // the hard stop still holds at issue
          await challanRule();
          const series = INVOICE_TYPES[before.invoiceType as InvoiceType].series;
          const docNo = await this.numbering.next({ tenantId: u.tenantId, branchId: before.branchId, fyCode: before.fyCode }, series, tx);
          if (docNo.length > GST_INVOICE_NO_MAX) throw fail('INVOICE_NO_TOO_LONG', `Invoice number ${docNo} is longer than ${GST_INVOICE_NO_MAX} characters: shorten the ${series} pattern in Settings`);
          // An invoice without a challan sends the goods itself, through its voucher type (SI goods, SSI service: no stock).
          if (!before.challanId) {
            const lines = await tx.invoiceLine.findMany({ where: { docId: id }, orderBy: { seq: 'asc' } });
            await this.stock.dispatch(tx, u, {
              branchId: before.branchId, fyCode: before.fyCode, txnDate: before.docDate, voucherCode: before.invoiceType === 'GST_SERVICE' ? VOUCHER.SERVICE_INVOICE : VOUCHER.INVOICE,
              docType: INVOICE_DOC.docType, docId: id, docNo, orderId: before.orderId,
              lines: lines.map((l) => ({ lineId: l.id, itemId: l.itemId, qty: num(l.qty), orderLineId: l.orderLineId, godownId: l.godownId, locationId: l.locationId })),
            });
          }
          data = { status: 'AU', docNo, authBy: u.userId, authAt: now, approverIds, reason: null };
          auditAction = 'ISSUE';
          break;
        }
        case 'reject':
          await this.approvals.assertCanReject(u, { docType: INVOICE_DOC.docType, docId: id, entryUserId: before.enteredBy });
          data = { status: 'RJ', reason }; break;
        case 'cancel':
          // Goods the invoice sent itself come back into stock; a challan's goods stay out with the challan.
          // The order's blocks it used up are blocked again (3a-2).
          if (before.status === 'AU') {
            await this.stock.reverse(tx, u, INVOICE_DOC.docType, id, `Invoice ${before.docNo} cancelled: ${reason}`);
            await this.stock.restoreBlocks(tx, u, INVOICE_DOC.docType, id, `Invoice ${before.docNo} cancelled: ${reason}`);
            // 4a: the sales voucher is reversed and the open item cancelled; its allocations go back to the receipts as advances.
            released = await this.openItems.reverseInvoice(tx, u, id, `Invoice ${before.docNo} cancelled: ${reason}`);
          }
          data = { status: 'CN', reason };
          break;
      }
      const res = await tx.invoice.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: before.status }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      if (action === 'cancel') {
        // An IRN is cancelled on the GST portal by a background job (refused after the portal's window); the serials go back.
        job = await this.einvoice.onCancel(tx, u, before);
        await this.serials.release(tx, u, 'invoice', id, `Invoice cancelled: ${reason}`);
      }
      await this.audit.log({
        tenantId: u.tenantId, userId: u.userId, action: auditAction, entity: INVOICE_DOC.docType, entityId: id,
        before: { status: before.status }, after: { status: data.status ?? before.status, ...(data.docNo ? { docNo: data.docNo } : {}), ...(data.approvalStep ? { approvalStep: data.approvalStep } : {}) }, reason: reason ?? undefined,
      }, tx);
      if (data.status === 'AU') {
        await this.moveOrder(tx, u, before.orderId, data.docNo as string);
        // E-invoice: queued in this transaction, sent to the GSP in the background after the commit.
        job = await this.einvoice.onIssued(tx, u, id);
        issued = { tenantId: u.tenantId, invoiceId: id, docNo: data.docNo as string, orderId: before.orderId, branchId: before.branchId, gstin: before.gstin, invoiceTotal: before.invoiceTotal.toFixed(2), issuedBy: u.userId };
      }
      return this.get(u, ctx, id, tx);
    });
    await this.einvoice.dispatch(job);
    if (issued) await this.events.emitAsync(INVOICE_ISSUED, issued);
    if (released) await this.events.emitAsync(RECEIPT_ALLOCATED, released);
    return job ? this.get(u, ctx, id) : result;
  }

  /** One click from an issued challan: a draft invoice with the challan's lines, transport and suggested type. */
  async createFromChallan(u: AuthUser, ctx: WorkContext, challanId: string) {
    const c = await this.challans.forInvoice(u, ctx, challanId);
    const src = await this.fromOrder(u, ctx, c.orderId as string);
    const fy = await this.prisma.financialYear.findFirst({ where: { tenantId: u.tenantId, code: ctx.fyCode } });
    const today = ymd(new Date());
    const docDate = today < ymd(c.docDate) || (fy && today > ymd(fy.endDate)) ? ymd(c.docDate) : today;
    const opt = (v: string | null) => v ?? undefined;
    return this.create(u, ctx, {
      orderId: c.orderId as string, challanId, invoiceType: src.suggestedType, docDate, shipToAddress: opt(c.shipToAddress), transporterName: opt(c.transporterName),
      vehicleNo: opt(c.vehicleNo), lrNo: opt(c.lrNo), lrDate: c.lrDate ? ymd(c.lrDate) : undefined, lines: c.lines.map((l) => ({ orderLineId: l.orderLineId as string, qty: num(l.qty) })),
    });
  }

  /** Records serial numbers on invoice lines not made from a challan (dis.serial.create); any status but cancelled. */
  async recordSerials(u: AuthUser, ctx: WorkContext, id: string, dto: SerialsDto) {
    return this.prisma.$transaction(async (tx) => {
      const inv = await this.load(tx, u, ctx, id);
      if (inv.status === 'CN') throw fail('INVALID_STATUS', 'Invoice is Cancelled: its serial numbers are released');
      const res = await tx.invoice.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion }, data: versionBump(u) });
      assertVersionMatched(res.count);
      const lines = await tx.invoiceLine.findMany({ where: { docId: id } });
      await this.serials.record(tx, u, { kind: 'invoice', id, docLabel: `invoice ${inv.docNo ?? '(draft)'}`, branchId: inv.branchId, fyCode: inv.fyCode, partyId: inv.partyId, lines }, dto.lines);
      // 5a: serials added to an issued invoice take their warranty from it at once.
      if (inv.status === 'AU') await this.serials.stampWarranty(tx, u.tenantId, id);
      return this.get(u, ctx, id, tx);
    });
  }

  /** After an issue: the order moves A to PE, and PE to E when every line is fully invoiced (allowed transitions only). */
  private async moveOrder(tx: Tx, u: AuthUser, orderId: string, invoiceNo: string) {
    const order = await tx.order.findUniqueOrThrow({ where: { tenantId: u.tenantId, id: orderId }, include: { lines: { select: { id: true, qty: true } } } });
    const issued = await this.invoicedQty(tx, order.lines.map((l) => l.id), undefined, true);
    const full = order.lines.every((l) => (issued.get(l.id) ?? 0) >= num(l.qty));
    let from = order.status as OrderStatus;
    for (const to of orderStatusAfterInvoice(from, full)) {
      await tx.order.update({ where: { tenantId: u.tenantId, id: orderId }, data: { status: to, ...versionBump(u) } });
      await this.audit.log({
        tenantId: u.tenantId, userId: u.userId, action: to === 'E' ? 'EXECUTE' : 'PART_EXECUTE', entity: ORDER_DOC.docType, entityId: orderId,
        before: { status: from }, after: { status: to }, reason: `Invoice ${invoiceNo} issued`,
      }, tx);
      from = to;
    }
  }
}
