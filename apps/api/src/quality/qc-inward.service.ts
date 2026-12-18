import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Prisma } from '@prisma/client';
import {
  grnQcQuantities, LIVE_QC_INWARD_STATUSES, QC_ACCEPTED, QC_INWARD_DOC, QC_INWARD_STATUS_LABEL, QC_REJECTED, QC_SOURCE_STOCK_TYPE, QcInwardAction, qcInwardActionRefusal,
  QcInwardStatus, qcLineRefusal, qcStockMoves, qcTotals, qcWaiting, REJECTION_MEMO_DOC, round, CUSTOMER_GRN_VOUCHERS,
} from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, paging } from '../common/list';
import { NumberingService } from '../numbering/numbering.service';
import { ApprovalService } from '../workflow/approval.service';
import { MasterApprovalService } from '../masters/master-approval';
import { PostLine, StockLedgerService } from '../stores/stock-ledger.service';
import { hidesCost } from '../stores/opening-stock.service';
import { fail } from '../stores/gate-pass.service';
import type { QcActDto, QcInwardDto, QcInwardListQuery, UpdateQcInwardDto } from './quality.dto';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const day = (d: string) => new Date(d.slice(0, 10));
const ymd = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const DOC = QC_INWARD_DOC.docType;
const LIVE = [...LIVE_QC_INWARD_STATUSES];
const strip = (o: Record<string, unknown>, keys: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
type LineData = Omit<Prisma.QcInwardLineCreateManyInput, 'docId'>;

/** Raised after a GAM's approval commits (04 Events): its accepted lines are fresh stock, its rejected lines rejected stock with a draft memo each. */
export interface QcDecidedEvent {
  tenantId: string; qcInwardId: string; docNo: string; grnId: string; vendorId: string; branchId: string; fyCode: string; decidedBy: string;
  lines: { qcLineId: string; grnLineId: string; poLineId: string | null; itemId: string; qty: string; reasonId?: string | null; memoId?: string | null }[];
}

/**
 * QC Inward, goods acceptance memo (GAM; {T}/{B}/QC/nnnnn/{FY}; 06 Purchase to pay step 5 and "QC rejection
 * handling"; 12 Stores "QC Inward form"). Made from an authorised GRN of the branch with goods on QC hold. Each line:
 * accepted and rejected quantity (together the quantity inspected; partial inspection leaves the rest on QC hold),
 * a reason from the reason master for a rejection. The inspector (QC By) submits; another user approves (Auth By,
 * Approval Rules on the inspected value, maker-checker). The approval moves the stock through the QC voucher type
 * (out of QC hold; accepted into fresh stock, rejected into rejected stock in a rejected-stock location), fills the
 * GRN lines' accepted and rejected quantities, makes a draft rejection memo per rejected line, and raises qc.accepted
 * and qc.rejected after the commit. Reject and cancel need a reason. Branch and year scope, rowVersion, hidden
 * purchase rate, audit in the same transaction.
 */
@Injectable()
export class QcInwardService {
  constructor(
    private prisma: PrismaService, readonly audit: AuditService, private numbering: NumberingService, private approvals: ApprovalService,
    private masters: MasterApprovalService, private ledger: StockLedgerService, private events: EventEmitter2,
  ) {}

  private where(u: AuthUser, ctx: WorkContext, extra: Prisma.QcInwardWhereInput = {}): Prisma.QcInwardWhereInput {
    return { tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, ...extra };
  }

  private shape<T extends Record<string, unknown>>(u: AuthUser, row: T): T {
    if (!hidesCost(u)) return row;
    const out = strip(row, ['totalValue']);
    if (Array.isArray(row.lines)) out.lines = (row.lines as Record<string, unknown>[]).map((l) => strip(l, ['rate']));
    return out as T;
  }

  private async names(db: Db, tenantId: string, ids: (string | null)[]) {
    const list = [...new Set(ids.filter(Boolean))] as string[];
    const users = list.length ? await db.user.findMany({ where: { tenantId, id: { in: list } }, select: { id: true, fullName: true } }) : [];
    return (id: string | null) => users.find((x) => x.id === id)?.fullName ?? null;
  }

  async list(u: AuthUser, ctx: WorkContext, q: QcInwardListQuery) {
    const p = paging(q);
    const text = q.q?.trim();
    const where = this.where(u, ctx, {
      ...(q.status ? { status: q.status } : {}), ...(q.grnId ? { grnId: q.grnId } : {}), ...(q.vendorId ? { vendorId: q.vendorId } : {}),
      ...(text ? { OR: [
        { docNo: { contains: text, mode: 'insensitive' } }, { refNo: { contains: text, mode: 'insensitive' } }, { grn: { docNo: { contains: text, mode: 'insensitive' } } },
        { vendor: { name: { contains: text, mode: 'insensitive' } } },
        { lines: { some: { item: { OR: [{ code: { contains: text, mode: 'insensitive' } }, { name: { contains: text, mode: 'insensitive' } }] } } } },
      ] } : {}),
    });
    const [items, total] = await Promise.all([
      this.prisma.qcInward.findMany({
        where, orderBy: q.status === 'SB' ? [{ submittedAt: 'asc' }] : [{ docDate: 'desc' }, { docNo: 'desc' }], take: p.take, skip: p.skip,
        include: { vendor: { select: { id: true, code: true, name: true } }, grn: { select: { id: true, docNo: true } }, godown: { select: { id: true, code: true, name: true } } },
      }),
      this.prisma.qcInward.count({ where }),
    ]);
    const name = await this.names(this.prisma, u.tenantId, items.flatMap((r) => [r.qcBy, r.authBy]));
    return listPage(items.map((r) => this.shape(u, { ...r, qcByName: name(r.qcBy), authByName: name(r.authBy) })), total, p);
  }

  async load(db: Db, u: AuthUser, ctx: WorkContext, id: string) {
    const row = await db.qcInward.findFirst({ where: { id, ...this.where(u, ctx) } });
    if (!row) throw new NotFoundException('QC inward not found');
    return row;
  }

  async get(u: AuthUser, ctx: WorkContext, id: string, db: Db = this.prisma) {
    await this.load(db, u, ctx, id);
    const row = await db.qcInward.findFirstOrThrow({
      where: { id, ...this.where(u, ctx) },
      include: {
        branch: { select: { id: true, code: true, name: true } }, vendor: { select: { id: true, code: true, name: true } },
        grn: { select: { id: true, docNo: true, docDate: true, refNo: true } }, godown: { select: { id: true, code: true, name: true } },
        rejectedLocation: { select: { id: true, code: true, name: true } },
        rejectionMemos: { select: { id: true, docNo: true, status: true, qty: true, qcInwardLineId: true } },
        lines: {
          orderBy: { seq: 'asc' },
          include: {
            item: { select: { id: true, code: true, name: true } }, uom: { select: { code: true } }, location: { select: { id: true, code: true } },
            rejectionReason: { select: { id: true, code: true, name: true } },
            grnLine: { select: { id: true, seq: true, qty: true, qcAcceptedQty: true, qcRejectedQty: true } },
          },
        },
      },
    });
    const name = await this.names(db, u.tenantId, [row.qcBy, row.authBy, row.cancelledBy, row.enteredBy]);
    const waitingFor = row.status === 'SB' ? (await this.approvals.chain(u.tenantId, DOC, row.totalValue, db)).find((s) => s.step === row.approvalStep)?.roleName ?? null : null;
    return this.shape(u, {
      ...row, waitingFor, qcByName: name(row.qcBy), authByName: name(row.authBy), cancelledByName: name(row.cancelledBy),
      lines: row.lines.map((l) => ({ ...l, qcPending: grnQcQuantities(num(l.grnLine.qty), [{ acceptedQty: num(l.grnLine.qcAcceptedQty), rejectedQty: num(l.grnLine.qcRejectedQty) }]).qcPending })),
    });
  }

  // ---------------------------------------------------------------- GRN lines waiting for QC (the form)

  /** One lock per GRN: two GAMs cannot inspect the same goods at once. */
  private lock(tx: Tx, tenantId: string, grnId: string) {
    return tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`qc-inward:${tenantId}:${grnId}`}))`;
  }

  /** What each line of a GRN still waits for QC: taken in less what live GAMs (drafts too; not the one given) inspect. */
  private async waiting(db: Db, grnLineIds: string[], exceptGamId?: string) {
    const rows = await db.qcInwardLine.groupBy({
      by: ['grnLineId'], where: { grnLineId: { in: grnLineIds }, doc: { status: { in: LIVE }, ...(exceptGamId ? { id: { not: exceptGamId } } : {}) } }, _sum: { inspectedQty: true },
    });
    return (id: string, qty: number) => qcWaiting(qty, num(rows.find((r) => r.grnLineId === id)?._sum.inspectedQty));
  }

  /**
   * The GRN a new GAM starts from: an authorised GRN of the branch (any year: pending QC carries over) with its lines
   * still waiting for QC, the godown and its rejected-stock locations.
   */
  async fromGrn(u: AuthUser, ctx: WorkContext, grnId: string, gamId?: string) {
    const grn = await this.prisma.grn.findFirst({
      where: { id: grnId, tenantId: u.tenantId, branchId: ctx.branchId },
      include: {
        vendor: { select: { id: true, code: true, name: true } }, godown: { select: { id: true, code: true, name: true } },
        lines: { orderBy: { seq: 'asc' }, include: { item: { select: { id: true, code: true, name: true } }, uom: { select: { code: true } }, location: { select: { id: true, code: true } } } },
      },
    });
    if (!grn) throw new NotFoundException('GRN not found');
    if (grn.status !== 'AU') throw fail('GRN_NOT_RECEIVED', `GRN ${grn.docNo} is not authorised: its goods are not on QC hold yet`);
    const left = await this.waiting(this.prisma, grn.lines.map((l) => l.id), gamId);
    const rejectedLocations = await this.prisma.location.findMany({ where: { tenantId: u.tenantId, godownId: grn.godownId, isRejected: true, isActive: true }, orderBy: { code: 'asc' }, select: { id: true, code: true, name: true } });
    return {
      grnId: grn.id, grnNo: grn.docNo, grnDate: ymd(grn.docDate), refNo: grn.refNo, vendor: grn.vendor, godown: grn.godown, rejectedLocations,
      lines: grn.lines
        .map((l) => ({
          grnLineId: l.id, seq: l.seq, item: l.item, uom: l.uom.code, location: l.location, stockType: l.stockType, grnQty: num(l.qty),
          qcAcceptedQty: num(l.qcAcceptedQty), qcRejectedQty: num(l.qcRejectedQty), waiting: left(l.id, num(l.qty)),
        }))
        .filter((l) => l.waiting > 0),
    };
  }

  /**
   * Checks a GAM and works out its lines, under the GRN's lock: the date in the year; an authorised GRN of the branch;
   * the QC voucher type (adjusts stock); each line a different line of that GRN, accepted plus rejected inspected and
   * not more than what still waits for QC; an active reason for a rejection; a rejected-stock location of the GRN's
   * godown when anything is rejected.
   */
  private async prepare(tx: Tx, u: AuthUser, ctx: WorkContext, dto: QcInwardDto, gamId?: string) {
    const { tenantId } = u;
    const fy = await tx.financialYear.findFirst({ where: { tenantId, code: ctx.fyCode } });
    const docDate = dto.docDate.slice(0, 10);
    if (fy && (docDate < ymd(fy.startDate)! || docDate > ymd(fy.endDate)!)) throw fail('DATE_OUTSIDE_YEAR', `The date must be in the financial year ${fy.code}`, 'docDate');
    const vt = await this.ledger.voucher(tx, tenantId, QC_INWARD_DOC.voucher);
    if (vt.stockEffect !== 'ADJ') throw fail('VOUCHER_EFFECT', `Voucher type ${vt.code} must adjust stock (ADJ) to move goods out of QC hold: change it on the Voucher Types page`);
    const grn = await tx.grn.findFirst({ where: { id: dto.grnId, tenantId, branchId: ctx.branchId }, include: { lines: true } });
    if (!grn) throw new NotFoundException('GRN not found');
    if (grn.status !== 'AU') throw fail('GRN_NOT_RECEIVED', `GRN ${grn.docNo} is not authorised: its goods are not on QC hold`, 'grnId');
    // 5c: a customer's machine stays on hold until it goes back; its test is on the repair job card.
    if ((await tx.voucherType.findUnique({ where: { tenantId: u.tenantId, id: grn.voucherTypeId }, select: { code: true } }))?.code === 'REP') throw fail('REPAIR_GRN', `GRN ${grn.docNo} is a customer's repairing material: it is tested on its repair job card`, 'grnId');
    await this.lock(tx, tenantId, grn.id);
    if (new Set(dto.lines.map((l) => l.grnLineId)).size !== dto.lines.length) throw fail('DUPLICATE_LINE', 'Each GRN line is inspected once on a GAM', 'lines');
    const left = await this.waiting(tx, dto.lines.map((l) => l.grnLineId), gamId);
    const lines: LineData[] = [];
    for (const [i, l] of dto.lines.entries()) {
      const at = `Line ${i + 1}`;
      const gl = grn.lines.find((x) => x.id === l.grnLineId);
      if (!gl) throw new NotFoundException(`${at}: the line is not on GRN ${grn.docNo}`);
      const why = qcLineRefusal({ acceptedQty: l.acceptedQty, rejectedQty: l.rejectedQty, reasonId: l.rejectionReasonId, waiting: left(gl.id, num(gl.qty)) });
      if (why) throw fail(/reason/.test(why) ? 'REASON_REQUIRED' : /waits/.test(why) ? 'QC_ABOVE_PENDING' : 'INVALID_QTY', `${at}: ${why}`, `lines.${i}.${/reason/.test(why) ? 'rejectionReasonId' : 'acceptedQty'}`);
      let reasonId: string | null = null;
      if (l.rejectedQty > 0) {
        const r = await tx.rejectionReason.findFirst({ where: { id: l.rejectionReasonId!, tenantId } });
        if (!r) throw new NotFoundException(`${at}: rejection reason not found`);
        if (!r.isActive) throw fail('REASON_INACTIVE', `${at}: rejection reason ${r.code} is inactive`, `lines.${i}.rejectionReasonId`);
        reasonId = r.id;
      }
      await this.masters.assertUsable(tx, 'item', tenantId, gl.itemId);
      lines.push({
        tenantId, seq: i + 1, grnLineId: gl.id, itemId: gl.itemId, uomId: gl.uomId, stockType: QC_SOURCE_STOCK_TYPE, grnQty: gl.qty,
        inspectedQty: round(l.acceptedQty + l.rejectedQty, 4), acceptedQty: l.acceptedQty, rejectedQty: l.rejectedQty, rejectionReasonId: reasonId,
        locationId: gl.locationId, rate: round(num(gl.rate) * num(grn.currencyRate), 4), remarks: l.remarks?.trim() || null, createdBy: u.userId, updatedBy: u.userId,
      });
    }
    const totals = qcTotals(lines.map((l) => ({ acceptedQty: num(l.acceptedQty), rejectedQty: num(l.rejectedQty) })));
    let rejectedLocationId: string | null = null;
    if (totals.totalRejected > 0) {
      if (!dto.rejectedLocationId) throw fail('REJECTED_LOCATION_REQUIRED', 'Choose the rejected-stock location the rejected goods go to', 'rejectedLocationId');
      const { location } = await this.ledger.assertPlace(tx, tenantId, ctx.branchId, grn.godownId, dto.rejectedLocationId, 'Rejected stock');
      if (!location?.isRejected) throw fail('LOCATION_NOT_REJECTED', `Location ${location?.code} is not a rejected-stock location: rejected goods never go into usable stock`, 'rejectedLocationId');
      rejectedLocationId = location.id;
    }
    const header = {
      docDate: day(docDate), voucherTypeId: vt.id, grnId: grn.id, vendorId: grn.vendorId, godownId: grn.godownId, rejectedLocationId,
      refNo: dto.refNo?.trim() || null, refDate: dto.refDate ? day(dto.refDate) : null, remarks: dto.remarks?.trim() || null, ...totals,
      totalValue: round(lines.reduce((s, l) => s + round(num(l.inspectedQty) * num(l.rate), 2), 0), 2),
    };
    return { header, lines, vt };
  }

  private auditLines(u: AuthUser, lines: LineData[]) { return hidesCost(u) ? lines.map((l) => strip(l as Record<string, unknown>, ['rate'])) : lines; }
  private auditHeader(u: AuthUser, h: Record<string, unknown>) { return hidesCost(u) ? strip(h, ['totalValue']) : h; }

  /** Creates a draft GAM, numbered from the QC voucher type's series of the branch. */
  create(u: AuthUser, ctx: WorkContext, dto: QcInwardDto) {
    return this.prisma.$transaction(async (tx) => {
      const { header, lines, vt } = await this.prepare(tx, u, ctx, dto);
      const docNo = await this.numbering.next({ tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode }, vt.seriesCode ?? QC_INWARD_DOC.series, tx);
      const row = await tx.qcInward.create({ data: { ...header, tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, docNo, status: 'DR', createdBy: u.userId, updatedBy: u.userId } });
      await tx.qcInwardLine.createMany({ data: lines.map((l) => ({ ...l, docId: row.id })) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: DOC, entityId: row.id, after: { docNo, ...this.auditHeader(u, header), lines: this.auditLines(u, lines) } }, tx);
      return this.get(u, ctx, row.id, tx);
    });
  }

  private async refuse(u: AuthUser, row: { id: string; status: string }, action: QcInwardAction, o: { returned?: boolean; reopened?: boolean } = {}) {
    const why = qcInwardActionRefusal(row.status as QcInwardStatus, action, o);
    if (!why) return;
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'STATUS_REFUSED', entity: DOC, entityId: row.id, before: { status: row.status }, after: { action }, reason: why });
    throw fail('INVALID_STATUS', why);
  }

  /** Changes a draft or rejected GAM (back to draft). The GRN stays. */
  update(u: AuthUser, ctx: WorkContext, id: string, { rowVersion, ...dto }: UpdateQcInwardDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, 'edit');
      if (dto.grnId !== before.grnId) throw fail('GRN_FIXED', 'A GAM inspects one GRN: make a new GAM for another GRN', 'grnId');
      const { header, lines } = await this.prepare(tx, u, ctx, dto, id);
      const res = await tx.qcInward.updateMany({ where: { id, tenantId: u.tenantId, rowVersion, status: before.status }, data: { ...header, status: 'DR', approvalStep: null, approverIds: [], ...versionBump(u) } });
      assertVersionMatched(res.count);
      await tx.qcInwardLine.deleteMany({ where: { docId: id } });
      await tx.qcInwardLine.createMany({ data: lines.map((l) => ({ ...l, docId: id })) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: DOC, entityId: id, before: this.shape(u, before as never), after: { ...this.auditHeader(u, header), status: 'DR', lines: this.auditLines(u, lines) } }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /**
   * Submit (the inspector: QC By); approve (Approval Rules on the inspected value; Auth By must differ from QC By; the
   * last approval moves the stock, fills the GRN lines, makes the rejection memos); reject and cancel with a reason.
   * qc.accepted and qc.rejected go out after the commit.
   */
  async act(u: AuthUser, ctx: WorkContext, id: string, action: Exclude<QcInwardAction, 'edit'>, dto: QcActDto) {
    const raised: [string, QcDecidedEvent][] = [];
    const result = await this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      const lines = await tx.qcInwardLine.findMany({ where: { docId: id }, orderBy: { seq: 'asc' }, include: { grnLine: { select: { poLineId: true, qty: true } } } });
      const memos = await tx.rejectionMemo.findMany({ where: { qcInwardId: id }, select: { id: true, docNo: true, reopenedQty: true, gatePasses: { where: { status: { not: 'CN' } }, select: { id: true } } } });
      await this.refuse(u, before, action, { returned: memos.some((m) => m.gatePasses.length > 0), reopened: memos.some((m) => num(m.reopenedQty) > 0) });
      const reason = dto.reason?.trim() || null;
      if ((action === 'reject' || action === 'cancel') && !reason) {
        throw new BadRequestException({ code: 'REASON_REQUIRED', message: `Give a reason to ${action} the GAM`, fieldErrors: [{ field: 'reason', message: 'Required' }] });
      }
      const now = new Date();
      let data: Prisma.QcInwardUncheckedUpdateManyInput;
      let auditAction = action.toUpperCase();
      let sync = false;
      switch (action) {
        case 'submit':
          for (const l of lines) await this.masters.assertUsable(tx, 'item', u.tenantId, l.itemId);
          data = { status: 'SB', qcBy: u.userId, enteredBy: u.userId, submittedAt: now, approvalStep: (await this.approvals.nextApprover(u.tenantId, DOC, before.totalValue.toString()))?.step ?? null, approverIds: [], reason: null };
          break;
        case 'approve': {
          // Maker-checker: Auth By differs from QC By (the inspector), through the Approval Rules.
          const d = await this.approvals.approve(u, { docType: DOC, docId: id, amount: before.totalValue.toString(), entryUserId: before.qcBy ?? before.enteredBy, atStep: before.approvalStep, approvedBy: before.approverIds }, tx);
          const approverIds = [...before.approverIds, u.userId];
          if (d.outcome !== 'APPROVED') { data = { approvalStep: d.nextStep, approverIds }; auditAction = 'NEXT_STEP'; break; }
          await this.recheck(tx, u, before, lines);
          await this.postStock(tx, u, before, lines);
          const made = await this.makeMemos(tx, u, before, lines);
          data = { status: 'AU', authBy: u.userId, authAt: now, approverIds, reason: null };
          auditAction = 'POST';
          sync = true;
          const base = { tenantId: u.tenantId, qcInwardId: id, docNo: before.docNo, grnId: before.grnId, vendorId: before.vendorId, branchId: before.branchId, fyCode: before.fyCode, decidedBy: u.userId };
          const accepted = lines.filter((l) => num(l.acceptedQty) > 0);
          const rejected = lines.filter((l) => num(l.rejectedQty) > 0);
          if (accepted.length) raised.push([QC_ACCEPTED, { ...base, lines: accepted.map((l) => ({ qcLineId: l.id, grnLineId: l.grnLineId, poLineId: l.grnLine.poLineId, itemId: l.itemId, qty: l.acceptedQty.toString() })) }]);
          if (rejected.length) raised.push([QC_REJECTED, { ...base, lines: rejected.map((l) => ({ qcLineId: l.id, grnLineId: l.grnLineId, poLineId: l.grnLine.poLineId, itemId: l.itemId, qty: l.rejectedQty.toString(), reasonId: l.rejectionReasonId, memoId: made.get(l.id) ?? null })) }]);
          break;
        }
        case 'reject':
          if (before.qcBy === u.userId || before.enteredBy === u.userId) {
            await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'REJECT_REFUSED', entity: DOC, entityId: id, reason: 'the inspector cannot reject own GAM' });
            throw new ForbiddenException({ code: 'MAKER_CHECKER', message: 'You inspected this GAM (QC By), so another user must reject it' });
          }
          data = { status: 'RJ', reason };
          break;
        case 'cancel':
          if (before.status === 'AU') {
            // Accepted goods go back to QC hold (refused when they are already used), rejected goods too; the memos are cancelled with it.
            await this.ledger.reverse(tx, u, DOC, id, `GAM ${before.docNo} cancelled: ${reason}`, { guard: true });
            for (const m of memos) {
              await tx.rejectionMemo.update({ where: { tenantId: u.tenantId, id: m.id }, data: { status: 'CN', reason, cancelledBy: u.userId, cancelledAt: now, rowVersion: { increment: 1 }, updatedBy: u.userId } });
              await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CANCEL', entity: REJECTION_MEMO_DOC.docType, entityId: m.id, after: { status: 'CN' }, reason: `GAM ${before.docNo} cancelled: ${reason}` }, tx);
            }
            sync = true;
          }
          data = { status: 'CN', reason, cancelledBy: u.userId, cancelledAt: now };
          break;
      }
      const res = await tx.qcInward.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: before.status }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      if (sync) await this.syncGrnLines(tx, u, lines.map((l) => l.grnLineId));
      await this.audit.log({
        tenantId: u.tenantId, userId: u.userId, action: auditAction, entity: DOC, entityId: id,
        before: { status: before.status }, after: { status: data.status ?? before.status, ...(data.approvalStep ? { approvalStep: data.approvalStep } : {}) }, reason: reason ?? undefined,
      }, tx);
      return this.get(u, ctx, id, tx);
    });
    for (const [name, e] of raised) await this.events.emitAsync(name, e);
    return result;
  }

  /** On approval the GRN must still be received and each line may not inspect more than still waits (other GAMs may have been approved meanwhile). */
  private async recheck(tx: Tx, u: AuthUser, gam: { id: string; grnId: string }, lines: { grnLineId: string; inspectedQty: Prisma.Decimal; grnLine: { qty: Prisma.Decimal } }[]) {
    await this.lock(tx, u.tenantId, gam.grnId);
    const grn = await tx.grn.findUniqueOrThrow({ where: { tenantId: u.tenantId, id: gam.grnId }, select: { status: true, docNo: true } });
    if (grn.status !== 'AU') throw fail('GRN_NOT_RECEIVED', `GRN ${grn.docNo} is no longer authorised: cancel this GAM`);
    const left = await this.waiting(tx, lines.map((l) => l.grnLineId), gam.id);
    for (const [i, l] of lines.entries()) {
      if (num(l.inspectedQty) > left(l.grnLineId, num(l.grnLine.qty))) throw fail('QC_ABOVE_PENDING', `Line ${i + 1}: only ${left(l.grnLineId, num(l.grnLine.qty))} of the GRN line waits for QC now: change the GAM`);
    }
  }

  /**
   * The stock moves of the approval, through the QC voucher type (adjusts): the inspected quantity leaves QC hold at
   * its valuation cost; the accepted quantity comes into fresh stock in the line's location and the rejected quantity
   * into rejected stock in the rejected-stock location, both at that same cost (value moves, it is not made). Refused
   * when the goods are no longer on QC hold there.
   */
  private async postStock(tx: Tx, u: AuthUser, gam: { id: string; branchId: string; fyCode: string; docDate: Date; docNo: string; godownId: string; rejectedLocationId: string | null }, lines: { id: string; itemId: string; locationId: string | null; acceptedQty: Prisma.Decimal; rejectedQty: Prisma.Decimal }[]) {
    const base = { branchId: gam.branchId, fyCode: gam.fyCode, txnDate: gam.docDate, voucherCode: QC_INWARD_DOC.voucher, docType: DOC, docId: gam.id, docNo: gam.docNo, remarks: `GAM ${gam.docNo}` };
    type Move = PostLine & { lineId: string; locationId: string | null; qty: number };
    const outs: Move[] = [];
    const ins: Move[] = [];
    for (const l of lines) {
      for (const m of qcStockMoves(num(l.acceptedQty), num(l.rejectedQty))) {
        const locationId = m.rejectedLocation ? gam.rejectedLocationId : l.locationId;
        (m.direction < 0 ? outs : ins).push({ lineId: l.id, itemId: l.itemId, godownId: gam.godownId, locationId, stockType: m.stockType, qty: m.qty, direction: m.direction });
      }
    }
    for (const o of outs) {
      await this.ledger.lockItem(tx, u.tenantId, o.itemId);
      const have = await this.ledger.bucketQty(tx, u.tenantId, { branchId: gam.branchId, itemId: o.itemId, godownId: o.godownId, locationId: o.locationId, stockType: QC_SOURCE_STOCK_TYPE });
      if (have < o.qty) throw fail('STOCK_NOT_ON_QC_HOLD', `Only ${Math.max(0, have)} of these goods is on QC hold there; ${o.qty} cannot be inspected`);
    }
    const out = await this.ledger.post(tx, u, { ...base, lines: outs });
    const cost = new Map(out.map((r) => [r.docLineId, num(r.rate)]));
    await this.ledger.post(tx, u, { ...base, lines: ins.map((i) => ({ ...i, rate: cost.get(i.lineId) ?? 0 })) });
  }

  /** One draft rejection memo per rejected line, numbered from the RJM series of the branch. Returns memo ids by GAM line. */
  private async makeMemos(tx: Tx, u: AuthUser, gam: { id: string; grnId: string; branchId: string; fyCode: string; docDate: Date; docNo: string; vendorId: string; godownId: string; rejectedLocationId: string | null }, lines: { id: string; grnLineId: string; itemId: string; rejectedQty: Prisma.Decimal; rate: Prisma.Decimal; rejectionReasonId: string | null; remarks: string | null; grnLine: { poLineId: string | null } }[]) {
    const made = new Map<string, string>();
    // 5d: goods a customer sent back are ours, not a vendor's: rejected ones stay in rejected stock with no memo to send back.
    const grn = await tx.grn.findUniqueOrThrow({ where: { tenantId: u.tenantId, id: gam.grnId }, select: { voucherType: { select: { code: true } } } });
    if (CUSTOMER_GRN_VOUCHERS.includes(grn.voucherType.code)) return made;
    for (const l of lines.filter((x) => num(x.rejectedQty) > 0)) {
      const docNo = await this.numbering.next({ tenantId: u.tenantId, branchId: gam.branchId, fyCode: gam.fyCode }, REJECTION_MEMO_DOC.series, tx);
      const qty = num(l.rejectedQty);
      const m = await tx.rejectionMemo.create({
        data: {
          tenantId: u.tenantId, branchId: gam.branchId, fyCode: gam.fyCode, docNo, docDate: gam.docDate, qcInwardId: gam.id, qcInwardLineId: l.id, grnLineId: l.grnLineId, poLineId: l.grnLine.poLineId,
          vendorId: gam.vendorId, itemId: l.itemId, godownId: gam.godownId, locationId: gam.rejectedLocationId, qty, rate: l.rate, amount: round(qty * num(l.rate), 2),
          rejectionReasonId: l.rejectionReasonId!, remarks: l.remarks, status: 'DR', createdBy: u.userId, updatedBy: u.userId,
        },
      });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: REJECTION_MEMO_DOC.docType, entityId: m.id, after: { docNo, gam: gam.docNo, itemId: l.itemId, qty, rejectionReasonId: l.rejectionReasonId } }, tx);
      made.set(l.id, m.id);
    }
    return made;
  }

  /** Keeps GRN lines in step with their authorised GAM lines: accepted and rejected quantity (the GRN's "waiting for QC" shrinks). */
  private async syncGrnLines(tx: Tx, u: AuthUser, grnLineIds: string[]) {
    for (const id of new Set(grnLineIds)) {
      const gam = await tx.qcInwardLine.findMany({ where: { grnLineId: id, doc: { status: 'AU' } }, select: { acceptedQty: true, rejectedQty: true } });
      const gl = await tx.grnLine.findUniqueOrThrow({ where: { tenantId: u.tenantId, id }, select: { qty: true } });
      const q = grnQcQuantities(num(gl.qty), gam.map((g) => ({ acceptedQty: num(g.acceptedQty), rejectedQty: num(g.rejectedQty) })));
      await tx.grnLine.update({ where: { tenantId: u.tenantId, id }, data: { qcAcceptedQty: q.qcAcceptedQty, qcRejectedQty: q.qcRejectedQty, updatedBy: u.userId } });
    }
  }

  static statusLabel(s: string) { return QC_INWARD_STATUS_LABEL[s as QcInwardStatus] ?? s; }
}
