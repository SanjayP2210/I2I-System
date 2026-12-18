import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ACC_DOC_STATUS_LABEL, ACC_VOUCHER, AccDocAction, accDocActionRefusal, AccDocStatus, JOURNAL_DOC, voucherRefusal, voucherTotals } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, paging } from '../common/list';
import { ExportColumn } from '../common/list-tools';
import { NumberingService } from '../numbering/numbering.service';
import { ApprovalService } from '../workflow/approval.service';
import { MasterApprovalService } from '../masters/master-approval';
import { ClosingStockService } from './closing-stock.service';
import { day, fail, PostingService } from './posting.service';
import type { AccActDto, JournalDto, JournalListQuery } from './accounts.dto';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
export type JournalStatusAction = 'submit' | 'approve' | 'reject' | 'cancel';
const DOC = JOURNAL_DOC.docType;

/**
 * Journal Entry (11 "Adjustments"): debit and credit lines on approved ledgers with a reason, for provisions,
 * corrections and non-cash adjustments. The lines must balance (VOUCHER_NOT_BALANCED) when saved and again when
 * posted. Draft, submit, approve (Approval Rules on the total, maker-checker, limits): the last approval numbers it
 * from the JV voucher type's series and posts its lines to the ledger. Cancel reverses a posted journal. An acc_voucher
 * of voucher type JV with no source document. Branch and year scope; rowVersion; audited in the transaction. A journal
 * with a purpose is one the year-end close proposed (closing stock and its reversal): its lines are not changed here.
 */
@Injectable()
export class JournalService {
  constructor(
    private prisma: PrismaService, private audit: AuditService, private numbering: NumberingService, private approvals: ApprovalService,
    private masters: MasterApprovalService, private posting: PostingService, private closing: ClosingStockService,
  ) {}

  private async where(db: Db, u: AuthUser, ctx: WorkContext, extra: Prisma.AccVoucherWhereInput = {}): Promise<Prisma.AccVoucherWhereInput> {
    const vt = await this.posting.voucherType(db, u.tenantId, ACC_VOUCHER.JOURNAL).catch(() => null);
    return { tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, sourceType: null, voucherTypeId: vt?.id ?? '00000000-0000-0000-0000-000000000000', ...extra };
  }

  private listWhere(u: AuthUser, ctx: WorkContext, q: JournalListQuery) {
    const text = q.q?.trim();
    return this.where(this.prisma, u, ctx, {
      ...(q.status ? { status: q.status } : {}),
      ...(text ? { OR: [{ docNo: { contains: text, mode: 'insensitive' } }, { adjustReason: { contains: text, mode: 'insensitive' } }, { narration: { contains: text, mode: 'insensitive' } }, { refNo: { contains: text, mode: 'insensitive' } }] } : {}),
    });
  }

  /** The list's rows for an export (same filters), newest first. */
  async exportRows(u: AuthUser, ctx: WorkContext, q: JournalListQuery, take: number) {
    return this.prisma.accVoucher.findMany({ where: await this.listWhere(u, ctx, q), orderBy: [{ docDate: 'desc' }, { createdAt: 'desc' }], take });
  }

  readonly exportColumns: ExportColumn<{ status: string } & Record<string, any>>[] = [
    { header: 'Number', field: 'docNo' }, { header: 'Date', field: 'docDate' }, { header: 'Status', field: 'status', value: (r) => ACC_DOC_STATUS_LABEL[r.status as AccDocStatus] ?? r.status },
    { header: 'Reference', field: 'refNo' }, { header: 'Reason', field: 'adjustReason' }, { header: 'Narration', field: 'narration' },
    { header: 'Debit', field: 'totalDebit' }, { header: 'Credit', field: 'totalCredit' },
  ];

  async list(u: AuthUser, ctx: WorkContext, q: JournalListQuery) {
    const p = paging(q);
    const where = await this.listWhere(u, ctx, q);
    const [items, total] = await Promise.all([
      this.prisma.accVoucher.findMany({ where, orderBy: [{ docDate: 'desc' }, { createdAt: 'desc' }], take: p.take, skip: p.skip, include: { _count: { select: { lines: true } } } }),
      this.prisma.accVoucher.count({ where }),
    ]);
    return listPage(items, total, p);
  }

  async load(db: Db, u: AuthUser, ctx: WorkContext, id: string) {
    const row = await db.accVoucher.findFirst({ where: { id, ...(await this.where(db, u, ctx)) } });
    if (!row) throw new NotFoundException('Journal not found');
    return row;
  }

  async get(u: AuthUser, ctx: WorkContext, id: string, db: Db = this.prisma) {
    await this.load(db, u, ctx, id);
    const row = await db.accVoucher.findFirstOrThrow({
      where: { tenantId: u.tenantId, id },
      include: {
        voucherType: { select: { id: true, code: true, name: true } },
        lines: { orderBy: { seq: 'asc' }, include: { ledger: { select: { id: true, code: true, name: true, partyId: true } } } },
        reversalOf: { select: { id: true, docNo: true, fyCode: true } }, reversals: { where: { status: 'AU' }, select: { id: true, docNo: true, fyCode: true, docDate: true } },
      },
    });
    const postings = await db.ledgerEntry.findMany({ where: { tenantId: u.tenantId, voucherId: id }, orderBy: { seq: 'asc' }, include: { ledger: { select: { code: true, name: true } } } });
    const ids = [row.enteredBy, row.authBy].filter(Boolean) as string[];
    const users = ids.length ? await db.user.findMany({ where: { tenantId: u.tenantId, id: { in: ids } }, select: { id: true, fullName: true } }) : [];
    const name = (uid: string | null) => users.find((x) => x.id === uid)?.fullName ?? null;
    return {
      ...row, enteredByName: name(row.enteredBy), authByName: name(row.authBy),
      postings: postings.map((e) => ({ id: e.id, txnDate: e.txnDate, ledgerId: e.ledgerId, ledgerCode: e.ledger.code, ledgerName: e.ledger.name, debit: e.debit, credit: e.credit, reversal: !!e.reversesId, narration: e.narration })),
    };
  }

  /** Checks a journal: date in the year and after the lock date, a reason, approved ledgers, balanced lines. */
  private async prepare(tx: Tx, u: AuthUser, ctx: WorkContext, dto: JournalDto) {
    const docDate = day(dto.docDate);
    await this.posting.assertOpenPeriod(tx, u.tenantId, ctx.fyCode, docDate, 'docDate', DOC);
    const adjustReason = dto.adjustReason?.trim();
    if (!adjustReason) throw fail('ADJUST_REASON_REQUIRED', 'Say why the journal is made', 'adjustReason');
    const why = voucherRefusal(dto.lines);
    if (why) throw fail(why.code, why.message, why.field);
    for (const l of dto.lines) await this.masters.assertUsable(tx, 'ledger', u.tenantId, l.ledgerId);
    const t = voucherTotals(dto.lines);
    return {
      data: { docDate, refNo: dto.refNo?.trim() || null, narration: dto.narration?.trim() || null, adjustReason, totalDebit: t.debit, totalCredit: t.credit },
      lines: dto.lines.map((l, i) => ({ tenantId: u.tenantId, seq: i + 1, ledgerId: l.ledgerId, debit: l.debit, credit: l.credit, remarks: l.remarks?.trim() || null, createdBy: u.userId, updatedBy: u.userId })),
    };
  }

  async create(u: AuthUser, ctx: WorkContext, dto: JournalDto) {
    return this.prisma.$transaction(async (tx) => {
      const vt = await this.posting.voucherType(tx, u.tenantId, ACC_VOUCHER.JOURNAL);
      const { data, lines } = await this.prepare(tx, u, ctx, dto);
      const row = await tx.accVoucher.create({ data: { ...data, tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, voucherTypeId: vt.id, status: 'DR', enteredBy: u.userId, createdBy: u.userId, updatedBy: u.userId } });
      await tx.accVoucherLine.createMany({ data: lines.map((l) => ({ ...l, voucherId: row.id })) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: DOC, entityId: row.id, after: { ...data, lines } }, tx);
      return this.get(u, ctx, row.id, tx);
    });
  }

  private async refuse(u: AuthUser, row: { id: string; status: string }, action: AccDocAction) {
    const why = accDocActionRefusal('Journal', row.status as AccDocStatus, action);
    if (!why) return;
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'STATUS_REFUSED', entity: DOC, entityId: row.id, before: { status: row.status }, after: { action }, reason: why });
    throw fail('INVALID_STATUS', why);
  }

  async update(u: AuthUser, ctx: WorkContext, id: string, { rowVersion, ...dto }: JournalDto & { rowVersion: number }) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, 'edit');
      if (before.purpose) throw fail('JOURNAL_PROPOSED', 'This journal is built from the Stock Valuation: propose it again on the Year-end Closing page instead of changing it');
      const { data, lines } = await this.prepare(tx, u, ctx, dto);
      const res = await tx.accVoucher.updateMany({ where: { id, tenantId: u.tenantId, rowVersion, status: before.status }, data: { ...data, status: 'DR', approvalStep: null, approverIds: [], ...versionBump(u) } });
      assertVersionMatched(res.count);
      await tx.accVoucherLine.deleteMany({ where: { voucherId: id } });
      await tx.accVoucherLine.createMany({ data: lines.map((l) => ({ ...l, voucherId: id })) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: DOC, entityId: id, before, after: { ...data, status: 'DR', lines } }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /** Submit, approve (the last approval numbers and posts it), reject or cancel (both with a reason; cancel reverses a posted journal). */
  async act(u: AuthUser, ctx: WorkContext, id: string, action: JournalStatusAction, dto: AccActDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, action);
      const closingStock = before.purpose === 'CLOSING_STOCK';
      if (before.purpose === 'CLOSING_STOCK_REVERSAL') throw fail('REVERSAL_OF_CLOSING_STOCK', 'This journal reverses a closing-stock journal: cancelling that one cancels this too');
      const reason = dto.reason?.trim() || null;
      if ((action === 'reject' || action === 'cancel') && !reason) {
        throw new BadRequestException({ code: 'REASON_REQUIRED', message: `Give a reason to ${action} the journal`, fieldErrors: [{ field: 'reason', message: 'Required' }] });
      }
      const now = new Date();
      let data: Prisma.AccVoucherUncheckedUpdateManyInput;
      let auditAction = action.toUpperCase();
      let post = false;
      switch (action) {
        case 'submit': {
          const first = await this.approvals.nextApprover(u.tenantId, DOC, before.totalDebit.toString());
          data = { status: 'SB', enteredBy: u.userId, submittedAt: now, approvalStep: first?.step ?? null, approverIds: [], reason: null };
          break;
        }
        case 'approve': {
          const d = await this.approvals.approve(u, { docType: DOC, docId: id, amount: before.totalDebit.toString(), entryUserId: before.enteredBy, atStep: before.approvalStep, approvedBy: before.approverIds }, tx);
          const approverIds = [...before.approverIds, u.userId];
          if (d.outcome !== 'APPROVED') { data = { approvalStep: d.nextStep, approverIds }; auditAction = 'NEXT_STEP'; break; }
          await this.posting.assertOpenPeriod(tx, u.tenantId, before.fyCode, before.docDate, 'docDate', DOC);
          if (closingStock) await this.closing.assertCurrent(tx, u.tenantId, before);
          for (const l of await tx.accVoucherLine.findMany({ where: { voucherId: id } })) await this.masters.assertUsable(tx, 'ledger', u.tenantId, l.ledgerId);
          const vt = await this.posting.voucherType(tx, u.tenantId, ACC_VOUCHER.JOURNAL);
          const docNo = await this.numbering.next({ tenantId: u.tenantId, branchId: before.branchId, fyCode: before.fyCode }, vt.seriesCode ?? ACC_VOUCHER.JOURNAL, tx);
          data = { status: 'AU', docNo, authBy: u.userId, authAt: now, approverIds, reason: null };
          auditAction = 'POST';
          post = true;
          break;
        }
        case 'reject':
          await this.approvals.assertCanReject(u, { docType: DOC, docId: id, entryUserId: before.enteredBy });
          data = { status: 'RJ', reason }; break;
        case 'cancel':
          // A closing-stock journal is undone on its own date, and its reversal with it: the year's stock is out of both years.
          if (before.status === 'AU') await this.posting.reverse(tx, u, id, `Journal ${before.docNo} cancelled: ${reason}`, closingStock ? before.docDate : undefined);
          if (before.status === 'AU' && closingStock) await this.closing.cancelReversal(tx, u, id, `Journal ${before.docNo} cancelled: ${reason}`);
          data = { status: 'CN', reason };
          break;
      }
      const res = await tx.accVoucher.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: before.status }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      if (post) await this.posting.writeEntries(tx, u, id, DOC, before.narration ?? before.adjustReason);
      if (post && closingStock) await this.closing.postReversal(tx, u, { ...before, docNo: data.docNo as string });
      await this.audit.log({
        tenantId: u.tenantId, userId: u.userId, action: auditAction, entity: DOC, entityId: id,
        before: { status: before.status }, after: { status: data.status ?? before.status, ...(data.docNo ? { docNo: data.docNo } : {}), ...(data.approvalStep ? { approvalStep: data.approvalStep } : {}) }, reason: reason ?? undefined,
      }, tx);
      return this.get(u, ctx, id, tx);
    });
  }
}
