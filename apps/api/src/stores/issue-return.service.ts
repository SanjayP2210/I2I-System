import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Prisma } from '@prisma/client';
import { ISSUE_RETURN_DOC, IssueAction, issueActionRefusal, IssueStatus, produceRefusal, returnableQty, returnAllLines, returnQtyRefusal, round, scrapMaterialRefusal, VOUCHER } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, paging } from '../common/list';
import { NumberingService } from '../numbering/numbering.service';
import { ApprovalService } from '../workflow/approval.service';
import { MasterApprovalService } from '../masters/master-approval';
import { JobCardService } from '../production/job-card.service';
import { PRODUCTION_COMPLETED, ProdOrderService, ProductionCompletedEvent } from '../production/prod-order.service';
import { StockLedgerService } from './stock-ledger.service';
import { hidesCost } from './opening-stock.service';
import { fail } from './gate-pass.service';
import { WipService } from './wip.service';
import type { IssueActDto, IssueReturnDto, IssueReturnListQuery, ProduceDto, ReturnAllDto, UpdateIssueReturnDto } from './issue.dto';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const day = (d: string) => new Date(d.slice(0, 10));
const DOC = ISSUE_RETURN_DOC.docType;
type LineData = Omit<Prisma.IssueReturnLineCreateManyInput, 'docId'>;
const strip = (o: Record<string, unknown>, keys: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
const LINE_MONEY = ['rate', 'value'];
const LIVE = { status: { not: 'CN' } } as const;

/**
 * Issue Return and Production Return (3f-1, /stores/issue-returns; 12 Stores "Issue Return"; sto.issue_return).
 * IR: unused material back from production against a posted issue of the branch, line by line within what is still out
 * (issued less live returns), at the cost the issue went out at. PR: the finished item (within what the job card or
 * production order still has to produce) or scrap from a job card or production order. Numbered from the voucher
 * type's series (IR or PR) on saving; the last approval (Approval Rules, maker-checker) posts the stock in (fresh)
 * through the voucher type. A posted production return of the finished item brings it in at the job card's cost per
 * unit, counts as produced on the job card (completed when all is in) and as progress on its production order, which
 * raises production.completed when that completes. Cancel with a reason reverses the stock (refused once the stock is
 * used, and for a finished item already on the production order's progress). Branch and year scope, rowVersion,
 * hidden rates, audit in the same transaction.
 */
@Injectable()
export class IssueReturnService {
  constructor(
    private prisma: PrismaService, private audit: AuditService, private numbering: NumberingService, private approvals: ApprovalService,
    private masters: MasterApprovalService, private ledger: StockLedgerService, private jobCards: JobCardService, private prodOrders: ProdOrderService,
    private wip: WipService,
    private events: EventEmitter2,
  ) {}

  private where(u: AuthUser, ctx: WorkContext, extra: Prisma.IssueReturnWhereInput = {}): Prisma.IssueReturnWhereInput {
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

  async list(u: AuthUser, ctx: WorkContext, q: IssueReturnListQuery) {
    const p = paging(q);
    const text = q.q?.trim();
    const where = this.where(u, ctx, {
      ...(q.status ? { status: q.status } : {}), ...(q.kind ? { kind: q.kind } : {}), ...(q.issueId ? { issueId: q.issueId } : {}), ...(q.jobCardId ? { jobCardId: q.jobCardId } : {}),
      ...(text ? { OR: [
        { docNo: { contains: text, mode: 'insensitive' } }, { returnFrom: { contains: text, mode: 'insensitive' } }, { issue: { docNo: { contains: text, mode: 'insensitive' } } },
        { jobCard: { docNo: { contains: text, mode: 'insensitive' } } }, { prodOrder: { docNo: { contains: text, mode: 'insensitive' } } },
      ] } : {}),
    });
    const [items, total] = await Promise.all([
      this.prisma.issueReturn.findMany({
        where, orderBy: q.status === 'SB' ? [{ submittedAt: 'asc' }] : [{ docDate: 'desc' }, { docNo: 'desc' }], take: p.take, skip: p.skip,
        include: { godown: { select: { code: true } }, issue: { select: { id: true, docNo: true } }, jobCard: { select: { id: true, docNo: true } }, prodOrder: { select: { id: true, docNo: true } } },
      }),
      this.prisma.issueReturn.count({ where }),
    ]);
    const name = await this.names(this.prisma, u.tenantId, items.flatMap((r) => [r.enteredBy, r.authBy]));
    return listPage(items.map((r) => this.shape(u, { ...r, enteredByName: name(r.enteredBy), authByName: name(r.authBy) })), total, p);
  }

  async load(db: Db, u: AuthUser, ctx: WorkContext, id: string) {
    const row = await db.issueReturn.findFirst({ where: { id, ...this.where(u, ctx) } });
    if (!row) throw new NotFoundException('Issue return not found');
    return row;
  }

  async get(u: AuthUser, ctx: WorkContext, id: string, db: Db = this.prisma) {
    await this.load(db, u, ctx, id);
    const row = await db.issueReturn.findFirstOrThrow({
      where: { id, ...this.where(u, ctx) },
      include: {
        branch: { select: { code: true, name: true } }, voucherType: { select: { id: true, code: true, name: true } }, godown: { select: { id: true, code: true, name: true } },
        issue: { select: { id: true, docNo: true } }, jobCard: { select: { id: true, docNo: true, qty: true, completedQty: true } }, prodOrder: { select: { id: true, docNo: true } },
        order: { select: { id: true, docNo: true } },
        lines: { orderBy: { seq: 'asc' }, include: { item: { select: { id: true, code: true, name: true } }, uom: { select: { code: true } }, location: { select: { id: true, code: true, name: true } }, issueLine: { select: { id: true, qty: true, seq: true } } } },
      },
    });
    const name = await this.names(db, u.tenantId, [row.enteredBy, row.authBy, row.cancelledBy]);
    const waitingFor = row.status === 'SB' ? (await this.approvals.chain(u.tenantId, DOC, row.totalValue, db)).find((s) => s.step === row.approvalStep)?.roleName ?? null : null;
    return this.shape(u, { ...row, waitingFor, enteredByName: name(row.enteredBy), authByName: name(row.authBy), cancelledByName: name(row.cancelledBy) });
  }

  /** The voucher type of a return kind (IR or PR): its stock effect must add stock. */
  private async voucher(db: Db, tenantId: string, kind: 'IR' | 'PR') {
    const vt = await this.ledger.voucher(db, tenantId, kind === 'IR' ? VOUCHER.ISSUE_RETURN : VOUCHER.PRODUCTION_RETURN);
    if (vt.stockEffect !== '1') throw fail('VOUCHER_EFFECT', `Voucher type ${vt.code} must add stock (+1) to take material back: change it on the Voucher Types page`);
    return vt;
  }

  /** What may still come back on each line of an issue: issued less the quantity on other live returns. */
  private async issueReturnable(db: Db, issueId: string, exceptId?: string) {
    const lines = await db.issueLine.findMany({ where: { docId: issueId }, orderBy: { seq: 'asc' } });
    const on = await db.issueReturnLine.groupBy({ by: ['issueLineId'], where: { issueLineId: { in: lines.map((l) => l.id) }, doc: { ...LIVE, ...(exceptId ? { id: { not: exceptId } } : {}) } }, _sum: { qty: true } });
    return new Map(lines.map((l) => [l.id, { line: l, left: returnableQty(num(l.qty), num(on.find((o) => o.issueLineId === l.id)?._sum.qty)) }]));
  }

  /** What a job card or production order still has to produce, net of live production returns of the finished item. */
  private async produceLeft(db: Db, tenantId: string, src: { jobCardId: string | null; prodOrderId: string | null }, exceptId?: string) {
    const docWhere = { ...LIVE, ...(exceptId ? { id: { not: exceptId } } : {}) };
    if (src.jobCardId) {
      const jc = await db.jobCard.findFirstOrThrow({ where: { id: src.jobCardId, tenantId } });
      const on = await db.issueReturnLine.aggregate({ where: { purpose: 'FINISHED', doc: { ...docWhere, jobCardId: jc.id, status: { notIn: ['CN', 'AU'] } } }, _sum: { qty: true } });
      return { itemId: jc.itemId, qty: num(jc.qty), done: round(num(jc.completedQty) + num(on._sum.qty), 4), label: `job card ${jc.docNo}` };
    }
    const po = await db.prodOrder.findFirstOrThrow({ where: { id: src.prodOrderId!, tenantId } });
    const on = await db.issueReturnLine.aggregate({ where: { purpose: 'FINISHED', doc: { ...docWhere, prodOrderId: po.id, jobCardId: null, status: { notIn: ['CN', 'AU'] } } }, _sum: { qty: true } });
    const viaCards = await db.issueReturnLine.aggregate({ where: { purpose: 'FINISHED', doc: { ...docWhere, prodOrderId: po.id, jobCardId: { not: null }, status: { notIn: ['CN', 'AU'] } } }, _sum: { qty: true } });
    return { itemId: po.itemId, qty: num(po.qty), done: round(num(po.completedQty) + num(on._sum.qty) + num(viaCards._sum.qty), 4), label: `production order ${po.docNo}` };
  }

  /**
   * What of a material is out on a job card (or a production order issued to without a job card): posted issues less
   * posted issue returns less scrap of it on other live production returns (3f-2).
   */
  async materialOut(db: Db, src: { jobCardId: string | null; prodOrderId: string | null }, itemId: string, exceptId?: string) {
    const issueSrc = src.jobCardId ? { jobCardId: src.jobCardId } : { prodOrderId: src.prodOrderId, jobCardId: null };
    const [issued, returned, scrap] = await Promise.all([
      db.issueLine.aggregate({ where: { itemId, doc: { ...issueSrc, status: 'AU' } }, _sum: { qty: true } }),
      db.issueReturnLine.aggregate({ where: { purpose: 'MATERIAL', itemId, doc: { status: 'AU' }, issueLine: { doc: issueSrc } }, _sum: { qty: true } }),
      db.issueReturnLine.aggregate({ where: { purpose: 'SCRAP', scrapOfItemId: itemId, doc: { ...LIVE, ...issueSrc, ...(exceptId ? { id: { not: exceptId } } : {}) } }, _sum: { scrapOfQty: true } }),
    ]);
    return round(num(issued._sum.qty) - num(returned._sum.qty) - num(scrap._sum.scrapOfQty), 4);
  }

  /**
   * Checks a return: the date in the year; for IR a posted issue of the branch and its lines within what is still
   * out; for PR an authorised job card or production order of the branch, the finished item within what is still to
   * produce, scrap of an approved item; a usable godown and location of the branch.
   */
  private async prepare(tx: Tx, u: AuthUser, ctx: WorkContext, dto: IssueReturnDto, exceptId?: string) {
    const { tenantId } = u;
    const fy = await tx.financialYear.findFirst({ where: { tenantId, code: ctx.fyCode } });
    const docDate = day(dto.docDate);
    if (fy && (docDate < fy.startDate || docDate > fy.endDate)) throw fail('DATE_OUTSIDE_YEAR', `The date must be in the financial year ${fy.code}`, 'docDate');
    const vt = await this.voucher(tx, tenantId, dto.kind);
    let issueId: string | null = null;
    let jobCardId = dto.jobCardId ?? null;
    let prodOrderId = dto.prodOrderId ?? null;
    let orderId: string | null = null;
    let godownId = dto.godownId ?? null;
    const lines: LineData[] = [];
    if (dto.kind === 'IR') {
      if (!dto.issueId) throw fail('ISSUE_REQUIRED', 'Choose the issue the material comes back against', 'issueId');
      const issue = await tx.issue.findFirst({ where: { id: dto.issueId, tenantId, branchId: ctx.branchId } });
      if (!issue) throw new NotFoundException('Issue not found');
      if (issue.status !== 'AU') throw fail('ISSUE_NOT_POSTED', `Issue ${issue.docNo ?? ''} is not posted: only issued material comes back`, 'issueId');
      issueId = issue.id;
      jobCardId = issue.jobCardId;
      prodOrderId = issue.prodOrderId;
      orderId = issue.orderId;
      godownId = godownId ?? issue.godownId;
      const left = await this.issueReturnable(tx, issue.id, exceptId);
      for (const [i, l] of dto.lines.entries()) {
        const at = `Line ${i + 1}`;
        if (l.purpose !== 'MATERIAL' || !l.issueLineId) throw fail('RETURN_LINE', `${at}: an issue return brings back material against a line of the issue`, 'lines');
        const r = left.get(l.issueLineId);
        if (!r) throw fail('RETURN_LINE', `${at}: the line is not on issue ${issue.docNo}`, 'lines');
        const why = returnQtyRefusal(l.qty, r.left);
        if (why) throw fail('RETURN_ABOVE_ISSUED', `${at}: ${why}`, 'lines');
        r.left = round(r.left - l.qty, 4);
        if (l.locationId) await this.ledger.assertPlace(tx, tenantId, ctx.branchId, godownId!, l.locationId, at, true);
        lines.push({
          tenantId, seq: i + 1, purpose: 'MATERIAL', issueLineId: r.line.id, itemId: r.line.itemId, uomId: r.line.uomId, locationId: l.locationId ?? null,
          qty: l.qty, rate: r.line.rate, value: round(l.qty * num(r.line.rate), 2), remarks: l.remarks?.trim() || null, createdBy: u.userId, updatedBy: u.userId,
        });
      }
    } else {
      if (jobCardId) {
        const jc = await this.jobCards.liveCard(tx, u, ctx.branchId, jobCardId);
        prodOrderId = jc.prodOrderId;
        orderId = jc.orderId;
        godownId = godownId ?? jc.godownId;
      } else if (prodOrderId) {
        const po = await tx.prodOrder.findFirst({ where: { id: prodOrderId, tenantId, branchId: ctx.branchId } });
        if (!po) throw new NotFoundException('Production order not found');
        if (po.status !== 'AU') throw fail('PROD_ORDER_NOT_AUTHORISED', `Production order ${po.docNo} is not authorised and in production`, 'prodOrderId');
        orderId = po.orderId;
      } else {
        throw fail('PURPOSE_REQUIRED', 'Say where the goods come from: a job card or a production order', 'jobCardId');
      }
      godownId = godownId ?? (await this.ledger.mainGodown(tx, tenantId, ctx.branchId));
      if (!godownId) throw fail('GODOWN_REQUIRED', 'Choose the godown the goods go into', 'godownId');
      const src = await this.produceLeft(tx, u.tenantId, { jobCardId, prodOrderId }, exceptId);
      const unitCost = jobCardId ? await this.jobCards.costPerUnit(tx, u.tenantId, jobCardId) : 0;
      let finished = 0;
      const scrapped = new Map<string, number>();
      for (const [i, l] of dto.lines.entries()) {
        const at = `Line ${i + 1}`;
        if (l.purpose === 'MATERIAL') throw fail('RETURN_LINE', `${at}: unused material comes back on an issue return`, 'lines');
        const itemId = l.purpose === 'FINISHED' ? src.itemId : l.itemId;
        if (!itemId) throw fail('ITEM_REQUIRED', `${at}: choose the scrap item`, 'lines');
        if (l.purpose === 'FINISHED' && l.itemId && l.itemId !== src.itemId) throw fail('FINISHED_ITEM', `${at}: the finished item is the one ${src.label} makes`, 'lines');
        await this.masters.assertUsable(tx, 'item', tenantId, itemId);
        if (l.purpose === 'FINISHED') {
          const why = produceRefusal(l.qty, round(src.done + finished, 4), src.qty);
          if (why) throw fail('PRODUCE_ABOVE_ORDER', `${at}: ${why}`, 'lines');
          finished = round(finished + l.qty, 4);
        }
        if (l.locationId) await this.ledger.assertPlace(tx, tenantId, ctx.branchId, godownId, l.locationId, at, true);
        let scrapOf: { scrapOfItemId: string; scrapOfQty: number } | null = null;
        if (l.purpose !== 'SCRAP' && (l.scrapOfItemId || l.scrapOfQty)) throw fail('SCRAP_OF_ONLY_SCRAP', `${at}: only a scrap line names the material it came from`, 'lines');
        if (l.purpose === 'SCRAP' && l.scrapOfItemId) {
          // 3f-2: the material the scrap came from leaves Stock in WIP; it must be out on this job card or production order.
          const qty = l.scrapOfQty ?? l.qty;
          const left = round((await this.materialOut(tx, { jobCardId, prodOrderId }, l.scrapOfItemId, exceptId)) - (scrapped.get(l.scrapOfItemId) ?? 0), 4);
          const why = scrapMaterialRefusal(qty, left);
          if (why) throw fail('SCRAP_ABOVE_ISSUED', `${at}: ${why}`, 'lines');
          scrapped.set(l.scrapOfItemId, round((scrapped.get(l.scrapOfItemId) ?? 0) + qty, 4));
          scrapOf = { scrapOfItemId: l.scrapOfItemId, scrapOfQty: qty };
        }
        const item = await tx.item.findFirstOrThrow({ where: { id: itemId, tenantId }, select: { uomId: true } });
        const rate = l.purpose === 'FINISHED' ? unitCost : l.rate ?? 0;
        lines.push({
          tenantId, seq: i + 1, purpose: l.purpose, itemId, uomId: item.uomId, locationId: l.locationId ?? null, qty: l.qty, rate, value: round(l.qty * rate, 2),
          ...(scrapOf ?? {}), remarks: l.remarks?.trim() || null, createdBy: u.userId, updatedBy: u.userId,
        });
      }
    }
    await this.ledger.assertPlace(tx, tenantId, ctx.branchId, godownId!, null, 'Godown', true);
    const header = {
      docDate, kind: dto.kind, voucherTypeId: vt.id, issueId, jobCardId, prodOrderId, orderId, godownId: godownId!, returnFrom: dto.returnFrom?.trim() || null, remarks: dto.remarks?.trim() || null,
      totalQty: round(lines.reduce((s, l) => s + num(l.qty), 0), 4), totalValue: round(lines.reduce((s, l) => s + num(l.value), 0), 2),
    };
    return { vt, header, lines };
  }

  private auditable(u: AuthUser, header: Record<string, unknown>, lines: LineData[]) {
    return hidesCost(u) ? { ...strip(header, ['totalValue']), lines: lines.map((l) => strip(l as Record<string, unknown>, LINE_MONEY)) } : { ...header, lines };
  }

  private async createIn(tx: Tx, u: AuthUser, ctx: WorkContext, dto: IssueReturnDto) {
    const { vt, header, lines } = await this.prepare(tx, u, ctx, dto);
    const docNo = await this.numbering.next({ tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode }, vt.seriesCode ?? vt.code, tx);
    const row = await tx.issueReturn.create({ data: { ...header, tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, docNo, status: 'DR', createdBy: u.userId, updatedBy: u.userId } });
    await tx.issueReturnLine.createMany({ data: lines.map((l) => ({ ...l, docId: row.id })) });
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: DOC, entityId: row.id, after: { docNo, voucher: vt.code, ...this.auditable(u, header, lines) } }, tx);
    return row;
  }

  /** Creates a draft return, numbered from its voucher type's series (IR or PR) of the branch. */
  create(u: AuthUser, ctx: WorkContext, dto: IssueReturnDto) {
    return this.prisma.$transaction(async (tx) => this.get(u, ctx, (await this.createIn(tx, u, ctx, dto)).id, tx));
  }

  /** Produce item (the job card's button): a draft production return of the finished item for the quantity given. */
  /**
   * Issue Return All (3f-2, the job card's button): draft issue returns for all the job card's material still in WIP
   * (issued less posted returns less what production consumed and scrap), one per posted issue, newest issue first,
   * each line within what the issue may still take back (drafts of other returns count). NOTHING_TO_RETURN when none.
   */
  returnAll(u: AuthUser, ctx: WorkContext, dto: ReturnAllDto) {
    return this.prisma.$transaction(async (tx) => {
      const jc = await this.jobCards.liveCard(tx, u, ctx.branchId, dto.jobCardId);
      const wip: Record<string, number> = {};
      for (const r of await this.wip.rows(u, ctx, { jobCardId: jc.id }, tx)) if (r.source === 'JOB_CARD' && r.wip > 0) wip[r.itemId] = round((wip[r.itemId] ?? 0) + r.wip, 4);
      // Issue returns not posted yet (draft, submitted, rejected) already hold part of it.
      const open = await tx.issueReturnLine.groupBy({ by: ['itemId'], where: { purpose: 'MATERIAL', doc: { jobCardId: jc.id, kind: 'IR', status: { in: ['DR', 'SB', 'RJ'] } } }, _sum: { qty: true } });
      for (const o of open) if (wip[o.itemId] !== undefined) wip[o.itemId] = round(wip[o.itemId] - num(o._sum.qty), 4);
      const issues = await tx.issue.findMany({ where: { tenantId: u.tenantId, branchId: ctx.branchId, jobCardId: jc.id, status: 'AU' }, orderBy: [{ docDate: 'desc' }, { createdAt: 'desc' }], select: { id: true } });
      const lines: { issueId: string; issueLineId: string; itemId: string; left: number }[] = [];
      for (const i of issues) for (const r of (await this.issueReturnable(tx, i.id)).values()) lines.push({ issueId: i.id, issueLineId: r.line.id, itemId: r.line.itemId, left: r.left });
      const plan = returnAllLines(wip, lines);
      if (!plan.length) throw fail('NOTHING_TO_RETURN', `Job card ${jc.docNo} has no material in WIP that its issues can take back`);
      const docDate = dto.docDate ?? new Date().toISOString().slice(0, 10);
      const made = [];
      for (const p of plan) {
        const row = await this.createIn(tx, u, ctx, {
          kind: 'IR', docDate, issueId: p.issueId, returnFrom: 'Production', remarks: `Issue Return All on job card ${jc.docNo}`,
          lines: p.lines.map((l) => ({ purpose: 'MATERIAL' as const, issueLineId: l.issueLineId, qty: l.qty })),
        });
        made.push({ id: row.id, docNo: row.docNo });
      }
      return { jobCardId: jc.id, returns: made };
    });
  }

  produce(u: AuthUser, ctx: WorkContext, dto: ProduceDto) {
    return this.prisma.$transaction(async (tx) => {
      const jc = await this.jobCards.liveCard(tx, u, ctx.branchId, dto.jobCardId);
      const row = await this.createIn(tx, u, ctx, {
        kind: 'PR', docDate: dto.docDate ?? new Date().toISOString().slice(0, 10), jobCardId: jc.id, godownId: dto.godownId ?? jc.godownId ?? undefined,
        returnFrom: 'Production', remarks: `Produced on job card ${jc.docNo}`, lines: [{ purpose: 'FINISHED', qty: dto.qty }],
      });
      return this.get(u, ctx, row.id, tx);
    });
  }

  private async refuse(u: AuthUser, row: { id: string; status: string }, action: IssueAction, finished = false) {
    const why = issueActionRefusal(row.status as IssueStatus, action, 'Return', { finished });
    if (!why) return;
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'STATUS_REFUSED', entity: DOC, entityId: row.id, before: { status: row.status }, after: { action }, reason: why });
    throw fail('INVALID_STATUS', why);
  }

  /** Changes a draft or rejected return (back to draft). The kind (and so the number series) stays. */
  update(u: AuthUser, ctx: WorkContext, id: string, { rowVersion, ...dto }: UpdateIssueReturnDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, 'edit');
      if (dto.kind !== before.kind) throw fail('KIND_FIXED', `This is ${before.kind === 'IR' ? 'an issue return' : 'a production return'} with its own number: make a new one for the other kind`, 'kind');
      const { header, lines } = await this.prepare(tx, u, ctx, dto, id);
      const res = await tx.issueReturn.updateMany({ where: { id, tenantId: u.tenantId, rowVersion, status: before.status }, data: { ...header, status: 'DR', approvalStep: null, approverIds: [], ...versionBump(u) } });
      assertVersionMatched(res.count);
      await tx.issueReturnLine.deleteMany({ where: { docId: id } });
      await tx.issueReturnLine.createMany({ data: lines.map((l) => ({ ...l, docId: id })) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: DOC, entityId: id, before: this.shape(u, before as never), after: { status: 'DR', ...this.auditable(u, header, lines) } }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /**
   * Submit; approve (Approval Rules on the value, maker-checker; the last approval posts the stock in through the
   * voucher type, then the issue, job card and production order follow); reject and cancel with a reason.
   */
  async act(u: AuthUser, ctx: WorkContext, id: string, action: Exclude<IssueAction, 'edit'>, dto: IssueActDto) {
    let completed: ProductionCompletedEvent | null = null;
    const result = await this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      const lines = await tx.issueReturnLine.findMany({ where: { docId: id }, orderBy: { seq: 'asc' } });
      const finishedQty = round(lines.filter((l) => l.purpose === 'FINISHED').reduce((s, l) => s + num(l.qty), 0), 4);
      await this.refuse(u, before, action, finishedQty > 0);
      const reason = dto.reason?.trim() || null;
      if ((action === 'reject' || action === 'cancel') && !reason) {
        throw new BadRequestException({ code: 'REASON_REQUIRED', message: `Give a reason to ${action} the return`, fieldErrors: [{ field: 'reason', message: 'Required' }] });
      }
      const now = new Date();
      let data: Prisma.IssueReturnUncheckedUpdateManyInput;
      let auditAction = action.toUpperCase();
      let posted = false;
      switch (action) {
        case 'submit': {
          for (const l of lines) await this.masters.assertUsable(tx, 'item', u.tenantId, l.itemId);
          const first = await this.approvals.nextApprover(u.tenantId, DOC, before.totalValue.toString());
          data = { status: 'SB', enteredBy: u.userId, submittedAt: now, approvalStep: first?.step ?? null, approverIds: [], reason: null };
          break;
        }
        case 'approve': {
          for (const l of lines) await this.masters.assertUsable(tx, 'item', u.tenantId, l.itemId);
          const d = await this.approvals.approve(u, { docType: DOC, docId: id, amount: before.totalValue.toString(), entryUserId: before.enteredBy, atStep: before.approvalStep, approvedBy: before.approverIds }, tx);
          const approverIds = [...before.approverIds, u.userId];
          if (d.outcome !== 'APPROVED') { data = { approvalStep: d.nextStep, approverIds }; auditAction = 'NEXT_STEP'; break; }
          completed = await this.post(tx, u, before, lines, finishedQty);
          data = { status: 'AU', authBy: u.userId, authAt: now, approverIds, reason: null };
          auditAction = 'AUTHORISE';
          posted = true;
          break;
        }
        case 'reject':
          if (before.enteredBy === u.userId) {
            await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'REJECT_REFUSED', entity: DOC, entityId: id, reason: 'maker cannot reject own document' });
            throw new ForbiddenException({ code: 'MAKER_CHECKER', message: 'You submitted this return, so another user must reject it' });
          }
          data = { status: 'RJ', reason };
          break;
        case 'cancel':
          // The material may already be issued again: the reversal is refused when that stock is no longer there.
          if (before.status === 'AU') { await this.ledger.reverse(tx, u, DOC, id, `Return ${before.docNo} cancelled: ${reason}`, { guard: true }); posted = true; }
          data = { status: 'CN', reason, cancelledBy: u.userId, cancelledAt: now };
          break;
      }
      const res = await tx.issueReturn.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: before.status }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      if (posted) await this.follow(tx, u, before);
      await this.audit.log({
        tenantId: u.tenantId, userId: u.userId, action: auditAction, entity: DOC, entityId: id,
        before: { status: before.status }, after: { status: data.status ?? before.status, ...(data.approvalStep ? { approvalStep: data.approvalStep } : {}) }, reason: reason ?? undefined,
      }, tx);
      return this.get(u, ctx, id, tx);
    });
    if (completed) await this.events.emitAsync(PRODUCTION_COMPLETED, completed);
    return result;
  }

  /**
   * Posts a return through its voucher type (fresh stock into the godown). The finished item comes in at the job
   * card's cost per unit now, checked again against what is still to produce, and is recorded as progress on the
   * production order when it is that order's item; returns production.completed when that completes the order.
   */
  private async post(tx: Tx, u: AuthUser, doc: { id: string; docNo: string; branchId: string; fyCode: string; docDate: Date; godownId: string; jobCardId: string | null; prodOrderId: string | null; issueId: string | null }, lines: { id: string; purpose: string; issueLineId: string | null; itemId: string; locationId: string | null; qty: Prisma.Decimal; rate: Prisma.Decimal }[], finishedQty: number) {
    const vt = await tx.voucherType.findFirstOrThrow({ where: { tenantId: u.tenantId, id: (await tx.issueReturn.findUniqueOrThrow({ where: { tenantId: u.tenantId, id: doc.id }, select: { voucherTypeId: true } })).voucherTypeId } });
    if (vt.stockEffect !== '1') throw fail('VOUCHER_EFFECT', `Voucher type ${vt.code} must add stock (+1) to take material back: change it on the Voucher Types page`);
    if (doc.issueId) {
      // Checked again at posting: what is still out on each issue line, net of the other live returns.
      const left = await this.issueReturnable(tx, doc.issueId, doc.id);
      for (const l of lines) {
        const r = l.issueLineId ? left.get(l.issueLineId) : undefined;
        const why = returnQtyRefusal(num(l.qty), r?.left ?? 0);
        if (why) throw fail('RETURN_ABOVE_ISSUED', why);
        if (r) r.left = round(r.left - num(l.qty), 4);
      }
    }
    let unitCost = 0;
    if (finishedQty > 0) {
      const src = await this.produceLeft(tx, u.tenantId, { jobCardId: doc.jobCardId, prodOrderId: doc.prodOrderId }, doc.id);
      const why = produceRefusal(finishedQty, src.done, src.qty);
      if (why) throw fail('PRODUCE_ABOVE_ORDER', why);
      unitCost = doc.jobCardId ? await this.jobCards.costPerUnit(tx, u.tenantId, doc.jobCardId) : 0;
      for (const l of lines.filter((x) => x.purpose === 'FINISHED')) await tx.issueReturnLine.update({ where: { tenantId: u.tenantId, id: l.id }, data: { rate: unitCost, value: round(num(l.qty) * unitCost, 2) } });
    }
    await this.ledger.post(tx, u, {
      branchId: doc.branchId, fyCode: doc.fyCode, txnDate: doc.docDate, voucherCode: vt.code, docType: DOC, docId: doc.id, docNo: doc.docNo, remarks: `Return ${doc.docNo}`,
      lines: lines.map((l) => ({ lineId: l.id, itemId: l.itemId, godownId: doc.godownId, locationId: l.locationId, stockType: 'FRESH' as const, qty: num(l.qty), rate: l.purpose === 'FINISHED' ? unitCost : num(l.rate) })),
    });
    if (finishedQty > 0) {
      const total = await tx.issueReturnLine.aggregate({ where: { docId: doc.id }, _sum: { value: true } });
      await tx.issueReturn.update({ where: { tenantId: u.tenantId, id: doc.id }, data: { totalValue: round(num(total._sum.value), 2) } });
    }
    if (!(finishedQty > 0) || !doc.prodOrderId) return null;
    const po = await tx.prodOrder.findUniqueOrThrow({ where: { tenantId: u.tenantId, id: doc.prodOrderId } });
    const jc = doc.jobCardId ? await tx.jobCard.findUniqueOrThrow({ where: { tenantId: u.tenantId, id: doc.jobCardId }, select: { itemId: true } }) : null;
    if (jc && jc.itemId !== po.itemId) return null; // a sub-assembly is not the production order's product
    return this.prodOrders.recordProgress(tx, u, po, { entryDate: doc.docDate, qty: finishedQty, remarks: `Production return ${doc.docNo}` });
  }

  /** After posting or cancelling: the issue's returned quantity, the job card's material and produced quantity. */
  private async follow(tx: Tx, u: AuthUser, doc: { issueId: string | null; jobCardId: string | null }) {
    if (doc.issueId) {
      const lines = await tx.issueLine.findMany({ where: { docId: doc.issueId }, select: { id: true } });
      for (const l of lines) {
        const s = await tx.issueReturnLine.aggregate({ where: { issueLineId: l.id, doc: { status: 'AU' } }, _sum: { qty: true } });
        await tx.issueLine.update({ where: { tenantId: u.tenantId, id: l.id }, data: { returnedQty: round(num(s._sum.qty), 4), updatedBy: u.userId } });
      }
    }
    if (doc.jobCardId) {
      await this.jobCards.syncMaterial(tx, u, doc.jobCardId);
      await this.jobCards.syncProduced(tx, u, doc.jobCardId);
    }
  }
}
