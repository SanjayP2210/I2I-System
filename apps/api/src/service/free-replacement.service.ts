import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  FR_STATUS_LABEL, FR_TYPES, frCancelRefusal, frQtyRefusal, FREE_REPLACEMENT_DOC, FrStatus, FrType, frWarrantyRefusal, WarrantyStatus, warrantyStatus,
} from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { refuseAudited } from '../common/refusal';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, paging } from '../common/list';
import { ExportColumn } from '../common/list-tools';
import { NumberingService } from '../numbering/numbering.service';
import { ApprovalService } from '../workflow/approval.service';
import { MasterApprovalService } from '../masters/master-approval';
import { FlowAction, refuseStatus, runFlow } from '../accounts/doc-flow';
import { AfterSalesSource } from './aftersales-source.service';
import { assertBranchUser, assertInYear, dateRange, Db, fail, num, r2, Tx, userNames, waitingFor, ymd } from './ser-docs';
import type { FreeReplacementDto, FreeReplacementListQuery, UpdateFreeReplacementDto } from './aftersales.dto';
import type { ServiceActDto } from './service.dto';

const { docType: DOC, label: LABEL } = FREE_REPLACEMENT_DOC;
const INCLUDE = {
  party: { select: { id: true, code: true, name: true } },
  invoice: { select: { id: true, docNo: true, docDate: true } },
  order: { select: { id: true, docNo: true, status: true } },
  serviceRequest: { select: { id: true, docNo: true } },
} as const;

export interface FreeReplacementRow {
  id: string; docNo: string; docDate: Date; invoiceNo: string | null; partyName: string; typeLabel: string; items: string; totalValue: number; orderNo: string | null; remarks: string | null; statusLabel: string;
}

/**
 * Free Replacement Request (5b, /service/free-replacements; 06 "Free replacement"; 08; 12 Sales 5.1): goods replaced
 * free under warranty, or supplied free of cost, against an issued invoice of the customer. Warranty is checked from
 * the serial register (or the invoice date, for goods without a serial) when it is saved, submitted and approved.
 * Numbered from the FR series of the branch on saving; approved through the Approval Rules on the value of the goods
 * (maker-checker); the last approval makes the free-replacement order (PR_FR) in the same transaction, which is
 * invoiced on the FOC series with no payment step. Branch and year scope, rowVersion, audited, approved masters only.
 */
@Injectable()
export class FreeReplacementService {
  constructor(
    private prisma: PrismaService, readonly audit: AuditService, private numbering: NumberingService, private approvals: ApprovalService,
    private masters: MasterApprovalService, private source: AfterSalesSource,
  ) {}

  private listWhere(u: AuthUser, ctx: WorkContext, q: FreeReplacementListQuery): Prisma.FreeReplacementWhereInput {
    const text = q.q?.trim();
    const has = { contains: text, mode: 'insensitive' as const };
    return {
      tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, ...(q.status ? { status: q.status } : {}), ...(q.frType ? { frType: q.frType } : {}), ...(q.partyId ? { partyId: q.partyId } : {}),
      ...dateRange(q.from, q.to),
      ...(text ? { OR: [
        { docNo: has }, { party: { name: has } }, { invoice: { docNo: has } }, { order: { docNo: has } }, { remarks: has },
        { lines: { some: { OR: [{ item: { name: has } }, { item: { code: has } }, { serial: { serialNo: has } }] } } },
      ] } : {}),
    };
  }

  async list(u: AuthUser, ctx: WorkContext, q: FreeReplacementListQuery) {
    const p = paging(q);
    const where = this.listWhere(u, ctx, q);
    const [items, total] = await Promise.all([
      this.prisma.freeReplacement.findMany({ where, orderBy: [{ docDate: 'desc' }, { docNo: 'desc' }], take: p.take, skip: p.skip, include: INCLUDE }),
      this.prisma.freeReplacement.count({ where }),
    ]);
    const name = await userNames(this.prisma, u.tenantId, items.flatMap((r) => [r.requestById, r.authBy]));
    return listPage(items.map((r) => ({ ...r, requestByName: name(r.requestById), authByName: name(r.authBy) })), total, p);
  }

  async exportRows(u: AuthUser, ctx: WorkContext, q: FreeReplacementListQuery, take: number): Promise<FreeReplacementRow[]> {
    const rows = await this.prisma.freeReplacement.findMany({
      where: this.listWhere(u, ctx, q), orderBy: [{ docDate: 'desc' }, { docNo: 'desc' }], take,
      include: { ...INCLUDE, lines: { include: { item: { select: { code: true } }, serial: { select: { serialNo: true } } } } },
    });
    return rows.map((r) => ({
      id: r.id, docNo: r.docNo, docDate: r.docDate, invoiceNo: r.invoice.docNo, partyName: r.party.name, typeLabel: FR_TYPES[r.frType as FrType], totalValue: num(r.totalValue),
      items: r.lines.map((l) => `${l.item.code}${l.serial ? ` (${l.serial.serialNo})` : ` x ${num(l.qty)}`}`).join(', '),
      orderNo: r.order?.docNo ?? null, remarks: r.remarks, statusLabel: FR_STATUS_LABEL[r.status as FrStatus],
    }));
  }

  columns(): ExportColumn<FreeReplacementRow>[] {
    return [
      { header: 'FR no', field: 'docNo' }, { header: 'Date', field: 'docDate' }, { header: 'Invoice no', field: 'invoiceNo' }, { header: 'Customer', field: 'partyName' }, { header: 'FR type', field: 'typeLabel' },
      { header: 'Items', field: 'items' }, { header: 'Value', field: 'totalValue' }, { header: 'New order no', field: 'orderNo' }, { header: 'Remarks', field: 'remarks' }, { header: 'Status', field: 'statusLabel' },
    ];
  }

  private async load(db: Db, u: AuthUser, ctx: WorkContext, id: string) {
    const row = await db.freeReplacement.findFirst({
      where: { id, tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode }, include: { lines: { orderBy: { seq: 'asc' } }, order: { select: { docNo: true, status: true } } },
    });
    if (!row) throw new NotFoundException('Free replacement request not found');
    return row;
  }

  async get(u: AuthUser, ctx: WorkContext, id: string, db: Db = this.prisma) {
    await this.load(db, u, ctx, id);
    const row = await db.freeReplacement.findFirstOrThrow({
      where: { tenantId: u.tenantId, id },
      include: {
        ...INCLUDE, branch: { select: { code: true, name: true } },
        lines: { orderBy: { seq: 'asc' }, include: { item: { select: { id: true, code: true, name: true } }, uom: { select: { code: true } }, serial: { select: { id: true, serialNo: true } } } },
      },
    });
    const name = await userNames(db, u.tenantId, [row.requestById, row.enteredBy, row.authBy]);
    return {
      ...row, requestByName: name(row.requestById), enteredByName: name(row.enteredBy), authByName: name(row.authBy),
      waitingFor: await waitingFor(this.approvals, db, u.tenantId, DOC, row, num(row.totalValue)),
      // The old serial numbers are on the lines; these are the ones sent in their place.
      sentSerials: row.orderId ? await this.source.sentSerials(db, u.tenantId, row.orderId) : [],
    };
  }

  /**
   * Checks a request and works out its lines: an issued invoice (its customer approved), each serial sold on that
   * invoice and each item billed on it within the quantity not held by another live request; a warranty fault needs
   * the goods in warranty on the request date. Additional supply may name any approved item. One save at a time per
   * invoice, so two requests never take the same goods.
   */
  private async prepare(tx: Tx, u: AuthUser, ctx: WorkContext, dto: FreeReplacementDto, exceptId?: string) {
    const { tenantId } = u;
    const docDate = await assertInYear(tx, tenantId, ctx.fyCode, dto.docDate);
    const inv = await this.source.invoice(tx, u, dto.invoiceId);
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`aftersales:${inv.id}`}))`;
    if (docDate < inv.docDate) throw fail('DATE_BEFORE_INVOICE', `The date cannot be before invoice ${inv.docNo} of ${ymd(inv.docDate)}`, 'docDate');
    await this.masters.assertUsable(tx, 'party', tenantId, inv.partyId);
    if (dto.serviceRequestId) {
      const sr = await tx.serviceRequest.findFirst({ where: { id: dto.serviceRequestId, tenantId, branchId: ctx.branchId } });
      if (!sr) throw new NotFoundException('Service request not found');
      if (sr.partyId !== inv.partyId) throw fail('REQUEST_OTHER_PARTY', `Service request ${sr.docNo} is of another customer`, 'serviceRequestId');
    }
    const requestById = dto.requestById ?? u.userId;
    await assertBranchUser(tx, u, ctx, requestById, 'requestById', 'Request by');

    const frType = dto.frType as FrType;
    const months = await this.source.defaultWarrantyMonths(tx, tenantId);
    const held = await tx.freeReplacementLine.findMany({
      where: { tenantId, doc: { invoiceId: inv.id, frType: 'WARRANTY', status: { in: ['DR', 'SB', 'AU'] }, ...(exceptId ? { id: { not: exceptId } } : {}) } },
      select: { itemId: true, serialId: true, qty: true, doc: { select: { docNo: true } } },
    });
    const inThis = new Map<string, number>();
    const seen = new Set<string>();
    const lines: Omit<Prisma.FreeReplacementLineCreateManyInput, 'docId'>[] = [];
    for (const [i, l] of dto.lines.entries()) {
      const at = `Line ${i + 1}`;
      let itemId = l.itemId ?? null;
      let w: { warrantyStatus: WarrantyStatus; warrantyEnd: Date | null } = { warrantyStatus: 'UNKNOWN', warrantyEnd: null };
      let what = '';
      if (l.serialId) {
        const s = await tx.dispatchSerial.findFirst({ where: { id: l.serialId, tenantId, status: 'LIVE', invoiceLine: { docId: inv.id } } });
        if (!s) throw fail('SERIAL_NOT_ON_INVOICE', `${at}: the serial number was not sold on invoice ${inv.docNo}`, 'lines');
        if (itemId && itemId !== s.itemId) throw fail('SERIAL_OTHER_ITEM', `${at}: serial ${s.serialNo} is of another item`, 'lines');
        if (l.qty !== 1) throw fail('SERIAL_QTY', `${at}: a serial number is one unit`, 'lines');
        if (seen.has(s.id)) throw fail('LINE_TWICE', `${at}: serial ${s.serialNo} is on the request twice`, 'lines');
        seen.add(s.id);
        const other = held.find((h) => h.serialId === s.id);
        if (frType === 'WARRANTY' && other) throw fail('SERIAL_ALREADY_REPLACED', `${at}: serial ${s.serialNo} is on free replacement request ${other.doc.docNo}`, 'lines');
        itemId = s.itemId;
        what = `Serial ${s.serialNo}`;
        w = { warrantyStatus: warrantyStatus(s.warrantyEnd, dto.docDate), warrantyEnd: s.warrantyEnd };
      }
      if (!itemId) throw fail('ITEM_REQUIRED', `${at}: choose the item or its serial number`, 'lines');
      await this.masters.assertUsable(tx, 'item', tenantId, itemId);
      const item = await tx.item.findFirstOrThrow({ where: { id: itemId, tenantId }, select: { code: true, uomId: true, salesRate: true, warrantyMonths: true } });
      if (frType === 'WARRANTY') {
        const billed = inv.lines.filter((x) => x.itemId === itemId).reduce((s, x) => s + num(x.qty), 0);
        if (!billed) throw fail('ITEM_NOT_ON_INVOICE', `${at}: ${item.code} is not on invoice ${inv.docNo}`, 'lines');
        if (!l.serialId) w = this.source.warrantyOf(inv, item.warrantyMonths, months, dto.docDate);
        const taken = held.filter((h) => h.itemId === itemId).reduce((s, h) => s + num(h.qty), 0) + (inThis.get(itemId) ?? 0);
        const qtyWhy = frQtyRefusal(l.qty, billed, taken, item.code);
        if (qtyWhy) throw fail('QTY_ABOVE_INVOICED', `${at}: ${qtyWhy}`, 'lines');
        const why = frWarrantyRefusal(frType, what || item.code, w.warrantyStatus);
        if (why) throw fail('OUT_OF_WARRANTY', `${at}: ${why}`, 'lines');
      }
      inThis.set(itemId, (inThis.get(itemId) ?? 0) + l.qty);
      const rate = l.rate ?? num(item.salesRate);
      lines.push({
        tenantId, seq: i + 1, itemId, uomId: item.uomId, serialId: l.serialId ?? null, qty: l.qty, rate, amount: r2(l.qty * rate), ...w,
        description: l.description?.trim() || null, createdBy: u.userId, updatedBy: u.userId,
      });
    }
    const header = {
      docDate, partyId: inv.partyId, invoiceId: inv.id, frType, serviceRequestId: dto.serviceRequestId ?? null, requestById, deliveryAddress: dto.deliveryAddress?.trim() || inv.shipToAddress || null,
      customerRemarks: dto.customerRemarks?.trim() || null, remarks: dto.remarks?.trim() || null,
      totalValue: r2(lines.reduce((s, l) => s + num(l.amount), 0)), totalQty: lines.reduce((s, l) => s + num(l.qty), 0),
    };
    return { header, lines };
  }

  /** Saves a draft, numbered from the FR series of the branch in the same transaction (no gaps). */
  create(u: AuthUser, ctx: WorkContext, dto: FreeReplacementDto) {
    return this.prisma.$transaction(async (tx) => {
      const { header, lines } = await this.prepare(tx, u, ctx, dto);
      const docNo = await this.numbering.next({ tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode }, FREE_REPLACEMENT_DOC.series, tx);
      const row = await tx.freeReplacement.create({ data: { ...header, tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, docNo, enteredBy: u.userId, createdBy: u.userId, updatedBy: u.userId } });
      await tx.freeReplacementLine.createMany({ data: lines.map((l) => ({ ...l, docId: row.id })) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: DOC, entityId: row.id, after: { docNo, ...header, lines } }, tx);
      return this.get(u, ctx, row.id, tx);
    });
  }

  /** Changes a draft or rejected request (back to draft). */
  update(u: AuthUser, ctx: WorkContext, id: string, { rowVersion, ...dto }: UpdateFreeReplacementDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await refuseStatus(this.audit, u, DOC, LABEL, before, 'edit');
      const { header, lines } = await this.prepare(tx, u, ctx, dto, id);
      const res = await tx.freeReplacement.updateMany({ where: { id, tenantId: u.tenantId, rowVersion, status: before.status }, data: { ...header, status: 'DR', approvalStep: null, approverIds: [], ...versionBump(u) } });
      assertVersionMatched(res.count);
      await tx.freeReplacementLine.deleteMany({ where: { docId: id } });
      await tx.freeReplacementLine.createMany({ data: lines.map((l) => ({ ...l, docId: id })) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: DOC, entityId: id, before, after: { ...header, lines } }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /** Submit, approve (Approval Rules on the value; the last one makes the order), reject and cancel with a reason. */
  act(u: AuthUser, ctx: WorkContext, id: string, action: FlowAction, dto: ServiceActDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      const why = action === 'cancel' ? frCancelRefusal(before.status as FrStatus, before.order) : null;
      if (why) {
        await refuseAudited(this.audit, { tenantId: u.tenantId, userId: u.userId, action: 'STATUS_REFUSED', entity: DOC, entityId: id, before: { status: before.status }, after: { action }, reason: why }, fail('ORDER_LIVE', why));
      }
      await runFlow(tx, this.audit, this.approvals, u, before, action, dto, {
        docType: DOC, label: LABEL, amount: (r) => r.totalValue.toFixed(2),
        update: (t, where, data) => t.freeReplacement.updateMany({ where, data }),
        // The same checks again: the goods may have been replaced, or the invoice cancelled, since the save.
        check: async (t, r) => {
          await this.prepare(t, u, ctx, {
            docDate: ymd(r.docDate), invoiceId: r.invoiceId, frType: r.frType, serviceRequestId: r.serviceRequestId, requestById: r.requestById,
            lines: r.lines.map((l) => ({ serialId: l.serialId, itemId: l.itemId, qty: num(l.qty), rate: num(l.rate) })),
          }, r.id);
        },
        post: async (t, r) => {
          const made = await this.source.freeOrder(t, u, ctx, { docNo: r.docNo, docDate: r.docDate, partyId: r.partyId, enteredBy: r.enteredBy, deliveryAddress: r.deliveryAddress, label: LABEL },
            r.lines.map((l) => ({ itemId: l.itemId, qty: num(l.qty), rate: num(l.rate), description: l.description })));
          return { orderId: made.id };
        },
        cancelPosted: async () => undefined,
      });
      return this.get(u, ctx, id, tx);
    });
  }
}
