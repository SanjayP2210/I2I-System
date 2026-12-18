import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Prisma } from '@prisma/client';
import {
  ACC_VOUCHER, RECEIPT_STATUS_LABEL, ReceiptStatus, AccDocAction, accDocActionRefusal, AccDocStatus, allocateOldestFirst, allocationRefusal, RECEIPT_ALLOCATED, RECEIPT_DOC, receiptSplit,
} from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, paging } from '../common/list';
import { ExportColumn } from '../common/list-tools';
import { NumberingService } from '../numbering/numbering.service';
import { ApprovalService } from '../workflow/approval.service';
import { MasterApprovalService } from '../masters/master-approval';
import { LEDGER_PARTY_TYPES } from '../masters/party-ledger';
import { day, fail, num, PostingService, ymd } from './posting.service';
import { OpenItemService, ReceiptAllocatedEvent } from './open-items.service';
import type { AccActDto, AllocateDto, AllocationLineDto, OpenItemsQuery, ReceiptDto, ReceiptListQuery } from './accounts.dto';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
export type ReceiptStatusAction = 'submit' | 'approve' | 'reject' | 'cancel';
const DOC = RECEIPT_DOC.docType;
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Receipt Entry (11 "Collect from a customer", "Payment matching"): money from a customer party into a bank or cash
 * ledger, allocated to the party's open items (default oldest first; the user may change it). Part payments leave a
 * balance on the bill; what matches nothing stays on the party as an advance (optionally held for one of its orders,
 * which Invoice Clearance counts) and is allocated later. Draft, submit, approve (Approval Rules, maker-checker,
 * limits): the last approval numbers it from the RCT voucher type's series, posts Dr bank or cash, Cr the party's
 * ledger, and settles the open items. Cancel reverses the posting and releases the allocations. receipt.allocated is
 * raised after each commit that changes allocations. Branch and year scope; rowVersion; audited in the transaction.
 */
@Injectable()
export class ReceiptService {
  constructor(
    private prisma: PrismaService, private audit: AuditService, private numbering: NumberingService, private approvals: ApprovalService,
    private masters: MasterApprovalService, private posting: PostingService, private openItems: OpenItemService, private events: EventEmitter2,
  ) {}

  private where(u: AuthUser, ctx: WorkContext, extra: Prisma.ReceiptWhereInput = {}): Prisma.ReceiptWhereInput {
    return { tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, ...extra };
  }

  /** Instrument fields go out as bankDetails (hideable as bank_details); the advance is what is not allocated. */
  private shape<T extends { instrumentNo: string | null; instrumentDate: Date | null; bankName: string | null; amount: Prisma.Decimal; allocatedAmount: Prisma.Decimal }>(r: T) {
    const { instrumentNo, instrumentDate, bankName, ...rest } = r;
    return { ...rest, bankDetails: { instrumentNo, instrumentDate, bankName }, advance: r2(num(r.amount) - num(r.allocatedAmount)).toFixed(2) };
  }

  private readonly listInclude = {
    party: { select: { id: true, code: true, name: true } }, ledger: { select: { id: true, code: true, name: true } }, order: { select: { id: true, docNo: true } },
  } as const;

  private listWhere(u: AuthUser, ctx: WorkContext, q: ReceiptListQuery) {
    const text = q.q?.trim();
    return this.where(u, ctx, {
      ...(q.status ? { status: q.status } : {}), ...(q.partyId ? { partyId: q.partyId } : {}), ...(q.from || q.to ? { docDate: { ...(q.from ? { gte: new Date(q.from.slice(0, 10)) } : {}), ...(q.to ? { lte: new Date(q.to.slice(0, 10)) } : {}) } } : {}),
      ...(text ? { OR: [{ docNo: { contains: text, mode: 'insensitive' } }, { party: { name: { contains: text, mode: 'insensitive' } } }, { party: { code: { contains: text, mode: 'insensitive' } } }] } : {}),
    });
  }

  /** The list's rows for an export (same filters), newest first. */
  async exportRows(u: AuthUser, ctx: WorkContext, q: ReceiptListQuery, take: number) {
    const rows = await this.prisma.receipt.findMany({ where: this.listWhere(u, ctx, q), include: this.listInclude, orderBy: [{ docDate: 'desc' }, { createdAt: 'desc' }], take });
    return rows.map((r) => this.shape(r));
  }

  /** Export columns; the instrument columns read bankDetails, so a role hiding bank_details gets none of them. */
  readonly exportColumns: ExportColumn<ReturnType<ReceiptService['shape']> & Record<string, any>>[] = [
    { header: 'Number', field: 'docNo' }, { header: 'Date', field: 'docDate' }, { header: 'Status', field: 'status', value: (r) => RECEIPT_STATUS_LABEL[r.status as ReceiptStatus] ?? r.status },
    { header: 'Party code', field: 'party', value: (r) => r.party?.code }, { header: 'Party', field: 'partyName', value: (r) => r.party?.name },
    { header: 'Bank or cash', field: 'ledger', value: (r) => r.ledger?.name }, { header: 'Order', field: 'order', value: (r) => r.order?.docNo ?? '' },
    { header: 'Mode', field: 'mode' }, { header: 'Instrument number', field: 'bankDetails', value: (r) => r.bankDetails?.instrumentNo ?? '' },
    { header: 'Bank', field: 'bankDetails', value: (r) => r.bankDetails?.bankName ?? '' },
    { header: 'Amount', field: 'amount' }, { header: 'Allocated', field: 'allocatedAmount' }, { header: 'Advance', field: 'advance' },
  ];

  async list(u: AuthUser, ctx: WorkContext, q: ReceiptListQuery) {
    const p = paging(q);
    const where = this.listWhere(u, ctx, q);
    const [items, total, sum] = await Promise.all([
      this.prisma.receipt.findMany({ where, include: this.listInclude, orderBy: [{ docDate: 'desc' }, { createdAt: 'desc' }], take: p.take, skip: p.skip }),
      this.prisma.receipt.count({ where }),
      this.prisma.receipt.aggregate({ where, _sum: { amount: true, allocatedAmount: true } }),
    ]);
    return { ...listPage(items.map((r) => this.shape(r)), total, p), summary: { amount: num(sum._sum.amount).toFixed(2), allocated: num(sum._sum.allocatedAmount).toFixed(2) } };
  }

  async load(db: Db, u: AuthUser, ctx: WorkContext, id: string) {
    const row = await db.receipt.findFirst({ where: { id, ...this.where(u, ctx) } });
    if (!row) throw new NotFoundException('Receipt not found');
    return row;
  }

  async get(u: AuthUser, ctx: WorkContext, id: string, db: Db = this.prisma) {
    await this.load(db, u, ctx, id);
    const row = await db.receipt.findFirstOrThrow({
      where: { id, ...this.where(u, ctx) },
      include: {
        ...this.listInclude, voucherType: { select: { id: true, code: true, name: true } },
        allocations: {
          orderBy: { createdAt: 'asc' },
          include: { openItem: { select: { id: true, docNo: true, docDate: true, dueDate: true, amount: true, settledAmount: true, status: true, orderId: true } } },
        },
        chequeReturns: { where: { status: { not: 'CN' } }, select: { id: true, docNo: true, docDate: true, fyCode: true, status: true } },
      },
    });
    const postings = row.voucherId
      ? await db.ledgerEntry.findMany({ where: { tenantId: u.tenantId, voucherId: row.voucherId }, orderBy: { seq: 'asc' }, include: { ledger: { select: { code: true, name: true } } } })
      : [];
    const ids = [row.enteredBy, row.authBy].filter(Boolean) as string[];
    const users = ids.length ? await db.user.findMany({ where: { tenantId: u.tenantId, id: { in: ids } }, select: { id: true, fullName: true } }) : [];
    const name = (uid: string | null) => users.find((x) => x.id === uid)?.fullName ?? null;
    return {
      ...this.shape(row), enteredByName: name(row.enteredBy), authByName: name(row.authBy),
      postings: postings.map((e) => ({ id: e.id, txnDate: e.txnDate, ledgerId: e.ledgerId, ledgerCode: e.ledger.code, ledgerName: e.ledger.name, debit: e.debit, credit: e.credit, reversal: !!e.reversesId, narration: e.narration })),
    };
  }

  /** What a party's open items owe in the branch, with the default allocation of an amount (the form's suggestion). */
  async openItemsFor(u: AuthUser, ctx: WorkContext, q: OpenItemsQuery) {
    const s = await this.openItems.suggest(this.prisma, u.tenantId, ctx.branchId, q.partyId, q.amount ?? 0);
    const advances = await this.prisma.receipt.findMany({ where: { tenantId: u.tenantId, branchId: ctx.branchId, partyId: q.partyId, status: 'AU' }, select: { amount: true, allocatedAmount: true } });
    return {
      items: s.items.map((i) => ({ id: i.id, docType: i.docType, docNo: i.docNo, docDate: i.docDate, dueDate: i.dueDate, orderId: i.orderId, amount: i.amount, settledAmount: i.settledAmount, outstanding: i.outstanding.toFixed(2) })),
      suggestion: s.allocations, advance: s.advance,
      partyAdvance: r2(advances.reduce((t, r) => t + num(r.amount) - num(r.allocatedAmount), 0)).toFixed(2),
    };
  }

  /** Allocations from an amount: the ones given (checked), or oldest first when none are given. */
  private async plan(db: Db, tenantId: string, branchId: string, partyId: string, amount: number, given?: AllocationLineDto[]) {
    const items = await this.openItems.outstanding(db, tenantId, branchId, partyId);
    const allocations = given ?? allocateOldestFirst(amount, items.map((i) => ({ id: i.id, docNo: i.docNo, docDate: ymd(i.docDate), dueDate: ymd(i.dueDate), outstanding: i.outstanding }))).allocations;
    const why = allocationRefusal(amount, allocations, Object.fromEntries(items.map((i) => [i.id, i.outstanding])));
    if (why) throw fail(why.code, why.message, why.field);
    return allocations;
  }

  /** Checks a receipt: date in the year and after the lock date, an approved customer, a bank or cash ledger, the party's order, the allocations. */
  private async prepare(tx: Tx, u: AuthUser, ctx: WorkContext, dto: ReceiptDto) {
    const { tenantId } = u;
    const docDate = day(dto.docDate);
    await this.posting.assertOpenPeriod(tx, tenantId, ctx.fyCode, docDate);
    await this.masters.assertUsable(tx, 'party', tenantId, dto.partyId);
    const party = await tx.party.findFirstOrThrow({ where: { id: dto.partyId, tenantId }, select: { type: true } });
    if (!(LEDGER_PARTY_TYPES as readonly string[]).includes(party.type)) throw fail('PARTY_NOT_CUSTOMER', 'A receipt is from a customer party', 'partyId');
    const m = await this.posting.mapping(tx, tenantId);
    if (![...m.bankLedgerIds, ...m.cashLedgerIds].includes(dto.ledgerId)) throw fail('NOT_BANK_OR_CASH', 'Choose a bank or cash ledger set on the Ledger Mapping page', 'ledgerId');
    await this.masters.assertUsable(tx, 'ledger', tenantId, dto.ledgerId);
    if (dto.orderId) {
      const o = await tx.order.findFirst({ where: { id: dto.orderId, tenantId, branchId: ctx.branchId, OR: [{ partyId: dto.partyId }, { invoiceToId: dto.partyId }] }, select: { status: true } });
      if (!o) throw fail('ORDER_NOT_OF_PARTY', 'The order is not an order of this party in this branch', 'orderId');
      if (o.status === 'X' || o.status === 'D') throw fail('ORDER_NOT_LIVE', 'The order is cancelled or deactivated', 'orderId');
    }
    const allocations = await this.plan(tx, tenantId, ctx.branchId, dto.partyId, dto.amount, dto.allocations);
    const b = dto.bankDetails ?? {};
    return {
      data: {
        docDate, partyId: dto.partyId, ledgerId: dto.ledgerId, orderId: dto.orderId ?? null, amount: dto.amount, allocatedAmount: receiptSplit(dto.amount, allocations).allocated,
        mode: dto.mode ?? 'NEFT', instrumentNo: b.instrumentNo?.trim() || null, instrumentDate: b.instrumentDate ? day(b.instrumentDate) : null, bankName: b.bankName?.trim() || null,
        remarks: dto.remarks?.trim() || null,
      },
      allocations,
    };
  }

  private plannedRows(u: AuthUser, receiptId: string, allocations: AllocationLineDto[]) {
    return allocations.map((a) => ({ tenantId: u.tenantId, receiptId, openItemId: a.openItemId, amount: a.amount, status: 'PLANNED', createdBy: u.userId, updatedBy: u.userId }));
  }

  async create(u: AuthUser, ctx: WorkContext, dto: ReceiptDto) {
    return this.prisma.$transaction(async (tx) => {
      const vt = await this.posting.voucherType(tx, u.tenantId, ACC_VOUCHER.RECEIPT);
      const { data, allocations } = await this.prepare(tx, u, ctx, dto);
      const row = await tx.receipt.create({ data: { ...data, tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, voucherTypeId: vt.id, status: 'DR', enteredBy: u.userId, createdBy: u.userId, updatedBy: u.userId } });
      await tx.allocation.createMany({ data: this.plannedRows(u, row.id, allocations) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: DOC, entityId: row.id, after: { ...data, allocations } }, tx);
      return this.get(u, ctx, row.id, tx);
    });
  }

  private async refuse(u: AuthUser, row: { id: string; status: string }, action: AccDocAction) {
    const why = accDocActionRefusal('Receipt', row.status as AccDocStatus, action);
    if (!why) return;
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'STATUS_REFUSED', entity: DOC, entityId: row.id, before: { status: row.status }, after: { action }, reason: why });
    throw fail('INVALID_STATUS', why);
  }

  async update(u: AuthUser, ctx: WorkContext, id: string, { rowVersion, ...dto }: ReceiptDto & { rowVersion: number }) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, 'edit');
      const { data, allocations } = await this.prepare(tx, u, ctx, dto);
      const res = await tx.receipt.updateMany({ where: { id, tenantId: u.tenantId, rowVersion, status: before.status }, data: { ...data, status: 'DR', approvalStep: null, approverIds: [], ...versionBump(u) } });
      assertVersionMatched(res.count);
      await tx.allocation.deleteMany({ where: { receiptId: id, status: 'PLANNED' } });
      await tx.allocation.createMany({ data: this.plannedRows(u, id, allocations) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: DOC, entityId: id, before, after: { ...data, status: 'DR', allocations } }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /** The orders whose cover a receipt touches: the order it is held for and the orders of the bills it settles. */
  private async ordersOf(db: Db, receiptId: string, orderId: string | null) {
    const rows = await db.allocation.findMany({ where: { receiptId }, select: { openItem: { select: { orderId: true } } } });
    return [...new Set([orderId, ...rows.map((r) => r.openItem.orderId)].filter((x): x is string => !!x))];
  }

  /** Submit, approve (the last approval numbers and posts it and settles the bills), reject or cancel (both with a reason). */
  async act(u: AuthUser, ctx: WorkContext, id: string, action: ReceiptStatusAction, dto: AccActDto) {
    let event: ReceiptAllocatedEvent | null = null;
    const result = await this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, action);
      const reason = dto.reason?.trim() || null;
      if ((action === 'reject' || action === 'cancel') && !reason) {
        throw new BadRequestException({ code: 'REASON_REQUIRED', message: `Give a reason to ${action} the receipt`, fieldErrors: [{ field: 'reason', message: 'Required' }] });
      }
      const now = new Date();
      let data: Prisma.ReceiptUncheckedUpdateManyInput;
      let auditAction = action.toUpperCase();
      const save = async (d: Prisma.ReceiptUncheckedUpdateManyInput) => {
        const res = await tx.receipt.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: before.status }, data: { ...d, ...versionBump(u) } });
        assertVersionMatched(res.count);
      };
      switch (action) {
        case 'submit': {
          const first = await this.approvals.nextApprover(u.tenantId, DOC, before.amount.toString());
          data = { status: 'SB', enteredBy: u.userId, submittedAt: now, approvalStep: first?.step ?? null, approverIds: [], reason: null };
          await save(data);
          break;
        }
        case 'approve': {
          const d = await this.approvals.approve(u, { docType: DOC, docId: id, amount: before.amount.toString(), entryUserId: before.enteredBy, atStep: before.approvalStep, approvedBy: before.approverIds }, tx);
          const approverIds = [...before.approverIds, u.userId];
          if (d.outcome !== 'APPROVED') { data = { approvalStep: d.nextStep, approverIds }; auditAction = 'NEXT_STEP'; await save(data); break; }
          await this.posting.assertOpenPeriod(tx, u.tenantId, before.fyCode, before.docDate);
          const vt = await this.posting.voucherType(tx, u.tenantId, ACC_VOUCHER.RECEIPT);
          const docNo = await this.numbering.next({ tenantId: u.tenantId, branchId: before.branchId, fyCode: before.fyCode }, vt.seriesCode ?? ACC_VOUCHER.RECEIPT, tx);
          const partyLedger = await this.posting.partyLedger(tx, u.tenantId, u.userId, before.partyId);
          const amount = num(before.amount);
          const voucher = await this.posting.post(tx, u, {
            voucherCode: ACC_VOUCHER.RECEIPT, branchId: before.branchId, fyCode: before.fyCode, docDate: before.docDate, docNo, sourceType: DOC, sourceId: id, partyId: before.partyId,
            narration: `Receipt ${docNo}`, refNo: before.instrumentNo, enteredBy: before.enteredBy, authBy: u.userId,
            lines: [{ ledgerId: before.ledgerId, debit: amount, credit: 0 }, { ledgerId: partyLedger, debit: 0, credit: amount }],
          });
          data = { status: 'AU', docNo, authBy: u.userId, authAt: now, approverIds, voucherId: voucher.id, reason: null };
          await save(data);
          // The planned allocations settle the bills now; a bill another receipt settled meanwhile is refused (ABOVE_OUTSTANDING).
          const planned = await tx.allocation.findMany({ where: { receiptId: id, status: 'PLANNED' }, include: { openItem: { select: { docNo: true } } } });
          await this.openItems.apply(tx, u, id, planned.map((a) => ({ id: a.id, openItemId: a.openItemId, amount: num(a.amount) })), now);
          auditAction = 'POST';
          event = {
            tenantId: u.tenantId, branchId: before.branchId, partyId: before.partyId, userId: u.userId, reason: 'POSTED', receiptIds: [id], orderIds: await this.ordersOf(tx, id, before.orderId),
            allocations: planned.map((a) => ({ receiptId: id, openItemId: a.openItemId, docNo: a.openItem.docNo, amount: num(a.amount).toFixed(2) })),
          };
          break;
        }
        case 'reject':
          await this.approvals.assertCanReject(u, { docType: DOC, docId: id, entryUserId: before.enteredBy });
          data = { status: 'RJ', reason }; await save(data); break;
        case 'cancel': {
          data = { status: 'CN', reason };
          await save(data);
          if (before.status === 'AU' && before.voucherId) {
            const orderIds = await this.ordersOf(tx, id, before.orderId);
            await this.posting.reverse(tx, u, before.voucherId, `Receipt ${before.docNo} cancelled: ${reason}`);
            await tx.accVoucher.update({ where: { tenantId: u.tenantId, id: before.voucherId }, data: { status: 'CN', reason, updatedBy: u.userId, rowVersion: { increment: 1 } } });
            const released = await this.openItems.release(tx, u, { receiptId: id }, `Receipt ${before.docNo} cancelled: ${reason}`);
            event = {
              tenantId: u.tenantId, branchId: before.branchId, partyId: before.partyId, userId: u.userId, reason: 'CANCELLED', receiptIds: [id], orderIds,
              allocations: released.map((a) => ({ receiptId: id, openItemId: a.openItemId, docNo: a.openItem.docNo, amount: num(a.amount).toFixed(2) })),
            };
          } else {
            await tx.allocation.updateMany({ where: { receiptId: id, status: 'PLANNED' }, data: { status: 'RELEASED', releasedAt: now, releasedBy: u.userId, releaseReason: 'Receipt cancelled before posting' } });
            await tx.receipt.update({ where: { tenantId: u.tenantId, id }, data: { allocatedAmount: 0 } });
          }
          break;
        }
      }
      await this.audit.log({
        tenantId: u.tenantId, userId: u.userId, action: auditAction, entity: DOC, entityId: id,
        before: { status: before.status }, after: { status: data.status ?? before.status, ...(data.docNo ? { docNo: data.docNo } : {}), ...(data.approvalStep ? { approvalStep: data.approvalStep } : {}) }, reason: reason ?? undefined,
      }, tx);
      return this.get(u, ctx, id, tx);
    });
    if (event) await this.events.emitAsync(RECEIPT_ALLOCATED, event);
    return result;
  }

  /**
   * Allocates a posted receipt's advance to the party's open items (left out: oldest first). Refused beyond the
   * advance (OVER_ALLOCATED) or a bill's balance (ABOVE_OUTSTANDING). Audited ALLOCATE; raises receipt.allocated.
   */
  async allocate(u: AuthUser, ctx: WorkContext, id: string, dto: AllocateDto) {
    let event: ReceiptAllocatedEvent | null = null;
    const result = await this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, 'allocate');
      const advance = r2(num(before.amount) - num(before.allocatedAmount));
      if (advance <= 0) throw fail('NOTHING_TO_ALLOCATE', 'The whole receipt is allocated: nothing is left as an advance');
      const allocations = await this.plan(tx, u.tenantId, before.branchId, before.partyId, advance, dto.allocations);
      if (!allocations.length) throw fail('NOTHING_TO_ALLOCATE', 'The party has no open bill in this branch to allocate to');
      const total = receiptSplit(advance, allocations).allocated;
      const res = await tx.receipt.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: 'AU' }, data: { allocatedAmount: { increment: total }, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.openItems.apply(tx, u, id, allocations);
      const items = await tx.openItem.findMany({ where: { id: { in: allocations.map((a) => a.openItemId) } }, select: { id: true, docNo: true } });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'ALLOCATE', entity: DOC, entityId: id, before: { allocatedAmount: before.allocatedAmount }, after: { allocations, total } }, tx);
      event = {
        tenantId: u.tenantId, branchId: before.branchId, partyId: before.partyId, userId: u.userId, reason: 'ALLOCATED', receiptIds: [id], orderIds: await this.ordersOf(tx, id, before.orderId),
        allocations: allocations.map((a) => ({ receiptId: id, openItemId: a.openItemId, docNo: items.find((i) => i.id === a.openItemId)?.docNo ?? '', amount: a.amount.toFixed(2) })),
      };
      return this.get(u, ctx, id, tx);
    });
    if (event) await this.events.emitAsync(RECEIPT_ALLOCATED, event);
    return result;
  }
}
