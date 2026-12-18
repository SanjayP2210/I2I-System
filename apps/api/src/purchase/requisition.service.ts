import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { REQUISITION_DOC, RequisitionAction, requisitionActionRefusal, RequisitionStatus, round } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { PENDING_STATUSES, yearScope } from '../common/year-scope';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, paging } from '../common/list';
import { NumberingService } from '../numbering/numbering.service';
import { MasterApprovalService } from '../masters/master-approval';
import { orderScope } from '../production/order-bom.service';
import { StockLedgerService } from '../stores/stock-ledger.service';
import { hidesCost } from '../stores/opening-stock.service';
import { fail, IndentService } from './indent.service';
import { ShortageService } from './shortage.service';
import { IssueService } from '../stores/issue.service';
import { JobCardService } from '../production/job-card.service';
import type { ActDto, RequisitionDto, RequisitionListQuery, UpdateRequisitionDto } from './purchase.dto';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const day = (d: string) => new Date(d.slice(0, 10));
const DOC = REQUISITION_DOC.docType;

/**
 * Requisition ({T}/{B}/REQ/nnnnn/{FY}; 03 sto_requisition; 12 Stores "Requisition"): Production asks Stores for
 * material against a production order, an order or a job card. A draft is sent to Stores (Open); on an open one, Issue
 * makes a draft issue for what is still to be issued (issuing, numbering and posting come in the issue slice) and Indent
 * makes a draft indent for what usable stock cannot cover (no duplicate: less what open indents already ask for the
 * line). Close and cancel (with a reason). Branch and year scope, approved items, rowVersion, audit in the same transaction.
 */
@Injectable()
export class RequisitionService {
  constructor(
    private prisma: PrismaService, private audit: AuditService, private numbering: NumberingService, private masters: MasterApprovalService,
    private ledger: StockLedgerService, private indents: IndentService, private shortage: ShortageService, private issues: IssueService, private jobCards: JobCardService,
  ) {}

  private where(u: AuthUser, ctx: WorkContext, extra: Prisma.RequisitionWhereInput = {}): Prisma.RequisitionWhereInput {
    return { tenantId: u.tenantId, branchId: ctx.branchId, ...yearScope(ctx, PENDING_STATUSES.requisition), ...extra };
  }

  async list(u: AuthUser, ctx: WorkContext, q: RequisitionListQuery) {
    const p = paging(q);
    const text = q.q?.trim();
    const where = this.where(u, ctx, {
      ...(q.status ? { status: q.status } : {}),
      ...(text ? { OR: [{ docNo: { contains: text, mode: 'insensitive' } }, { jobCardNo: { contains: text, mode: 'insensitive' } }, { order: { docNo: { contains: text, mode: 'insensitive' } } }, { prodOrder: { docNo: { contains: text, mode: 'insensitive' } } }] } : {}),
    });
    const [items, total] = await Promise.all([
      this.prisma.requisition.findMany({
        where, orderBy: [{ docDate: 'desc' }, { docNo: 'desc' }], take: p.take, skip: p.skip,
        include: { order: { select: { id: true, docNo: true } }, prodOrder: { select: { id: true, docNo: true } }, jobCard: { select: { id: true, docNo: true } }, godown: { select: { code: true } }, _count: { select: { lines: true } } },
      }),
      this.prisma.requisition.count({ where }),
    ]);
    return listPage(items, total, p);
  }

  private async load(db: Db, u: AuthUser, ctx: WorkContext, id: string) {
    const row = await db.requisition.findFirst({ where: { id, ...this.where(u, ctx) } });
    if (!row) throw new NotFoundException('Requisition not found');
    return row;
  }

  async get(u: AuthUser, ctx: WorkContext, id: string, db: Db = this.prisma) {
    await this.load(db, u, ctx, id);
    const row = await db.requisition.findFirstOrThrow({
      where: { id, ...this.where(u, ctx) },
      include: {
        branch: { select: { code: true, name: true } }, godown: { select: { id: true, code: true, name: true } },
        order: { select: { id: true, docNo: true } }, prodOrder: { select: { id: true, docNo: true } }, jobCard: { select: { id: true, docNo: true, status: true } },
        lines: { orderBy: { seq: 'asc' }, include: { item: { select: { id: true, code: true, name: true } }, uom: { select: { code: true } } } },
        indents: { select: { id: true, docNo: true, status: true }, orderBy: { docNo: 'asc' } },
        issues: { select: { id: true, docNo: true, status: true, createdAt: true }, orderBy: { createdAt: 'asc' } },
      },
    });
    const ids = [row.enteredBy, row.createdBy].filter(Boolean) as string[];
    const users = ids.length ? await db.user.findMany({ where: { tenantId: u.tenantId, id: { in: ids } }, select: { id: true, fullName: true } }) : [];
    const stock = await this.shortage.freeStock(db, u.tenantId, row.branchId, row.lines.map((l) => l.itemId));
    return { ...row, enteredByName: users.find((x) => x.id === (row.enteredBy ?? row.createdBy))?.fullName ?? null, lines: row.lines.map((l) => ({ ...l, freeStock: Math.max(0, stock[l.itemId] ?? 0) })) };
  }

  /** Checks a requisition: date in the year, godown of the branch, order in scope, production order of the order, approved items. */
  private async prepare(tx: Tx, u: AuthUser, ctx: WorkContext, dto: RequisitionDto) {
    const { tenantId } = u;
    const fy = await tx.financialYear.findFirst({ where: { tenantId, code: ctx.fyCode } });
    const docDate = day(dto.docDate);
    if (fy && (docDate < fy.startDate || docDate > fy.endDate)) throw fail('DATE_OUTSIDE_YEAR', `The date must be in the financial year ${fy.code}`, 'docDate');
    if (dto.godownId) await this.ledger.assertPlace(tx, tenantId, ctx.branchId, dto.godownId, null, 'Godown');
    let orderId = dto.orderId ?? null;
    let prodOrderId = dto.prodOrderId ?? null;
    let jobCardNo = dto.jobCardNo?.trim() || null;
    if (dto.jobCardId) {
      // 3f-1: a real job card of the branch, authorised; it names the production order and the order.
      const jc = await this.jobCards.liveCard(tx, u, ctx.branchId, dto.jobCardId);
      if (prodOrderId && prodOrderId !== jc.prodOrderId) throw fail('PROD_ORDER_NOT_OF_JOB_CARD', 'The production order is not the job card\'s', 'prodOrderId');
      if (orderId && orderId !== jc.orderId) throw fail('PROD_ORDER_NOT_OF_ORDER', 'The job card belongs to another order', 'jobCardId');
      prodOrderId = jc.prodOrderId;
      jobCardNo = jc.docNo;
    }
    if (prodOrderId) {
      const p = await tx.prodOrder.findFirst({ where: { id: prodOrderId, tenantId, branchId: ctx.branchId }, select: { orderId: true } });
      if (!p) throw new NotFoundException('Production order not found');
      if (orderId && p.orderId !== orderId) throw fail('PROD_ORDER_NOT_OF_ORDER', 'The production order belongs to another order', 'prodOrderId');
      orderId = p.orderId;
    }
    if (orderId && !(await tx.order.count({ where: { id: orderId, ...(await orderScope(tx, u, ctx)) } }))) throw new NotFoundException('Order not found');
    if (!orderId && !jobCardNo) throw fail('PURPOSE_REQUIRED', 'Say what the material is for: a production order, an order or a job card', 'orderId');
    const stock = await this.shortage.freeStock(tx, tenantId, ctx.branchId, dto.lines.map((l) => l.itemId));
    const lines: Omit<Prisma.RequisitionLineCreateManyInput, 'docId'>[] = [];
    for (const [i, l] of dto.lines.entries()) {
      await this.masters.assertUsable(tx, 'item', tenantId, l.itemId);
      const item = await tx.item.findFirstOrThrow({ where: { id: l.itemId, tenantId }, select: { uomId: true } });
      lines.push({ tenantId, seq: i + 1, itemId: l.itemId, uomId: item.uomId, qty: l.qty, stockQty: Math.max(0, stock[l.itemId] ?? 0), requiredDate: l.requiredDate ? day(l.requiredDate) : null, remarks: l.remarks?.trim() || null, createdBy: u.userId, updatedBy: u.userId });
    }
    const data = {
      docDate, requiredDate: dto.requiredDate ? day(dto.requiredDate) : null, godownId: dto.godownId ?? null, department: dto.department?.trim() || null,
      orderId, prodOrderId, jobCardId: dto.jobCardId ?? null, jobCardNo, remarks: dto.remarks?.trim() || null,
    };
    return { data, lines };
  }

  async create(u: AuthUser, ctx: WorkContext, dto: RequisitionDto) {
    return this.prisma.$transaction(async (tx) => {
      const { data, lines } = await this.prepare(tx, u, ctx, dto);
      const docNo = await this.numbering.next({ tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode }, REQUISITION_DOC.series, tx);
      const row = await tx.requisition.create({ data: { ...data, tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, docNo, status: 'DR', createdBy: u.userId, updatedBy: u.userId } });
      await tx.requisitionLine.createMany({ data: lines.map((l) => ({ ...l, docId: row.id })) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: DOC, entityId: row.id, after: { docNo, ...data, lines } }, tx);
      return this.get(u, ctx, row.id, tx);
    });
  }

  private async refuse(u: AuthUser, row: { id: string; status: string }, action: RequisitionAction) {
    const why = requisitionActionRefusal(row.status as RequisitionStatus, action);
    if (!why) return;
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'STATUS_REFUSED', entity: DOC, entityId: row.id, before: { status: row.status }, after: { action }, reason: why });
    throw fail('INVALID_STATUS', why);
  }

  async update(u: AuthUser, ctx: WorkContext, id: string, { rowVersion, ...dto }: UpdateRequisitionDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, 'edit');
      const { data, lines } = await this.prepare(tx, u, ctx, dto);
      const res = await tx.requisition.updateMany({ where: { id, tenantId: u.tenantId, rowVersion, status: before.status }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await tx.requisitionLine.deleteMany({ where: { docId: id } });
      await tx.requisitionLine.createMany({ data: lines.map((l) => ({ ...l, docId: id })) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: DOC, entityId: id, before, after: { ...data, lines } }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /** Send to Stores (submit), close, cancel (reason), Issue (draft issue) or Indent (draft indent). */
  async act(u: AuthUser, ctx: WorkContext, id: string, action: Exclude<RequisitionAction, 'edit'>, dto: ActDto) {
    // Issue and Indent are guarded by sto.issue.create and pur.indent.create; the requisition must be visible too.
    if ((action === 'issue' || action === 'indent') && !u.permissions.includes('sto.requisition.view')) throw new ForbiddenException('Missing permission sto.requisition.view');
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, action);
      const reason = dto.reason?.trim() || null;
      if (action === 'cancel' && !reason) throw new BadRequestException({ code: 'REASON_REQUIRED', message: 'Give a reason to cancel the requisition', fieldErrors: [{ field: 'reason', message: 'Required' }] });
      const lines = await tx.requisitionLine.findMany({ where: { docId: id }, orderBy: { seq: 'asc' } });
      let data: Prisma.RequisitionUncheckedUpdateManyInput = {};
      let after: Record<string, unknown> = {};
      switch (action) {
        case 'submit': data = { status: 'OP', enteredBy: u.userId }; break;
        case 'close': data = { status: 'CL' }; break;
        case 'cancel': data = { status: 'CN', reason }; break;
        case 'issue': {
          if (await tx.issue.count({ where: { requisitionId: id, status: 'DR' } })) throw fail('DRAFT_ISSUE_EXISTS', 'A draft issue for this requisition is already waiting for Stores');
          // 3f-1: a numbered draft issue (ISP series) that links back to the requisition, from its godown.
          const issue = await this.issues.createFromRequisition(tx, u, before);
          after = { issueId: issue.id, issueNo: issue.docNo };
          break;
        }
        case 'indent': {
          const stock = await this.shortage.freeStock(tx, u.tenantId, before.branchId, lines.map((l) => l.itemId));
          const want = [];
          for (const l of lines) {
            const open = await tx.indentLine.aggregate({ where: { requisitionLineId: l.id, doc: { status: { in: ['DR', 'SB', 'AU'] } } }, _sum: { qty: true } });
            const lack = round(num(l.qty) - num(l.issuedQty) - Math.max(0, stock[l.itemId] ?? 0) - num(open._sum.qty), 4);
            if (lack > 0) want.push({ itemId: l.itemId, qty: lack, requiredDate: l.requiredDate ?? before.requiredDate, source: 'SHORTAGE' as const, newPart: false, requisitionLineId: l.id, remarks: null });
          }
          if (!want.length) throw fail('NOTHING_TO_INDENT', 'Stock and open indents already cover this requisition');
          const indent = await this.indents.createIn(tx, { tenantId: u.tenantId, userId: u.userId, hideCost: hidesCost(u) }, before.branchId, before.fyCode, {
            docDate: before.docDate, department: 'PRODUCTION', orderId: before.orderId, prodOrderId: before.prodOrderId, requisitionId: id, machineDetails: null, manualReason: null, remarks: `From requisition ${before.docNo}`,
          }, want);
          after = { indentId: indent.id, indentNo: indent.docNo };
          break;
        }
      }
      const res = await tx.requisition.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: before.status }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: action.toUpperCase(), entity: DOC, entityId: id, before: { status: before.status }, after: { status: data.status ?? before.status, ...after }, reason: reason ?? undefined }, tx);
      return this.get(u, ctx, id, tx);
    });
  }
}
