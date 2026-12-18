import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ISSUE_DOC, IssueAction, issueActionRefusal, issueQtyRefusal, IssueStatus, issueStockTypeRefusal, pendingIssue, returnableQty, round } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, paging } from '../common/list';
import { NumberingService } from '../numbering/numbering.service';
import { ApprovalService } from '../workflow/approval.service';
import { MasterApprovalService } from '../masters/master-approval';
import { orderScope } from '../production/order-bom.service';
import { JobCardService } from '../production/job-card.service';
import { StockLedgerService } from './stock-ledger.service';
import { hidesCost } from './opening-stock.service';
import { fail } from './gate-pass.service';
import type { IssueActDto, IssueDto, IssueListQuery, PendingRequisitionQuery, UpdateIssueDto } from './issue.dto';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const day = (d: string) => new Date(d.slice(0, 10));
const ymd = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const DOC = ISSUE_DOC.docType;
type LineData = Omit<Prisma.IssueLineCreateManyInput, 'docId'>;
const strip = (o: Record<string, unknown>, keys: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
const LINE_MONEY = ['rate', 'value'];
/** Issues that still hold their quantity (drafts and rejected ones too, so two issues cannot both take the same request). */
const LIVE: Prisma.IssueWhereInput = { status: { not: 'CN' } };

/**
 * Issue Entry (3f-1, /stores/issues; 12 Stores "Issue Entry"; sto.issue): Stores issues material to production against
 * a requisition, a job card or a production order, from a godown of the branch. Numbered from its voucher type's
 * series (Issue for production, ISP) on saving. Each line shows the usable stock in the godown (fresh, outside
 * rejected-stock locations); QC hold and rejected stock are never issued. The last approval (Approval Rules on the
 * value, maker-checker) posts the stock out through the voucher type at the valuation cost of the day (FIFO or weighted
 * average), refused beyond usable stock unless the company allows negative stock; the requisition and the job card
 * follow. Cancel with a reason reverses the stock, refused once material came back against it. Branch and year scope,
 * approved masters, rowVersion, hidden rates, audit in the same transaction.
 */
@Injectable()
export class IssueService {
  constructor(
    private prisma: PrismaService, private audit: AuditService, private numbering: NumberingService, private approvals: ApprovalService,
    private masters: MasterApprovalService, private ledger: StockLedgerService, private jobCards: JobCardService,
  ) {}

  private where(u: AuthUser, ctx: WorkContext, extra: Prisma.IssueWhereInput = {}): Prisma.IssueWhereInput {
    return { tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, ...extra };
  }

  private shape<T extends Record<string, unknown>>(u: AuthUser, row: T): T {
    if (!hidesCost(u)) return row;
    const out = strip(row, ['totalValue']);
    if (Array.isArray(row.lines)) out.lines = (row.lines as Record<string, unknown>[]).map((l) => strip(l, LINE_MONEY));
    return out as T;
  }

  private async names(db: Db, tenantId: string, ids: (string | null)[]) {
    const list = [...new Set(ids.filter(Boolean))] as string[];
    const users = list.length ? await db.user.findMany({ where: { tenantId, id: { in: list } }, select: { id: true, fullName: true } }) : [];
    return (id: string | null) => users.find((x) => x.id === id)?.fullName ?? null;
  }

  async list(u: AuthUser, ctx: WorkContext, q: IssueListQuery) {
    const p = paging(q);
    const text = q.q?.trim();
    const where = this.where(u, ctx, {
      ...(q.status ? { status: q.status } : {}), ...(q.requisitionId ? { requisitionId: q.requisitionId } : {}),
      ...(q.jobCardId ? { jobCardId: q.jobCardId } : {}), ...(q.prodOrderId ? { prodOrderId: q.prodOrderId } : {}),
      ...(text ? { OR: [
        { docNo: { contains: text, mode: 'insensitive' } }, { issueTo: { contains: text, mode: 'insensitive' } }, { requisition: { docNo: { contains: text, mode: 'insensitive' } } },
        { jobCard: { docNo: { contains: text, mode: 'insensitive' } } }, { prodOrder: { docNo: { contains: text, mode: 'insensitive' } } },
        { lines: { some: { item: { OR: [{ code: { contains: text, mode: 'insensitive' } }, { name: { contains: text, mode: 'insensitive' } }] } } } },
      ] } : {}),
    });
    const [items, total] = await Promise.all([
      this.prisma.issue.findMany({
        where, orderBy: q.status === 'SB' ? [{ submittedAt: 'asc' }] : [{ docDate: 'desc' }, { createdAt: 'desc' }], take: p.take, skip: p.skip,
        include: {
          godown: { select: { code: true } }, requisition: { select: { id: true, docNo: true } }, jobCard: { select: { id: true, docNo: true } },
          prodOrder: { select: { id: true, docNo: true } }, order: { select: { id: true, docNo: true } }, _count: { select: { lines: true } },
        },
      }),
      this.prisma.issue.count({ where }),
    ]);
    const name = await this.names(this.prisma, u.tenantId, items.flatMap((r) => [r.enteredBy, r.authBy]));
    return listPage(items.map((r) => this.shape(u, { ...r, enteredByName: name(r.enteredBy), authByName: name(r.authBy) })), total, p);
  }

  async load(db: Db, u: AuthUser, ctx: WorkContext, id: string) {
    const row = await db.issue.findFirst({ where: { id, ...this.where(u, ctx) } });
    if (!row) throw new NotFoundException('Issue not found');
    return row;
  }

  async get(u: AuthUser, ctx: WorkContext, id: string, db: Db = this.prisma) {
    await this.load(db, u, ctx, id);
    const row = await db.issue.findFirstOrThrow({
      where: { id, ...this.where(u, ctx) },
      include: {
        branch: { select: { code: true, name: true } }, voucherType: { select: { id: true, code: true, name: true } }, godown: { select: { id: true, code: true, name: true } },
        requisition: { select: { id: true, docNo: true, status: true } }, jobCard: { select: { id: true, docNo: true, status: true } },
        prodOrder: { select: { id: true, docNo: true } }, order: { select: { id: true, docNo: true, party: { select: { name: true } } } },
        lines: {
          orderBy: { seq: 'asc' },
          include: {
            item: { select: { id: true, code: true, name: true } }, uom: { select: { code: true } }, location: { select: { id: true, code: true, name: true } },
            returnLines: { where: { doc: { status: { not: 'CN' } } }, select: { qty: true } },
          },
        },
        returns: { select: { id: true, docNo: true, kind: true, status: true }, orderBy: { createdAt: 'asc' } },
      },
    });
    const name = await this.names(db, u.tenantId, [row.enteredBy, row.authBy, row.cancelledBy]);
    const waitingFor = row.status === 'SB' ? (await this.approvals.chain(u.tenantId, DOC, row.totalValue, db)).find((s) => s.step === row.approvalStep)?.roleName ?? null : null;
    const lines = row.lines.map(({ returnLines, ...l }) => ({ ...l, returnable: row.status === 'AU' ? returnableQty(num(l.qty), returnLines.reduce((s, r) => s + num(r.qty), 0)) : 0 }));
    return this.shape(u, { ...row, lines, waitingFor, enteredByName: name(row.enteredBy), authByName: name(row.authBy), cancelledByName: name(row.cancelledBy) });
  }

  /** The voucher type of an issue: its stock effect must reduce stock (06 Stock effect is data). */
  private async voucher(db: Db, tenantId: string, code?: string) {
    const vt = await this.ledger.voucher(db, tenantId, code || ISSUE_DOC.voucher);
    if (vt.stockEffect !== '-1') throw fail('VOUCHER_EFFECT', `Voucher type ${vt.code} must reduce stock (-1) to issue material: change it on the Voucher Types page`, 'voucherCode');
    if (vt.docType && vt.docType !== DOC) throw fail('VOUCHER_NOT_FOR_ISSUE', `Voucher type ${vt.code} is not an issue voucher type`, 'voucherCode');
    return vt;
  }

  /** What is still to issue on each requisition line: asked less the quantity on other live issues. */
  private async requisitionLeft(db: Db, requisitionId: string, exceptIssueId?: string) {
    const lines = await db.requisitionLine.findMany({ where: { docId: requisitionId }, orderBy: { seq: 'asc' } });
    const on = await db.issueLine.groupBy({ by: ['requisitionLineId'], where: { requisitionLineId: { in: lines.map((l) => l.id) }, doc: { ...LIVE, ...(exceptIssueId ? { id: { not: exceptIssueId } } : {}) } }, _sum: { qty: true } });
    return new Map(lines.map((l) => [l.id, { line: l, left: pendingIssue(num(l.qty), num(on.find((o) => o.requisitionLineId === l.id)?._sum.qty)) }]));
  }

  /** What is still to issue on each job card material line: required less the quantity on other live issues. */
  private async jobCardLeft(db: Db, jobCardId: string, exceptIssueId?: string) {
    const lines = await db.jobCardMaterial.findMany({ where: { docId: jobCardId }, orderBy: { seq: 'asc' } });
    const on = await db.issueLine.groupBy({ by: ['jobCardLineId'], where: { jobCardLineId: { in: lines.map((l) => l.id) }, doc: { ...LIVE, ...(exceptIssueId ? { id: { not: exceptIssueId } } : {}) } }, _sum: { qty: true } });
    return new Map(lines.map((l) => [l.id, { line: l, left: pendingIssue(num(l.requiredQty), num(on.find((o) => o.jobCardLineId === l.id)?._sum.qty) + num(l.returnedQty)) }]));
  }

  /**
   * Checks an issue: the date in the year; the voucher type; a usable godown of the branch; what it is for (an open
   * requisition, an authorised job card or production order of the branch, an order in the user's scope); approved
   * items; fresh stock only, from a usable location of the godown; quantities within what was asked and the usable
   * stock (unless negative stock is allowed). Rate and value at the valuation rate of the day, for the approval amount.
   */
  private async prepare(tx: Tx, u: AuthUser, ctx: WorkContext, dto: IssueDto, exceptId?: string) {
    const { tenantId } = u;
    const fy = await tx.financialYear.findFirst({ where: { tenantId, code: ctx.fyCode } });
    const docDate = day(dto.docDate);
    if (fy && (docDate < fy.startDate || docDate > fy.endDate)) throw fail('DATE_OUTSIDE_YEAR', `The date must be in the financial year ${fy.code}`, 'docDate');
    const vt = await this.voucher(tx, tenantId, dto.voucherCode);
    await this.ledger.assertPlace(tx, tenantId, ctx.branchId, dto.godownId, null, 'Godown', true);
    let jobCardId = dto.jobCardId ?? null;
    let prodOrderId = dto.prodOrderId ?? null;
    let orderId: string | null = null;
    const requisitionId = dto.requisitionId ?? null;
    if (requisitionId) {
      const r = await tx.requisition.findFirst({ where: { id: requisitionId, tenantId, branchId: ctx.branchId } });
      if (!r) throw new NotFoundException('Requisition not found');
      if (r.status !== 'OP') throw fail('REQUISITION_NOT_OPEN', `Requisition ${r.docNo} is not open with Stores`, 'requisitionId');
      jobCardId = jobCardId ?? r.jobCardId;
      prodOrderId = prodOrderId ?? r.prodOrderId;
      orderId = r.orderId;
    }
    if (jobCardId) {
      const jc = await this.jobCards.liveCard(tx, u, ctx.branchId, jobCardId);
      if (prodOrderId && prodOrderId !== jc.prodOrderId) throw fail('PROD_ORDER_NOT_OF_JOB_CARD', 'The production order is not the job card\'s', 'prodOrderId');
      prodOrderId = jc.prodOrderId;
      orderId = jc.orderId;
    } else if (prodOrderId) {
      const po = await tx.prodOrder.findFirst({ where: { id: prodOrderId, tenantId, branchId: ctx.branchId } });
      if (!po) throw new NotFoundException('Production order not found');
      if (po.status !== 'AU') throw fail('PROD_ORDER_NOT_AUTHORISED', `Production order ${po.docNo} is not authorised and in production`, 'prodOrderId');
      orderId = po.orderId;
    }
    if (!requisitionId && !jobCardId && !prodOrderId) throw fail('PURPOSE_REQUIRED', 'Say what the material is for: a requisition, a job card or a production order', 'requisitionId');
    if (orderId && !(await tx.order.count({ where: { id: orderId, ...(await orderScope(tx, u, ctx)) } }))) throw new NotFoundException('Order not found');
    const reqLeft = requisitionId ? await this.requisitionLeft(tx, requisitionId, exceptId) : null;
    const jcLeft = jobCardId ? await this.jobCardLeft(tx, jobCardId, exceptId) : null;
    const allowNegative = (await this.ledger.settings(tx, tenantId)).allowNegativeStock;
    const lines: LineData[] = [];
    // Two lines of one item from one place share its stock.
    const want = new Map<string, number>();
    for (const [i, l] of dto.lines.entries()) {
      const at = `Line ${i + 1}`;
      await this.masters.assertUsable(tx, 'item', tenantId, l.itemId);
      const st = issueStockTypeRefusal(l.stockType ?? 'FRESH');
      if (st) throw fail('STOCK_TYPE_NOT_ISSUABLE', `${at}: ${st}`, 'lines');
      if (l.locationId) await this.ledger.assertPlace(tx, tenantId, ctx.branchId, dto.godownId, l.locationId, at, true);
      let requested = l.requestedQty ?? null;
      if (l.requisitionLineId) {
        const r = reqLeft?.get(l.requisitionLineId);
        if (!r) throw fail('REQUISITION_LINE', `${at}: the requisition line is not on this issue's requisition`, 'lines');
        if (r.line.itemId !== l.itemId) throw fail('REQUISITION_LINE', `${at}: the item is not the requisition line's`, 'lines');
        requested = r.left;
      } else if (l.jobCardLineId) {
        const r = jcLeft?.get(l.jobCardLineId);
        if (!r) throw fail('JOB_CARD_LINE', `${at}: the material line is not on this issue's job card`, 'lines');
        if (r.line.itemId !== l.itemId) throw fail('JOB_CARD_LINE', `${at}: the item is not the job card line's`, 'lines');
        requested = r.left;
      }
      const usable = Math.max(0, await this.ledger.usable(tenantId, ctx.branchId, l.itemId, tx, dto.godownId, l.locationId));
      const key = `${l.itemId}|${l.locationId ?? ''}`;
      const total = round((want.get(key) ?? 0) + l.qty, 4);
      want.set(key, total);
      const why = issueQtyRefusal({ qty: l.qty, requestedQty: requested, usable: usable - (total - l.qty), allowNegative });
      if (why) throw fail(requested != null && l.qty > requested ? 'ISSUE_ABOVE_REQUESTED' : 'STOCK_NOT_AVAILABLE_IN_GODOWN', `${at}: ${why}`, 'lines');
      const item = await tx.item.findFirstOrThrow({ where: { id: l.itemId, tenantId }, select: { uomId: true } });
      const rate = (await this.ledger.valuation(tenantId, ctx.branchId, l.itemId, tx)).rate;
      lines.push({
        tenantId, seq: i + 1, itemId: l.itemId, uomId: item.uomId, locationId: l.locationId ?? null, stockType: 'FRESH', requestedQty: requested ?? l.qty, qty: l.qty, stockQty: usable,
        rate, value: round(l.qty * rate, 2), requisitionLineId: l.requisitionLineId ?? null, jobCardLineId: l.jobCardLineId ?? null, remarks: l.remarks?.trim() || null,
        createdBy: u.userId, updatedBy: u.userId,
      });
    }
    const header = {
      docDate, voucherTypeId: vt.id, godownId: dto.godownId, requisitionId, jobCardId, prodOrderId, orderId,
      issueTo: dto.issueTo?.trim() || null, department: dto.department?.trim() || null, serialNos: dto.serialNos?.trim() || null, remarks: dto.remarks?.trim() || null,
      totalQty: round(lines.reduce((s, l) => s + num(l.qty), 0), 4), totalValue: round(lines.reduce((s, l) => s + num(l.value), 0), 2),
    };
    return { vt, header, lines };
  }

  private auditable(u: AuthUser, header: Record<string, unknown>, lines: LineData[]) {
    return hidesCost(u) ? { ...strip(header, ['totalValue']), lines: lines.map((l) => strip(l as Record<string, unknown>, LINE_MONEY)) } : { ...header, lines };
  }

  /** Creates a draft issue, numbered from its voucher type's series of the branch. */
  create(u: AuthUser, ctx: WorkContext, dto: IssueDto) {
    return this.prisma.$transaction(async (tx) => {
      const { vt, header, lines } = await this.prepare(tx, u, ctx, dto);
      const docNo = await this.numbering.next({ tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode }, vt.seriesCode ?? vt.code, tx);
      const row = await tx.issue.create({ data: { ...header, tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, docNo, status: 'DR', createdBy: u.userId, updatedBy: u.userId } });
      await tx.issueLine.createMany({ data: lines.map((l) => ({ ...l, docId: row.id })) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: DOC, entityId: row.id, after: { docNo, voucher: vt.code, ...this.auditable(u, header, lines) } }, tx);
      return this.get(u, ctx, row.id, tx);
    });
  }

  /**
   * The Issue button of an open requisition (3b, numbered from 3f-1): a draft issue for what is still to issue on each
   * line, as much as the usable stock in the requisition's godown (else the branch's main godown) covers. Called in the
   * requisition's transaction.
   */
  async createFromRequisition(tx: Tx, u: AuthUser, r: { id: string; branchId: string; fyCode: string; docNo: string; godownId: string | null; jobCardId: string | null; prodOrderId: string | null; orderId: string | null; department: string | null }) {
    const vt = await this.voucher(tx, u.tenantId);
    const godownId = r.godownId ?? (await this.ledger.mainGodown(tx, u.tenantId, r.branchId));
    if (!godownId) throw fail('NO_GODOWN', 'This branch has no godown: add one on the Godowns page');
    const left = await this.requisitionLeft(tx, r.id);
    const lines: LineData[] = [];
    for (const { line, left: q } of left.values()) {
      if (q <= 0) continue;
      const usable = Math.max(0, await this.ledger.usable(u.tenantId, r.branchId, line.itemId, tx, godownId));
      const qty = Math.min(q, usable);
      const rate = (await this.ledger.valuation(u.tenantId, r.branchId, line.itemId, tx)).rate;
      lines.push({
        tenantId: u.tenantId, seq: lines.length + 1, itemId: line.itemId, uomId: line.uomId, stockType: 'FRESH', requestedQty: q, qty, stockQty: usable, rate, value: round(qty * rate, 2),
        requisitionLineId: line.id, createdBy: u.userId, updatedBy: u.userId,
      });
    }
    if (!lines.length) throw fail('NOTHING_TO_ISSUE', 'Everything on this requisition is already on an issue');
    const docNo = await this.numbering.next({ tenantId: u.tenantId, branchId: r.branchId, fyCode: r.fyCode }, vt.seriesCode ?? vt.code, tx);
    const header = {
      docDate: new Date(new Date().toISOString().slice(0, 10)), voucherTypeId: vt.id, godownId, requisitionId: r.id, jobCardId: r.jobCardId, prodOrderId: r.prodOrderId, orderId: r.orderId,
      department: r.department, remarks: `From requisition ${r.docNo}`, totalQty: round(lines.reduce((s, l) => s + num(l.qty), 0), 4), totalValue: round(lines.reduce((s, l) => s + num(l.value), 0), 2),
    };
    const issue = await tx.issue.create({ data: { ...header, tenantId: u.tenantId, branchId: r.branchId, fyCode: r.fyCode, docNo, status: 'DR', enteredBy: u.userId, createdBy: u.userId, updatedBy: u.userId } });
    await tx.issueLine.createMany({ data: lines.map((l) => ({ ...l, docId: issue.id })) });
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: DOC, entityId: issue.id, after: { docNo, voucher: vt.code, ...this.auditable(u, header, lines) } }, tx);
    return issue;
  }

  private async refuse(u: AuthUser, row: { id: string; status: string }, action: IssueAction, returned = false) {
    const why = issueActionRefusal(row.status as IssueStatus, action, 'Issue', { returned });
    if (!why) return;
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'STATUS_REFUSED', entity: DOC, entityId: row.id, before: { status: row.status }, after: { action }, reason: why });
    throw fail('INVALID_STATUS', why);
  }

  /** Changes a draft or rejected issue (back to draft). A draft made before 3f-1 gets its number now. */
  update(u: AuthUser, ctx: WorkContext, id: string, { rowVersion, ...dto }: UpdateIssueDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, 'edit');
      const { vt, header, lines } = await this.prepare(tx, u, ctx, dto, id);
      if (before.voucherTypeId && before.voucherTypeId !== vt.id && before.docNo) throw fail('VOUCHER_FIXED', 'An issue keeps its voucher type and number: make a new issue for another type', 'voucherCode');
      const docNo = before.docNo ?? (await this.numbering.next({ tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode }, vt.seriesCode ?? vt.code, tx));
      const res = await tx.issue.updateMany({ where: { id, tenantId: u.tenantId, rowVersion, status: before.status }, data: { ...header, docNo, status: 'DR', approvalStep: null, approverIds: [], ...versionBump(u) } });
      assertVersionMatched(res.count);
      await tx.issueLine.deleteMany({ where: { docId: id } });
      await tx.issueLine.createMany({ data: lines.map((l) => ({ ...l, docId: id })) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: DOC, entityId: id, before: this.shape(u, before as never), after: { docNo, status: 'DR', ...this.auditable(u, header, lines) } }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /**
   * Submit; approve (Approval Rules on the value, maker-checker; the last approval posts the stock out through the
   * voucher type); reject and cancel with a reason (cancel reverses posted stock, refused once material came back).
   */
  act(u: AuthUser, ctx: WorkContext, id: string, action: Exclude<IssueAction, 'edit'>, dto: IssueActDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      const lines = await tx.issueLine.findMany({ where: { docId: id }, orderBy: { seq: 'asc' } });
      const returned = (await tx.issueReturnLine.count({ where: { issueLineId: { in: lines.map((l) => l.id) }, doc: { status: { not: 'CN' } } } })) > 0;
      await this.refuse(u, before, action, returned);
      const reason = dto.reason?.trim() || null;
      if ((action === 'reject' || action === 'cancel') && !reason) {
        throw new BadRequestException({ code: 'REASON_REQUIRED', message: `Give a reason to ${action} the issue`, fieldErrors: [{ field: 'reason', message: 'Required' }] });
      }
      const now = new Date();
      let data: Prisma.IssueUncheckedUpdateManyInput;
      let auditAction = action.toUpperCase();
      let posted = false;
      switch (action) {
        case 'submit': {
          if (!before.docNo || !before.voucherTypeId) throw fail('SAVE_FIRST', 'Save the issue first: it gets its number and voucher type on saving');
          if (!lines.some((l) => num(l.qty) > 0)) throw fail('NOTHING_TO_ISSUE', 'Give a quantity to issue on at least one line');
          for (const l of lines) await this.masters.assertUsable(tx, 'item', u.tenantId, l.itemId);
          const first = await this.approvals.nextApprover(u.tenantId, DOC, before.totalValue.toString());
          data = { status: 'SB', enteredBy: u.userId, submittedAt: now, approvalStep: first?.step ?? null, approverIds: [], reason: null };
          break;
        }
        case 'approve': {
          for (const l of lines) await this.masters.assertUsable(tx, 'item', u.tenantId, l.itemId);
          if (before.jobCardId) await this.jobCards.liveCard(tx, u, before.branchId, before.jobCardId);
          const d = await this.approvals.approve(u, { docType: DOC, docId: id, amount: before.totalValue.toString(), entryUserId: before.enteredBy, atStep: before.approvalStep, approvedBy: before.approverIds }, tx);
          const approverIds = [...before.approverIds, u.userId];
          if (d.outcome !== 'APPROVED') { data = { approvalStep: d.nextStep, approverIds }; auditAction = 'NEXT_STEP'; break; }
          const vt = await tx.voucherType.findUniqueOrThrow({ where: { tenantId: u.tenantId, id: before.voucherTypeId! } });
          // Out of the godown through the voucher type (ISP: -1), usable stock only, at the valuation cost of the day.
          await this.ledger.dispatch(tx, u, {
            branchId: before.branchId, fyCode: before.fyCode, txnDate: before.docDate, voucherCode: vt.code, docType: DOC, docId: id, docNo: before.docNo!, orderId: before.orderId,
            lines: lines.filter((l) => num(l.qty) > 0).map((l) => ({ lineId: l.id, itemId: l.itemId, qty: num(l.qty), godownId: before.godownId, locationId: l.locationId })),
          });
          await this.costLines(tx, u.tenantId, id);
          data = { status: 'AU', authBy: u.userId, authAt: now, approverIds, reason: null };
          auditAction = 'AUTHORISE';
          posted = true;
          break;
        }
        case 'reject':
          if (before.enteredBy === u.userId) {
            await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'REJECT_REFUSED', entity: DOC, entityId: id, reason: 'maker cannot reject own document' });
            throw new ForbiddenException({ code: 'MAKER_CHECKER', message: 'You submitted this issue, so another user must reject it' });
          }
          data = { status: 'RJ', reason };
          break;
        case 'cancel':
          if (before.status === 'AU') { await this.ledger.reverse(tx, u, DOC, id, `Issue ${before.docNo} cancelled: ${reason}`); posted = true; }
          data = { status: 'CN', reason, cancelledBy: u.userId, cancelledAt: now };
          break;
      }
      const res = await tx.issue.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: before.status }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      if (posted) {
        if (before.requisitionId) await this.syncRequisition(tx, u, before.requisitionId);
        if (before.jobCardId) await this.jobCards.syncMaterial(tx, u, before.jobCardId);
      }
      await this.audit.log({
        tenantId: u.tenantId, userId: u.userId, action: auditAction, entity: DOC, entityId: id,
        before: { status: before.status }, after: { status: data.status ?? before.status, ...(data.approvalStep ? { approvalStep: data.approvalStep } : {}) }, reason: reason ?? undefined,
      }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /** Each posted line takes the cost the stock ledger posted it at (the valuation method at issue time). */
  private async costLines(tx: Tx, tenantId: string, id: string) {
    const rows = await tx.stockLedger.groupBy({ by: ['docLineId'], where: { docType: DOC, docId: id, reversesId: null }, _sum: { qtyOut: true, value: true } });
    let total = 0;
    for (const r of rows) {
      if (!r.docLineId) continue;
      const q = num(r._sum.qtyOut);
      const v = round(num(r._sum.value), 2);
      total += v;
      await tx.issueLine.update({ where: { id: r.docLineId, tenantId }, data: { rate: q > 0 ? round(v / q, 4) : 0, value: v } });
    }
    await tx.issue.update({ where: { id, tenantId }, data: { totalValue: round(total, 2) } });
  }

  /**
   * A requisition in step with its posted issues, in the posting transaction: issued_qty of each line is the quantity
   * on posted issues; an open requisition fully issued closes (CL), and a closed one short again opens (OP). Audited.
   */
  async syncRequisition(tx: Tx, u: AuthUser, requisitionId: string) {
    const lines = await tx.requisitionLine.findMany({ where: { docId: requisitionId } });
    let full = true;
    for (const l of lines) {
      const s = await tx.issueLine.aggregate({ where: { requisitionLineId: l.id, doc: { status: 'AU' } }, _sum: { qty: true } });
      const issued = round(num(s._sum.qty), 4);
      if (issued < num(l.qty)) full = false;
      if (issued !== num(l.issuedQty)) await tx.requisitionLine.update({ where: { tenantId: u.tenantId, id: l.id }, data: { issuedQty: issued, updatedBy: u.userId } });
    }
    const r = await tx.requisition.findUniqueOrThrow({ where: { tenantId: u.tenantId, id: requisitionId }, select: { status: true } });
    const to = r.status === 'OP' && full ? 'CL' : r.status === 'CL' && !full ? 'OP' : null;
    if (!to) return;
    await tx.requisition.update({ where: { tenantId: u.tenantId, id: requisitionId }, data: { status: to, rowVersion: { increment: 1 }, updatedBy: u.userId } });
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: to === 'CL' ? 'CLOSE' : 'REOPEN', entity: 'sto.requisition', entityId: requisitionId, before: { status: r.status }, after: { status: to }, reason: to === 'CL' ? 'all material issued' : 'an issue was cancelled' }, tx);
  }

  /**
   * Pending Requisition (the issue form's button): lines of open requisitions of the branch (or the one given, or a job
   * card's) still to issue, net of live issues, with the usable stock in the branch.
   */
  async pendingRequisitions(u: AuthUser, ctx: WorkContext, q: PendingRequisitionQuery) {
    const p = paging(q, 50);
    const reqs = await this.prisma.requisition.findMany({
      where: { tenantId: u.tenantId, branchId: ctx.branchId, status: 'OP', ...(q.requisitionId ? { id: q.requisitionId } : {}), ...(q.jobCardId ? { jobCardId: q.jobCardId } : {}) },
      orderBy: [{ docDate: 'asc' }, { docNo: 'asc' }], take: 200,
      select: { id: true, docNo: true, docDate: true, requiredDate: true, godownId: true, jobCardId: true, prodOrderId: true, department: true, jobCard: { select: { docNo: true } }, prodOrder: { select: { docNo: true } } },
    });
    const rows = [];
    for (const r of reqs) {
      const left = await this.requisitionLeft(this.prisma, r.id, q.issueId);
      const lines = [...left.values()].filter((x) => x.left > 0);
      if (!lines.length) continue;
      const items = await this.prisma.item.findMany({ where: { tenantId: u.tenantId, id: { in: lines.map((x) => x.line.itemId) } }, select: { id: true, code: true, name: true, uom: { select: { code: true } } } });
      for (const { line, left: l } of lines) {
        const item = items.find((i) => i.id === line.itemId)!;
        rows.push({
          requisitionId: r.id, requisitionNo: r.docNo, requisitionDate: ymd(r.docDate), requiredDate: ymd(line.requiredDate ?? r.requiredDate), godownId: r.godownId, department: r.department,
          jobCardId: r.jobCardId, jobCardNo: r.jobCard?.docNo ?? null, prodOrderId: r.prodOrderId, prodOrderNo: r.prodOrder?.docNo ?? null,
          requisitionLineId: line.id, itemId: line.itemId, itemCode: item.code, itemName: item.name, uom: item.uom?.code ?? null, qty: num(line.qty), issuedQty: num(line.issuedQty), pending: l,
          usable: Math.max(0, await this.ledger.usable(u.tenantId, ctx.branchId, line.itemId, this.prisma)),
        });
      }
    }
    return listPage(rows.slice(p.skip, p.skip + p.take), rows.length, p);
  }
}
