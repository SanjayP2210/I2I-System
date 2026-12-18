import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  memoReturnPending, PO_DOC, REJECTION_MEMO_DOC, REJECTION_MEMO_STATUS_LABEL, REJECTION_REASON_DOC, RejectionMemoAction, rejectionMemoActionRefusal, RejectionMemoStatus,
  rejectionReasonRefusal, reopenRefusal, round, supplierRejectionSummary,
} from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, paging } from '../common/list';
import { ExportColumn } from '../common/list-tools';
import { ApprovalService } from '../workflow/approval.service';
import { MasterApprovalService } from '../masters/master-approval';
import { hidesCost } from '../stores/opening-stock.service';
import { fail } from '../stores/gate-pass.service';
import { GrnService } from '../stores/grn.service';
import type {
  QcActDto, RejectionMemoListQuery, RejectionReasonDto, RejectionReasonListQuery, ReopenOnPoDto, SupplierRejectionQuery, UpdateRejectionMemoDto, UpdateRejectionReasonDto,
} from './quality.dto';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const day = (d: string) => new Date(d.slice(0, 10));
const ymd = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const DOC = REJECTION_MEMO_DOC.docType;
const strip = (o: Record<string, unknown>, keys: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
const MONEY = ['rate', 'amount'];

export type SupplierRejectionRow = Record<string, string | number | null>;

/**
 * Rejection Reasons (3e, /quality/rejection-reasons; qc.rejection_reason.*, Admin and Quality): code and name, unique
 * code per company, deactivated never deleted; QC picks only active reasons. Audited.
 */
@Injectable()
export class RejectionReasonService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  list(u: AuthUser, q: RejectionReasonListQuery) {
    const p = paging(q, 50);
    const text = q.q?.trim();
    const where: Prisma.RejectionReasonWhereInput = {
      tenantId: u.tenantId, ...(q.active ? { isActive: q.active === 'true' } : {}),
      ...(text ? { OR: [{ code: { contains: text, mode: 'insensitive' } }, { name: { contains: text, mode: 'insensitive' } }] } : {}),
    };
    return Promise.all([this.prisma.rejectionReason.findMany({ where, orderBy: { code: 'asc' }, take: p.take, skip: p.skip }), this.prisma.rejectionReason.count({ where })])
      .then(([items, total]) => listPage(items, total, p));
  }

  async get(u: AuthUser, id: string) {
    const r = await this.prisma.rejectionReason.findFirst({ where: { id, tenantId: u.tenantId } });
    if (!r) throw new NotFoundException('Rejection reason not found');
    return r;
  }

  private check(d: RejectionReasonDto) {
    const why = rejectionReasonRefusal(d);
    if (why) throw fail('VALIDATION_FAILED', why, /code/.test(why) ? 'code' : 'name');
  }

  private taken(e: unknown, code: string): never {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw fail('CODE_TAKEN', `Code ${code} is already used by another reason`, 'code');
    throw e;
  }

  create(u: AuthUser, d: RejectionReasonDto) {
    this.check(d);
    const code = d.code.trim().toUpperCase();
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.rejectionReason.create({ data: { tenantId: u.tenantId, code, name: d.name.trim(), isActive: d.isActive ?? true, createdBy: u.userId, updatedBy: u.userId } }).catch((e) => this.taken(e, code));
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: REJECTION_REASON_DOC.docType, entityId: r.id, after: { code, name: r.name, isActive: r.isActive } }, tx);
      return r;
    });
  }

  update(u: AuthUser, id: string, { rowVersion, ...d }: UpdateRejectionReasonDto) {
    this.check(d);
    const code = d.code.trim().toUpperCase();
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.rejectionReason.findFirst({ where: { id, tenantId: u.tenantId } });
      if (!before) throw new NotFoundException('Rejection reason not found');
      const res = await tx.rejectionReason.updateMany({ where: { id, tenantId: u.tenantId, rowVersion }, data: { code, name: d.name.trim(), isActive: d.isActive ?? before.isActive, ...versionBump(u) } }).catch((e) => this.taken(e, code));
      assertVersionMatched(res.count);
      const after = await tx.rejectionReason.findUniqueOrThrow({ where: { tenantId: u.tenantId, id } });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: REJECTION_REASON_DOC.docType, entityId: id, before: { code: before.code, name: before.name, isActive: before.isActive }, after: { code, name: after.name, isActive: after.isActive } }, tx);
      return after;
    });
  }
}

/**
 * Rejection Memo (3e, /quality/rejection-memos; {T}/{B}/RJM/nnnnn/{FY}): made as a draft by the approval of a GAM, one
 * per rejected line (vendor, item, rejected quantity, reason), with its own approval (Approval Rules on its amount,
 * maker-checker). It stays on record until the goods go back to the vendor on a return gate pass (then CL). The buyer
 * (pur.po.edit) decides each time whether the rejected quantity reopens on the PO for replacement: never automatic.
 * Every rejection is stored against the supplier: the supplier rejection summary counts them by vendor, item and reason.
 */
@Injectable()
export class RejectionMemoService {
  constructor(
    private prisma: PrismaService, readonly audit: AuditService, private approvals: ApprovalService, private masters: MasterApprovalService, private grns: GrnService,
  ) {}

  private where(u: AuthUser, ctx: WorkContext, extra: Prisma.RejectionMemoWhereInput = {}): Prisma.RejectionMemoWhereInput {
    return { tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, ...extra };
  }

  private shape<T extends Record<string, unknown>>(u: AuthUser, row: T): T { return hidesCost(u) ? (strip(row, MONEY) as T) : row; }

  private async names(db: Db, tenantId: string, ids: (string | null)[]) {
    const list = [...new Set(ids.filter(Boolean))] as string[];
    const users = list.length ? await db.user.findMany({ where: { tenantId, id: { in: list } }, select: { id: true, fullName: true } }) : [];
    return (id: string | null) => users.find((x) => x.id === id)?.fullName ?? null;
  }

  /** Quantity of a memo on live return gate passes (drafts too). */
  private async onReturnPasses(db: Db, memoIds: string[]) {
    const rows = memoIds.length ? await db.gatePass.findMany({ where: { rejectionMemoId: { in: memoIds }, status: { not: 'CN' } }, select: { rejectionMemoId: true, totalQty: true } }) : [];
    return (id: string) => round(rows.filter((r) => r.rejectionMemoId === id).reduce((s, r) => s + num(r.totalQty), 0), 4);
  }

  async list(u: AuthUser, ctx: WorkContext, q: RejectionMemoListQuery) {
    const p = paging(q);
    const text = q.q?.trim();
    // Goods still to go back are on record whatever the year: pendingReturn reads every year of the branch.
    const scope: Prisma.RejectionMemoWhereInput = q.pendingReturn === 'true' ? { tenantId: u.tenantId, branchId: ctx.branchId, status: 'AU' } : this.where(u, ctx);
    const where: Prisma.RejectionMemoWhereInput = {
      ...scope, ...(q.status && q.pendingReturn !== 'true' ? { status: q.status } : {}), ...(q.vendorId ? { vendorId: q.vendorId } : {}), ...(q.itemId ? { itemId: q.itemId } : {}),
      ...(q.qcInwardId ? { qcInwardId: q.qcInwardId } : {}),
      ...(text ? { OR: [
        { docNo: { contains: text, mode: 'insensitive' } }, { vendor: { name: { contains: text, mode: 'insensitive' } } }, { qcInward: { docNo: { contains: text, mode: 'insensitive' } } },
        { item: { OR: [{ code: { contains: text, mode: 'insensitive' } }, { name: { contains: text, mode: 'insensitive' } }] } },
      ] } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.rejectionMemo.findMany({
        where, orderBy: q.status === 'SB' ? [{ submittedAt: 'asc' }] : [{ docDate: 'desc' }, { docNo: 'desc' }], take: p.take, skip: p.skip,
        include: {
          vendor: { select: { id: true, code: true, name: true } }, item: { select: { id: true, code: true, name: true } }, rejectionReason: { select: { code: true, name: true } },
          qcInward: { select: { id: true, docNo: true } },
        },
      }),
      this.prisma.rejectionMemo.count({ where }),
    ]);
    const on = await this.onReturnPasses(this.prisma, items.map((r) => r.id));
    return listPage(items.map((r) => this.shape(u, { ...r, pendingReturn: r.status === 'AU' ? memoReturnPending(num(r.qty), on(r.id)) : 0 })), total, p);
  }

  async load(db: Db, u: AuthUser, ctx: WorkContext, id: string) {
    // A memo awaiting return stays reachable from any year of its branch.
    const row = await db.rejectionMemo.findFirst({ where: { id, tenantId: u.tenantId, branchId: ctx.branchId, OR: [{ fyCode: ctx.fyCode }, { status: 'AU' }] } });
    if (!row) throw new NotFoundException('Rejection memo not found');
    return row;
  }

  async get(u: AuthUser, ctx: WorkContext, id: string, db: Db = this.prisma) {
    await this.load(db, u, ctx, id);
    const row = await db.rejectionMemo.findFirstOrThrow({
      where: { id, ...this.where(u, ctx) },
      include: {
        branch: { select: { id: true, code: true, name: true } }, vendor: { select: { id: true, code: true, name: true } }, item: { select: { id: true, code: true, name: true } },
        godown: { select: { id: true, code: true, name: true } }, location: { select: { id: true, code: true, name: true } }, rejectionReason: { select: { id: true, code: true, name: true } },
        qcInward: { select: { id: true, docNo: true, docDate: true } }, grnLine: { select: { id: true, seq: true, doc: { select: { id: true, docNo: true } } } },
        poLine: { select: { id: true, seq: true, qty: true, grnQty: true, reopenedQty: true, doc: { select: { id: true, docNo: true, status: true } } } },
        gatePasses: { orderBy: { createdAt: 'asc' }, select: { id: true, docNo: true, docDate: true, status: true, totalQty: true } },
      },
    });
    const name = await this.names(db, u.tenantId, [row.enteredBy, row.authBy, row.reopenedBy, row.cancelledBy]);
    const on = round(row.gatePasses.filter((g) => g.status !== 'CN').reduce((s, g) => s + num(g.totalQty), 0), 4);
    const waitingFor = row.status === 'SB' ? (await this.approvals.chain(u.tenantId, DOC, row.amount, db)).find((s) => s.step === row.approvalStep)?.roleName ?? null : null;
    return this.shape(u, {
      ...row, waitingFor, pendingReturn: row.status === 'AU' ? memoReturnPending(num(row.qty), on) : 0,
      enteredByName: name(row.enteredBy), authByName: name(row.authBy), reopenedByName: name(row.reopenedBy), cancelledByName: name(row.cancelledBy),
    });
  }

  private async refuse(u: AuthUser, row: { id: string; status: string }, action: RejectionMemoAction, o: { pendingReturn?: number; hasPo?: boolean; reopened?: boolean } = {}) {
    const why = rejectionMemoActionRefusal(row.status as RejectionMemoStatus, action, o);
    if (!why) return;
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'STATUS_REFUSED', entity: DOC, entityId: row.id, before: { status: row.status }, after: { action }, reason: why });
    throw fail('INVALID_STATUS', why);
  }

  /** A draft or rejected memo: its reason (an active one) and remarks. */
  update(u: AuthUser, ctx: WorkContext, id: string, d: UpdateRejectionMemoDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, 'edit');
      const r = await tx.rejectionReason.findFirst({ where: { id: d.rejectionReasonId, tenantId: u.tenantId } });
      if (!r) throw new NotFoundException('Rejection reason not found');
      if (!r.isActive) throw fail('REASON_INACTIVE', `Rejection reason ${r.code} is inactive`, 'rejectionReasonId');
      const data = { rejectionReasonId: r.id, remarks: d.remarks?.trim() || null };
      const res = await tx.rejectionMemo.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: d.rowVersion, status: before.status }, data: { ...data, status: 'DR', approvalStep: null, approverIds: [], ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: DOC, entityId: id, before: { rejectionReasonId: before.rejectionReasonId, remarks: before.remarks, status: before.status }, after: { ...data, status: 'DR' } }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /** Submit; approve (Approval Rules on its amount, maker-checker); reject with a reason. */
  act(u: AuthUser, ctx: WorkContext, id: string, action: 'submit' | 'approve' | 'reject', dto: QcActDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, action);
      const reason = dto.reason?.trim() || null;
      if (action === 'reject' && !reason) throw new BadRequestException({ code: 'REASON_REQUIRED', message: 'Give a reason to reject the memo', fieldErrors: [{ field: 'reason', message: 'Required' }] });
      const now = new Date();
      let data: Prisma.RejectionMemoUncheckedUpdateManyInput;
      let auditAction = action.toUpperCase();
      if (action === 'submit') {
        await this.masters.assertUsable(tx, 'party', u.tenantId, before.vendorId);
        data = { status: 'SB', enteredBy: u.userId, submittedAt: now, approvalStep: (await this.approvals.nextApprover(u.tenantId, DOC, before.amount.toString()))?.step ?? null, approverIds: [], reason: null };
      } else if (action === 'approve') {
        const d = await this.approvals.approve(u, { docType: DOC, docId: id, amount: before.amount.toString(), entryUserId: before.enteredBy, atStep: before.approvalStep, approvedBy: before.approverIds }, tx);
        const approverIds = [...before.approverIds, u.userId];
        data = d.outcome === 'APPROVED' ? { status: 'AU', authBy: u.userId, authAt: now, approverIds, reason: null } : { approvalStep: d.nextStep, approverIds };
        auditAction = d.outcome === 'APPROVED' ? 'APPROVE' : 'NEXT_STEP';
      } else {
        if (before.enteredBy === u.userId) {
          await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'REJECT_REFUSED', entity: DOC, entityId: id, reason: 'maker cannot reject own document' });
          throw new ForbiddenException({ code: 'MAKER_CHECKER', message: 'You submitted this memo, so another user must reject it' });
        }
        data = { status: 'RJ', reason };
      }
      const res = await tx.rejectionMemo.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: before.status }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: auditAction, entity: DOC, entityId: id, before: { status: before.status }, after: { status: data.status ?? before.status }, reason: reason ?? undefined }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /** Checks that a return gate pass may be made from this memo (the gate pass service makes it). */
  async assertReturnable(u: AuthUser, ctx: WorkContext, id: string) {
    const memo = await this.load(this.prisma, u, ctx, id);
    const on = await this.onReturnPasses(this.prisma, [id]);
    await this.refuse(u, memo, 'return', { pendingReturn: memoReturnPending(num(memo.qty), on(id)) });
  }

  /**
   * The buyer's decision (pur.po.edit; 06: each time, never automatic): reopen rejected quantity on the PO for
   * replacement, with a reason. The PO line's received quantity drops by it (a closed PO opens again), so it is pending
   * on Pending PO items and on order in the shortage list. Once per memo. Audited on the memo and the PO.
   */
  reopen(u: AuthUser, ctx: WorkContext, id: string, d: ReopenOnPoDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, 'reopen', { hasPo: !!before.poLineId, reopened: num(before.reopenedQty) > 0 });
      const qty = d.qty ?? num(before.qty);
      const why = reopenRefusal({ qty, rejectedQty: num(before.qty), reason: d.reason });
      if (why) throw fail(/reason/.test(why) ? 'REASON_REQUIRED' : 'INVALID_QTY', why, /reason/.test(why) ? 'reason' : 'qty');
      const pl = await tx.purchaseOrderLine.findUniqueOrThrow({ where: { tenantId: u.tenantId, id: before.poLineId! }, select: { id: true, reopenedQty: true, doc: { select: { id: true, docNo: true, status: true } } } });
      if (!['AU', 'CL'].includes(pl.doc.status)) throw fail('PO_NOT_OPEN', `Purchase order ${pl.doc.docNo} is not authorised: nothing can be reopened on it`);
      const now = new Date();
      const res = await tx.rejectionMemo.updateMany({
        where: { id, tenantId: u.tenantId, rowVersion: d.rowVersion, status: before.status },
        data: { reopenedQty: qty, reopenReason: d.reason.trim(), reopenedBy: u.userId, reopenedAt: now, ...versionBump(u) },
      });
      assertVersionMatched(res.count);
      await tx.purchaseOrderLine.update({ where: { tenantId: u.tenantId, id: pl.id }, data: { reopenedQty: round(num(pl.reopenedQty) + qty, 4), updatedBy: u.userId } });
      await this.grns.syncPos(tx, u, [pl.id], `rejected goods reopened for replacement (memo ${before.docNo})`);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'REOPEN_ON_PO', entity: DOC, entityId: id, after: { qty, poId: pl.doc.id, poNo: pl.doc.docNo }, reason: d.reason.trim() }, tx);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'REOPEN_QTY', entity: PO_DOC.docType, entityId: pl.doc.id, after: { poLineId: pl.id, qty, memo: before.docNo }, reason: d.reason.trim() }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  // ---------------------------------------------------------------- supplier rejection summary

  /**
   * Every rejection stored against the supplier (memos not cancelled, every year of the branch), counted and summed by
   * vendor, item and reason; filters vendor, item, reason and memo dates. Values only for roles that see the purchase rate.
   */
  async summaryRows(u: AuthUser, ctx: WorkContext, q: SupplierRejectionQuery, take = 10001): Promise<SupplierRejectionRow[]> {
    const memos = await this.prisma.rejectionMemo.findMany({
      where: {
        tenantId: u.tenantId, branchId: ctx.branchId, status: { not: 'CN' }, ...(q.vendorId ? { vendorId: q.vendorId } : {}), ...(q.itemId ? { itemId: q.itemId } : {}),
        ...(q.reasonId ? { rejectionReasonId: q.reasonId } : {}), ...(q.from || q.to ? { docDate: { ...(q.from ? { gte: day(q.from) } : {}), ...(q.to ? { lte: day(q.to) } : {}) } } : {}),
      },
      select: {
        vendorId: true, itemId: true, rejectionReasonId: true, qty: true, amount: true, returnedQty: true,
        vendor: { select: { code: true, name: true } }, item: { select: { code: true, name: true } }, rejectionReason: { select: { code: true, name: true } },
      },
      take: 50000,
    });
    const sums = supplierRejectionSummary(memos.map((m) => ({ vendorId: m.vendorId, itemId: m.itemId, reasonId: m.rejectionReasonId, qty: num(m.qty) })));
    const hide = hidesCost(u);
    return sums
      .map((s): SupplierRejectionRow => {
        const mine = memos.filter((m) => m.vendorId === s.vendorId && m.itemId === s.itemId && m.rejectionReasonId === s.reasonId);
        const m = mine[0];
        return {
          vendorId: s.vendorId, vendorCode: m.vendor.code, vendorName: m.vendor.name, itemId: s.itemId, itemCode: m.item.code, itemName: m.item.name,
          reasonId: s.reasonId, reasonCode: m.rejectionReason.code, reasonName: m.rejectionReason.name, rejections: s.count, qty: s.qty,
          returnedQty: round(mine.reduce((a, x) => a + num(x.returnedQty), 0), 4), ...(hide ? {} : { value: round(mine.reduce((a, x) => a + num(x.amount), 0), 2) }),
        };
      })
      .sort((a, b) => String(a.vendorName).localeCompare(String(b.vendorName)) || String(a.itemCode).localeCompare(String(b.itemCode)) || String(a.reasonCode).localeCompare(String(b.reasonCode)))
      .slice(0, take);
  }

  async summary(u: AuthUser, ctx: WorkContext, q: SupplierRejectionQuery) {
    const p = paging(q);
    const all = await this.summaryRows(u, ctx, q);
    const summary = {
      rejections: all.reduce((s, r) => s + (r.rejections as number), 0), qty: round(all.reduce((s, r) => s + (r.qty as number), 0), 4),
      ...(hidesCost(u) ? {} : { value: round(all.reduce((s, r) => s + ((r.value as number) ?? 0), 0), 2) }),
    };
    return { ...listPage(all.slice(p.skip, p.skip + p.take), all.length, p), summary };
  }

  summaryColumns(u: AuthUser): ExportColumn<SupplierRejectionRow>[] {
    const cols: ExportColumn<SupplierRejectionRow>[] = [
      { header: 'Vendor code', field: 'vendorCode' }, { header: 'Vendor', field: 'vendorName' }, { header: 'Item code', field: 'itemCode' }, { header: 'Item', field: 'itemName' },
      { header: 'Reason', field: 'reasonName' }, { header: 'Rejections', field: 'rejections' }, { header: 'Rejected quantity', field: 'qty' }, { header: 'Returned', field: 'returnedQty' },
    ];
    return hidesCost(u) ? cols : [...cols, { header: 'Value', field: 'value' }];
  }

  static statusLabel(s: string) { return REJECTION_MEMO_STATUS_LABEL[s as RejectionMemoStatus] ?? s; }
  static ymd = ymd;
}
