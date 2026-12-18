import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Prisma } from '@prisma/client';
import {
  groupByVendor, indentLinePending, LIVE_PO_STATUSES, ORDERED_PO_STATUSES, PO_APPROVED, PO_DOC, PO_STATUS_LABEL, PoAction, poActionRefusal, poIndentQtyRefusal,
  poLineDueDate, poLineTax, PoStatus, PoTaxType, poTaxSummary, poTotals, round, vendorPriceOn,
} from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { PENDING_STATUSES, yearScope } from '../common/year-scope';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, paging } from '../common/list';
import { ExportColumn } from '../common/list-tools';
import { NumberingService } from '../numbering/numbering.service';
import { ApprovalService } from '../workflow/approval.service';
import { MasterApprovalService } from '../masters/master-approval';
import { VendorPriceService } from '../masters/vendor-price';
import { hsnRateOn, lineTaxCategory } from '../masters/gst-rates';
import { orderScope } from '../production/order-bom.service';
import { hidesCost } from '../stores/opening-stock.service';
import { fail } from './indent.service';
import type { ActDto, FromIndentsDto, PendingIndentQuery, PoDto, PoLinesQuery, PoListQuery, UpdatePoDto } from './purchase.dto';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const ymd = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const day = (d: string) => new Date(d.slice(0, 10));
const DOC = PO_DOC.docType;
const INDENT = 'pur.indent';

/** Raised after a purchase order's last approval commits (04 Events). */
export interface PoApprovedEvent {
  tenantId: string; poId: string; docNo: string; branchId: string; fyCode: string; vendorId: string; orderId: string | null; baseTotal: string; approvedBy: string;
  lines: { itemId: string; qty: string; indentLineId: string | null }[];
}

/** Header money a role hiding the purchase rate never sees, and line money. */
const HEADER_MONEY = ['subTotal', 'discountTotal', 'taxableTotal', 'nonTaxableTotal', 'cgstTotal', 'sgstTotal', 'igstTotal', 'taxTotal', 'grandTotal', 'baseTotal', 'taxSummary'];
const LINE_MONEY = ['rate', 'netRate', 'amount', 'cgstAmount', 'sgstAmount', 'igstAmount'];
const strip = (o: Record<string, unknown>, keys: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));

type LineData = Omit<Prisma.PurchaseOrderLineCreateManyInput, 'docId'>;

export interface PoLineRow {
  id: string; poId: string; docNo: string; docDate: string; status: string; statusLabel: string; vendorCode: string; vendorName: string;
  itemId: string; itemCode: string; itemName: string; uom: string; orderNo: string | null; indentNo: string | null;
  qty: number; grnQty: number; pending: number; dueDate: string | null; overdue: boolean; rate?: number; netRate?: number; amount?: number; currency?: string;
}

/**
 * Purchase Order ({T}/{B}/G/POI/{FY}/nnnn; 08 Purchase Order; 12 Stores "Store Purchase Order form"). Header: vendor
 * (an approved supplier) with its address and GSTIN, PO type, tax type, reference, required and delivery dates, QC type,
 * currency and rate, payment terms, the sales order and machine it serves, business terms. Lines: item, unit, the
 * approved indent line it orders, quantity, rate (default: the vendor price master, else the item's purchase rate),
 * discount, delivery days, and tax from the HSN rate in force on the PO date through the sales documents' shared line
 * tax (poLineTax). Numbered on saving; approval through the Approval Rules (pur.po, amount = grand total in INR,
 * maker-checker; above a limit it moves to the next step); reject and cancel need a reason; po.approved after the commit.
 * Indent quantities (pur_indent_line.po_qty: on live POs; po_auth_qty: on authorised ones) are kept in step in the same
 * transaction, so cancelling a PO gives its quantity back to the indent and the shortage list. Branch and year scope,
 * rowVersion, hidden purchase rate, audit in the same transaction.
 */
@Injectable()
export class PurchaseOrderService {
  constructor(
    private prisma: PrismaService, readonly audit: AuditService, private numbering: NumberingService, private approvals: ApprovalService,
    private masters: MasterApprovalService, private prices: VendorPriceService, private events: EventEmitter2,
  ) {}

  private where(u: AuthUser, ctx: WorkContext, extra: Prisma.PurchaseOrderWhereInput = {}): Prisma.PurchaseOrderWhereInput {
    return { tenantId: u.tenantId, branchId: ctx.branchId, ...yearScope(ctx, PENDING_STATUSES.purchase), ...extra };
  }

  /** Strips money for a role that hides the purchase rate. */
  private shape<T extends Record<string, unknown>>(u: AuthUser, row: T): T {
    if (!hidesCost(u)) return row;
    const out = strip(row, HEADER_MONEY);
    if (Array.isArray(row.lines)) out.lines = (row.lines as Record<string, unknown>[]).map((l) => strip(l, LINE_MONEY));
    return out as T;
  }

  private async names(db: Db, tenantId: string, ids: (string | null)[]) {
    const list = [...new Set(ids.filter(Boolean))] as string[];
    const users = list.length ? await db.user.findMany({ where: { tenantId, id: { in: list } }, select: { id: true, fullName: true } }) : [];
    return (id: string | null) => users.find((x) => x.id === id)?.fullName ?? null;
  }

  async list(u: AuthUser, ctx: WorkContext, q: PoListQuery) {
    const p = paging(q);
    const text = q.q?.trim();
    const where = this.where(u, ctx, {
      ...(q.status ? { status: q.status } : {}), ...(q.vendorId ? { vendorId: q.vendorId } : {}), ...(q.orderId ? { orderId: q.orderId } : {}),
      ...(text ? { OR: [
        { docNo: { contains: text, mode: 'insensitive' } }, { refNo: { contains: text, mode: 'insensitive' } }, { machineDetails: { contains: text, mode: 'insensitive' } },
        { vendor: { name: { contains: text, mode: 'insensitive' } } }, { order: { docNo: { contains: text, mode: 'insensitive' } } },
        { lines: { some: { item: { OR: [{ code: { contains: text, mode: 'insensitive' } }, { name: { contains: text, mode: 'insensitive' } }] } } } },
      ] } : {}),
    });
    const [items, total] = await Promise.all([
      this.prisma.purchaseOrder.findMany({
        where, orderBy: q.status === 'SB' ? [{ submittedAt: 'asc' }] : [{ docDate: 'desc' }, { docNo: 'desc' }], take: p.take, skip: p.skip,
        include: { vendor: { select: { id: true, code: true, name: true } }, order: { select: { id: true, docNo: true } }, _count: { select: { lines: true } } },
      }),
      this.prisma.purchaseOrder.count({ where }),
    ]);
    const name = await this.names(this.prisma, u.tenantId, items.flatMap((r) => [r.enteredBy, r.authBy, r.createdBy]));
    const out = [];
    for (const r of items) {
      // Pending Authorisation: the role the PO waits for at its step.
      let waitingFor: string | null = null;
      if (r.status === 'SB') waitingFor = (await this.approvals.chain(u.tenantId, DOC, r.baseTotal)).find((s) => s.step === r.approvalStep)?.roleName ?? null;
      out.push(this.shape(u, { ...r, terms: undefined, enteredByName: name(r.enteredBy ?? r.createdBy), authByName: name(r.authBy), waitingFor }));
    }
    return listPage(out, total, p);
  }

  private async load(db: Db, u: AuthUser, ctx: WorkContext, id: string) {
    const row = await db.purchaseOrder.findFirst({ where: { id, ...this.where(u, ctx) } });
    if (!row) throw new NotFoundException('Purchase order not found');
    return row;
  }

  async get(u: AuthUser, ctx: WorkContext, id: string, db: Db = this.prisma) {
    await this.load(db, u, ctx, id);
    const row = await db.purchaseOrder.findFirstOrThrow({
      where: { id, ...this.where(u, ctx) },
      include: {
        branch: { select: { id: true, code: true, name: true } }, vendor: { select: { id: true, code: true, name: true, gstin: true } },
        currency: { select: { id: true, code: true } }, paymentTerm: { select: { id: true, code: true, name: true } },
        order: { select: { id: true, docNo: true, party: { select: { name: true } } } },
        lines: {
          orderBy: { seq: 'asc' },
          include: {
            item: { select: { id: true, code: true, name: true } }, uom: { select: { id: true, code: true } }, hsn: { select: { id: true, code: true } },
            indentLine: { select: { id: true, seq: true, qty: true, poQty: true, doc: { select: { id: true, docNo: true } } } },
          },
        },
      },
    });
    const name = await this.names(db, u.tenantId, [row.enteredBy, row.authBy, row.createdBy, row.cancelledBy]);
    const taxSummary = poTaxSummary(row.lines.map((l) => ({ qty: num(l.qty), rate: num(l.rate), discPct: num(l.discPct), gstRate: num(l.gstRate), taxCategory: l.taxCategory })), row.intraState, row.taxType as PoTaxType);
    const waitingFor = row.status === 'SB' ? (await this.approvals.chain(u.tenantId, DOC, row.baseTotal, db)).find((s) => s.step === row.approvalStep)?.roleName ?? null : null;
    return this.shape(u, {
      ...row, taxSummary, waitingFor, received: row.lines.some((l) => num(l.grnQty) > 0),
      enteredByName: name(row.enteredBy), authByName: name(row.authBy), createdByName: name(row.createdBy), cancelledByName: name(row.cancelledBy),
    });
  }

  // ---------------------------------------------------------------- checks and lines

  private async checkYear(tx: Tx, tenantId: string, fyCode: string, docDate: Date) {
    const fy = await tx.financialYear.findFirst({ where: { tenantId, code: fyCode } });
    if (fy && (docDate < fy.startDate || docDate > fy.endDate)) throw fail('DATE_OUTSIDE_YEAR', `The date must be in the financial year ${fy.code}`, 'docDate');
  }

  /** One lock per branch for indent quantities on POs: two saves cannot both take the same indent line. */
  private lock(tx: Tx, tenantId: string, branchId: string) {
    return tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`po-indent:${tenantId}:${branchId}`}))`;
  }

  /**
   * Checks a PO and works out its header and lines: an approved supplier, approved items, the currency and its rate,
   * the payment term, the sales order (in the user's scope), the GST rate of each line's HSN code on the PO date (Tax
   * type GST), the default rate (vendor price master, else the item's purchase rate; always for a role hiding rates),
   * and the indent-to-PO quantity rule for lines taken from approved indents.
   */
  private async prepare(tx: Tx, u: AuthUser, ctx: WorkContext, dto: PoDto, poId?: string) {
    const { tenantId } = u;
    const docDate = day(dto.docDate);
    await this.checkYear(tx, tenantId, ctx.fyCode, docDate);
    await this.masters.assertUsable(tx, 'party', tenantId, dto.vendorId);
    const vendor = await tx.party.findFirstOrThrow({ where: { tenantId: u.tenantId, id: dto.vendorId }, select: { type: true, stateId: true, gstin: true } });
    if (vendor.type === 'CUSTOMER') throw fail('PARTY_NOT_VENDOR', 'The party is a customer only: purchase orders go to suppliers', 'vendorId');
    const taxType = (dto.taxType ?? 'GST') as PoTaxType;
    const branch = await tx.branch.findFirstOrThrow({ where: { tenantId: u.tenantId, id: ctx.branchId }, select: { stateId: true, code: true } });
    if (taxType === 'GST') {
      if (!vendor.stateId) throw fail('PARTY_STATE_REQUIRED', 'The vendor has no state (or GSTIN): it decides CGST and SGST or IGST. Add it in Party Master', 'vendorId');
      if (!branch.stateId) throw fail('BRANCH_STATE_REQUIRED', `Branch ${branch.code} has no state: add it in Branches`);
    }
    const intraState = !vendor.stateId || !branch.stateId || vendor.stateId === branch.stateId;
    let currencyId: string | null = null;
    let currencyRate = 1;
    if (dto.currencyId) {
      const c = await tx.currency.findFirst({ where: { id: dto.currencyId, tenantId, isActive: true }, select: { code: true, rateToInr: true } });
      if (!c) throw new NotFoundException('Currency not found');
      if (c.code !== 'INR') {
        currencyId = dto.currencyId;
        currencyRate = dto.currencyRate ?? num(c.rateToInr);
        if (!(currencyRate > 0)) throw fail('CURRENCY_RATE_REQUIRED', `Give the rate of ${c.code} to INR (or set it in Currency Master)`, 'currencyRate');
      }
    }
    if (dto.paymentTermId && !(await tx.paymentTerm.count({ where: { id: dto.paymentTermId, tenantId, isActive: true } }))) throw new NotFoundException('Payment term not found');
    if (dto.orderId && !(await tx.order.count({ where: { id: dto.orderId, ...(await orderScope(tx, u, ctx)) } }))) throw new NotFoundException('Order not found');
    const deliveryDate = dto.deliveryDate ? day(dto.deliveryDate) : null;
    const requiredDate = dto.requiredDate ? day(dto.requiredDate) : null;
    if (deliveryDate && deliveryDate < docDate) throw fail('INVALID_DATES', 'The delivery date must be on or after the PO date', 'deliveryDate');

    const hide = hidesCost(u);
    const lines: LineData[] = [];
    for (const [i, l] of dto.lines.entries()) {
      await this.masters.assertUsable(tx, 'item', tenantId, l.itemId);
      const item = await tx.item.findFirstOrThrow({ where: { id: l.itemId, tenantId }, select: { code: true, uomId: true, hsnId: true, purchaseRate: true, taxCategory: true } });
      let gstRate = 0;
      let taxCategory = 'NON_GST';
      if (taxType === 'GST') {
        if (!item.hsnId) throw fail('ITEM_HSN_REQUIRED', `Item ${item.code} has no HSN/SAC code, so its GST rate is unknown: add it in Item Master`, `lines.${i}.itemId`);
        gstRate = num((await hsnRateOn(tx, tenantId, item.hsnId, dto.docDate)).tax.rate);
        taxCategory = await lineTaxCategory(tx, tenantId, item.hsnId, item.taxCategory);
      }
      const price = await this.prices.best(tx, tenantId, { itemId: l.itemId, vendorId: dto.vendorId, on: dto.docDate, qty: l.qty, currencyId });
      const typed = hide ? undefined : l.rate;
      const rate = typed ?? price?.rate ?? (currencyId ? 0 : num(item.purchaseRate));
      const t = poLineTax({ qty: l.qty, rate, discPct: l.discPct ?? 0, gstRate, taxCategory }, intraState, taxType);
      lines.push({
        tenantId, seq: i + 1, itemId: l.itemId, uomId: item.uomId, hsnId: item.hsnId, indentLineId: l.indentLineId ?? null,
        vendorPriceId: price && price.rate === rate ? price.id : null, qty: l.qty, rate, discPct: l.discPct ?? 0, netRate: t.rate, amount: t.amount,
        gstRate: t.gstRate, taxCategory: t.taxCategory, cgstAmount: t.cgstAmount, sgstAmount: t.sgstAmount, igstAmount: t.igstAmount,
        deliveryDays: l.deliveryDays ?? null, dueDate: (() => { const d = poLineDueDate(dto.docDate, l.deliveryDays, dto.deliveryDate, dto.requiredDate); return d ? day(d) : null; })(),
        remarks: l.remarks?.trim() || null, createdBy: u.userId, updatedBy: u.userId,
      });
    }
    await this.checkIndentQty(tx, u, ctx, lines, poId);
    const totals = poTotals(lines.map((l) => ({ qty: num(l.qty), rate: num(l.rate), discPct: num(l.discPct), gstRate: num(l.gstRate), taxCategory: l.taxCategory })), intraState, taxType, currencyRate);
    const header = {
      docDate, vendorId: dto.vendorId, vendorAddress: dto.vendorAddress?.trim() || null, vendorGstin: vendor.gstin ?? null, poType: dto.poType ?? 'GENERAL', taxType, intraState,
      refNo: dto.refNo?.trim() || null, refDate: dto.refDate ? day(dto.refDate) : null, requiredDate, deliveryDate, qcType: dto.qcType ?? 'OWN',
      currencyId, currencyRate, paymentTermId: dto.paymentTermId ?? null, orderId: dto.orderId ?? null, machineDetails: dto.machineDetails?.trim() || null,
      terms: (dto.terms ?? []).map((x) => ({ head: x.head.trim(), text: x.text.trim() })).filter((x) => x.head || x.text) as Prisma.InputJsonValue,
      remarks: dto.remarks?.trim() || null, ...totals,
    };
    return { header, lines };
  }

  /**
   * The indent-to-PO rule (poIndentQtyRefusal), under the branch's lock: each indent line named must be of an authorised
   * indent of this branch, of the same item, and the lines of this PO may together take at most what other live POs
   * (not cancelled) do not already hold. Partial quantities are allowed.
   */
  private async checkIndentQty(tx: Tx, u: AuthUser, ctx: WorkContext, lines: LineData[], poId?: string) {
    const want = new Map<string, { qty: number; itemIds: Set<string>; seq: number }>();
    for (const l of lines) {
      if (!l.indentLineId) continue;
      const w = want.get(l.indentLineId) ?? { qty: 0, itemIds: new Set<string>(), seq: l.seq };
      w.qty = round(w.qty + num(l.qty), 4);
      w.itemIds.add(l.itemId);
      want.set(l.indentLineId, w);
    }
    if (!want.size) return;
    await this.lock(tx, u.tenantId, ctx.branchId);
    for (const [indentLineId, w] of want) {
      const il = await tx.indentLine.findFirst({ where: { id: indentLineId, tenantId: u.tenantId, doc: { branchId: ctx.branchId } }, select: { itemId: true, qty: true, doc: { select: { docNo: true, status: true } }, item: { select: { code: true } } } });
      if (!il) throw new NotFoundException('Indent line not found');
      const other = await tx.purchaseOrderLine.aggregate({ where: { indentLineId, doc: { status: { in: [...LIVE_PO_STATUSES] }, ...(poId ? { id: { not: poId } } : {}) } }, _sum: { qty: true } });
      const sameItem = w.itemIds.size === 1 && w.itemIds.has(il.itemId);
      const why = poIndentQtyRefusal({ requested: w.qty, indentQty: num(il.qty), onOtherPos: num(other._sum.qty), indentStatus: il.doc.status, sameItem });
      if (why) {
        const code = il.doc.status !== 'AU' ? 'INDENT_NOT_AUTHORISED' : !sameItem ? 'ITEM_NOT_ON_INDENT' : 'QTY_ABOVE_INDENT';
        await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'DUPLICATE_REFUSED', entity: DOC, entityId: poId, after: { indentLineId, qty: w.qty }, reason: why });
        throw fail(code, `Line ${w.seq} (${il.item.code}, indent ${il.doc.docNo}): ${why}`, `lines.${w.seq - 1}.qty`);
      }
    }
  }

  /**
   * Keeps the indent lines in step with the POs that order them, in the PO's transaction: po_qty = quantity on live POs,
   * po_auth_qty = quantity on authorised or closed POs. An authorised indent whose every line is fully on authorised POs
   * is closed (CL); a closed one whose PO is cancelled opens again (AU). Each indent status change is audited.
   */
  private async syncIndents(tx: Tx, u: AuthUser, indentLineIds: (string | null | undefined)[]) {
    const ids = [...new Set(indentLineIds.filter(Boolean))] as string[];
    if (!ids.length) return;
    const indentIds = new Set<string>();
    for (const id of ids) {
      const [live, auth] = await Promise.all([
        tx.purchaseOrderLine.aggregate({ where: { indentLineId: id, doc: { status: { in: [...LIVE_PO_STATUSES] } } }, _sum: { qty: true } }),
        tx.purchaseOrderLine.aggregate({ where: { indentLineId: id, doc: { status: { in: [...ORDERED_PO_STATUSES] } } }, _sum: { qty: true } }),
      ]);
      const line = await tx.indentLine.update({ where: { tenantId: u.tenantId, id }, data: { poQty: num(live._sum.qty), poAuthQty: num(auth._sum.qty), updatedBy: u.userId }, select: { docId: true } });
      indentIds.add(line.docId);
    }
    for (const indentId of indentIds) {
      const indent = await tx.indent.findUniqueOrThrow({ where: { tenantId: u.tenantId, id: indentId }, select: { status: true, lines: { select: { qty: true, poAuthQty: true } } } });
      const full = indent.lines.every((l) => num(l.poAuthQty) >= num(l.qty));
      const to = indent.status === 'AU' && full ? 'CL' : indent.status === 'CL' && !full ? 'AU' : null;
      if (!to) continue;
      await tx.indent.update({ where: { tenantId: u.tenantId, id: indentId }, data: { status: to, rowVersion: { increment: 1 }, updatedBy: u.userId } });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: to === 'CL' ? 'CLOSE' : 'REOPEN', entity: INDENT, entityId: indentId, before: { status: indent.status }, after: { status: to }, reason: to === 'CL' ? 'fully on authorised purchase orders' : 'a purchase order was cancelled' }, tx);
    }
  }

  private auditLines(u: AuthUser, lines: LineData[]) {
    return hidesCost(u) ? lines.map((l) => strip(l as Record<string, unknown>, LINE_MONEY)) : lines;
  }

  /** Creates a draft PO in a transaction: numbered from the POI series of the branch, lines checked, indents kept in step, audited. */
  private async createIn(tx: Tx, u: AuthUser, ctx: WorkContext, dto: PoDto) {
    const { header, lines } = await this.prepare(tx, u, ctx, dto);
    const docNo = await this.numbering.next({ tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode }, PO_DOC.series, tx);
    const row = await tx.purchaseOrder.create({ data: { ...header, tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, docNo, status: 'DR', createdBy: u.userId, updatedBy: u.userId } });
    await tx.purchaseOrderLine.createMany({ data: lines.map((l) => ({ ...l, docId: row.id })) });
    await this.syncIndents(tx, u, lines.map((l) => l.indentLineId));
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: DOC, entityId: row.id, after: { docNo, ...(hidesCost(u) ? strip(header, HEADER_MONEY) : header), lines: this.auditLines(u, lines) } }, tx);
    return row;
  }

  create(u: AuthUser, ctx: WorkContext, dto: PoDto) {
    return this.prisma.$transaction(async (tx) => this.get(u, ctx, (await this.createIn(tx, u, ctx, dto)).id, tx));
  }

  private async refuse(u: AuthUser, row: { id: string; status: string }, action: PoAction, received = false) {
    const why = poActionRefusal(row.status as PoStatus, action, { received });
    if (!why) return;
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'STATUS_REFUSED', entity: DOC, entityId: row.id, before: { status: row.status }, after: { action }, reason: why });
    throw fail('INVALID_STATUS', why);
  }

  /** Changes a draft or rejected PO (back to draft); the indent lines it held and now holds are kept in step. */
  update(u: AuthUser, ctx: WorkContext, id: string, { rowVersion, ...dto }: UpdatePoDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, 'edit');
      const { header, lines } = await this.prepare(tx, u, ctx, dto, id);
      const res = await tx.purchaseOrder.updateMany({
        where: { id, tenantId: u.tenantId, rowVersion, status: before.status },
        data: { ...header, status: 'DR', approvalStep: null, approverIds: [], ...versionBump(u) },
      });
      assertVersionMatched(res.count);
      const old = await tx.purchaseOrderLine.findMany({ where: { docId: id }, select: { indentLineId: true } });
      await tx.purchaseOrderLine.deleteMany({ where: { docId: id } });
      await tx.purchaseOrderLine.createMany({ data: lines.map((l) => ({ ...l, docId: id })) });
      await this.syncIndents(tx, u, [...old.map((l) => l.indentLineId), ...lines.map((l) => l.indentLineId)]);
      await this.audit.log({
        tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: DOC, entityId: id,
        before: this.shape(u, before as never), after: { ...(hidesCost(u) ? strip(header, HEADER_MONEY) : header), status: 'DR', lines: this.auditLines(u, lines) },
      }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /** Submit, approve (Approval Rules, amount bands), reject and cancel (with a reason). po.approved goes out after the commit. */
  async act(u: AuthUser, ctx: WorkContext, id: string, action: Exclude<PoAction, 'edit'>, dto: ActDto) {
    let approved: PoApprovedEvent | null = null;
    const result = await this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      const lines = await tx.purchaseOrderLine.findMany({ where: { docId: id }, orderBy: { seq: 'asc' } });
      await this.refuse(u, before, action, lines.some((l) => num(l.grnQty) > 0));
      const reason = dto.reason?.trim() || null;
      if ((action === 'reject' || action === 'cancel') && !reason) {
        throw new BadRequestException({ code: 'REASON_REQUIRED', message: `Give a reason to ${action} the purchase order`, fieldErrors: [{ field: 'reason', message: 'Required' }] });
      }
      const now = new Date();
      let data: Prisma.PurchaseOrderUncheckedUpdateManyInput;
      let auditAction = action.toUpperCase();
      let sync = false;
      switch (action) {
        case 'submit': {
          await this.masters.assertUsable(tx, 'party', u.tenantId, before.vendorId);
          for (const l of lines) await this.masters.assertUsable(tx, 'item', u.tenantId, l.itemId);
          const first = await this.approvals.nextApprover(u.tenantId, DOC, before.baseTotal.toString());
          data = { status: 'SB', enteredBy: u.userId, submittedAt: now, approvalStep: first?.step ?? null, approverIds: [], reason: null };
          break;
        }
        case 'approve': {
          await this.masters.assertUsable(tx, 'party', u.tenantId, before.vendorId);
          for (const l of lines) await this.masters.assertUsable(tx, 'item', u.tenantId, l.itemId);
          const d = await this.approvals.approve(u, { docType: DOC, docId: id, amount: before.baseTotal.toString(), entryUserId: before.enteredBy, atStep: before.approvalStep, approvedBy: before.approverIds }, tx);
          const approverIds = [...before.approverIds, u.userId];
          if (d.outcome !== 'APPROVED') { data = { approvalStep: d.nextStep, approverIds }; auditAction = 'NEXT_STEP'; break; }
          data = { status: 'AU', authBy: u.userId, authAt: now, approverIds, reason: null };
          auditAction = 'AUTHORISE';
          sync = true;
          approved = {
            tenantId: u.tenantId, poId: id, docNo: before.docNo, branchId: before.branchId, fyCode: before.fyCode, vendorId: before.vendorId, orderId: before.orderId,
            baseTotal: before.baseTotal.toString(), approvedBy: u.userId, lines: lines.map((l) => ({ itemId: l.itemId, qty: l.qty.toString(), indentLineId: l.indentLineId })),
          };
          break;
        }
        case 'reject':
          if (before.enteredBy === u.userId) {
            await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'REJECT_REFUSED', entity: DOC, entityId: id, reason: 'maker cannot reject own document' });
            throw new ForbiddenException({ code: 'MAKER_CHECKER', message: 'You submitted this purchase order, so another user must reject it' });
          }
          data = { status: 'RJ', reason };
          break;
        case 'cancel':
          // Its quantity goes back to the indents (no longer on a PO) and the shortage list (no longer on order).
          if (lines.some((l) => l.indentLineId)) await this.lock(tx, u.tenantId, before.branchId);
          data = { status: 'CN', reason, cancelledBy: u.userId, cancelledAt: now };
          sync = true;
          break;
      }
      const res = await tx.purchaseOrder.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: before.status }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      if (sync) await this.syncIndents(tx, u, lines.map((l) => l.indentLineId));
      await this.audit.log({
        tenantId: u.tenantId, userId: u.userId, action: auditAction, entity: DOC, entityId: id,
        before: { status: before.status }, after: { status: data.status ?? before.status, ...(data.approvalStep ? { approvalStep: data.approvalStep } : {}) }, reason: reason ?? undefined,
      }, tx);
      return this.get(u, ctx, id, tx);
    });
    if (approved) await this.events.emitAsync(PO_APPROVED, approved);
    return result;
  }

  // ---------------------------------------------------------------- pending indents

  /**
   * Pending indents: lines of authorised indents of the branch not yet fully on a PO, with what is left, the order they
   * serve, and the vendor the price master suggests (the best approved price valid on the date for that quantity; the
   * rate unless hidden). With vendorId, each line also shows that vendor's price. Indents of any year of the branch.
   */
  async pendingRows(u: AuthUser, ctx: WorkContext, q: PendingIndentQuery) {
    const on = (q.on ?? new Date().toISOString()).slice(0, 10);
    const text = q.q?.trim();
    const lines = await this.prisma.indentLine.findMany({
      where: {
        tenantId: u.tenantId, doc: { branchId: ctx.branchId, status: 'AU', ...(q.orderId ? { orderId: q.orderId } : {}) }, ...(q.itemId ? { itemId: q.itemId } : {}),
        ...(text ? { OR: [{ item: { code: { contains: text, mode: 'insensitive' } } }, { item: { name: { contains: text, mode: 'insensitive' } } }, { doc: { docNo: { contains: text, mode: 'insensitive' } } }] } : {}),
      },
      include: { item: { select: { code: true, name: true } }, uom: { select: { code: true } }, doc: { select: { id: true, docNo: true, docDate: true, orderId: true, order: { select: { docNo: true } } } } },
      orderBy: [{ doc: { docDate: 'asc' } }, { doc: { docNo: 'asc' } }, { seq: 'asc' }],
    });
    const open = lines.filter((l) => indentLinePending(num(l.qty), num(l.poQty)) > 0);
    const prices = await this.prices.candidates(this.prisma, u.tenantId, [...new Set(open.map((l) => l.itemId))], on);
    const hide = hidesCost(u);
    return open.map((l) => {
      const pending = indentLinePending(num(l.qty), num(l.poQty));
      const best = vendorPriceOn(prices, { itemId: l.itemId, on, qty: pending });
      const mine = q.vendorId ? vendorPriceOn(prices, { itemId: l.itemId, vendorId: q.vendorId, on, qty: pending }) : null;
      return {
        indentLineId: l.id, indentId: l.doc.id, indentNo: l.doc.docNo, indentDate: ymd(l.doc.docDate), orderId: l.source === 'MIN_STOCK' ? null : l.doc.orderId,
        orderNo: l.source === 'MIN_STOCK' ? null : l.doc.order?.docNo ?? null, itemId: l.itemId, itemCode: l.item.code, itemName: l.item.name, uom: l.uom.code,
        source: l.source, qty: num(l.qty), poQty: num(l.poQty), pending, requiredDate: ymd(l.requiredDate),
        suggestedVendorId: best?.vendorId ?? null, suggestedVendorName: best?.vendorName ?? null, ...(hide ? {} : { suggestedRate: best?.rate ?? null }),
        ...(q.vendorId ? { vendorPriceId: mine?.id ?? null, ...(hide ? {} : { vendorRate: mine?.rate ?? null }) } : {}),
      };
    });
  }

  async pending(u: AuthUser, ctx: WorkContext, q: PendingIndentQuery) {
    const p = paging(q);
    const all = await this.pendingRows(u, ctx, q);
    return listPage(all.slice(p.skip, p.skip + p.take), all.length, p);
  }

  /**
   * Draft POs from pending indent lines (06 "Indent to PO": approved indents group by vendor into draft POs): each line
   * goes to the vendor the user chose for it, else the one the vendor price master suggests; one draft PO per vendor.
   * Quantity: what is left on the line, or less (partial). The rules of a PO save apply to each.
   */
  async fromIndents(u: AuthUser, ctx: WorkContext, dto: FromIndentsDto) {
    const today = new Date().toISOString().slice(0, 10);
    return this.prisma.$transaction(async (tx) => {
      const fy = await tx.financialYear.findFirst({ where: { tenantId: u.tenantId, code: ctx.fyCode } });
      const docDate = dto.docDate?.slice(0, 10) ?? (fy && today < ymd(fy.startDate)! ? ymd(fy.startDate)! : fy && today > ymd(fy.endDate)! ? ymd(fy.endDate)! : today);
      const picked = [];
      for (const p of dto.lines) {
        const il = await tx.indentLine.findFirst({
          where: { id: p.indentLineId, tenantId: u.tenantId, doc: { branchId: ctx.branchId } },
          select: { id: true, itemId: true, qty: true, poQty: true, source: true, item: { select: { code: true } }, doc: { select: { status: true, orderId: true } } },
        });
        if (!il) throw new NotFoundException('Indent line not found');
        if (il.doc.status !== 'AU') throw fail('INDENT_NOT_AUTHORISED', `${il.item.code}: only an authorised indent is put on a purchase order`);
        const qty = p.qty ?? indentLinePending(num(il.qty), num(il.poQty));
        if (!(qty > 0)) throw fail('QTY_ABOVE_INDENT', `${il.item.code}: nothing is left on this indent line to order`);
        const best = p.vendorId ? null : await this.prices.best(tx, u.tenantId, { itemId: il.itemId, on: docDate, qty });
        picked.push({ ...il, qty, chosenVendorId: p.vendorId ?? null, suggestedVendorId: best?.vendorId ?? null });
      }
      const { groups, missing } = groupByVendor(picked);
      if (missing.length) throw fail('VENDOR_REQUIRED', `No approved vendor price for ${missing.map((m) => m.item.code).join(', ')}: choose the vendor for these lines`);
      const made: { id: string; docNo: string; vendorId: string }[] = [];
      for (const [vendorId, ls] of groups) {
        const orders = [...new Set(ls.map((l) => (l.source === 'MIN_STOCK' ? null : l.doc.orderId)))];
        const row = await this.createIn(tx, u, ctx, {
          docDate, vendorId, qcType: dto.qcType, taxType: dto.taxType, orderId: orders.length === 1 ? orders[0] : null,
          lines: ls.map((l) => ({ itemId: l.itemId, indentLineId: l.id, qty: l.qty })),
        });
        made.push({ id: row.id, docNo: row.docNo, vendorId });
      }
      return { orders: made };
    });
  }

  // ---------------------------------------------------------------- Purchase Lines View

  /** PO lines of the branch and year: ordered, received, pending, due date (overdue when past it and still pending). */
  async lineRows(u: AuthUser, ctx: WorkContext, q: PoLinesQuery, take = 10001): Promise<PoLineRow[]> {
    const text = q.q?.trim();
    const today = new Date().toISOString().slice(0, 10);
    const rows = await this.prisma.purchaseOrderLine.findMany({
      where: {
        tenantId: u.tenantId, ...(q.itemId ? { itemId: q.itemId } : {}),
        doc: {
          branchId: ctx.branchId, ...yearScope(ctx, PENDING_STATUSES.purchase), ...(q.status ? { status: q.status } : {}), ...(q.vendorId ? { vendorId: q.vendorId } : {}), ...(q.orderId ? { orderId: q.orderId } : {}),
          ...(q.from || q.to ? { docDate: { ...(q.from ? { gte: day(q.from) } : {}), ...(q.to ? { lte: day(q.to) } : {}) } } : {}),
        },
        ...(text ? { OR: [{ item: { code: { contains: text, mode: 'insensitive' } } }, { item: { name: { contains: text, mode: 'insensitive' } } }, { doc: { docNo: { contains: text, mode: 'insensitive' } } }, { doc: { vendor: { name: { contains: text, mode: 'insensitive' } } } }] } : {}),
      },
      include: {
        item: { select: { code: true, name: true } }, uom: { select: { code: true } }, indentLine: { select: { doc: { select: { docNo: true } } } },
        doc: { select: { id: true, docNo: true, docDate: true, status: true, vendor: { select: { code: true, name: true } }, currency: { select: { code: true } }, order: { select: { docNo: true } } } },
      },
      orderBy: [{ doc: { docDate: 'desc' } }, { doc: { docNo: 'desc' } }, { seq: 'asc' }],
      take,
    });
    const hide = hidesCost(u);
    let out = rows.map((l): PoLineRow => {
      const live = l.doc.status !== 'CN' && l.doc.status !== 'CL';
      const pending = live ? Math.max(0, round(num(l.qty) - num(l.grnQty), 4)) : 0;
      const due = ymd(l.dueDate);
      return {
        id: l.id, poId: l.doc.id, docNo: l.doc.docNo, docDate: ymd(l.doc.docDate)!, status: l.doc.status, statusLabel: PO_STATUS_LABEL[l.doc.status as PoStatus],
        vendorCode: l.doc.vendor.code, vendorName: l.doc.vendor.name, itemId: l.itemId, itemCode: l.item.code, itemName: l.item.name, uom: l.uom.code,
        orderNo: l.doc.order?.docNo ?? null, indentNo: l.indentLine?.doc.docNo ?? null, qty: num(l.qty), grnQty: num(l.grnQty), pending, dueDate: due,
        overdue: l.doc.status === 'AU' && pending > 0 && !!due && due < today,
        ...(hide ? {} : { rate: num(l.rate), netRate: num(l.netRate), amount: num(l.amount), currency: l.doc.currency?.code ?? 'INR' }),
      };
    });
    if (q.pendingOnly === 'true') out = out.filter((r) => r.pending > 0);
    if (q.overdue === 'true') out = out.filter((r) => r.overdue);
    return out;
  }

  async lines(u: AuthUser, ctx: WorkContext, q: PoLinesQuery) {
    const p = paging(q);
    const all = await this.lineRows(u, ctx, q);
    return { ...listPage(all.slice(p.skip, p.skip + p.take), all.length, p), summary: { ordered: round(all.reduce((s, r) => s + r.qty, 0), 4), received: round(all.reduce((s, r) => s + r.grnQty, 0), 4), pending: round(all.reduce((s, r) => s + r.pending, 0), 4), overdue: all.filter((r) => r.overdue).length } };
  }

  lineColumns(u: AuthUser): ExportColumn<PoLineRow>[] {
    const cols: ExportColumn<PoLineRow>[] = [
      { header: 'PO number', field: 'docNo' }, { header: 'PO date', field: 'docDate' }, { header: 'Status', field: 'statusLabel' }, { header: 'Vendor', field: 'vendorName' },
      { header: 'Item code', field: 'itemCode' }, { header: 'Item', field: 'itemName' }, { header: 'UOM', field: 'uom' }, { header: 'Order', field: 'orderNo' }, { header: 'Indent', field: 'indentNo' },
      { header: 'Ordered', field: 'qty' }, { header: 'Received', field: 'grnQty' }, { header: 'Pending', field: 'pending' }, { header: 'Delivery date', field: 'dueDate' },
      { header: 'Overdue', field: 'overdue', value: (r) => (r.overdue ? 'Yes' : '') },
    ];
    return hidesCost(u) ? cols : [...cols, { header: 'Rate', field: 'rate' }, { header: 'Net rate', field: 'netRate' }, { header: 'Amount', field: 'amount' }];
  }
}
