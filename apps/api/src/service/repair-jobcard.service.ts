import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  isServiceHsn, orderInvoiced, REPAIR_DOC, REPAIR_STATUS_LABEL, REPAIR_TYPES, RepairAction, repairActionRefusal, repairBillable, repairCloseRefusal, RepairStatus, RepairType, repairWarrantyRefusal,
  VOUCHER, WARRANTY_STATUSES, WarrantyStatus, warrantyStatus,
} from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { PENDING_STATUSES, yearScope } from '../common/year-scope';
import { refuseAudited } from '../common/refusal';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, paging } from '../common/list';
import { ExportColumn } from '../common/list-tools';
import { NumberingService } from '../numbering/numbering.service';
import { ApprovalService } from '../workflow/approval.service';
import { MasterApprovalService } from '../masters/master-approval';
import { StockLedgerService } from '../stores/stock-ledger.service';
import { ChallanService } from '../dispatch/challan.service';
import { FlowAction, runFlow } from '../accounts/doc-flow';
import { AfterSalesSource } from './aftersales-source.service';
import { assertBranchUser, assertInYear, dateRange, day, Db, fail, handOffDate, num, r2, today, Tx, userNames, waitingFor, ymd } from './ser-docs';
import type { InvoicePickQuery, RepairDoneDto, RepairJobcardDto, RepairListQuery, UpdateRepairJobcardDto } from './aftersales.dto';
import type { ServiceActDto, ServiceCloseDto } from './service.dto';

const { docType: DOC, label: LABEL } = REPAIR_DOC;
/** Job cards that hold their GRN line's machine. */
const LIVE = { notIn: ['RJ', 'CN'] };
const INCLUDE = {
  party: { select: { id: true, code: true, name: true } },
  item: { select: { id: true, code: true, name: true } },
  uom: { select: { code: true } },
  serial: { select: { id: true, serialNo: true } },
  invoice: { select: { id: true, docNo: true, docDate: true } },
  order: { select: { id: true, docNo: true, status: true } },
  serviceRequest: { select: { id: true, docNo: true } },
  grnLine: { select: { id: true, seq: true, qty: true, doc: { select: { id: true, docNo: true, docDate: true } } } },
} as const;

export interface RepairRow {
  id: string; docNo: string; docDate: Date; typeLabel: string; partyName: string; grnNo: string; product: string; serialNo: string | null; warrantyLabel: string; charges: number; orderNo: string | null; closedOn: Date | null; statusLabel: string;
}

/**
 * Repair Job Card (5c, /service/repairs; 06 "Repair"; 12 Stores "Repairing Job Card"). The customer's machine comes in
 * on a repair GRN (voucher REP) and stays on QC hold, so it is never usable stock. A warranty repair needs the machine
 * in warranty; both kinds list their parts and labour at their rates, and that total is the Approval Rules amount
 * (maker-checker). When the work is done the parts leave stock (voucher type RPI) with the result and the test report.
 * A chargeable repair is billed by an order on the service series; a warranty one closes without an invoice. The
 * machine goes back on a repair-return challan, and then the card closes. RJC numbers on saving; branch and year
 * scope, rowVersion, audited, approved masters only.
 */
@Injectable()
export class RepairJobcardService {
  constructor(
    private prisma: PrismaService, readonly audit: AuditService, private numbering: NumberingService, private approvals: ApprovalService,
    private masters: MasterApprovalService, private source: AfterSalesSource, private stock: StockLedgerService, private challans: ChallanService,
  ) {}

  private listWhere(u: AuthUser, ctx: WorkContext, q: RepairListQuery): Prisma.RepairJobcardWhereInput {
    const text = q.q?.trim();
    const has = { contains: text, mode: 'insensitive' as const };
    return {
      tenantId: u.tenantId, branchId: ctx.branchId, ...yearScope(ctx, PENDING_STATUSES.repair), ...(q.status ? { status: q.status } : {}), ...(q.repairType ? { repairType: q.repairType } : {}), ...(q.partyId ? { partyId: q.partyId } : {}),
      ...dateRange(q.from, q.to),
      ...(text ? { OR: [{ docNo: has }, { party: { name: has } }, { item: { code: has } }, { item: { name: has } }, { serial: { serialNo: has } }, { grnLine: { doc: { docNo: has } } }, { order: { docNo: has } }, { fault: has }] } : {}),
    };
  }

  async list(u: AuthUser, ctx: WorkContext, q: RepairListQuery) {
    const p = paging(q);
    const where = this.listWhere(u, ctx, q);
    const [items, total] = await Promise.all([
      this.prisma.repairJobcard.findMany({ where, orderBy: [{ docDate: 'desc' }, { docNo: 'desc' }], take: p.take, skip: p.skip, include: INCLUDE }),
      this.prisma.repairJobcard.count({ where }),
    ]);
    return listPage(items, total, p);
  }

  async exportRows(u: AuthUser, ctx: WorkContext, q: RepairListQuery, take: number): Promise<RepairRow[]> {
    const rows = await this.prisma.repairJobcard.findMany({ where: this.listWhere(u, ctx, q), orderBy: [{ docDate: 'desc' }, { docNo: 'desc' }], take, include: INCLUDE });
    return rows.map((r) => ({
      id: r.id, docNo: r.docNo, docDate: r.docDate, typeLabel: REPAIR_TYPES[r.repairType as RepairType], partyName: r.party.name, grnNo: r.grnLine.doc.docNo, product: `${r.item.code} ${r.item.name}`, serialNo: r.serial?.serialNo ?? null,
      warrantyLabel: WARRANTY_STATUSES[r.warrantyStatus as WarrantyStatus], charges: num(r.totalCharges), orderNo: r.order?.docNo ?? null, closedOn: r.closedOn, statusLabel: REPAIR_STATUS_LABEL[r.status as RepairStatus],
    }));
  }

  columns(): ExportColumn<RepairRow>[] {
    return [
      { header: 'Job no', field: 'docNo' }, { header: 'Date', field: 'docDate' }, { header: 'Type', field: 'typeLabel' }, { header: 'Party', field: 'partyName' }, { header: 'GRN no', field: 'grnNo' }, { header: 'Product', field: 'product' },
      { header: 'Serial no', field: 'serialNo' }, { header: 'Warranty', field: 'warrantyLabel' }, { header: 'Charges', field: 'charges' }, { header: 'Order no', field: 'orderNo' }, { header: 'Closed on', field: 'closedOn' }, { header: 'Status', field: 'statusLabel' },
    ];
  }

  /** What is left of repair GRN lines: received less what live job cards hold. */
  private async held(db: Db, tenantId: string, grnLineIds: string[], exceptId?: string) {
    const rows = await db.repairJobcard.groupBy({ by: ['grnLineId'], _sum: { qty: true }, where: { tenantId, grnLineId: { in: grnLineIds }, status: LIVE, ...(exceptId ? { id: { not: exceptId } } : {}) } });
    return (id: string) => num(rows.find((r) => r.grnLineId === id)?._sum.qty);
  }

  /** JobCard Pending GRN (12 Stores): lines of the branch's authorised repair GRNs, any year, not yet on a job card. */
  async pendingGrns(u: AuthUser, ctx: WorkContext, q: InvoicePickQuery) {
    const p = paging(q);
    const text = q.q?.trim();
    const has = { contains: text, mode: 'insensitive' as const };
    const lines = await this.prisma.grnLine.findMany({
      where: {
        tenantId: u.tenantId, qty: { gt: 0 }, doc: { branchId: ctx.branchId, status: 'AU', voucherType: { code: VOUCHER.REPAIR_IN }, ...(q.partyId ? { vendorId: q.partyId } : {}) },
        ...(text ? { OR: [{ doc: { docNo: has } }, { doc: { vendor: { name: has } } }, { item: { code: has } }, { item: { name: has } }] } : {}),
      },
      orderBy: [{ doc: { docDate: 'desc' } }, { seq: 'asc' }], take: 500,
      include: { item: { select: { id: true, code: true, name: true } }, doc: { select: { id: true, docNo: true, docDate: true, vendor: { select: { id: true, code: true, name: true } } } } },
    });
    const held = await this.held(this.prisma, u.tenantId, lines.map((l) => l.id));
    const rows = lines.map((l) => ({ id: l.id, grn: { id: l.doc.id, docNo: l.doc.docNo, docDate: l.doc.docDate }, party: l.doc.vendor, item: l.item, qty: l.qty, left: Math.round((num(l.qty) - held(l.id)) * 10_000) / 10_000 })).filter((l) => l.left > 0);
    return listPage(rows.slice(p.skip, p.skip + p.take), rows.length, p);
  }

  private async load(db: Db, u: AuthUser, ctx: WorkContext, id: string) {
    const row = await db.repairJobcard.findFirst({
      where: { id, tenantId: u.tenantId, branchId: ctx.branchId, ...yearScope(ctx, PENDING_STATUSES.repair) },
      include: { lines: { orderBy: { seq: 'asc' } }, order: { select: { docNo: true, status: true } }, challans: { where: { status: { not: 'CN' } }, select: { id: true, docNo: true, status: true } } },
    });
    if (!row) throw new NotFoundException('Repair job card not found');
    return row;
  }

  async get(u: AuthUser, ctx: WorkContext, id: string, db: Db = this.prisma) {
    await this.load(db, u, ctx, id);
    const row = await db.repairJobcard.findFirstOrThrow({
      where: { tenantId: u.tenantId, id },
      include: {
        ...INCLUDE, branch: { select: { code: true, name: true } }, challans: { where: { status: { not: 'CN' } }, select: { id: true, docNo: true, status: true, docDate: true } },
        lines: { orderBy: { seq: 'asc' }, include: { item: { select: { id: true, code: true, name: true } }, uom: { select: { code: true } }, godown: { select: { id: true, code: true, name: true } } } },
      },
    });
    const invoices = row.orderId ? await db.invoice.findMany({ where: { tenantId: u.tenantId, orderId: row.orderId, status: { not: 'CN' } }, select: { id: true, docNo: true, status: true, invoiceTotal: true } }) : [];
    const name = await userNames(db, u.tenantId, [row.enteredBy, row.authBy, row.repairedById, row.testedById, row.closedBy]);
    return {
      ...row, invoices, enteredByName: name(row.enteredBy), authByName: name(row.authBy), repairedByName: name(row.repairedById), testedByName: name(row.testedById), closedByName: name(row.closedBy),
      waitingFor: await waitingFor(this.approvals, db, u.tenantId, DOC, row, num(row.totalCharges)), billable: repairBillable({ ...row, totalCharges: num(row.totalCharges) }),
    };
  }

  private async refuse(u: AuthUser, row: { id: string; status: string }, action: RepairAction, extra: string | null = null, code = 'INVALID_STATUS') {
    // The card's status comes first: a card in the wrong status is INVALID_STATUS whatever else is wrong with it.
    const byStatus = repairActionRefusal(row.status as RepairStatus, action);
    const why = byStatus ?? extra;
    if (!why) return;
    await refuseAudited(this.audit, { tenantId: u.tenantId, userId: u.userId, action: 'STATUS_REFUSED', entity: DOC, entityId: row.id, before: { status: row.status }, after: { action }, reason: why }, fail(byStatus ? 'INVALID_STATUS' : code, why));
  }

  /**
   * Checks a job card: the machine on a line of an authorised repair GRN of the branch, not held by another card; its
   * serial (sold to this customer) or invoice, and its warranty on the date; parts and labour as approved items.
   */
  private async prepare(tx: Tx, u: AuthUser, ctx: WorkContext, dto: RepairJobcardDto, exceptId?: string) {
    const { tenantId } = u;
    const docDate = await assertInYear(tx, tenantId, ctx.fyCode, dto.docDate);
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`repair:${dto.grnLineId}`}))`;
    const gl = await tx.grnLine.findFirst({ where: { id: dto.grnLineId, tenantId, doc: { branchId: ctx.branchId } }, include: { doc: { include: { voucherType: { select: { code: true } } } } } });
    if (!gl) throw new NotFoundException('Repair GRN line not found');
    if (gl.doc.voucherType.code !== VOUCHER.REPAIR_IN || gl.doc.status !== 'AU') throw fail('GRN_NOT_REPAIR', `GRN ${gl.doc.docNo} is not an authorised repairing-material GRN`, 'grnLineId');
    if (docDate < gl.doc.docDate) throw fail('DATE_BEFORE_GRN', `The date cannot be before GRN ${gl.doc.docNo} of ${ymd(gl.doc.docDate)}`, 'docDate');
    const left = num(gl.qty) - (await this.held(tx, tenantId, [gl.id], exceptId))(gl.id);
    const qty = dto.qty ?? left;
    if (!(qty > 0) || qty > left) throw fail('QTY_ABOVE_GRN', left > 0 ? `Only ${left} of GRN ${gl.doc.docNo} line ${gl.seq} is left` : `GRN ${gl.doc.docNo} line ${gl.seq} is already on a job card`, 'qty');
    const partyId = gl.doc.vendorId;
    await this.masters.assertUsable(tx, 'party', tenantId, partyId);
    await this.masters.assertUsable(tx, 'item', tenantId, gl.itemId);

    let invoiceId = dto.invoiceId ?? null;
    let w: { warrantyStatus: WarrantyStatus; warrantyEnd: Date | null } = { warrantyStatus: 'UNKNOWN', warrantyEnd: null };
    if (dto.serialId) {
      const s = await tx.dispatchSerial.findFirst({ where: { id: dto.serialId, tenantId, status: 'LIVE', invoiceLine: { doc: { status: 'AU' } } }, include: { invoiceLine: { select: { docId: true } } } });
      if (!s) throw new NotFoundException('Serial number not found on an issued invoice');
      if (s.partyId !== partyId) throw fail('SERIAL_OTHER_PARTY', `Serial ${s.serialNo} was sold to another customer`, 'serialId');
      if (s.itemId !== gl.itemId) throw fail('SERIAL_OTHER_ITEM', `Serial ${s.serialNo} is of another product than the GRN's`, 'serialId');
      if (qty !== 1) throw fail('SERIAL_QTY', 'A serial number is one machine: make a job card for each', 'qty');
      const other = await tx.repairJobcard.findFirst({ where: { tenantId, serialId: s.id, status: { in: ['DR', 'SB', 'AU', 'RD'] }, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { docNo: true } });
      if (other) throw fail('SERIAL_ON_JOB_CARD', `Serial ${s.serialNo} is on job card ${other.docNo}`, 'serialId');
      invoiceId = s.invoiceLine?.docId ?? null;
      w = { warrantyStatus: warrantyStatus(s.warrantyEnd, dto.docDate), warrantyEnd: s.warrantyEnd };
    } else if (invoiceId) {
      const inv = await this.source.invoice(tx, u, invoiceId);
      if (inv.partyId !== partyId) throw fail('INVOICE_OTHER_PARTY', `Invoice ${inv.docNo} is of another customer`, 'invoiceId');
      const line = inv.lines.find((l) => l.itemId === gl.itemId);
      if (!line) throw fail('ITEM_NOT_ON_INVOICE', `The machine is not on invoice ${inv.docNo}`, 'invoiceId');
      w = this.source.warrantyOf(inv, line.item.warrantyMonths, await this.source.defaultWarrantyMonths(tx, tenantId), dto.docDate);
    }
    const repairType = dto.repairType as RepairType;
    const why = repairWarrantyRefusal(repairType, w.warrantyStatus);
    if (why) throw fail('OUT_OF_WARRANTY', why, 'repairType');
    if (dto.serviceRequestId) {
      const sr = await tx.serviceRequest.findFirst({ where: { id: dto.serviceRequestId, tenantId, branchId: ctx.branchId } });
      if (!sr) throw new NotFoundException('Service request not found');
      if (sr.partyId !== partyId) throw fail('REQUEST_OTHER_PARTY', `Service request ${sr.docNo} is of another customer`, 'serviceRequestId');
    }
    const fault = dto.fault.trim();
    if (!fault) throw fail('FAULT_REQUIRED', 'Describe the fault', 'fault');

    const lines: Omit<Prisma.RepairJobcardLineCreateManyInput, 'docId'>[] = [];
    for (const [i, l] of (dto.lines ?? []).entries()) {
      await this.masters.assertUsable(tx, 'item', tenantId, l.itemId);
      const item = await tx.item.findFirstOrThrow({ where: { id: l.itemId, tenantId }, select: { code: true, uomId: true, salesRate: true, hsn: { select: { code: true } } } });
      const isService = isServiceHsn(item.hsn?.code ?? '');
      if (isService && l.godownId) throw fail('GODOWN_NOT_ALLOWED', `Line ${i + 1}: ${item.code} is a service and takes no stock`, 'lines');
      const godownId = isService ? null : (await this.stock.dispatchPlace(tx, tenantId, ctx.branchId, { godownId: l.godownId }, `Line ${i + 1}`)).godownId;
      const rate = l.rate ?? num(item.salesRate);
      lines.push({ tenantId, seq: i + 1, itemId: l.itemId, uomId: item.uomId, isService, qty: l.qty, rate, amount: r2(l.qty * rate), godownId, remarks: l.remarks?.trim() || null, createdBy: u.userId, updatedBy: u.userId });
    }
    const opt = (v?: string) => v?.trim() || null;
    const header = {
      docDate, partyId, grnLineId: gl.id, itemId: gl.itemId, uomId: gl.uomId, qty, serialId: dto.serialId ?? null, invoiceId, serviceRequestId: dto.serviceRequestId ?? null, repairType, ...w, fault,
      physicalCondition: opt(dto.physicalCondition), missingParts: opt(dto.missingParts), productRemarks: opt(dto.productRemarks), remarks: opt(dto.remarks), totalCharges: r2(lines.reduce((s, l) => s + num(l.amount), 0)),
    };
    return { header, lines };
  }

  /** Saves a draft, numbered from the RJC series of the branch in the same transaction (no gaps). */
  create(u: AuthUser, ctx: WorkContext, dto: RepairJobcardDto) {
    return this.prisma.$transaction((tx) => this.createIn(tx, u, ctx, dto));
  }

  /** In the caller's transaction: a sales return that chose a repair makes its job card with it (5d). */
  async createIn(tx: Tx, u: AuthUser, ctx: WorkContext, dto: RepairJobcardDto, extra: { salesReturnId?: string } = {}) {
    const { header, lines } = await this.prepare(tx, u, ctx, dto);
    const docNo = await this.numbering.next({ tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode }, REPAIR_DOC.series, tx);
    const row = await tx.repairJobcard.create({ data: { ...header, ...extra, tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, docNo, enteredBy: u.userId, createdBy: u.userId, updatedBy: u.userId } });
    await tx.repairJobcardLine.createMany({ data: lines.map((l) => ({ ...l, docId: row.id })) });
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: DOC, entityId: row.id, after: { docNo, ...header, lines } }, tx);
    return this.get(u, ctx, row.id, tx);
  }

  /** Changes a draft, rejected or running job card; it goes back to draft, so more charges are approved again. */
  update(u: AuthUser, ctx: WorkContext, id: string, { rowVersion, ...dto }: UpdateRepairJobcardDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, 'edit');
      const { header, lines } = await this.prepare(tx, u, ctx, dto, id);
      const res = await tx.repairJobcard.updateMany({
        where: { id, tenantId: u.tenantId, rowVersion, status: before.status }, data: { ...header, status: 'DR', enteredBy: u.userId, authBy: null, authAt: null, approvalStep: null, approverIds: [], ...versionBump(u) },
      });
      assertVersionMatched(res.count);
      await tx.repairJobcardLine.deleteMany({ where: { docId: id } });
      await tx.repairJobcardLine.createMany({ data: lines.map((l) => ({ ...l, docId: id })) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: DOC, entityId: id, before, after: { ...header, lines } }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /** Submit, approve (Approval Rules on parts and labour; the machine is then in repair), reject and cancel with a reason. */
  act(u: AuthUser, ctx: WorkContext, id: string, action: FlowAction, dto: ServiceActDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, action);
      await runFlow(tx, this.audit, this.approvals, u, before, action, dto, {
        docType: DOC, label: LABEL, amount: (r) => r.totalCharges.toFixed(2),
        update: (t, where, data) => t.repairJobcard.updateMany({ where, data }),
        check: async (t, r) => {
          await this.prepare(t, u, ctx, {
            docDate: ymd(r.docDate), grnLineId: r.grnLineId, qty: num(r.qty), serialId: r.serialId, invoiceId: r.invoiceId, serviceRequestId: r.serviceRequestId, repairType: r.repairType, fault: r.fault,
            lines: r.lines.map((l) => ({ itemId: l.itemId, qty: num(l.qty), rate: num(l.rate), godownId: l.godownId })),
          }, r.id);
        },
        post: async () => ({}),
        cancelPosted: async () => undefined,
      });
      return this.get(u, ctx, id, tx);
    });
  }

  /**
   * The work is done: result, test report, who repaired and tested it. The parts leave stock through the voucher type
   * RPI (refused beyond the usable stock). A machine that cannot be repaired carries no charges and takes no parts.
   */
  done(u: AuthUser, ctx: WorkContext, id: string, dto: RepairDoneDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, 'done');
      const repairedOn = day(dto.repairedOn);
      const testedOn = day(dto.testedOn);
      if (repairedOn < before.docDate || testedOn < repairedOn || ymd(testedOn) > today()) throw fail('DATES_INVALID', 'Repaired on runs from the job card date, tested on from the repair to today', 'testedOn');
      if (!dto.testReport.trim()) throw fail('TEST_REPORT_REQUIRED', 'Give the test report', 'testReport');
      await assertBranchUser(tx, u, ctx, dto.repairedById, 'repairedById', 'Repaired by');
      await assertBranchUser(tx, u, ctx, dto.testedById, 'testedById', 'Tested by');
      const fixed = dto.result === 'REPAIRED';
      const data = {
        status: 'RD', result: dto.result, testReport: dto.testReport.trim(), conclusion: dto.conclusion?.trim() || null, repairedById: dto.repairedById, repairedOn, testedById: dto.testedById, testedOn,
        ...(fixed ? {} : { totalCharges: 0 }),
      };
      const res = await tx.repairJobcard.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: 'AU' }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      const parts = fixed ? before.lines.filter((l) => !l.isService) : [];
      if (!fixed) await tx.repairJobcardLine.deleteMany({ where: { docId: id } });
      await this.stock.dispatch(tx, u, {
        branchId: before.branchId, fyCode: before.fyCode, txnDate: repairedOn, voucherCode: VOUCHER.REPAIR_PARTS, docType: DOC, docId: id, docNo: before.docNo,
        lines: parts.map((l) => ({ lineId: l.id, itemId: l.itemId, qty: num(l.qty), godownId: l.godownId })),
      });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'DONE', entity: DOC, entityId: id, before: { status: before.status, ...(fixed ? {} : { lines: before.lines }) }, after: data }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /** The order that bills a chargeable repair: its parts and labour at their rates, invoiced on the service series. */
  bill(u: AuthUser, ctx: WorkContext, id: string, dto: ServiceActDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      const no = !repairBillable({ ...before, totalCharges: num(before.totalCharges) }) ? 'Only a chargeable repair that worked and has charges is billed'
        : before.order && before.order.status !== 'X' ? `Order ${before.order.docNo} already bills this job card` : null;
      await this.refuse(u, before, 'bill', no, 'NOT_BILLABLE');
      const made = await this.source.chargeOrder(tx, u, ctx, { docNo: before.docNo, docDate: before.docDate, partyId: before.partyId, enteredBy: u.userId, label: LABEL },
        before.lines.map((l) => ({ itemId: l.itemId, qty: num(l.qty), rate: num(l.rate), description: l.remarks })));
      const res = await tx.repairJobcard.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: 'RD' }, data: { orderId: made.id, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'BILL', entity: DOC, entityId: id, after: { orderNo: made.docNo, charges: before.totalCharges } }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /** A draft repair-return challan with the machine; Dispatch approves and issues it, which takes the machine off hold. */
  returnMachine(u: AuthUser, ctx: WorkContext, id: string, dto: ServiceActDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, 'return', before.challans.length ? `Challan ${before.challans[0].docNo ?? '(draft)'} already returns this machine` : null, 'ALREADY_RETURNED');
      const res = await tx.repairJobcard.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: 'RD' }, data: versionBump(u) });
      assertVersionMatched(res.count);
      const made = await this.challans.createIn(tx, u, ctx, {
        challanType: 'REPAIR_RETURN', partyId: before.partyId, docDate: await handOffDate(tx, u.tenantId, ctx.fyCode, before.docDate), remarks: `${LABEL} ${before.docNo}`,
        lines: [{ itemId: before.itemId, qty: num(before.qty), description: `Returned after repair, job card ${before.docNo}` }],
      }, { repairJobcardId: id });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'RETURN', entity: DOC, entityId: id, after: { challanId: made.id } }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /** Closes the card: the machine is back with the customer and, when chargeable, the service invoice is issued. */
  close(u: AuthUser, ctx: WorkContext, id: string, dto: ServiceCloseDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      const why = repairCloseRefusal({
        billable: repairBillable({ ...before, totalCharges: num(before.totalCharges) }), invoiced: orderInvoiced(before.order?.status), returned: before.challans.some((c) => c.status === 'AU'),
        closingRemarks: dto.closingRemarks, closedOn: dto.closedOn, docDate: ymd(before.docDate), today: today(),
      });
      await this.refuse(u, before, 'close', why, 'CLOSE_REFUSED');
      const data = { status: 'CL', closedOn: day(dto.closedOn), closedBy: u.userId, closingRemarks: dto.closingRemarks.trim() };
      const res = await tx.repairJobcard.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: 'RD' }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CLOSE', entity: DOC, entityId: id, before: { status: before.status }, after: data }, tx);
      return this.get(u, ctx, id, tx);
    });
  }
}
