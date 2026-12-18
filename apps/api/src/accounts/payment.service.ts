import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  ACC_DOC_STATUS_LABEL, ACC_VOUCHER, AccDocStatus, allocateOldestFirst, allocationRefusal, PAYMENT_DOC, paymentSplit, paymentVoucherLines, receiptSplit, VENDOR_PARTY_TYPES,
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
import { day, fail, num, PostingService, ymd } from './posting.service';
import { OpenItemService } from './open-items.service';
import { FlowAction, refuseStatus, runFlow } from './doc-flow';
import { TdsService } from './tds.service';
import type { AllocateDto, AllocationLineDto } from './accounts.dto';
import type { PaymentDto, PaymentListQuery } from './payables.dto';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
const DOC = PAYMENT_DOC.docType;
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Vendor Payment (12 Accounts 3.2; 08 G "Payment"): money to a vendor from a bank or cash ledger, allocated to its open
 * bills (default oldest first; part payments; what matches nothing is an advance to the vendor, allocated later). TDS
 * may be deducted on the payment (an advance): the gross amount settles the vendor's account, the bank pays the net
 * and TDS payable takes the TDS. Only posted bills are open items, so a bill that has not passed its three-way match
 * cannot be paid. Draft, submit, approve (Approval Rules, maker-checker): the last approval numbers it (PMT series),
 * posts Dr vendor, Cr bank or cash and TDS payable, and settles the bills. Cancel (with a reason) reverses the posting
 * and releases its allocations: the bills owe again. Branch and year scope; rowVersion; audited in the transaction.
 */
@Injectable()
export class PaymentService {
  constructor(
    private prisma: PrismaService, private audit: AuditService, private numbering: NumberingService, private approvals: ApprovalService,
    private masters: MasterApprovalService, private posting: PostingService, private openItems: OpenItemService, private tds: TdsService,
  ) {}

  private where(u: AuthUser, ctx: WorkContext, extra: Prisma.PaymentWhereInput = {}): Prisma.PaymentWhereInput {
    return { tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, ...extra };
  }

  /** Instrument fields go out as bankDetails (hideable as bank_details); the advance is what is not allocated. */
  private shape<T extends { instrumentNo: string | null; instrumentDate: Date | null; bankName: string | null; printName: string | null; amount: Prisma.Decimal; allocatedAmount: Prisma.Decimal }>(r: T) {
    const { instrumentNo, instrumentDate, bankName, printName, ...rest } = r;
    return { ...rest, bankDetails: { instrumentNo, instrumentDate, bankName, printName }, advance: r2(num(r.amount) - num(r.allocatedAmount)).toFixed(2) };
  }

  private readonly listInclude = { party: { select: { id: true, code: true, name: true } }, ledger: { select: { id: true, code: true, name: true } }, tdsSection: { select: { id: true, code: true } } } as const;

  private listWhere(u: AuthUser, ctx: WorkContext, q: PaymentListQuery) {
    const text = q.q?.trim();
    return this.where(u, ctx, {
      ...(q.status ? { status: q.status } : {}), ...(q.partyId ? { partyId: q.partyId } : {}),
      ...(text ? { OR: [{ docNo: { contains: text, mode: 'insensitive' } }, { party: { name: { contains: text, mode: 'insensitive' } } }, { party: { code: { contains: text, mode: 'insensitive' } } }] } : {}),
    });
  }

  async list(u: AuthUser, ctx: WorkContext, q: PaymentListQuery) {
    const p = paging(q);
    const where = this.listWhere(u, ctx, q);
    const [items, total, sum] = await Promise.all([
      this.prisma.payment.findMany({ where, include: this.listInclude, orderBy: [{ docDate: 'desc' }, { createdAt: 'desc' }], take: p.take, skip: p.skip }),
      this.prisma.payment.count({ where }),
      this.prisma.payment.aggregate({ where, _sum: { amount: true, tdsAmount: true, netAmount: true, allocatedAmount: true } }),
    ]);
    return {
      ...listPage(items.map((r) => this.shape(r)), total, p),
      summary: { amount: num(sum._sum.amount).toFixed(2), tdsAmount: num(sum._sum.tdsAmount).toFixed(2), netAmount: num(sum._sum.netAmount).toFixed(2), allocated: num(sum._sum.allocatedAmount).toFixed(2) },
    };
  }

  readonly exportColumns: ExportColumn<ReturnType<PaymentService['shape']> & Record<string, any>>[] = [
    { header: 'Number', field: 'docNo' }, { header: 'Date', field: 'docDate' }, { header: 'Status', field: 'status', value: (r) => ACC_DOC_STATUS_LABEL[r.status as AccDocStatus] ?? r.status },
    { header: 'Vendor code', field: 'party', value: (r) => r.party?.code }, { header: 'Vendor', field: 'partyName', value: (r) => r.party?.name },
    { header: 'Bank or cash', field: 'ledger', value: (r) => r.ledger?.name }, { header: 'Mode', field: 'mode' },
    { header: 'Instrument number', field: 'bankDetails', value: (r) => r.bankDetails?.instrumentNo ?? '' }, { header: 'Bank', field: 'bankDetails', value: (r) => r.bankDetails?.bankName ?? '' },
    { header: 'Amount', field: 'amount' }, { header: 'TDS', field: 'tdsAmount' }, { header: 'Paid', field: 'netAmount' }, { header: 'Allocated', field: 'allocatedAmount' }, { header: 'Advance', field: 'advance' },
  ];
  async exportRows(u: AuthUser, ctx: WorkContext, q: PaymentListQuery, take: number) {
    return (await this.prisma.payment.findMany({ where: this.listWhere(u, ctx, q), include: this.listInclude, orderBy: [{ docDate: 'desc' }, { createdAt: 'desc' }], take })).map((r) => this.shape(r));
  }

  async load(db: Db, u: AuthUser, ctx: WorkContext, id: string) {
    const row = await db.payment.findFirst({ where: { id, ...this.where(u, ctx) } });
    if (!row) throw new NotFoundException('Payment not found');
    return row;
  }

  async get(u: AuthUser, ctx: WorkContext, id: string, db: Db = this.prisma) {
    await this.load(db, u, ctx, id);
    const row = await db.payment.findFirstOrThrow({
      where: { id, ...this.where(u, ctx) },
      include: { ...this.listInclude, allocations: { orderBy: { createdAt: 'asc' }, include: { openItem: { select: { id: true, docType: true, docId: true, docNo: true, docDate: true, dueDate: true, amount: true, settledAmount: true, status: true } } } } },
    });
    const postings = row.voucherId
      ? await db.ledgerEntry.findMany({ where: { tenantId: u.tenantId, voucherId: row.voucherId }, orderBy: { seq: 'asc' }, include: { ledger: { select: { code: true, name: true } } } })
      : [];
    const ids = [row.enteredBy, row.authBy].filter(Boolean) as string[];
    const users = ids.length ? await db.user.findMany({ where: { tenantId: u.tenantId, id: { in: ids } }, select: { id: true, fullName: true } }) : [];
    const name = (uid: string | null) => users.find((x) => x.id === uid)?.fullName ?? null;
    return {
      ...this.shape(row), enteredByName: name(row.enteredBy), authByName: name(row.authBy),
      postings: postings.map((e) => ({ id: e.id, txnDate: e.txnDate, ledgerCode: e.ledger.code, ledgerName: e.ledger.name, debit: e.debit, credit: e.credit, reversal: !!e.reversesId, narration: e.narration })),
    };
  }

  /** A vendor's open bills in the branch with the default (oldest first) allocation of an amount, and its advances. */
  async openItemsFor(u: AuthUser, ctx: WorkContext, q: { partyId: string; amount?: number }) {
    const items = await this.openItems.outstanding(this.prisma, u.tenantId, ctx.branchId, q.partyId, 'P');
    const plan = allocateOldestFirst(q.amount ?? 0, items.map((i) => ({ id: i.id, docNo: i.docNo, docDate: ymd(i.docDate), dueDate: ymd(i.dueDate), outstanding: i.outstanding })));
    const bills = await this.prisma.vendorBill.findMany({ where: { id: { in: items.filter((i) => i.docType === 'acc.vendor_bill').map((i) => i.docId) } }, select: { id: true, billNo: true } });
    const advances = await this.prisma.payment.findMany({ where: { tenantId: u.tenantId, branchId: ctx.branchId, partyId: q.partyId, status: 'AU' }, select: { amount: true, allocatedAmount: true } });
    return {
      items: items.map((i) => ({ id: i.id, docType: i.docType, docId: i.docId, docNo: i.docNo, billNo: bills.find((b) => b.id === i.docId)?.billNo ?? null, docDate: i.docDate, dueDate: i.dueDate, amount: i.amount, settledAmount: i.settledAmount, outstanding: i.outstanding.toFixed(2) })),
      suggestion: plan.allocations, advance: plan.advance,
      partyAdvance: r2(advances.reduce((t, r) => t + num(r.amount) - num(r.allocatedAmount), 0)).toFixed(2),
    };
  }

  private async plan(db: Db, tenantId: string, branchId: string, partyId: string, amount: number, given?: AllocationLineDto[]) {
    const items = await this.openItems.outstanding(db, tenantId, branchId, partyId, 'P');
    const allocations = given ?? allocateOldestFirst(amount, items.map((i) => ({ id: i.id, docNo: i.docNo, docDate: ymd(i.docDate), dueDate: ymd(i.dueDate), outstanding: i.outstanding }))).allocations;
    const why = allocationRefusal(amount, allocations, Object.fromEntries(items.map((i) => [i.id, i.outstanding])));
    if (why) throw fail(why.code, why.message, why.field);
    return allocations;
  }

  private async prepare(tx: Tx, u: AuthUser, ctx: WorkContext, dto: PaymentDto) {
    const { tenantId } = u;
    const docDate = day(dto.docDate);
    await this.posting.assertOpenPeriod(tx, tenantId, ctx.fyCode, docDate);
    await this.masters.assertUsable(tx, 'party', tenantId, dto.partyId);
    const party = await tx.party.findFirstOrThrow({ where: { id: dto.partyId, tenantId }, select: { type: true } });
    if (!(VENDOR_PARTY_TYPES as readonly string[]).includes(party.type)) throw fail('PARTY_NOT_VENDOR', 'A payment is to a vendor party', 'partyId');
    const m = await this.posting.mapping(tx, tenantId);
    if (![...m.bankLedgerIds, ...m.cashLedgerIds].includes(dto.ledgerId)) throw fail('NOT_BANK_OR_CASH', 'Choose a bank or cash ledger set on the Ledger Mapping page', 'ledgerId');
    await this.masters.assertUsable(tx, 'ledger', tenantId, dto.ledgerId);
    const section = dto.tdsSectionId ? await this.tds.inForce(tx, tenantId, dto.tdsSectionId, docDate) : null;
    const split = paymentSplit(dto.amount, section?.ratePct ?? 0);
    if (!(split.netAmount > 0)) throw fail('PAYMENT_AMOUNT', 'The amount paid after TDS must be above zero', 'amount');
    const allocations = await this.plan(tx, tenantId, ctx.branchId, dto.partyId, dto.amount, dto.allocations);
    const b = dto.bankDetails ?? {};
    return {
      data: {
        docDate, partyId: dto.partyId, ledgerId: dto.ledgerId, amount: split.amount, tdsSectionId: section?.id ?? null, tdsRatePct: section?.ratePct ?? 0, tdsAmount: split.tdsAmount, netAmount: split.netAmount,
        allocatedAmount: receiptSplit(dto.amount, allocations).allocated, mode: dto.mode ?? 'NEFT',
        instrumentNo: b.instrumentNo?.trim() || null, instrumentDate: b.instrumentDate ? day(b.instrumentDate) : null, bankName: b.bankName?.trim() || null, printName: dto.printName?.trim() || null,
        remarks: dto.remarks?.trim() || null,
      },
      allocations,
    };
  }

  private plannedRows(u: AuthUser, paymentId: string, allocations: AllocationLineDto[]) {
    return allocations.map((a) => ({ tenantId: u.tenantId, paymentId, openItemId: a.openItemId, amount: a.amount, status: 'PLANNED', createdBy: u.userId, updatedBy: u.userId }));
  }

  async create(u: AuthUser, ctx: WorkContext, dto: PaymentDto) {
    return this.prisma.$transaction(async (tx) => {
      const vt = await this.posting.voucherType(tx, u.tenantId, ACC_VOUCHER.PAYMENT);
      const { data, allocations } = await this.prepare(tx, u, ctx, dto);
      const row = await tx.payment.create({ data: { ...data, tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, voucherTypeId: vt.id, status: 'DR', enteredBy: u.userId, createdBy: u.userId, updatedBy: u.userId } });
      await tx.allocation.createMany({ data: this.plannedRows(u, row.id, allocations) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: DOC, entityId: row.id, after: { ...data, allocations } }, tx);
      return this.get(u, ctx, row.id, tx);
    });
  }

  async update(u: AuthUser, ctx: WorkContext, id: string, { rowVersion, ...dto }: PaymentDto & { rowVersion: number }) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await refuseStatus(this.audit, u, DOC, 'Payment', before, 'edit');
      const { data, allocations } = await this.prepare(tx, u, ctx, dto);
      const res = await tx.payment.updateMany({ where: { id, tenantId: u.tenantId, rowVersion, status: before.status }, data: { ...data, status: 'DR', approvalStep: null, approverIds: [], ...versionBump(u) } });
      assertVersionMatched(res.count);
      await tx.allocation.deleteMany({ where: { paymentId: id, status: 'PLANNED' } });
      await tx.allocation.createMany({ data: this.plannedRows(u, id, allocations) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: DOC, entityId: id, before, after: { ...data, status: 'DR', allocations } }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  async act(u: AuthUser, ctx: WorkContext, id: string, action: FlowAction, dto: { rowVersion: number; reason?: string }) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await runFlow(tx, this.audit, this.approvals, u, before, action, dto, {
        docType: DOC, label: 'Payment',
        update: (t, where, data) => t.payment.updateMany({ where, data }),
        amount: (p) => p.amount.toString(),
        post: async (t, p, now) => {
          await this.posting.assertOpenPeriod(t, u.tenantId, p.fyCode, p.docDate);
          const vt = await this.posting.voucherType(t, u.tenantId, ACC_VOUCHER.PAYMENT);
          const docNo = await this.numbering.next({ tenantId: u.tenantId, branchId: p.branchId, fyCode: p.fyCode }, vt.seriesCode ?? ACC_VOUCHER.PAYMENT, t);
          const party = await this.posting.partyLedger(t, u.tenantId, u.userId, p.partyId);
          const m = await this.posting.mapping(t, u.tenantId);
          const { lines, missing } = paymentVoucherLines({ amount: num(p.amount), tdsAmount: num(p.tdsAmount) }, { party, bank: p.ledgerId, tds: m.tdsPayableLedgerId });
          if (missing.length) throw fail('LEDGER_MAPPING_MISSING', 'Set the TDS payable ledger on the Ledger Mapping page');
          const v = await this.posting.post(t, u, {
            voucherCode: ACC_VOUCHER.PAYMENT, branchId: p.branchId, fyCode: p.fyCode, docDate: p.docDate, docNo, sourceType: DOC, sourceId: p.id, partyId: p.partyId,
            narration: `Payment ${docNo}`, refNo: p.instrumentNo, lines, enteredBy: p.enteredBy, authBy: u.userId,
          });
          // The planned allocations settle the bills now; a bill settled meanwhile is refused (ABOVE_OUTSTANDING).
          const planned = await t.allocation.findMany({ where: { paymentId: p.id, status: 'PLANNED' } });
          await this.openItems.apply(t, u, { paymentId: p.id }, planned.map((a) => ({ id: a.id, openItemId: a.openItemId, amount: num(a.amount) })), now);
          return { docNo, voucherId: v.id };
        },
        cancelPosted: async (t, p, reason) => {
          if (p.voucherId) {
            await this.posting.reverse(t, u, p.voucherId, `Payment ${p.docNo} cancelled: ${reason}`);
            await t.accVoucher.update({ where: { tenantId: u.tenantId, id: p.voucherId }, data: { status: 'CN', reason: reason.slice(0, 500), updatedBy: u.userId, rowVersion: { increment: 1 } } });
          }
          await this.openItems.release(t, u, { paymentId: p.id }, `Payment ${p.docNo} cancelled: ${reason}`);
        },
        cancelOpen: async (t, p) => {
          await t.allocation.updateMany({ where: { paymentId: p.id, status: 'PLANNED' }, data: { status: 'RELEASED', releasedAt: new Date(), releasedBy: u.userId, releaseReason: 'Payment cancelled before posting' } });
          await t.payment.update({ where: { tenantId: u.tenantId, id: p.id }, data: { allocatedAmount: 0 } });
        },
      });
      return this.get(u, ctx, id, tx);
    });
  }

  /** Allocates a posted payment's advance to the vendor's open bills (left out: oldest first). Audited ALLOCATE. */
  async allocate(u: AuthUser, ctx: WorkContext, id: string, dto: AllocateDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await refuseStatus(this.audit, u, DOC, 'Payment', before, 'allocate');
      const advance = r2(num(before.amount) - num(before.allocatedAmount));
      if (advance <= 0) throw fail('NOTHING_TO_ALLOCATE', 'The whole payment is allocated: nothing is left as an advance');
      const allocations = await this.plan(tx, u.tenantId, before.branchId, before.partyId, advance, dto.allocations);
      if (!allocations.length) throw fail('NOTHING_TO_ALLOCATE', 'The vendor has no open bill in this branch to allocate to');
      const total = receiptSplit(advance, allocations).allocated;
      const res = await tx.payment.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: 'AU' }, data: { allocatedAmount: { increment: total }, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.openItems.apply(tx, u, { paymentId: id }, allocations);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'ALLOCATE', entity: DOC, entityId: id, before: { allocatedAmount: before.allocatedAmount }, after: { allocations, total } }, tx);
      return this.get(u, ctx, id, tx);
    });
  }
}
