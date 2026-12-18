import { Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Prisma } from '@prisma/client';
import { ACC_DOC_STATUS_LABEL, ACC_VOUCHER, AccDocStatus, CHEQUE_RETURN_DOC, chequeReturnRefusal, RECEIPT_ALLOCATED, RECEIPT_DOC } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, paging } from '../common/list';
import { ExportColumn } from '../common/list-tools';
import { NumberingService } from '../numbering/numbering.service';
import { ApprovalService } from '../workflow/approval.service';
import { FlowAction, refuseStatus, runFlow } from './doc-flow';
import { OpenItemService, ReceiptAllocatedEvent } from './open-items.service';
import { day, fail, num, PostingService, ymd } from './posting.service';
import type { AccActDto, ChequeReturnDto, ChequeReturnListQuery, ReturnableReceiptsQuery } from './accounts.dto';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
const DOC = CHEQUE_RETURN_DOC.docType;

/**
 * Cheque Return (Phase 6 follow-up): the bank sent a receipt's cheque back. A posted receipt of any year of the branch is
 * reversed by a voucher of its own, dated the day of the return in the working year, so a receipt of a hard-closed year is
 * undone without posting into that year. Draft, submit, approve (Approval Rules, maker-checker); the last approval numbers
 * it (series CQR), posts Dr party, Cr the receipt's bank ledger, releases the receipt's allocations, so the bills are open
 * again with their own dates, and marks the receipt Returned. Cancelling a posted one reverses the voucher: the receipt is
 * money on account again and is allocated anew. Branch and year scope; rowVersion; audited in the transaction.
 */
@Injectable()
export class ChequeReturnService {
  constructor(
    private prisma: PrismaService, private audit: AuditService, private numbering: NumberingService, private approvals: ApprovalService,
    private posting: PostingService, private openItems: OpenItemService, private events: EventEmitter2,
  ) {}

  private where(u: AuthUser, ctx: WorkContext, extra: Prisma.ChequeReturnWhereInput = {}): Prisma.ChequeReturnWhereInput {
    return { tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, ...extra };
  }

  private readonly include = {
    party: { select: { id: true, code: true, name: true } }, ledger: { select: { id: true, code: true, name: true } },
    receipt: { select: { id: true, docNo: true, docDate: true, fyCode: true, mode: true, status: true, amount: true, instrumentNo: true, instrumentDate: true, bankName: true } },
  } as const;

  /** The receipt's instrument goes out as bankDetails (hideable as bank_details), as on the receipt. */
  private shape<T extends { receipt: { instrumentNo: string | null; instrumentDate: Date | null; bankName: string | null } }>(r: T) {
    const { instrumentNo, instrumentDate, bankName, ...receipt } = r.receipt;
    return { ...r, receipt: { ...receipt, bankDetails: { instrumentNo, instrumentDate, bankName } } };
  }

  private listWhere(u: AuthUser, ctx: WorkContext, q: ChequeReturnListQuery) {
    const text = q.q?.trim();
    const like = { contains: text, mode: 'insensitive' } as const;
    return this.where(u, ctx, {
      ...(q.status ? { status: q.status } : {}), ...(q.partyId ? { partyId: q.partyId } : {}),
      ...(q.from || q.to ? { docDate: { ...(q.from ? { gte: day(q.from) } : {}), ...(q.to ? { lte: day(q.to) } : {}) } } : {}),
      ...(text ? { OR: [{ docNo: like }, { receipt: { docNo: like } }, { party: { name: like } }, { party: { code: like } }, { returnReason: like }] } : {}),
    });
  }

  async list(u: AuthUser, ctx: WorkContext, q: ChequeReturnListQuery) {
    const p = paging(q);
    const where = this.listWhere(u, ctx, q);
    const [items, total, sum] = await Promise.all([
      this.prisma.chequeReturn.findMany({ where, include: this.include, orderBy: [{ docDate: 'desc' }, { createdAt: 'desc' }], take: p.take, skip: p.skip }),
      this.prisma.chequeReturn.count({ where }), this.prisma.chequeReturn.aggregate({ where, _sum: { amount: true } }),
    ]);
    return { ...listPage(items.map((r) => this.shape(r)), total, p), summary: { amount: num(sum._sum.amount).toFixed(2) } };
  }

  async exportRows(u: AuthUser, ctx: WorkContext, q: ChequeReturnListQuery, take: number) {
    return (await this.prisma.chequeReturn.findMany({ where: this.listWhere(u, ctx, q), include: this.include, orderBy: [{ docDate: 'desc' }, { createdAt: 'desc' }], take })).map((r) => this.shape(r));
  }

  readonly exportColumns: ExportColumn<any>[] = [
    { header: 'Number', field: 'docNo' }, { header: 'Date', field: 'docDate' }, { header: 'Status', field: 'status', value: (r) => ACC_DOC_STATUS_LABEL[r.status as AccDocStatus] ?? r.status },
    { header: 'Party code', field: 'party', value: (r) => r.party.code }, { header: 'Party', field: 'partyName', value: (r) => r.party.name },
    { header: 'Receipt', field: 'receipt', value: (r) => r.receipt.docNo }, { header: 'Receipt date', field: 'receiptDate', value: (r) => r.receipt.docDate },
    { header: 'Instrument number', field: 'bankDetails', value: (r) => r.receipt.bankDetails?.instrumentNo ?? '' }, { header: 'Bank', field: 'ledger', value: (r) => r.ledger.name },
    { header: 'Returned because', field: 'returnReason' }, { header: 'Amount', field: 'amount', money: true },
  ];

  /** Receipts that can come back: posted, through a bank, of this branch and any year, with no live cheque return. */
  async returnable(u: AuthUser, ctx: WorkContext, q: ReturnableReceiptsQuery) {
    const text = q.q?.trim();
    const like = { contains: text, mode: 'insensitive' } as const;
    // A role that hides bank details cannot search by them either: it would learn them from what matches.
    const byInstrument = u.hiddenFields.includes('bank_details') ? [] : [{ instrumentNo: like }];
    const rows = await this.prisma.receipt.findMany({
      where: {
        tenantId: u.tenantId, branchId: ctx.branchId, status: 'AU', mode: { not: 'CASH' }, chequeReturns: { none: { status: { not: 'CN' } } }, ...(q.receiptId ? { id: q.receiptId } : {}),
        ...(text ? { OR: [{ docNo: like }, { party: { name: like } }, { party: { code: like } }, ...byInstrument] } : {}),
      },
      orderBy: [{ docDate: 'desc' }, { docNo: 'desc' }], take: 50,
      select: {
        id: true, docNo: true, docDate: true, fyCode: true, mode: true, amount: true, instrumentNo: true, instrumentDate: true, bankName: true, party: { select: { id: true, code: true, name: true } }, ledger: { select: { id: true, code: true, name: true } },
        allocations: { where: { status: 'ACTIVE' }, select: { amount: true, openItem: { select: { docNo: true, docDate: true, dueDate: true } } } },
      },
    });
    return { items: rows.map(({ instrumentNo, instrumentDate, bankName, ...r }) => ({ ...r, bankDetails: { instrumentNo, instrumentDate, bankName } })) };
  }

  private async load(db: Db, u: AuthUser, ctx: WorkContext, id: string) {
    const row = await db.chequeReturn.findFirst({ where: this.where(u, ctx, { id }) });
    if (!row) throw new NotFoundException('Cheque return not found');
    return row;
  }

  async get(u: AuthUser, ctx: WorkContext, id: string, db: Db = this.prisma) {
    await this.load(db, u, ctx, id);
    const row = await db.chequeReturn.findFirstOrThrow({ where: { id, ...this.where(u, ctx) }, include: this.include });
    // Before the posting: what the receipt settles now. After it: what was opened again.
    const bills = await db.allocation.findMany({
      where: { tenantId: u.tenantId, receiptId: row.receiptId, ...(row.status === 'AU' ? { status: 'RELEASED', releasedAt: row.authAt ?? undefined } : { status: 'ACTIVE' }) },
      select: { amount: true, openItem: { select: { docNo: true, docDate: true, dueDate: true } } }, orderBy: { createdAt: 'asc' },
    });
    const postings = row.voucherId ? await db.ledgerEntry.findMany({ where: { tenantId: u.tenantId, voucherId: row.voucherId }, orderBy: { seq: 'asc' }, include: { ledger: { select: { code: true, name: true } } } }) : [];
    const ids = [row.enteredBy, row.authBy].filter(Boolean) as string[];
    const users = ids.length ? await db.user.findMany({ where: { tenantId: u.tenantId, id: { in: ids } }, select: { id: true, fullName: true } }) : [];
    const name = (uid: string | null) => users.find((x) => x.id === uid)?.fullName ?? null;
    return {
      ...this.shape(row), bills, enteredByName: name(row.enteredBy), authByName: name(row.authBy),
      postings: postings.map((e) => ({ id: e.id, txnDate: e.txnDate, ledgerId: e.ledgerId, ledgerCode: e.ledger.code, ledgerName: e.ledger.name, debit: e.debit, credit: e.credit, reversal: !!e.reversesId, narration: e.narration })),
    };
  }

  /** The receipt, of this company and branch and any year, when it can be returned on the date. */
  private async receipt(tx: Tx, u: AuthUser, branchId: string, receiptId: string, returnDate: string) {
    const r = await tx.receipt.findFirst({ where: { id: receiptId, tenantId: u.tenantId, branchId } });
    if (!r) throw fail('RECEIPT_NOT_FOUND', 'Choose a posted receipt of this branch', 'receiptId');
    const why = chequeReturnRefusal({ status: r.status, mode: r.mode, docNo: r.docNo, docDate: ymd(r.docDate) }, returnDate);
    if (why) throw fail(why.code, why.message, why.field);
    return r;
  }

  private async prepare(tx: Tx, u: AuthUser, ctx: WorkContext, dto: ChequeReturnDto, exceptId?: string) {
    const docDate = day(dto.docDate);
    await this.posting.assertOpenPeriod(tx, u.tenantId, ctx.fyCode, docDate, 'docDate', DOC);
    const r = await this.receipt(tx, u, ctx.branchId, dto.receiptId, dto.docDate);
    const other = await tx.chequeReturn.findFirst({ where: { tenantId: u.tenantId, receiptId: r.id, status: { not: 'CN' }, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { docNo: true } });
    if (other) throw fail('ALREADY_RETURNED', `A cheque return ${other.docNo ?? '(not posted yet)'} of this receipt exists already`, 'receiptId');
    return { docDate, receiptId: r.id, partyId: r.partyId, ledgerId: r.ledgerId, amount: r.amount, returnReason: dto.returnReason.trim(), remarks: dto.remarks?.trim() || null };
  }

  async create(u: AuthUser, ctx: WorkContext, dto: ChequeReturnDto) {
    return this.prisma.$transaction(async (tx) => {
      const vt = await this.posting.voucherType(tx, u.tenantId, ACC_VOUCHER.CHEQUE_RETURN);
      const data = await this.prepare(tx, u, ctx, dto);
      const row = await tx.chequeReturn.create({ data: { ...data, tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, voucherTypeId: vt.id, status: 'DR', enteredBy: u.userId, createdBy: u.userId, updatedBy: u.userId } });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: DOC, entityId: row.id, after: data }, tx);
      return this.get(u, ctx, row.id, tx);
    });
  }

  async update(u: AuthUser, ctx: WorkContext, id: string, { rowVersion, ...dto }: ChequeReturnDto & { rowVersion: number }) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await refuseStatus(this.audit, u, DOC, CHEQUE_RETURN_DOC.label, before, 'edit');
      const data = await this.prepare(tx, u, ctx, dto, id);
      const res = await tx.chequeReturn.updateMany({ where: { id, tenantId: u.tenantId, rowVersion, status: before.status }, data: { ...data, status: 'DR', approvalStep: null, approverIds: [], ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: DOC, entityId: id, before, after: { ...data, status: 'DR' } }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  async act(u: AuthUser, ctx: WorkContext, id: string, action: FlowAction, dto: AccActDto) {
    let event: ReceiptAllocatedEvent | null = null;
    const result = await this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      const raise = (reason: ReceiptAllocatedEvent['reason'], orderIds: (string | null)[], allocations: ReceiptAllocatedEvent['allocations']) => {
        event = { tenantId: u.tenantId, branchId: before.branchId, partyId: before.partyId, userId: u.userId, reason, receiptIds: [before.receiptId], orderIds: [...new Set(orderIds.filter((x): x is string => !!x))], allocations };
      };
      await runFlow(tx, this.audit, this.approvals, u, before, action, dto, {
        docType: DOC, label: CHEQUE_RETURN_DOC.label, amount: (r) => r.amount.toString(),
        update: (t, where, data) => t.chequeReturn.updateMany({ where, data }),
        check: async (t, r) => {
          await this.posting.assertOpenPeriod(t, u.tenantId, r.fyCode, r.docDate, 'docDate', DOC);
          await this.receipt(t, u, r.branchId, r.receiptId, ymd(r.docDate));
        },
        post: async (t, r, now) => {
          const vt = await this.posting.voucherType(t, u.tenantId, ACC_VOUCHER.CHEQUE_RETURN);
          const docNo = await this.numbering.next({ tenantId: u.tenantId, branchId: r.branchId, fyCode: r.fyCode }, vt.seriesCode ?? ACC_VOUCHER.CHEQUE_RETURN, t);
          const receipt = await t.receipt.findFirstOrThrow({ where: { id: r.receiptId, tenantId: u.tenantId } });
          const partyLedger = await this.posting.partyLedger(t, u.tenantId, u.userId, r.partyId);
          const why = `Receipt ${receipt.docNo} returned by the bank: ${r.returnReason}`;
          const v = await this.posting.post(t, u, {
            voucherCode: ACC_VOUCHER.CHEQUE_RETURN, branchId: r.branchId, fyCode: r.fyCode, docDate: r.docDate, docNo, sourceType: DOC, sourceId: r.id, partyId: r.partyId, narration: why.slice(0, 500), refNo: receipt.docNo,
            enteredBy: r.enteredBy, authBy: u.userId, lines: [{ ledgerId: partyLedger, debit: num(r.amount), credit: 0 }, { ledgerId: r.ledgerId, debit: 0, credit: num(r.amount) }],
          });
          // The bills owe again, with their own dates; then the receipt stops counting as money received.
          const released = await this.openItems.release(t, u, { receiptId: receipt.id }, why, now);
          const res = await t.receipt.updateMany({ where: { id: receipt.id, tenantId: u.tenantId, status: 'AU' }, data: { status: 'RT', returnedAt: now, reason: why.slice(0, 500), ...versionBump(u) } });
          assertVersionMatched(res.count);
          await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'RETURNED', entity: RECEIPT_DOC.docType, entityId: receipt.id, before: { status: 'AU', allocatedAmount: receipt.allocatedAmount }, after: { status: 'RT', chequeReturn: docNo, reopened: released.map((a) => ({ docNo: a.openItem.docNo, amount: num(a.amount) })) }, reason: r.returnReason }, t);
          raise('RETURNED', [receipt.orderId, ...released.map((a) => a.openItem.orderId)], released.map((a) => ({ receiptId: receipt.id, openItemId: a.openItemId, docNo: a.openItem.docNo, amount: num(a.amount).toFixed(2) })));
          return { docNo, voucherId: v.id };
        },
        cancelPosted: async (t, r, reason) => {
          const why = `Cheque return ${r.docNo} cancelled: ${reason}`;
          await this.posting.reverse(t, u, r.voucherId!, why);
          await t.accVoucher.updateMany({ where: { id: r.voucherId!, tenantId: u.tenantId }, data: { status: 'CN', reason: why.slice(0, 500), ...versionBump(u) } });
          const res = await t.receipt.updateMany({ where: { id: r.receiptId, tenantId: u.tenantId, status: 'RT' }, data: { status: 'AU', returnedAt: null, reason: null, ...versionBump(u) } });
          assertVersionMatched(res.count);
          await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'RETURN_CANCELLED', entity: RECEIPT_DOC.docType, entityId: r.receiptId, before: { status: 'RT' }, after: { status: 'AU' }, reason }, t);
          const { orderId } = await t.receipt.findFirstOrThrow({ where: { id: r.receiptId, tenantId: u.tenantId }, select: { orderId: true } });
          raise('RETURN_CANCELLED', [orderId], []);
        },
      });
      return this.get(u, ctx, id, tx);
    });
    if (event) await this.events.emitAsync(RECEIPT_ALLOCATED, event);
    return result;
  }
}
