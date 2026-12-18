import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  journalTotals, round, STOCK_JOURNAL_DOC, StockJournalAction, stockJournalActionRefusal, StockJournalStatus, StockType,
} from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, paging } from '../common/list';
import { NumberingService } from '../numbering/numbering.service';
import { ApprovalService } from '../workflow/approval.service';
import { MasterApprovalService } from '../masters/master-approval';
import { StockLedgerService } from './stock-ledger.service';
import { hidesCost } from './opening-stock.service';
import type { OpeningStockActDto, StockJournalDto, StockJournalLineDto, StockJournalListQuery } from './stores.dto';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
export type StockJournalStatusAction = Exclude<StockJournalAction, 'edit'>;

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const day = (d: string) => new Date(d.slice(0, 10));
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const fail = (code: string, message: string, field?: string) => new BadRequestException({ code, message, ...(field ? { fieldErrors: [{ field, message }] } : {}) });
const DOC = STOCK_JOURNAL_DOC.docType;
type LineData = Omit<Prisma.StockJournalLineCreateManyInput, 'docId'>;

/**
 * Stock Journal (3a-2, 12 Stores "Stock journal"): increases and decreases of stock with a reason, line by line (item,
 * godown of the branch, location, stock type, direction, quantity). It posts through the voucher type that adjusts
 * stock (AD, stock effect ADJ): each line's direction decides in or out. An increase is valued at its rate (blank or
 * hidden: the item's purchase rate); a decrease goes out at the valuation cost. The last approval (Approval Rules,
 * maker-checker, limits on the total value moved) numbers it from the voucher type's series and posts it; a decrease
 * beyond the stock in its godown, location and stock type is refused (STOCK_NOT_AVAILABLE_IN_GODOWN) unless the company
 * allows negative stock. Cancelling a posted journal posts reversing rows (refused when stock it added is used).
 * Branch and year scope; rowVersion; audited in the same transaction.
 */
@Injectable()
export class StockJournalService {
  constructor(
    private prisma: PrismaService, private audit: AuditService, private numbering: NumberingService, private approvals: ApprovalService,
    private masters: MasterApprovalService, private ledger: StockLedgerService,
  ) {}

  private where(u: AuthUser, ctx: WorkContext, extra: Prisma.StockJournalWhereInput = {}): Prisma.StockJournalWhereInput {
    return { tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, ...extra };
  }

  /** Strips rate and value for a role that hides the purchase rate. */
  private shape<T extends Record<string, unknown>>(u: AuthUser, row: T): T {
    if (!hidesCost(u)) return row;
    const { totalValue: _t, ...rest } = row as Record<string, unknown>;
    const lines = (rest.lines as Record<string, unknown>[] | undefined)?.map(({ rate: _r, value: _v, ...l }) => l);
    return { ...rest, ...(lines ? { lines } : {}) } as unknown as T;
  }

  async list(u: AuthUser, ctx: WorkContext, q: StockJournalListQuery) {
    const p = paging(q);
    const text = q.q?.trim();
    const where = this.where(u, ctx, {
      ...(q.status ? { status: q.status } : {}),
      ...(text ? { OR: [{ docNo: { contains: text, mode: 'insensitive' } }, { adjustReason: { contains: text, mode: 'insensitive' } }, { lines: { some: { item: { OR: [{ code: { contains: text, mode: 'insensitive' } }, { name: { contains: text, mode: 'insensitive' } }] } } } }] } : {}),
    });
    const [items, total] = await Promise.all([
      this.prisma.stockJournal.findMany({ where, orderBy: [{ docDate: 'desc' }, { createdAt: 'desc' }], take: p.take, skip: p.skip, include: { _count: { select: { lines: true } } } }),
      this.prisma.stockJournal.count({ where }),
    ]);
    return listPage(items.map((r) => this.shape(u, r)), total, p);
  }

  async load(db: Db, u: AuthUser, ctx: WorkContext, id: string) {
    const row = await db.stockJournal.findFirst({ where: { id, ...this.where(u, ctx) } });
    if (!row) throw new NotFoundException('Stock journal not found');
    return row;
  }

  async get(u: AuthUser, ctx: WorkContext, id: string, db: Db = this.prisma) {
    await this.load(db, u, ctx, id);
    const row = await db.stockJournal.findFirstOrThrow({
      where: { id, ...this.where(u, ctx) },
      include: {
        branch: { select: { id: true, code: true, name: true } }, voucherType: { select: { id: true, code: true, name: true } },
        lines: {
          orderBy: { seq: 'asc' },
          include: {
            item: { select: { id: true, code: true, name: true, uom: { select: { code: true } } } }, godown: { select: { id: true, code: true, name: true } },
            location: { select: { id: true, code: true, name: true, isRejected: true } },
          },
        },
      },
    });
    const ids = [row.enteredBy, row.authBy].filter(Boolean) as string[];
    const users = ids.length ? await db.user.findMany({ where: { tenantId: u.tenantId, id: { in: ids } }, select: { id: true, fullName: true } }) : [];
    const name = (uid: string | null) => users.find((x) => x.id === uid)?.fullName ?? null;
    return this.shape(u, { ...row, enteredByName: name(row.enteredBy), authByName: name(row.authBy) });
  }

  /** Checks a journal and works out its lines: the date in the year, the reason, godowns of the branch, approved items. */
  private async prepare(tx: Tx, u: AuthUser, ctx: WorkContext, dto: StockJournalDto) {
    const { tenantId } = u;
    const fy = await tx.financialYear.findFirst({ where: { tenantId, code: ctx.fyCode } });
    const docDate = dto.docDate.slice(0, 10);
    if (fy && (docDate < ymd(fy.startDate) || docDate > ymd(fy.endDate))) throw fail('DATE_OUTSIDE_YEAR', `The date must be in the financial year ${fy.code}`, 'docDate');
    const adjustReason = dto.adjustReason?.trim();
    if (!adjustReason) throw fail('ADJUST_REASON_REQUIRED', 'Say why the stock is adjusted', 'adjustReason');
    const hide = hidesCost(u);
    const lines: LineData[] = [];
    for (const [i, l] of dto.lines.entries()) lines.push(await this.line(tx, u, ctx, l, i + 1, hide));
    const totals = journalTotals(lines.map((l) => ({ direction: l.direction as number, qty: num(l.qty), value: num(l.value) })));
    return { data: { docDate: day(docDate), adjustReason, remarks: dto.remarks?.trim() || null, ...totals }, lines };
  }

  private async line(tx: Tx, u: AuthUser, ctx: WorkContext, l: StockJournalLineDto, seq: number, hide: boolean): Promise<LineData> {
    const { tenantId } = u;
    await this.ledger.assertPlace(tx, tenantId, ctx.branchId, l.godownId, l.locationId, `Line ${seq}`);
    await this.masters.assertUsable(tx, 'item', tenantId, l.itemId);
    const direction = Number(l.direction);
    let rate: number;
    if (direction > 0) {
      const item = await tx.item.findFirstOrThrow({ where: { id: l.itemId, tenantId }, select: { purchaseRate: true } });
      rate = hide || l.rate === undefined || l.rate === null ? num(item.purchaseRate) : l.rate;
    } else {
      // What a decrease would go out at now; the ledger takes the valuation cost on posting.
      rate = (await this.ledger.valuation(tenantId, ctx.branchId, l.itemId, tx)).rate;
    }
    rate = Math.max(0, rate);
    return {
      tenantId, seq, itemId: l.itemId, godownId: l.godownId, locationId: l.locationId ?? null, stockType: (l.stockType as StockType) ?? 'FRESH', direction,
      qty: l.qty, rate, value: round(l.qty * rate, 2), remarks: l.remarks?.trim() || null, createdBy: u.userId, updatedBy: u.userId,
    };
  }

  /** The stock journal voucher type: it must adjust stock (ADJ), since each line says up or down. */
  private async voucher(tx: Tx, tenantId: string) {
    const vt = await this.ledger.voucher(tx, tenantId, STOCK_JOURNAL_DOC.voucher);
    if (vt.stockEffect !== 'ADJ') throw fail('VOUCHER_EFFECT', `Voucher type ${vt.code} must adjust stock (ADJ) to take stock journals: change it on the Voucher Types page`);
    return vt;
  }

  async create(u: AuthUser, ctx: WorkContext, dto: StockJournalDto) {
    return this.prisma.$transaction(async (tx) => {
      const vt = await this.voucher(tx, u.tenantId);
      const { data, lines } = await this.prepare(tx, u, ctx, dto);
      const row = await tx.stockJournal.create({ data: { ...data, tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, voucherTypeId: vt.id, status: 'DR', enteredBy: u.userId, createdBy: u.userId, updatedBy: u.userId } });
      await tx.stockJournalLine.createMany({ data: lines.map((l) => ({ ...l, docId: row.id })) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: DOC, entityId: row.id, after: { ...data, lines } }, tx);
      return this.get(u, ctx, row.id, tx);
    });
  }

  private async refuse(u: AuthUser, row: { id: string; status: string }, action: StockJournalAction) {
    const why = stockJournalActionRefusal(row.status as StockJournalStatus, action);
    if (!why) return;
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'STATUS_REFUSED', entity: DOC, entityId: row.id, before: { status: row.status }, after: { action }, reason: why });
    throw fail('INVALID_STATUS', why);
  }

  async update(u: AuthUser, ctx: WorkContext, id: string, { rowVersion, ...dto }: StockJournalDto & { rowVersion: number }) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, 'edit');
      const { data, lines } = await this.prepare(tx, u, ctx, dto);
      const res = await tx.stockJournal.updateMany({ where: { id, tenantId: u.tenantId, rowVersion, status: before.status }, data: { ...data, status: 'DR', approvalStep: null, approverIds: [], ...versionBump(u) } });
      assertVersionMatched(res.count);
      await tx.stockJournalLine.deleteMany({ where: { docId: id } });
      await tx.stockJournalLine.createMany({ data: lines.map((l) => ({ ...l, docId: id })) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: DOC, entityId: id, before, after: { ...data, status: 'DR', lines } }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /**
   * Decreases may not take a bucket (item, godown, location, stock type) below zero unless the company allows negative
   * stock. Lines of the same bucket count together; items are locked first.
   */
  private async checkDecreases(tx: Tx, u: AuthUser, branchId: string, lines: { itemId: string; godownId: string; locationId: string | null; stockType: string; direction: number; qty: unknown }[]) {
    const outs = lines.filter((l) => l.direction < 0);
    if (!outs.length || (await this.ledger.settings(tx, u.tenantId)).allowNegativeStock) return;
    const buckets = new Map<string, { itemId: string; godownId: string; locationId: string | null; stockType: string; qty: number }>();
    for (const l of outs) {
      const k = [l.itemId, l.godownId, l.locationId ?? '', l.stockType].join('|');
      const b = buckets.get(k) ?? { itemId: l.itemId, godownId: l.godownId, locationId: l.locationId, stockType: l.stockType, qty: 0 };
      b.qty = round(b.qty + num(l.qty), 4);
      buckets.set(k, b);
    }
    for (const b of buckets.values()) {
      await this.ledger.lockItem(tx, u.tenantId, b.itemId);
      const have = await this.ledger.bucketQty(tx, u.tenantId, { branchId, ...b });
      if (have < b.qty) {
        const [item, g] = await Promise.all([
          tx.item.findFirst({ where: { id: b.itemId, tenantId: u.tenantId }, select: { code: true } }),
          tx.godown.findFirst({ where: { id: b.godownId, tenantId: u.tenantId }, select: { code: true } }),
        ]);
        throw fail('STOCK_NOT_AVAILABLE_IN_GODOWN', `Only ${Math.max(0, have)} of ${item?.code ?? 'the item'} (${b.stockType}) is in godown ${g?.code ?? ''}${b.locationId ? ' at that location' : ''}; ${b.qty} cannot be taken out`);
      }
    }
  }

  /** Submit, approve (the last approval numbers and posts it), reject or cancel (both with a reason; cancel reverses a posted journal). */
  async act(u: AuthUser, ctx: WorkContext, id: string, action: StockJournalStatusAction, dto: OpeningStockActDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, action);
      const reason = dto.reason?.trim() || null;
      if ((action === 'reject' || action === 'cancel') && !reason) {
        throw new BadRequestException({ code: 'REASON_REQUIRED', message: `Give a reason to ${action} the stock journal`, fieldErrors: [{ field: 'reason', message: 'Required' }] });
      }
      const now = new Date();
      let data: Prisma.StockJournalUncheckedUpdateManyInput;
      let auditAction = action.toUpperCase();
      switch (action) {
        case 'submit': {
          const first = await this.approvals.nextApprover(u.tenantId, DOC, before.totalValue.toString());
          data = { status: 'SB', enteredBy: u.userId, submittedAt: now, approvalStep: first?.step ?? null, approverIds: [], reason: null };
          break;
        }
        case 'approve': {
          const d = await this.approvals.approve(u, { docType: DOC, docId: id, amount: before.totalValue.toString(), entryUserId: before.enteredBy, atStep: before.approvalStep, approvedBy: before.approverIds }, tx);
          const approverIds = [...before.approverIds, u.userId];
          if (d.outcome !== 'APPROVED') { data = { approvalStep: d.nextStep, approverIds }; auditAction = 'NEXT_STEP'; break; }
          const vt = await this.voucher(tx, u.tenantId);
          const lines = await tx.stockJournalLine.findMany({ where: { docId: id }, orderBy: { seq: 'asc' } });
          await this.checkDecreases(tx, u, before.branchId, lines);
          const docNo = await this.numbering.next({ tenantId: u.tenantId, branchId: before.branchId, fyCode: before.fyCode }, vt.seriesCode ?? STOCK_JOURNAL_DOC.voucher, tx);
          await this.ledger.post(tx, u, {
            branchId: before.branchId, fyCode: before.fyCode, txnDate: before.docDate, voucherCode: vt.code, docType: DOC, docId: id, docNo, remarks: before.adjustReason,
            lines: lines.map((l) => ({ lineId: l.id, itemId: l.itemId, godownId: l.godownId, locationId: l.locationId, stockType: l.stockType as StockType, qty: num(l.qty), rate: num(l.rate), direction: l.direction as 1 | -1 })),
          });
          data = { status: 'AU', docNo, authBy: u.userId, authAt: now, approverIds, reason: null };
          auditAction = 'POST';
          break;
        }
        case 'reject':
          await this.approvals.assertCanReject(u, { docType: DOC, docId: id, entryUserId: before.enteredBy });
          data = { status: 'RJ', reason }; break;
        case 'cancel':
          if (before.status === 'AU') await this.ledger.reverse(tx, u, DOC, id, `Stock journal ${before.docNo} cancelled: ${reason}`, { guard: true });
          data = { status: 'CN', reason };
          break;
      }
      const res = await tx.stockJournal.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: before.status }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({
        tenantId: u.tenantId, userId: u.userId, action: auditAction, entity: DOC, entityId: id,
        before: { status: before.status }, after: { status: data.status ?? before.status, ...(data.docNo ? { docNo: data.docNo } : {}), ...(data.approvalStep ? { approvalStep: data.approvalStep } : {}) }, reason: reason ?? undefined,
      }, tx);
      return this.get(u, ctx, id, tx);
    });
  }
}
