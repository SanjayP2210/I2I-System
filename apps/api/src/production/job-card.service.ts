import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  JOB_CARD_DOC, JobCardAction, jobCardActionRefusal, jobCardCost, JobCardStatus, netMaterialCost, processAmount, processLineRefusal, requiredQty, round,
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
import { hidesCost } from '../stores/opening-stock.service';
import { fail } from './bom.service';
import { orderScope } from './order-bom.service';
import type { JobCardActDto, JobCardDto, JobCardListQuery, JobCardProcessesDto, ProcessLineDto, UpdateJobCardDto } from './production.dto';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const day = (d: string) => new Date(d.slice(0, 10));
const ymd = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const DOC = JOB_CARD_DOC.docType;
const strip = (o: Record<string, unknown>, keys: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
/** Material cost comes from purchase rates: hidden with them (STOCK_COST_FIELD). Process cost is labour and machine time. */
const HEADER_COST = ['materialAmount', 'totalAmount', 'estimatedAmount', 'materialPerUnit', 'costPerUnit'];
const LINE_COST = ['costRate', 'costAmount'];

export type JobCardRow = Record<string, string | number | null>;

/**
 * Manufacturing Job Card (3f-1, /production/job-cards; 12 Stores "Manufacturing JobCard"; prd.jobcard): the shop-floor
 * card for an authorised production order of the branch, numbered from the JC series ({T}/{B}/JC/nnnnn/{FY}) on
 * saving. Material lines come from the order BOM of the item (else its authorised master BOM): required quantity for
 * the job quantity with scrap; issued, returned and cost are kept in step with posted issues and issue returns from
 * the stock ledger (the valuation method at issue time). Process lines carry start and end time, hours and cost per
 * hour (labour and machine time), so order costing includes them. Own approval (Approval Rules on the estimated cost,
 * maker-checker); cancel with a reason, refused once material was issued or anything produced; completed (CL) when
 * production returns bring in its full quantity. Branch and year scope, approved masters, rowVersion, hidden material
 * cost for roles that hide the purchase rate, audit in the same transaction.
 */
@Injectable()
export class JobCardService {
  constructor(
    private prisma: PrismaService, private audit: AuditService, private numbering: NumberingService, private approvals: ApprovalService,
    private masters: MasterApprovalService,
  ) {}

  private async where(db: Db, u: AuthUser, ctx: WorkContext, extra: Prisma.JobCardWhereInput = {}): Promise<Prisma.JobCardWhereInput> {
    const { tenantId: _t, branchId: _b, fyCode: _f, NOT: _n, ...rest } = await orderScope(db, u, ctx);
    return { tenantId: u.tenantId, branchId: ctx.branchId, ...yearScope(ctx, PENDING_STATUSES.production), ...(Object.keys(rest).length ? { order: rest } : {}), ...extra };
  }

  shape<T extends Record<string, unknown>>(u: AuthUser, row: T): T {
    if (!hidesCost(u)) return row;
    const out = strip(row, HEADER_COST);
    if (Array.isArray(row.materials)) out.materials = (row.materials as Record<string, unknown>[]).map((l) => strip(l, LINE_COST));
    return out as T;
  }

  private async names(db: Db, tenantId: string, ids: (string | null)[]) {
    const list = [...new Set(ids.filter(Boolean))] as string[];
    const users = list.length ? await db.user.findMany({ where: { tenantId, id: { in: list } }, select: { id: true, fullName: true } }) : [];
    return (id: string | null) => users.find((x) => x.id === id)?.fullName ?? null;
  }

  private async listWhere(u: AuthUser, ctx: WorkContext, q: JobCardListQuery) {
    const text = q.q?.trim();
    return this.where(this.prisma, u, ctx, {
      ...(q.status ? { status: q.status } : {}), ...(q.prodOrderId ? { prodOrderId: q.prodOrderId } : {}), ...(q.orderId ? { orderId: q.orderId } : {}),
      ...(text ? { OR: [
        { docNo: { contains: text, mode: 'insensitive' } }, { prodOrder: { docNo: { contains: text, mode: 'insensitive' } } }, { order: { docNo: { contains: text, mode: 'insensitive' } } },
        { item: { OR: [{ code: { contains: text, mode: 'insensitive' } }, { name: { contains: text, mode: 'insensitive' } }] } },
      ] } : {}),
    });
  }

  async list(u: AuthUser, ctx: WorkContext, q: JobCardListQuery) {
    const p = paging(q);
    const where = await this.listWhere(u, ctx, q);
    const [items, total] = await Promise.all([
      this.prisma.jobCard.findMany({
        where, orderBy: q.status === 'SB' ? [{ submittedAt: 'asc' }] : [{ docDate: 'desc' }, { docNo: 'desc' }], take: p.take, skip: p.skip,
        include: { prodOrder: { select: { id: true, docNo: true } }, order: { select: { id: true, docNo: true } }, item: { select: { code: true, name: true } }, uom: { select: { code: true } } },
      }),
      this.prisma.jobCard.count({ where }),
    ]);
    const name = await this.names(this.prisma, u.tenantId, items.flatMap((r) => [r.enteredBy, r.authBy]));
    return listPage(items.map((r) => this.shape(u, { ...r, enteredByName: name(r.enteredBy), authByName: name(r.authBy) })), total, p);
  }

  /** Rows for the export (hidden material cost left out). */
  async exportRows(u: AuthUser, ctx: WorkContext, q: JobCardListQuery, take: number): Promise<JobCardRow[]> {
    const rows = await this.prisma.jobCard.findMany({
      where: await this.listWhere(u, ctx, q), orderBy: [{ docDate: 'desc' }, { docNo: 'desc' }], take,
      include: { prodOrder: { select: { docNo: true } }, order: { select: { docNo: true } }, item: { select: { code: true, name: true } } },
    });
    return rows.map((r) => ({
      docNo: r.docNo, docDate: ymd(r.docDate), prodOrderNo: r.prodOrder.docNo, orderNo: r.order.docNo, itemCode: r.item.code, itemName: r.item.name,
      qty: num(r.qty), completedQty: num(r.completedQty), materialAmount: num(r.materialAmount), processAmount: num(r.processAmount), totalAmount: num(r.totalAmount), status: r.status,
    }));
  }

  exportColumns(u: AuthUser): ExportColumn<JobCardRow>[] {
    const cols: ExportColumn<JobCardRow>[] = [
      { header: 'Job card', field: 'docNo' }, { header: 'Date', field: 'docDate' }, { header: 'Production order', field: 'prodOrderNo' }, { header: 'Order', field: 'orderNo' },
      { header: 'Item code', field: 'itemCode' }, { header: 'Item', field: 'itemName' }, { header: 'Quantity', field: 'qty' }, { header: 'Completed', field: 'completedQty' },
      { header: 'Process cost', field: 'processAmount' }, { header: 'Status', field: 'status' },
    ];
    return hidesCost(u) ? cols : [...cols, { header: 'Material cost', field: 'materialAmount' }, { header: 'Total cost', field: 'totalAmount' }];
  }

  async load(db: Db, u: AuthUser, ctx: WorkContext, id: string) {
    const row = await db.jobCard.findFirst({ where: { id, ...(await this.where(db, u, ctx)) } });
    if (!row) throw new NotFoundException('Job card not found');
    return row;
  }

  /** A job card of the branch (any year) for an issue, a requisition or a return: refused unless authorised. */
  async liveCard(db: Db, u: AuthUser, branchId: string, id: string) {
    const row = await db.jobCard.findFirst({ where: { id, tenantId: u.tenantId, branchId } });
    if (!row) throw new NotFoundException('Job card not found');
    if (row.status !== 'AU') throw fail('JOB_CARD_NOT_OPEN', `Job card ${row.docNo} is not authorised and open for production`, 'jobCardId');
    return row;
  }

  async get(u: AuthUser, ctx: WorkContext, id: string, db: Db = this.prisma) {
    await this.load(db, u, ctx, id);
    const row = await db.jobCard.findFirstOrThrow({
      where: { tenantId: u.tenantId, id },
      include: {
        branch: { select: { code: true, name: true } }, godown: { select: { id: true, code: true, name: true } },
        prodOrder: { select: { id: true, docNo: true, qty: true, completedQty: true, status: true } }, parentProdOrder: { select: { id: true, docNo: true } },
        order: { select: { id: true, docNo: true, party: { select: { name: true } } } }, item: { select: { id: true, code: true, name: true } }, uom: { select: { code: true } },
        bom: { select: { id: true, name: true, revision: true } }, machine: { select: { id: true, model: true, name: true } },
        materials: { orderBy: { seq: 'asc' }, include: { item: { select: { id: true, code: true, name: true } }, uom: { select: { code: true } } } },
        processes: { orderBy: { seq: 'asc' } },
        issues: { select: { id: true, docNo: true, status: true, docDate: true }, orderBy: { createdAt: 'asc' } },
        returns: { select: { id: true, docNo: true, kind: true, status: true, docDate: true }, orderBy: { createdAt: 'asc' } },
        requisitions: { select: { id: true, docNo: true, status: true }, orderBy: { createdAt: 'asc' } },
        // 3f-2: failed daily inspections made for this job card (not cancelled), with the parameters that failed.
        inspections: {
          where: { result: 'FAIL', status: { not: 'CN' } }, orderBy: [{ docDate: 'desc' }, { docNo: 'desc' }],
          select: { id: true, docNo: true, docDate: true, shift: true, subject: true, status: true, failedCount: true, remarks: true, lines: { where: { result: 'FAIL' }, orderBy: { seq: 'asc' }, select: { parameter: true, specification: true, value: true } } },
        },
      },
    });
    const name = await this.names(db, u.tenantId, [row.enteredBy, row.authBy, row.cancelledBy]);
    const cost = jobCardCost(row.materials.map((m) => ({ costAmount: num(m.costAmount) })), row.processes.map((p) => ({ amount: num(p.amount) })), num(row.qty));
    const waitingFor = row.status === 'SB' ? (await this.approvals.chain(u.tenantId, DOC, row.estimatedAmount, db)).find((s) => s.step === row.approvalStep)?.roleName ?? null : null;
    return this.shape(u, {
      ...row, materials: row.materials.map((m) => ({ ...m, pendingQty: Math.max(0, round(num(m.requiredQty) - num(m.issuedQty) + num(m.returnedQty), 4)) })),
      materialPerUnit: cost.materialPerUnit, processPerUnit: cost.processPerUnit, costPerUnit: cost.costPerUnit, pendingQty: round(num(row.qty) - num(row.completedQty), 4),
      waitingFor, enteredByName: name(row.enteredBy), authByName: name(row.authBy), cancelledByName: name(row.cancelledBy),
    });
  }

  /** Production orders a job card can be made for: authorised, in the branch and the user's scope. */
  async eligible(u: AuthUser, ctx: WorkContext) {
    const { tenantId: _t, branchId: _b, fyCode: _f, ...rest } = await orderScope(this.prisma, u, ctx);
    const rows = await this.prisma.prodOrder.findMany({
      where: { tenantId: u.tenantId, branchId: ctx.branchId, status: 'AU', ...(Object.keys(rest).length ? { order: rest } : {}) },
      orderBy: [{ docDate: 'desc' }, { docNo: 'desc' }], take: 200,
      select: { id: true, docNo: true, qty: true, completedQty: true, orderId: true, order: { select: { docNo: true, party: { select: { name: true } } } }, item: { select: { id: true, code: true, name: true } } },
    });
    const onCards = await this.prisma.jobCard.groupBy({ by: ['prodOrderId'], where: { tenantId: u.tenantId, prodOrderId: { in: rows.map((r) => r.id) }, jcType: 'IN_HOUSE', status: { not: 'CN' } }, _sum: { qty: true } });
    return rows.map((r) => {
      const on = num(onCards.find((c) => c.prodOrderId === r.id)?._sum.qty);
      return { ...r, onJobCards: on, pendingQty: Math.max(0, round(num(r.qty) - on, 4)) };
    });
  }

  /** Process lines: a name, end after start, hours from the times (or as entered), cost per hour and amount. */
  private processes(u: AuthUser, list: ProcessLineDto[] = []) {
    return list.map((p, i) => {
      const why = processLineRefusal(p);
      if (why) throw fail('INVALID_PROCESS', `Process line ${i + 1}: ${why}`, 'processes');
      const { hours, amount } = processAmount(p);
      return {
        tenantId: u.tenantId, seq: i + 1, process: p.process.trim(), startAt: p.startAt ? new Date(p.startAt) : null, endAt: p.endAt ? new Date(p.endAt) : null,
        hours, costRate: p.costRate ?? 0, amount, remarks: p.remarks?.trim() || null, createdBy: u.userId, updatedBy: u.userId,
      };
    });
  }

  /**
   * Checks a job card and builds its material lines: the date in the year; an authorised production order of the
   * branch in the user's scope; an in-house card makes the production order's item, within what other live in-house
   * cards do not already cover; a sub-assembly card makes an approved part of it; the parent production order, godown,
   * BOM and machine of the company. Material lines come from the order BOM of the item, else its authorised master BOM.
   */
  private async prepare(tx: Tx, u: AuthUser, ctx: WorkContext, dto: JobCardDto, exclude?: string) {
    const { tenantId } = u;
    const fy = await tx.financialYear.findFirst({ where: { tenantId, code: ctx.fyCode } });
    const docDate = day(dto.docDate);
    if (fy && (docDate < fy.startDate || docDate > fy.endDate)) throw fail('DATE_OUTSIDE_YEAR', `The date must be in the financial year ${fy.code}`, 'docDate');
    const { tenantId: _t, branchId: _b, fyCode: _f, ...scope } = await orderScope(tx, u, ctx);
    const po = await tx.prodOrder.findFirst({ where: { id: dto.prodOrderId, tenantId, branchId: ctx.branchId, ...(Object.keys(scope).length ? { order: scope } : {}) } });
    if (!po) throw new NotFoundException('Production order not found');
    if (po.status !== 'AU') throw fail('PROD_ORDER_NOT_AUTHORISED', `Production order ${po.docNo} is not authorised: a job card follows an authorised production order`, 'prodOrderId');
    await tx.$queryRaw`SELECT 1 AS locked FROM "prd_order" WHERE "id" = ${po.id}::uuid FOR UPDATE`;
    const jcType = dto.jcType ?? 'IN_HOUSE';
    const itemId = dto.itemId ?? po.itemId;
    if (jcType === 'IN_HOUSE') {
      if (itemId !== po.itemId) throw fail('JOB_CARD_ITEM', 'An in-house job card makes the production order\'s item; choose Sub-assembly for a part of it', 'itemId');
      const on = await tx.jobCard.aggregate({ where: { tenantId, prodOrderId: po.id, jcType: 'IN_HOUSE', status: { not: 'CN' }, ...(exclude ? { id: { not: exclude } } : {}) }, _sum: { qty: true } });
      const left = round(num(po.qty) - num(on._sum.qty), 4);
      if (dto.qty > left) throw fail('JOB_CARD_ABOVE_ORDER', `Only ${Math.max(0, left)} of production order ${po.docNo} is not on a job card yet; ${dto.qty} cannot be added`, 'qty');
    } else if (itemId === po.itemId) {
      throw fail('JOB_CARD_ITEM', 'A sub-assembly job card makes a part, not the production order\'s item itself', 'itemId');
    }
    await this.masters.assertUsable(tx, 'item', tenantId, itemId);
    const item = await tx.item.findFirstOrThrow({ where: { id: itemId, tenantId }, select: { uomId: true } });
    if (dto.parentProdOrderId) {
      if (dto.parentProdOrderId === po.id) throw fail('PARENT_PROD_ORDER', 'The parent production order must be another one', 'parentProdOrderId');
      if (!(await tx.prodOrder.count({ where: { id: dto.parentProdOrderId, tenantId, branchId: ctx.branchId, status: { in: ['AU', 'CL'] } } }))) throw fail('PARENT_PROD_ORDER', 'The parent production order must be an authorised one of this branch', 'parentProdOrderId');
    }
    if (dto.godownId) {
      const g = await tx.godown.findFirst({ where: { id: dto.godownId, tenantId } });
      if (!g) throw new NotFoundException('Godown not found');
      if (g.branchId !== ctx.branchId) throw fail('GODOWN_NOT_IN_BRANCH', `Godown ${g.code} belongs to another branch`, 'godownId');
      if (!g.isActive) throw fail('GODOWN_INACTIVE', `Godown ${g.code} is inactive`, 'godownId');
    }
    if (dto.machineId && !(await tx.machine.count({ where: { id: dto.machineId, tenantId, isActive: true } }))) throw new NotFoundException('Machine not found');
    let bomId = dto.bomId ?? null;
    if (bomId && !(await tx.bom.count({ where: { id: bomId, tenantId, itemId, status: 'AU' } }))) throw fail('BOM_NOT_FOR_ITEM', 'Choose an authorised BOM of the job card\'s item', 'bomId');
    // Material: the order BOM of the item for this order; else the authorised master BOM (the one named, or the latest).
    const orderLines = await tx.orderBomLine.findMany({ where: { tenantId, productItemId: itemId, orderBom: { orderId: po.orderId } }, orderBy: { seq: 'asc' }, include: { item: { select: { purchaseRate: true } } } });
    let parts: { itemId: string; uomId: string; qty: number; scrapPct: number; rate: number }[] = orderLines.map((l) => ({ itemId: l.itemId, uomId: l.uomId, qty: num(l.qty), scrapPct: num(l.scrapPct), rate: num(l.item.purchaseRate) }));
    if (!parts.length) {
      const bom = await tx.bom.findFirst({ where: { tenantId, itemId, status: 'AU', ...(bomId ? { id: bomId } : {}) }, orderBy: { revision: 'desc' }, include: { lines: { orderBy: { seq: 'asc' }, include: { item: { select: { purchaseRate: true } } } } } });
      if (bom) {
        bomId = bom.id;
        parts = bom.lines.map((l) => ({ itemId: l.itemId, uomId: l.uomId, qty: num(l.qty), scrapPct: num(l.scrapPct), rate: num(l.item.purchaseRate) }));
      }
    }
    if (!parts.length) throw fail('NO_BOM', 'The item has no order BOM lines for this order and no authorised BOM: Design adds them first', 'itemId');
    const materials = parts.map((p, i) => ({
      tenantId, seq: i + 1, itemId: p.itemId, uomId: p.uomId, qtyPer: p.qty, scrapPct: p.scrapPct, requiredQty: requiredQty(p.qty, p.scrapPct, dto.qty), origin: 'BOM', createdBy: u.userId, updatedBy: u.userId,
    }));
    const processes = this.processes(u, dto.processes);
    const processTotal = round(processes.reduce((s, p) => s + p.amount, 0), 2);
    const estimated = round(parts.reduce((s, p) => s + requiredQty(p.qty, p.scrapPct, dto.qty) * p.rate, 0) + processTotal, 2);
    const header = {
      docDate, godownId: dto.godownId ?? null, jcType, prodOrderId: po.id, parentProdOrderId: dto.parentProdOrderId ?? null, orderId: po.orderId, itemId, uomId: item.uomId,
      bomId, machineId: dto.machineId ?? null, qty: dto.qty, remarks: dto.remarks?.trim() || null, processAmount: processTotal, totalAmount: processTotal, estimatedAmount: estimated,
    };
    return { header, materials, processes };
  }

  private auditable(u: AuthUser, o: Record<string, unknown>) {
    return hidesCost(u) ? strip(o, HEADER_COST) : o;
  }

  create(u: AuthUser, ctx: WorkContext, dto: JobCardDto) {
    return this.prisma.$transaction(async (tx) => {
      const { header, materials, processes } = await this.prepare(tx, u, ctx, dto);
      const docNo = await this.numbering.next({ tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode }, JOB_CARD_DOC.series, tx);
      const row = await tx.jobCard.create({
        data: {
          ...header, tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, docNo, status: 'DR', createdBy: u.userId, updatedBy: u.userId,
          materials: { create: materials }, processes: { create: processes },
        },
      });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: DOC, entityId: row.id, after: { docNo, ...this.auditable(u, header), materials: materials.length, processes } }, tx);
      return this.get(u, ctx, row.id, tx);
    });
  }

  private async refuse(u: AuthUser, row: { id: string; status: string; completedQty?: unknown }, action: JobCardAction, issued = false) {
    const why = jobCardActionRefusal(row.status as JobCardStatus, action, { issued, produced: num(row.completedQty) > 0 });
    if (!why) return;
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'STATUS_REFUSED', entity: DOC, entityId: row.id, before: { status: row.status }, after: { action }, reason: why });
    throw fail('INVALID_STATUS', why);
  }

  /** Changes a draft or rejected job card (back to draft); its material lines are built again from the BOM. */
  update(u: AuthUser, ctx: WorkContext, id: string, { rowVersion, ...dto }: UpdateJobCardDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, 'edit');
      if (dto.prodOrderId !== before.prodOrderId) throw fail('PROD_ORDER_FIXED', 'A job card keeps its production order', 'prodOrderId');
      const { header, materials, processes } = await this.prepare(tx, u, ctx, dto, id);
      const res = await tx.jobCard.updateMany({ where: { id, tenantId: u.tenantId, rowVersion, status: before.status }, data: { ...header, status: 'DR', approvalStep: null, approverIds: [], ...versionBump(u) } });
      assertVersionMatched(res.count);
      await tx.jobCardMaterial.deleteMany({ where: { docId: id } });
      await tx.jobCardMaterial.createMany({ data: materials.map((m) => ({ ...m, docId: id })) });
      await tx.jobCardProcess.deleteMany({ where: { docId: id } });
      await tx.jobCardProcess.createMany({ data: processes.map((p) => ({ ...p, docId: id })) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: DOC, entityId: id, before: this.auditable(u, before as never), after: { ...this.auditable(u, header), status: 'DR', materials: materials.length, processes } }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /** Records the process lines (times and cost) on a draft, rejected or authorised job card; the totals follow. */
  saveProcesses(u: AuthUser, ctx: WorkContext, id: string, dto: JobCardProcessesDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, 'process');
      const processes = this.processes(u, dto.processes);
      const res = await tx.jobCard.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: before.status }, data: versionBump(u) });
      assertVersionMatched(res.count);
      const old = await tx.jobCardProcess.findMany({ where: { docId: id }, orderBy: { seq: 'asc' } });
      await tx.jobCardProcess.deleteMany({ where: { docId: id } });
      await tx.jobCardProcess.createMany({ data: processes.map((p) => ({ ...p, docId: id })) });
      await this.recost(tx, u.tenantId, id);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'PROCESS', entity: DOC, entityId: id, before: { processes: old.map((p) => ({ process: p.process, hours: p.hours, amount: p.amount })) }, after: { processes: processes.map((p) => ({ process: p.process, hours: p.hours, amount: p.amount })) } }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /** Submit; approve (Approval Rules on the estimated cost, maker-checker); reject and cancel with a reason. */
  act(u: AuthUser, ctx: WorkContext, id: string, action: 'submit' | 'approve' | 'reject' | 'cancel', dto: JobCardActDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      const issued = (await tx.issue.count({ where: { jobCardId: id, status: { not: 'CN' } } })) > 0;
      await this.refuse(u, before, action, issued);
      const reason = dto.reason?.trim() || null;
      if ((action === 'reject' || action === 'cancel') && !reason) {
        throw new BadRequestException({ code: 'REASON_REQUIRED', message: `Give a reason to ${action} the job card`, fieldErrors: [{ field: 'reason', message: 'Required' }] });
      }
      const now = new Date();
      let data: Prisma.JobCardUncheckedUpdateManyInput;
      let auditAction = action.toUpperCase();
      switch (action) {
        case 'submit': {
          await this.masters.assertUsable(tx, 'item', u.tenantId, before.itemId);
          const first = await this.approvals.nextApprover(u.tenantId, DOC, before.estimatedAmount.toString());
          data = { status: 'SB', enteredBy: u.userId, submittedAt: now, approvalStep: first?.step ?? null, approverIds: [], reason: null };
          break;
        }
        case 'approve': {
          const po = await tx.prodOrder.findUniqueOrThrow({ where: { tenantId: u.tenantId, id: before.prodOrderId }, select: { status: true, docNo: true } });
          if (po.status !== 'AU') throw fail('PROD_ORDER_NOT_AUTHORISED', `Production order ${po.docNo} is not authorised any more`);
          const d = await this.approvals.approve(u, { docType: DOC, docId: id, amount: before.estimatedAmount.toString(), entryUserId: before.enteredBy, atStep: before.approvalStep, approvedBy: before.approverIds }, tx);
          const approverIds = [...before.approverIds, u.userId];
          data = d.outcome === 'APPROVED' ? { status: 'AU', authBy: u.userId, authAt: now, approverIds, reason: null } : { approvalStep: d.nextStep, approverIds };
          auditAction = d.outcome === 'APPROVED' ? 'AUTHORISE' : 'NEXT_STEP';
          break;
        }
        case 'reject':
          if (before.enteredBy === u.userId) {
            await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'REJECT_REFUSED', entity: DOC, entityId: id, reason: 'maker cannot reject own document' });
            throw new ForbiddenException({ code: 'MAKER_CHECKER', message: 'You submitted this job card, so another user must reject it' });
          }
          data = { status: 'RJ', reason };
          break;
        case 'cancel':
          data = { status: 'CN', reason, cancelledBy: u.userId, cancelledAt: now };
          break;
      }
      const res = await tx.jobCard.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: before.status }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: auditAction, entity: DOC, entityId: id, before: { status: before.status }, after: { status: data.status ?? before.status }, reason: reason ?? undefined }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  // ---------------------------------------------------------------- kept in step by issues and returns

  /** Totals from the lines: material (cost posted), process, overall. */
  private async recost(tx: Tx, tenantId: string, id: string) {
    const [m, p] = await Promise.all([
      tx.jobCardMaterial.aggregate({ where: { docId: id }, _sum: { costAmount: true } }),
      tx.jobCardProcess.aggregate({ where: { docId: id }, _sum: { amount: true } }),
    ]);
    const material = round(num(m._sum.costAmount), 2);
    const process = round(num(p._sum.amount), 2);
    await tx.jobCard.update({ where: { id, tenantId }, data: { materialAmount: material, processAmount: process, totalAmount: round(material + process, 2) } });
  }

  /**
   * Material lines in step with the stock ledger, in the posting transaction: issued and returned quantity and cost of
   * each item from the rows of the job card's issues (ISP out, reversals back) and its issue returns (IR in), at the
   * cost the ledger posted (the company's valuation method at issue time). An item issued without a BOM line gets a
   * line (origin ISSUE). Production returns of the finished item or scrap are not material.
   */
  async syncMaterial(tx: Tx, u: AuthUser, id: string) {
    const [issues, returns, lines] = await Promise.all([
      tx.issue.findMany({ where: { jobCardId: id }, select: { id: true } }),
      tx.issueReturn.findMany({ where: { jobCardId: id, kind: 'IR' }, select: { id: true } }),
      tx.jobCardMaterial.findMany({ where: { docId: id }, orderBy: { seq: 'asc' } }),
    ]);
    const rows = await tx.stockLedger.findMany({
      where: { tenantId: u.tenantId, OR: [{ docType: 'sto.issue', docId: { in: issues.map((i) => i.id) } }, { docType: 'sto.issue_return', docId: { in: returns.map((r) => r.id) } }] },
      select: { itemId: true, docType: true, qtyIn: true, qtyOut: true, value: true },
    });
    const byItem = new Map<string, typeof rows>();
    for (const r of rows) byItem.set(r.itemId, [...(byItem.get(r.itemId) ?? []), r]);
    let seq = lines.reduce((s, l) => Math.max(s, l.seq), 0);
    for (const [itemId, list] of byItem) {
      const out = list.filter((r) => r.docType === 'sto.issue');
      const back = list.filter((r) => r.docType === 'sto.issue_return');
      const issued = round(out.reduce((s, r) => s + num(r.qtyOut) - num(r.qtyIn), 0), 4);
      const returned = round(back.reduce((s, r) => s + num(r.qtyIn) - num(r.qtyOut), 0), 4);
      const cost = netMaterialCost(list.map((r) => ({ qtyIn: num(r.qtyIn), qtyOut: num(r.qtyOut), value: num(r.value) })));
      const data = { issuedQty: Math.max(0, issued), returnedQty: Math.max(0, returned), costRate: cost.rate, costAmount: Math.max(0, cost.value), updatedBy: u.userId };
      const line = lines.find((l) => l.itemId === itemId);
      if (line) {
        await tx.jobCardMaterial.update({ where: { tenantId: u.tenantId, id: line.id }, data });
      } else {
        const item = await tx.item.findFirstOrThrow({ where: { id: itemId, tenantId: u.tenantId }, select: { uomId: true } });
        await tx.jobCardMaterial.create({ data: { ...data, tenantId: u.tenantId, docId: id, seq: ++seq, itemId, uomId: item.uomId, requiredQty: 0, origin: 'ISSUE', createdBy: u.userId } });
      }
    }
    for (const l of lines.filter((x) => !byItem.has(x.itemId))) {
      if (num(l.issuedQty) || num(l.returnedQty) || num(l.costAmount)) await tx.jobCardMaterial.update({ where: { tenantId: u.tenantId, id: l.id }, data: { issuedQty: 0, returnedQty: 0, costRate: 0, costAmount: 0, updatedBy: u.userId } });
    }
    await this.recost(tx, u.tenantId, id);
  }

  /** The job card's cost per unit now (material posted plus process), the rate a production return brings the item in at. */
  async costPerUnit(tx: Tx, tenantId: string, id: string) {
    const jc = await tx.jobCard.findFirstOrThrow({ where: { id, tenantId }, select: { qty: true, totalAmount: true } });
    return num(jc.qty) > 0 ? round(num(jc.totalAmount) / num(jc.qty), 4) : 0;
  }

  /**
   * Produced quantity of a job card from its posted production returns of the finished item, in the posting
   * transaction: completed (CL) when the full quantity is in. Audited.
   */
  async syncProduced(tx: Tx, u: AuthUser, id: string) {
    const s = await tx.issueReturnLine.aggregate({ where: { purpose: 'FINISHED', doc: { jobCardId: id, status: 'AU' } }, _sum: { qty: true } });
    const jc = await tx.jobCard.findUniqueOrThrow({ where: { tenantId: u.tenantId, id } });
    const done = round(num(s._sum.qty), 4);
    const full = done >= num(jc.qty);
    const status = jc.status === 'AU' && full ? 'CL' : jc.status;
    await tx.jobCard.update({ where: { tenantId: u.tenantId, id }, data: { completedQty: done, status, ...(status === 'CL' && jc.status !== 'CL' ? { completedAt: new Date() } : {}), rowVersion: { increment: 1 }, updatedBy: u.userId } });
    if (status !== jc.status) await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'COMPLETE', entity: DOC, entityId: id, before: { status: jc.status, completedQty: jc.completedQty }, after: { status, completedQty: done } }, tx);
  }
}
