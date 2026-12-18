import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  GATE_PASS_DOC, GATE_PASS_STATUS_LABEL, GatePassAction, gatePassActionRefusal, gatePassDatesRefusal, GatePassKind, gatePassOverdue, GatePassStatus,
  gatePassStatusAfterReturn, LIVE_GRN_STATUSES, memoReturnPending, memoStatusAfterReturn, REJECTION_MEMO_DOC, RETURN_GATE_PASS, returnPending, round,
} from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { PENDING_STATUSES, yearScope } from '../common/year-scope';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, paging } from '../common/list';
import { NumberingService } from '../numbering/numbering.service';
import { ApprovalService } from '../workflow/approval.service';
import { MasterApprovalService } from '../masters/master-approval';
import { StockLedgerService } from './stock-ledger.service';
import { hidesCost } from './opening-stock.service';
import type { GatePassDto, GatePassListQuery, OpeningStockActDto, PendingGatePassQuery, UpdateGatePassDto } from './stores.dto';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const day = (d: string) => new Date(d.slice(0, 10));
const ymd = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
export const fail = (code: string, message: string, field?: string) => new BadRequestException({ code, message, ...(field ? { fieldErrors: [{ field, message }] } : {}) });
const DOC = GATE_PASS_DOC.docType;
type LineData = Omit<Prisma.GatePassLineCreateManyInput, 'docId'>;
const strip = (o: Record<string, unknown>, keys: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
const LINE_MONEY = ['rate', 'value'];

/**
 * Gate Pass (3d; 12 Stores "GatePass (RGP&NGP)", "Gate pass"): goods leaving the premises without a sale. Returnable
 * (RGP: job work, repair, trial; expected return date) or non-returnable (NGP), each its voucher type with its own
 * number series (company settings, Number Series page), numbered on saving. Party (an approved vendor or other party),
 * the godown the goods leave from, item lines with HSN code, quantity and unit from the item. The last approval
 * (Approval Rules on the value at purchase rates, maker-checker) posts the goods out through the voucher type's stock
 * effect, refused beyond the usable stock in the godown (STOCK_NOT_AVAILABLE...). A returnable pass tracks what came
 * back on return gate pass GRNs and closes when all is back. Cancel with a reason reverses the stock, refused once any
 * goods came back. Branch and year scope, rowVersion, hidden purchase rate, audit in the same transaction.
 */
@Injectable()
export class GatePassService {
  constructor(
    private prisma: PrismaService, private audit: AuditService, private numbering: NumberingService, private approvals: ApprovalService,
    private masters: MasterApprovalService, private ledger: StockLedgerService,
  ) {}

  private where(u: AuthUser, ctx: WorkContext, extra: Prisma.GatePassWhereInput = {}): Prisma.GatePassWhereInput {
    return { tenantId: u.tenantId, branchId: ctx.branchId, ...yearScope(ctx, PENDING_STATUSES.gatePass), ...extra };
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

  async list(u: AuthUser, ctx: WorkContext, q: GatePassListQuery) {
    const p = paging(q);
    const text = q.q?.trim();
    const where = this.where(u, ctx, {
      ...(q.status ? { status: q.status } : {}), ...(q.kind ? { kind: q.kind } : {}), ...(q.partyId ? { partyId: q.partyId } : {}),
      ...(q.pendingReturn === 'true' ? { kind: 'RGP', status: 'AU' } : {}),
      ...(text ? { OR: [
        { docNo: { contains: text, mode: 'insensitive' } }, { purpose: { contains: text, mode: 'insensitive' } }, { party: { name: { contains: text, mode: 'insensitive' } } },
        { lines: { some: { item: { OR: [{ code: { contains: text, mode: 'insensitive' } }, { name: { contains: text, mode: 'insensitive' } }] } } } },
      ] } : {}),
    });
    const [items, total] = await Promise.all([
      this.prisma.gatePass.findMany({
        where, orderBy: q.status === 'SB' ? [{ submittedAt: 'asc' }] : [{ docDate: 'desc' }, { docNo: 'desc' }], take: p.take, skip: p.skip,
        include: { party: { select: { id: true, code: true, name: true } }, lines: { select: { qty: true, returnedQty: true } } },
      }),
      this.prisma.gatePass.count({ where }),
    ]);
    const name = await this.names(this.prisma, u.tenantId, items.flatMap((r) => [r.enteredBy, r.authBy]));
    const today = new Date().toISOString().slice(0, 10);
    return listPage(items.map(({ lines, ...r }) => {
      const pending = r.kind === 'RGP' ? round(lines.reduce((s, l) => s + returnPending(num(l.qty), num(l.returnedQty)), 0), 4) : 0;
      return this.shape(u, {
        ...r, returnedQty: round(lines.reduce((s, l) => s + num(l.returnedQty), 0), 4), pendingReturn: pending,
        overdue: gatePassOverdue({ kind: r.kind, status: r.status, expectedReturnDate: ymd(r.expectedReturnDate), pending }, today),
        enteredByName: name(r.enteredBy), authByName: name(r.authBy),
      });
    }), total, p);
  }

  async load(db: Db, u: AuthUser, ctx: WorkContext, id: string) {
    const row = await db.gatePass.findFirst({ where: { id, ...this.where(u, ctx) } });
    if (!row) throw new NotFoundException('Gate pass not found');
    return row;
  }

  async get(u: AuthUser, ctx: WorkContext, id: string, db: Db = this.prisma) {
    await this.load(db, u, ctx, id);
    const row = await db.gatePass.findFirstOrThrow({
      where: { id, ...this.where(u, ctx) },
      include: {
        branch: { select: { id: true, code: true, name: true } }, voucherType: { select: { id: true, code: true, name: true } },
        party: { select: { id: true, code: true, name: true, gstin: true } }, godown: { select: { id: true, code: true, name: true } },
        rejectionMemo: { select: { id: true, docNo: true } },
        lines: {
          orderBy: { seq: 'asc' },
          include: {
            item: { select: { id: true, code: true, name: true } }, uom: { select: { id: true, code: true } }, hsn: { select: { id: true, code: true } },
            location: { select: { id: true, code: true, name: true } },
            grnLines: { where: { doc: { status: { not: 'CN' } } }, select: { qty: true, doc: { select: { id: true, docNo: true, status: true } } } },
          },
        },
      },
    });
    const name = await this.names(db, u.tenantId, [row.enteredBy, row.authBy, row.cancelledBy]);
    const lines = row.lines.map((l) => ({ ...l, pendingReturn: row.kind === 'RGP' ? returnPending(num(l.qty), num(l.returnedQty)) : 0 }));
    const pending = round(lines.reduce((s, l) => s + l.pendingReturn, 0), 4);
    const waitingFor = row.status === 'SB' ? (await this.approvals.chain(u.tenantId, DOC, row.totalValue, db)).find((s) => s.step === row.approvalStep)?.roleName ?? null : null;
    return this.shape(u, {
      ...row, lines, pendingReturn: pending, waitingFor, returned: row.lines.some((l) => num(l.returnedQty) > 0),
      overdue: gatePassOverdue({ kind: row.kind, status: row.status, expectedReturnDate: ymd(row.expectedReturnDate), pending }, new Date().toISOString().slice(0, 10)),
      enteredByName: name(row.enteredBy), authByName: name(row.authBy), cancelledByName: name(row.cancelledBy),
    });
  }

  /** Checks a gate pass: the date in the year, the return date by kind, an approved party, a godown of the branch, approved items. */
  private async prepare(tx: Tx, u: AuthUser, ctx: WorkContext, dto: GatePassDto) {
    const { tenantId } = u;
    const fy = await tx.financialYear.findFirst({ where: { tenantId, code: ctx.fyCode } });
    const docDate = dto.docDate.slice(0, 10);
    if (fy && (docDate < ymd(fy.startDate)! || docDate > ymd(fy.endDate)!)) throw fail('DATE_OUTSIDE_YEAR', `The date must be in the financial year ${fy.code}`, 'docDate');
    const kind = dto.kind as GatePassKind;
    const dates = gatePassDatesRefusal(kind, docDate, dto.expectedReturnDate);
    if (dates) throw fail(kind === 'RGP' && !dto.expectedReturnDate ? 'RETURN_DATE_REQUIRED' : 'INVALID_DATES', dates, 'expectedReturnDate');
    await this.masters.assertUsable(tx, 'party', tenantId, dto.partyId);
    await this.ledger.assertPlace(tx, tenantId, ctx.branchId, dto.godownId, null, 'Godown', true);
    const lines: LineData[] = [];
    for (const [i, l] of dto.lines.entries()) {
      await this.masters.assertUsable(tx, 'item', tenantId, l.itemId);
      if (l.locationId) await this.ledger.assertPlace(tx, tenantId, ctx.branchId, dto.godownId, l.locationId, `Line ${i + 1}`, true);
      const item = await tx.item.findFirstOrThrow({ where: { id: l.itemId, tenantId }, select: { uomId: true, hsnId: true, purchaseRate: true } });
      const rate = num(item.purchaseRate);
      lines.push({
        tenantId, seq: i + 1, itemId: l.itemId, uomId: item.uomId, hsnId: item.hsnId, locationId: l.locationId ?? null, qty: l.qty, rate, value: round(l.qty * rate, 2),
        remarks: l.remarks?.trim() || null, createdBy: u.userId, updatedBy: u.userId,
      });
    }
    const header = {
      docDate: day(docDate), partyId: dto.partyId, partyAddress: dto.partyAddress?.trim() || null, godownId: dto.godownId, purpose: dto.purpose?.trim() || null,
      expectedReturnDate: kind === 'RGP' && dto.expectedReturnDate ? day(dto.expectedReturnDate) : null, vehicleNo: dto.vehicleNo?.trim() || null, remarks: dto.remarks?.trim() || null,
      totalQty: round(lines.reduce((s, l) => s + num(l.qty), 0), 4), totalValue: round(lines.reduce((s, l) => s + num(l.value), 0), 2),
    };
    return { header, lines };
  }

  private auditLines(u: AuthUser, lines: LineData[]) {
    return hidesCost(u) ? lines.map((l) => strip(l as Record<string, unknown>, LINE_MONEY)) : lines;
  }

  /** Creates a draft gate pass, numbered from its voucher type's series (RGP or NGP) of the branch. */
  create(u: AuthUser, ctx: WorkContext, dto: GatePassDto) {
    return this.prisma.$transaction(async (tx) => {
      const vt = await this.ledger.voucher(tx, u.tenantId, dto.kind);
      const { header, lines } = await this.prepare(tx, u, ctx, dto);
      const docNo = await this.numbering.next({ tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode }, vt.seriesCode ?? dto.kind, tx);
      const row = await tx.gatePass.create({ data: { ...header, tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, docNo, kind: dto.kind, voucherTypeId: vt.id, status: 'DR', createdBy: u.userId, updatedBy: u.userId } });
      await tx.gatePassLine.createMany({ data: lines.map((l) => ({ ...l, docId: row.id })) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: DOC, entityId: row.id, after: { docNo, kind: dto.kind, ...(hidesCost(u) ? strip(header, ['totalValue']) : header), lines: this.auditLines(u, lines) } }, tx);
      return this.get(u, ctx, row.id, tx);
    });
  }

  private async refuse(u: AuthUser, row: { id: string; status: string }, action: GatePassAction, returned = false) {
    const why = gatePassActionRefusal(row.status as GatePassStatus, action, { returned });
    if (!why) return;
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'STATUS_REFUSED', entity: DOC, entityId: row.id, before: { status: row.status }, after: { action }, reason: why });
    throw fail('INVALID_STATUS', why);
  }

  /** Changes a draft or rejected gate pass (back to draft). The kind (and so the number series) stays. */
  update(u: AuthUser, ctx: WorkContext, id: string, { rowVersion, ...dto }: UpdateGatePassDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, 'edit');
      if (before.rejectionMemoId) throw fail('RETURN_PASS_FIXED', 'A return gate pass of rejected goods follows its rejection memo: cancel it and make it again from the memo');
      if (dto.kind !== before.kind) throw fail('KIND_FIXED', `This is a ${before.kind} gate pass with its own number: make a new gate pass for the other kind`, 'kind');
      const { header, lines } = await this.prepare(tx, u, ctx, dto);
      const res = await tx.gatePass.updateMany({ where: { id, tenantId: u.tenantId, rowVersion, status: before.status }, data: { ...header, status: 'DR', approvalStep: null, approverIds: [], ...versionBump(u) } });
      assertVersionMatched(res.count);
      await tx.gatePassLine.deleteMany({ where: { docId: id } });
      await tx.gatePassLine.createMany({ data: lines.map((l) => ({ ...l, docId: id })) });
      await this.audit.log({
        tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: DOC, entityId: id,
        before: this.shape(u, before as never), after: { ...(hidesCost(u) ? strip(header, ['totalValue']) : header), status: 'DR', lines: this.auditLines(u, lines) },
      }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /**
   * Submit; approve (Approval Rules on the value, maker-checker; the last approval posts the goods out of the godown
   * through the voucher type); reject and cancel with a reason (cancel reverses posted stock, refused once goods came back).
   */
  act(u: AuthUser, ctx: WorkContext, id: string, action: Exclude<GatePassAction, 'edit'>, dto: OpeningStockActDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      const lines = await tx.gatePassLine.findMany({ where: { docId: id }, orderBy: { seq: 'asc' } });
      await this.refuse(u, before, action, lines.some((l) => num(l.returnedQty) > 0));
      const reason = dto.reason?.trim() || null;
      if ((action === 'reject' || action === 'cancel') && !reason) {
        throw new BadRequestException({ code: 'REASON_REQUIRED', message: `Give a reason to ${action} the gate pass`, fieldErrors: [{ field: 'reason', message: 'Required' }] });
      }
      const now = new Date();
      let data: Prisma.GatePassUncheckedUpdateManyInput;
      let auditAction = action.toUpperCase();
      switch (action) {
        case 'submit': {
          if (before.rejectionMemoId) await this.returnable(tx, u, before.rejectionMemoId, lines, id);
          await this.masters.assertUsable(tx, 'party', u.tenantId, before.partyId);
          for (const l of lines) await this.masters.assertUsable(tx, 'item', u.tenantId, l.itemId);
          const first = await this.approvals.nextApprover(u.tenantId, DOC, before.totalValue.toString());
          data = { status: 'SB', enteredBy: u.userId, submittedAt: now, approvalStep: first?.step ?? null, approverIds: [], reason: null };
          break;
        }
        case 'approve': {
          await this.masters.assertUsable(tx, 'party', u.tenantId, before.partyId);
          for (const l of lines) await this.masters.assertUsable(tx, 'item', u.tenantId, l.itemId);
          const d = await this.approvals.approve(u, { docType: DOC, docId: id, amount: before.totalValue.toString(), entryUserId: before.enteredBy, atStep: before.approvalStep, approvedBy: before.approverIds }, tx);
          const approverIds = [...before.approverIds, u.userId];
          if (d.outcome !== 'APPROVED') { data = { approvalStep: d.nextStep, approverIds }; auditAction = 'NEXT_STEP'; break; }
          const vt = await tx.voucherType.findUniqueOrThrow({ where: { tenantId: u.tenantId, id: before.voucherTypeId } });
          if (before.rejectionMemoId) {
            // 3e: rejected goods back to the vendor, out of rejected stock through the voucher type (RTV: -1).
            await this.postReturn(tx, u, before, vt.code, lines);
            data = { status: 'AU', authBy: u.userId, authAt: now, approverIds, reason: null };
            auditAction = 'AUTHORISE';
            break;
          }
          // Goods out of the godown through the voucher type (RGP or NGP: -1), only from usable stock.
          await this.ledger.dispatch(tx, u, {
            branchId: before.branchId, fyCode: before.fyCode, txnDate: before.docDate, voucherCode: vt.code, docType: DOC, docId: id, docNo: before.docNo,
            lines: lines.map((l) => ({ lineId: l.id, itemId: l.itemId, qty: num(l.qty), godownId: before.godownId, locationId: l.locationId })),
          });
          data = { status: 'AU', authBy: u.userId, authAt: now, approverIds, reason: null };
          auditAction = 'AUTHORISE';
          break;
        }
        case 'reject':
          if (before.enteredBy === u.userId) {
            await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'REJECT_REFUSED', entity: DOC, entityId: id, reason: 'maker cannot reject own document' });
            throw new ForbiddenException({ code: 'MAKER_CHECKER', message: 'You submitted this gate pass, so another user must reject it' });
          }
          data = { status: 'RJ', reason };
          break;
        case 'cancel':
          if (before.status === 'AU') await this.ledger.reverse(tx, u, DOC, id, `Gate pass ${before.docNo} cancelled: ${reason}`);
          data = { status: 'CN', reason, cancelledBy: u.userId, cancelledAt: now };
          break;
      }
      const res = await tx.gatePass.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: before.status }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      if (before.rejectionMemoId && (data.status === 'AU' || (action === 'cancel' && before.status === 'AU'))) await this.syncMemoReturn(tx, u, before.rejectionMemoId);
      await this.audit.log({
        tenantId: u.tenantId, userId: u.userId, action: auditAction, entity: DOC, entityId: id,
        before: { status: before.status }, after: { status: data.status ?? before.status, ...(data.approvalStep ? { approvalStep: data.approvalStep } : {}) }, reason: reason ?? undefined,
      }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  // ---------------------------------------------------------------- return of rejected goods (3e)

  /**
   * What of a rejection memo may still go on a return gate pass: an authorised memo of the branch, its rejected quantity
   * less what live return passes (drafts too, except the one given) already carry. Refuses more than that.
   */
  private async returnable(tx: Tx, u: AuthUser, memoId: string, lines: { qty: Prisma.Decimal | number }[], exceptPassId?: string) {
    const memo = await tx.rejectionMemo.findFirst({ where: { id: memoId, tenantId: u.tenantId } });
    if (!memo) throw new NotFoundException('Rejection memo not found');
    if (memo.status !== 'AU') throw fail('MEMO_NOT_OPEN', `Rejection memo ${memo.docNo} is not authorised with goods to return`);
    const on = await tx.gatePassLine.aggregate({
      where: { doc: { rejectionMemoId: memoId, status: { in: [...LIVE_GRN_STATUSES] }, ...(exceptPassId ? { id: { not: exceptPassId } } : {}) } }, _sum: { qty: true },
    });
    const left = memoReturnPending(num(memo.qty), num(on._sum.qty));
    const want = round(lines.reduce((s, l) => s + num(l.qty), 0), 4);
    if (want > left) throw fail('RETURN_ABOVE_REJECTED', `Only ${left} of rejection memo ${memo.docNo} is still to go back; ${want} cannot be returned`, 'qty');
    return { memo, left };
  }

  /**
   * Makes a draft return gate pass from an authorised rejection memo: non-returnable (voucher type RTV, the NGP number
   * series), to the memo's vendor, from the memo's godown and rejected-stock location, for the quantity still to go
   * back (or the quantity given, not more). The approval takes the goods out of rejected stock.
   */
  createReturn(u: AuthUser, ctx: WorkContext, memoId: string, dto: { docDate?: string; qty?: number; vehicleNo?: string; remarks?: string }) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`memo-return:${memoId}`}))`;
      const memo = await tx.rejectionMemo.findFirst({ where: { id: memoId, tenantId: u.tenantId, branchId: ctx.branchId } });
      if (!memo) throw new NotFoundException('Rejection memo not found');
      const { left } = await this.returnable(tx, u, memoId, []);
      const qty = dto.qty ?? left;
      await this.returnable(tx, u, memoId, [{ qty }]);
      if (!(qty > 0)) throw fail('INVALID_QTY', 'The quantity to return must be more than zero', 'qty');
      const docDate = (dto.docDate ?? new Date().toISOString()).slice(0, 10);
      const fy = await tx.financialYear.findFirst({ where: { tenantId: u.tenantId, code: ctx.fyCode } });
      if (fy && (docDate < ymd(fy.startDate)! || docDate > ymd(fy.endDate)!)) throw fail('DATE_OUTSIDE_YEAR', `The date must be in the financial year ${fy.code}`, 'docDate');
      await this.masters.assertUsable(tx, 'party', u.tenantId, memo.vendorId);
      const vt = await this.ledger.voucher(tx, u.tenantId, RETURN_GATE_PASS.voucher);
      if (vt.stockEffect !== '-1') throw fail('VOUCHER_EFFECT', `Voucher type ${vt.code} must take stock out (-1) to return rejected goods: change it on the Voucher Types page`);
      const item = await tx.item.findFirstOrThrow({ where: { id: memo.itemId, tenantId: u.tenantId }, select: { uomId: true, hsnId: true } });
      const docNo = await this.numbering.next({ tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode }, vt.seriesCode ?? RETURN_GATE_PASS.kind, tx);
      const value = round(qty * num(memo.rate), 2);
      const header = {
        docDate: day(docDate), partyId: memo.vendorId, godownId: memo.godownId, purpose: `Rejected goods returned: rejection memo ${memo.docNo}`,
        expectedReturnDate: null, vehicleNo: dto.vehicleNo?.trim() || null, remarks: dto.remarks?.trim() || null, totalQty: qty, totalValue: value,
      };
      const row = await tx.gatePass.create({
        data: {
          ...header, tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, docNo, kind: RETURN_GATE_PASS.kind, voucherTypeId: vt.id, rejectionMemoId: memo.id, status: 'DR', createdBy: u.userId, updatedBy: u.userId,
          lines: { create: [{ tenantId: u.tenantId, seq: 1, itemId: memo.itemId, uomId: item.uomId, hsnId: item.hsnId, locationId: memo.locationId, qty, rate: memo.rate, value, createdBy: u.userId, updatedBy: u.userId }] },
        },
      });
      await this.audit.log({
        tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: DOC, entityId: row.id,
        after: { docNo, kind: RETURN_GATE_PASS.kind, voucher: vt.code, rejectionMemo: memo.docNo, ...(hidesCost(u) ? strip(header, ['totalValue']) : header), qty },
      }, tx);
      return this.get(u, ctx, row.id, tx);
    });
  }

  /** Posts a return gate pass: the goods leave rejected stock in the memo's godown and location (never usable stock). */
  private async postReturn(tx: Tx, u: AuthUser, pass: { id: string; branchId: string; fyCode: string; docDate: Date; docNo: string; godownId: string; rejectionMemoId: string | null }, voucherCode: string, lines: { id: string; itemId: string; qty: Prisma.Decimal; locationId: string | null }[]) {
    await this.returnable(tx, u, pass.rejectionMemoId!, lines, pass.id);
    for (const l of lines) {
      await this.ledger.lockItem(tx, u.tenantId, l.itemId);
      const have = await this.ledger.bucketQty(tx, u.tenantId, { branchId: pass.branchId, itemId: l.itemId, godownId: pass.godownId, locationId: l.locationId, stockType: RETURN_GATE_PASS.stockType });
      if (have < num(l.qty)) throw fail('STOCK_NOT_AVAILABLE', `Only ${Math.max(0, have)} of the rejected goods is in rejected stock there; ${num(l.qty)} cannot be returned`);
    }
    await this.ledger.post(tx, u, {
      branchId: pass.branchId, fyCode: pass.fyCode, txnDate: pass.docDate, voucherCode, docType: DOC, docId: pass.id, docNo: pass.docNo, remarks: `Return gate pass ${pass.docNo}`,
      lines: lines.map((l) => ({ lineId: l.id, itemId: l.itemId, godownId: pass.godownId, locationId: l.locationId, stockType: RETURN_GATE_PASS.stockType, qty: num(l.qty) })),
    });
  }

  /**
   * Keeps a rejection memo in step with its return gate passes, in the pass's transaction: returned_qty = quantity on
   * authorised return passes; the memo closes (CL) when all is back with the vendor and opens again (AU) when a pass is
   * cancelled. Audited.
   */
  async syncMemoReturn(tx: Tx, u: AuthUser, memoId: string) {
    const s = await tx.gatePassLine.aggregate({ where: { doc: { rejectionMemoId: memoId, status: 'AU' } }, _sum: { qty: true } });
    const memo = await tx.rejectionMemo.update({ where: { tenantId: u.tenantId, id: memoId }, data: { returnedQty: num(s._sum.qty), updatedBy: u.userId } });
    const to = memoStatusAfterReturn(memo.status, num(memo.qty), num(memo.returnedQty));
    if (!to) return;
    await tx.rejectionMemo.update({ where: { tenantId: u.tenantId, id: memoId }, data: { status: to, rowVersion: { increment: 1 }, updatedBy: u.userId } });
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: to === 'CL' ? 'CLOSE' : 'REOPEN', entity: REJECTION_MEMO_DOC.docType, entityId: memoId, before: { status: memo.status }, after: { status: to }, reason: to === 'CL' ? 'rejected goods returned to the vendor' : 'a return gate pass was cancelled' }, tx);
  }

  // ---------------------------------------------------------------- returns (called by GRN)

  /**
   * Keeps returnable gate pass lines in step with the return gate pass GRNs that bring the goods back, in the GRN's
   * transaction: returned_qty = quantity on authorised GRN lines. A pass whose every line is back closes (CL); a closed
   * one whose return GRN is cancelled opens again (AU). Each status change is audited.
   */
  async syncReturns(tx: Tx, u: AuthUser, gatePassLineIds: (string | null | undefined)[]) {
    const ids = [...new Set(gatePassLineIds.filter(Boolean))] as string[];
    if (!ids.length) return;
    const passIds = new Set<string>();
    for (const id of ids) {
      const s = await tx.grnLine.aggregate({ where: { gatePassLineId: id, doc: { status: 'AU' } }, _sum: { qty: true } });
      const line = await tx.gatePassLine.update({ where: { tenantId: u.tenantId, id }, data: { returnedQty: num(s._sum.qty), updatedBy: u.userId }, select: { docId: true } });
      passIds.add(line.docId);
    }
    for (const passId of passIds) {
      const p = await tx.gatePass.findUniqueOrThrow({ where: { tenantId: u.tenantId, id: passId }, select: { kind: true, status: true, docNo: true, lines: { select: { qty: true, returnedQty: true } } } });
      const to = gatePassStatusAfterReturn(p.kind, p.status, p.lines.map((l) => ({ qty: num(l.qty), returnedQty: num(l.returnedQty) })));
      if (!to) continue;
      await tx.gatePass.update({ where: { tenantId: u.tenantId, id: passId }, data: { status: to, rowVersion: { increment: 1 }, updatedBy: u.userId } });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: to === 'CL' ? 'CLOSE' : 'REOPEN', entity: DOC, entityId: passId, before: { status: p.status }, after: { status: to }, reason: to === 'CL' ? 'all goods returned' : 'a return GRN was cancelled' }, tx);
    }
  }

  /**
   * Pending gate pass (the GRN form's button for a return gate pass GRN): lines of authorised returnable passes of the
   * branch (any year) with goods still out, net of other live GRNs (drafts included, so two GRNs cannot both bring back
   * the same goods), for a party.
   */
  async pendingReturns(u: AuthUser, ctx: WorkContext, q: PendingGatePassQuery) {
    const p = paging(q);
    const lines = await this.prisma.gatePassLine.findMany({
      where: { tenantId: u.tenantId, doc: { branchId: ctx.branchId, kind: 'RGP', status: 'AU', ...(q.partyId ? { partyId: q.partyId } : {}) } },
      include: {
        item: { select: { code: true, name: true } }, uom: { select: { code: true } },
        doc: { select: { id: true, docNo: true, docDate: true, expectedReturnDate: true, partyId: true, party: { select: { name: true } } } },
        grnLines: { where: { doc: { status: { in: ['DR', 'SB', 'AU', 'RJ'] }, ...(q.grnId ? { id: { not: q.grnId } } : {}) } }, select: { qty: true } },
      },
      orderBy: [{ doc: { docDate: 'asc' } }, { doc: { docNo: 'asc' } }, { seq: 'asc' }],
    });
    const rows = lines
      .map((l) => {
        const onGrns = round(l.grnLines.reduce((s, g) => s + num(g.qty), 0), 4);
        return {
          gatePassLineId: l.id, gatePassId: l.doc.id, gatePassNo: l.doc.docNo, gatePassDate: ymd(l.doc.docDate), expectedReturnDate: ymd(l.doc.expectedReturnDate),
          partyId: l.doc.partyId, partyName: l.doc.party.name, itemId: l.itemId, itemCode: l.item.code, itemName: l.item.name, uom: l.uom.code,
          qty: num(l.qty), returnedQty: num(l.returnedQty), pending: returnPending(num(l.qty), onGrns),
        };
      })
      .filter((r) => r.pending > 0);
    return listPage(rows.slice(p.skip, p.skip + p.take), rows.length, p);
  }

  static statusLabel(s: string) { return GATE_PASS_STATUS_LABEL[s as GatePassStatus] ?? s; }
}
