import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ACC_VOUCHER, CloseCheck, closeRefusal, closingJournal, Refusal, yearActionRefusal, YEAR_CLOSE_DOC, YEAR_CLOSE_VOUCHER, YearState } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser } from '../common/auth';
import { refuseAudited } from '../common/refusal';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { NumberingService } from '../numbering/numbering.service';
import { ApprovalService } from '../workflow/approval.service';
import { hidesCost } from '../stores/opening-stock.service';
import { BooksService } from './books.service';
import { fail, PostingService, ymd } from './posting.service';
import { ClosingStockService } from './closing-stock.service';
import { checksFor, Year, YearChecksService } from './year-checks.service';
import { YearProofService } from './year-proof.service';
import type { SoftCloseDto, YearCloseActDto } from './year-close.controller';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
const DOC = YEAR_CLOSE_DOC.docType;
const r2 = (n: number) => Math.round(n * 100) / 100;
const refuse = (r: Refusal) => fail(r.code, r.message, r.field);
/** A close reads the whole year: longer than an ordinary transaction. */
const LONG = { timeout: 180_000, maxWait: 15_000 };

/**
 * Year-end Closing (6a, docs/17_YEAR_END_CLOSING). One close per company and financial year, every branch together:
 *
 * 1. Soft close (Accounts): the pre-close checks must have no blocker. The year then takes only adjustment journals and
 *    stock journals, each approved by another user. It proposes the closing-stock journal of each branch, a draft for
 *    Accounts to submit and approve (ClosingStockService); the hard close waits for them.
 * 2. Hard close (an Admin who did not soft close it, with a reason; Approval Rules on acc.year_close): the checks run
 *    again; one closing journal per branch moves the income and expense ledgers to the reserves ledger, dated the year's
 *    last day with a number of the old year's JV series; the closing balance of every ledger, open item and stock line
 *    (with FIFO layers) is frozen; the year and the books are locked.
 * 3. The next year's opening is derived, never typed: ledgers, open items and stock run across years. The proof
 *    (YearProofService) sets the frozen closing beside the opening worked out now.
 * 4. Re-open (Admin, a reason): the closing journals are reversed on the year's last day and the lock lifted.
 *
 * Each step is one transaction; refusals are audited on their own connection.
 */
@Injectable()
export class YearCloseService {
  constructor(
    private prisma: PrismaService, private audit: AuditService, private numbering: NumberingService, private approvals: ApprovalService,
    private posting: PostingService, private books: BooksService, private checker: YearChecksService, private proof: YearProofService, private closing: ClosingStockService,
  ) {}

  // ---------------------------------------------------------------- reads

  private async names(tenantId: string, ids: (string | null | undefined)[]) {
    const list = [...new Set(ids.filter(Boolean))] as string[];
    const users = list.length ? await this.prisma.user.findMany({ where: { tenantId, id: { in: list } }, select: { id: true, fullName: true } }) : [];
    return (id: string | null | undefined) => users.find((x) => x.id === id)?.fullName ?? null;
  }

  /** Every financial year with its state and its closes, newest first. */
  async years(u: AuthUser) {
    const [years, runs] = await Promise.all([
      this.prisma.financialYear.findMany({ where: { tenantId: u.tenantId, isActive: true }, orderBy: { startDate: 'desc' } }),
      this.prisma.yearClose.findMany({ where: { tenantId: u.tenantId }, orderBy: { createdAt: 'desc' } }),
    ]);
    const name = await this.names(u.tenantId, runs.flatMap((r) => [r.enteredBy, r.authBy, r.reopenedBy]));
    return {
      items: years.map((y) => ({
        id: y.id, code: y.code, startDate: ymd(y.startDate), endDate: ymd(y.endDate), isCurrent: y.isCurrent, isOpen: y.isOpen, closeState: y.closeState, rowVersion: y.rowVersion,
        runs: runs.filter((r) => r.fyCode === y.code).map((r) => ({
          id: r.id, status: r.status, softClosedBy: name(r.enteredBy), softClosedAt: r.submittedAt, hardClosedBy: name(r.authBy), hardClosedAt: r.authAt, reason: r.reason,
          reopenedBy: name(r.reopenedBy), reopenedAt: r.reopenedAt, reopenReason: r.reopenReason,
        })),
      })),
    };
  }

  private load(db: Db, u: AuthUser, id: string) { return this.proof.load(db, u, id); }

  /** One close with its closing journals (the branches the user works in) and the proof's totals once hard closed. */
  async get(u: AuthUser, id: string) {
    const row = await this.load(this.prisma, u, id);
    const branches = await this.prisma.yearCloseBranch.findMany({ where: { tenantId: u.tenantId, yearCloseId: id, branchId: { in: u.branches.map((b) => b.id) } }, include: { branch: { select: { code: true, name: true } } }, orderBy: { branch: { code: 'asc' } } });
    const fy = await this.checker.year(this.prisma, u.tenantId, row.fyCode);
    const name = await this.names(u.tenantId, [row.enteredBy, row.authBy, row.reopenedBy]);
    const hideCost = hidesCost(u);
    const live = row.status === 'SOFT' || row.status === 'HARD';
    const closingStock = live ? await this.closing.rows(this.prisma, u.tenantId, fy, u.branches.map((b) => b.id)) : [];
    return {
      ...row, checks: checksFor(u, (row.checks ?? []) as unknown as CloseCheck[]), closingStock: closingStock.map(({ value, booked, ...r }) => ({ ...r, ...(hideCost ? { journal: r.journal && { id: r.journal.id, docNo: r.journal.docNo, status: r.journal.status } } : { value, booked }) })),
      yearEnd: ymd(row.yearEnd), priorLockedUntil: row.priorLockedUntil ? ymd(row.priorLockedUntil) : null, closeState: fy.closeState,
      enteredByName: name(row.enteredBy), authByName: name(row.authBy), reopenedByName: name(row.reopenedBy),
      branches: branches.map((b) => ({ id: b.id, branchCode: b.branch.code, branchName: b.branch.name, income: b.income, expense: b.expense, result: b.result, ...(hideCost ? {} : { stockValue: b.stockValue }), voucherId: b.voucherId, voucherNo: b.voucherNo })),
      proof: row.status === 'HARD' ? await this.proof.summary(u, row) : null,
    };
  }

  // ---------------------------------------------------------------- steps

  private audited(u: AuthUser, id: string | undefined, action: string, why: string, after: object = {}) {
    return { tenantId: u.tenantId, userId: u.userId, action, entity: DOC, entityId: id, after, reason: why };
  }

  /** Locks the year's row: postings in flight finish first (the trigger reads it FOR SHARE), later ones see the new state. */
  private async lockYear(tx: Tx, tenantId: string, fyCode: string) {
    await tx.$queryRaw`SELECT "id" FROM "sys_fy" WHERE "tenant_id" = ${tenantId}::uuid AND "code" = ${fyCode} FOR UPDATE`;
    return this.checker.year(tx, tenantId, fyCode);
  }

  private async setYear(tx: Tx, u: AuthUser, fy: Year, rowVersion: number, data: { closeState?: YearState; isOpen?: boolean; isCurrent?: boolean }, reason?: string) {
    const res = await tx.financialYear.updateMany({ where: { id: fy.id, tenantId: u.tenantId, rowVersion }, data: { ...data, ...versionBump(u) } });
    assertVersionMatched(res.count);
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: 'fy', entityId: fy.id, before: { closeState: fy.closeState, isOpen: fy.isOpen, isCurrent: fy.isCurrent }, after: data, reason }, tx);
  }

  private async assertState(u: AuthUser, fy: Year, action: 'soft' | 'hard' | 'reject' | 'reopen', id?: string) {
    const why = yearActionRefusal(fy.code, fy.closeState as YearState, action);
    if (why) await refuseAudited(this.audit, this.audited(u, id, 'STATUS_REFUSED', why.message, { action, fyCode: fy.code }), refuse(why));
  }

  private async assertAdmin(u: AuthUser, id: string, what: string) {
    if (u.isAdmin) return;
    const message = `Only an Admin may ${what} a financial year`;
    await refuseAudited(this.audit, this.audited(u, id, 'ADMIN_REFUSED', message), new ForbiddenException({ code: 'ADMIN_ONLY', message }));
  }

  private reason(dto: YearCloseActDto, what: string) {
    const reason = dto.reason?.trim();
    if (!reason) throw new BadRequestException({ code: 'REASON_REQUIRED', message: `Give a reason to ${what} the year`, fieldErrors: [{ field: 'reason', message: 'Required' }] });
    return reason;
  }

  async softClose(u: AuthUser, dto: SoftCloseDto) {
    const id = await this.prisma.$transaction(async (tx) => {
      const fy = await this.lockYear(tx, u.tenantId, dto.fyCode);
      await this.assertState(u, fy, 'soft');
      const checks = await this.checker.run(tx, u.tenantId, fy);
      const why = closeRefusal(checks, dto.acknowledgeWarnings === true);
      if (why) await refuseAudited(this.audit, this.audited(u, undefined, 'CLOSE_REFUSED', why.message, { fyCode: fy.code, step: 'soft' }), refuse(why));
      const next = (await this.checker.nextYear(tx, u.tenantId, fy))!;
      const amount = await this.closingAmount(tx, u.tenantId, fy);
      const first = await this.approvals.nextApprover(u.tenantId, DOC, amount);
      const row = await tx.yearClose.create({
        data: {
          tenantId: u.tenantId, fyCode: fy.code, nextFyCode: next.code, yearEnd: fy.endDate, status: 'SOFT', remarks: dto.remarks?.trim() || null, checks: checks as unknown as Prisma.InputJsonValue,
          acknowledged: dto.acknowledgeWarnings === true, amount, enteredBy: u.userId, submittedAt: new Date(), approvalStep: first?.step ?? null, createdBy: u.userId, updatedBy: u.userId,
        },
      });
      await this.setYear(tx, u, fy, dto.rowVersion, { closeState: 'SOFT' }, row.remarks ?? undefined);
      const proposed = await this.closing.propose(tx, u, { ...fy, closeState: 'SOFT' });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'SOFT_CLOSE', entity: DOC, entityId: row.id, after: { fyCode: fy.code, amount, acknowledged: row.acknowledged, closingStockJournals: proposed }, reason: row.remarks ?? undefined }, tx);
      return row.id;
    }, LONG);
    return this.get(u, id);
  }

  /** Proposes the closing-stock journals again, when the stock changed after the soft close or one was cancelled or rejected. */
  async proposeClosingStock(u: AuthUser, id: string) {
    await this.prisma.$transaction(async (tx) => {
      const fy = await this.lockYear(tx, u.tenantId, (await this.load(tx, u, id)).fyCode);
      const row = await this.load(tx, u, id);
      if (row.status !== 'SOFT' || fy.closeState !== 'SOFT') await refuseAudited(this.audit, this.audited(u, id, 'STATUS_REFUSED', 'Not soft closed', { action: 'closing-stock' }), fail('INVALID_STATUS', 'Closing-stock journals are proposed while the year is soft closed'));
      const proposed = await this.closing.propose(tx, u, fy);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'PROPOSE_CLOSING_STOCK', entity: DOC, entityId: id, after: { fyCode: fy.code, closingStockJournals: proposed } }, tx);
    }, LONG);
    return this.get(u, id);
  }

  /** The closing journals' total over the branches: the amount the Approval Rules and limits see. */
  private async closingAmount(db: Tx, tenantId: string, fy: Year) {
    let total = 0;
    for (const b of await db.branch.findMany({ where: { tenantId }, select: { id: true } })) {
      total += closingJournal(await this.books.ledgerSums(this.checker.scope(tenantId, [b.id], fy), undefined, db), 'reserves').lines.reduce((s, l) => s + l.debit, 0);
    }
    return r2(total);
  }

  async hardClose(u: AuthUser, id: string, dto: YearCloseActDto) {
    const reason = this.reason(dto, 'hard close');
    const { tenantId } = u;
    await this.prisma.$transaction(async (tx) => {
      const fy = await this.lockYear(tx, tenantId, (await this.load(tx, u, id)).fyCode);
      const row = await this.load(tx, u, id);
      if (row.status !== 'SOFT') await refuseAudited(this.audit, this.audited(u, id, 'STATUS_REFUSED', 'Not waiting for the hard close', { action: 'hard' }), fail('INVALID_STATUS', 'Only a soft-closed year is hard closed'));
      await this.assertState(u, fy, 'hard', id);
      await this.assertAdmin(u, id, 'hard close');
      const checks = await this.checker.run(tx, tenantId, fy);
      const why = closeRefusal(checks, dto.acknowledgeWarnings === true);
      if (why) await refuseAudited(this.audit, this.audited(u, id, 'CLOSE_REFUSED', why.message, { fyCode: fy.code, step: 'hard' }), refuse(why));
      const amount = await this.closingAmount(tx, tenantId, fy);
      const d = await this.approvals.approve(u, { docType: DOC, docId: id, amount, entryUserId: row.enteredBy, atStep: row.approvalStep, approvedBy: row.approverIds }, tx);
      const approverIds = [...row.approverIds, u.userId];
      const save = async (data: Prisma.YearCloseUncheckedUpdateManyInput) => assertVersionMatched((await tx.yearClose.updateMany({ where: { id, tenantId, rowVersion: dto.rowVersion, status: 'SOFT' }, data: { ...data, ...versionBump(u) } })).count);
      if (d.outcome !== 'APPROVED') {
        await save({ approvalStep: d.nextStep, approverIds, amount });
        await this.audit.log({ tenantId, userId: u.userId, action: 'NEXT_STEP', entity: DOC, entityId: id, after: { step: d.nextStep }, reason }, tx);
        return;
      }
      const m = await this.posting.mapping(tx, tenantId);
      const closedAt = new Date();
      await save({ status: 'HARD', approverIds, amount, authBy: u.userId, authAt: closedAt, reason, checks: checks as unknown as Prisma.InputJsonValue, acknowledged: dto.acknowledgeWarnings === true, priorLockedUntil: m.lockedUntil });
      // The books may already be locked up to the year's end by hand: that lock is lifted for the closing journals only.
      if (m.lockedUntil && m.lockedUntil >= fy.endDate) await tx.ledgerMapping.updateMany({ where: { tenantId }, data: { lockedUntil: null } });

      const frozen = { branches: 0, ledgers: 0, items: 0, stock: 0, result: 0 };
      const std = { tenantId, yearCloseId: id, createdBy: u.userId, updatedBy: u.userId };
      for (const b of await tx.branch.findMany({ where: { tenantId }, select: { id: true }, orderBy: { code: 'asc' } })) {
        const scope = this.checker.scope(tenantId, [b.id], fy);
        const j = closingJournal(await this.books.ledgerSums(scope, undefined, tx), m.reservesLedgerId!);
        const { stock, layers } = await this.proof.stockAt(tx, tenantId, b.id, fy.endDate);
        const branch = await tx.yearCloseBranch.create({ data: { ...std, branchId: b.id, income: j.income, expense: j.expense, result: j.result, stockValue: r2(stock.reduce((t, x) => t + x.value, 0)) } });
        if (j.lines.length) {
          const docNo = await this.numbering.next({ tenantId, branchId: b.id, fyCode: fy.code }, YEAR_CLOSE_VOUCHER, tx);
          const v = await this.posting.post(tx, u, {
            voucherCode: ACC_VOUCHER.JOURNAL, branchId: b.id, fyCode: fy.code, docDate: fy.endDate, docNo, sourceType: DOC, sourceId: branch.id,
            narration: `Year-end closing ${fy.code}: ${j.result < 0 ? 'loss' : 'profit'} of the year moved to reserves`, lines: j.lines, enteredBy: row.enteredBy, authBy: u.userId,
          });
          await tx.yearCloseBranch.update({ where: { tenantId: u.tenantId, id: branch.id }, data: { voucherId: v.id, voucherNo: docNo } });
        }
        const closing = await this.proof.ledgersAt(tx, tenantId, b.id, fy);
        await tx.yearCloseLedger.createMany({ data: closing.map((l) => ({ ...std, branchId: b.id, ...l })) });
        await tx.yearCloseStock.createMany({ data: stock.map((x) => ({ ...std, ...x })) });
        await tx.yearCloseLayer.createMany({ data: layers.map((x) => ({ ...std, ...x })) });
        frozen.branches++; frozen.ledgers += closing.length; frozen.stock += stock.length; frozen.result = r2(frozen.result + j.result);
      }
      const items = await this.proof.openAt(tx, tenantId, undefined, fy, closedAt);
      await tx.yearCloseItem.createMany({ data: items.map((x) => ({ ...std, ...x })) });
      frozen.items = items.length;

      // Lock the books up to the last day, and the year itself; a current year hands over to the next one.
      const lock = m.lockedUntil && m.lockedUntil > fy.endDate ? m.lockedUntil : fy.endDate;
      await tx.ledgerMapping.updateMany({ where: { tenantId }, data: { lockedUntil: lock, ...versionBump(u) } });
      await this.setYear(tx, u, fy, fy.rowVersion, { closeState: 'HARD', isOpen: false, isCurrent: false }, reason);
      if (fy.isCurrent) {
        const next = await this.checker.year(tx, tenantId, row.nextFyCode);
        await this.setYear(tx, u, next, next.rowVersion, { isCurrent: true }, `Year ${fy.code} closed`);
      }
      await this.audit.log({ tenantId, userId: u.userId, action: 'HARD_CLOSE', entity: DOC, entityId: id, before: { status: 'SOFT', lockedUntil: m.lockedUntil }, after: { status: 'HARD', fyCode: fy.code, amount, frozen, lockedUntil: ymd(lock) }, reason }, tx);
    }, LONG);
    return this.get(u, id);
  }

  /** Sends a soft-closed year back to open: the checker's reject (never the user who soft closed). */
  async reject(u: AuthUser, id: string, dto: YearCloseActDto) {
    return this.undo(u, id, dto.rowVersion, this.reason(dto, 'send back'), 'reject');
  }

  async reopen(u: AuthUser, id: string, dto: YearCloseActDto) {
    await this.load(this.prisma, u, id);
    await this.assertAdmin(u, id, 're-open');
    return this.undo(u, id, dto.rowVersion, this.reason(dto, 're-open'), 'reopen');
  }

  private async undo(u: AuthUser, id: string, rowVersion: number, reason: string, action: 'reject' | 'reopen') {
    const { tenantId } = u;
    const status = action === 'reject' ? 'REJECTED' : 'REOPENED';
    await this.prisma.$transaction(async (tx) => {
      const fy = await this.lockYear(tx, tenantId, (await this.load(tx, u, id)).fyCode);
      const row = await this.load(tx, u, id);
      if (!['SOFT', 'HARD'].includes(row.status)) await refuseAudited(this.audit, this.audited(u, id, 'STATUS_REFUSED', 'Already undone', { action }), fail('INVALID_STATUS', 'This close was already undone'));
      await this.assertState(u, fy, action, id);
      if (action === 'reject') await this.approvals.assertCanReject(u, { docType: DOC, docId: id, entryUserId: row.enteredBy });
      const later = await tx.financialYear.findFirst({ where: { tenantId, startDate: { gt: fy.startDate }, closeState: { not: 'OPEN' } }, orderBy: { startDate: 'asc' }, select: { code: true } });
      if (later) await refuseAudited(this.audit, this.audited(u, id, 'REOPEN_REFUSED', `Year ${later.code} is closed`), fail('LATER_YEAR_CLOSED', `Re-open ${later.code} first: its opening comes from this year`));
      const res = await tx.yearClose.updateMany({ where: { id, tenantId, rowVersion, status: row.status }, data: { status, reopenedBy: u.userId, reopenedAt: new Date(), reopenReason: reason, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.setYear(tx, u, fy, fy.rowVersion, { closeState: 'OPEN', isOpen: true }, reason);
      // The closing journals and the closing stock are reversed on their own dates, so the year is as it was before the close.
      const before = (await this.posting.mapping(tx, tenantId)).lockedUntil;
      let lock = before;
      await tx.ledgerMapping.updateMany({ where: { tenantId }, data: { lockedUntil: null } });
      if (row.status === 'HARD') {
        for (const b of await tx.yearCloseBranch.findMany({ where: { tenantId, yearCloseId: id, voucherId: { not: null } } })) {
          await this.posting.reverse(tx, u, b.voucherId!, `Year ${fy.code} re-opened: ${reason}`, fy.endDate);
          await tx.accVoucher.updateMany({ where: { id: b.voucherId!, tenantId }, data: { status: 'CN', reason: `Year re-opened: ${reason}`.slice(0, 500), ...versionBump(u) } });
        }
        // The lock date goes back to what it was before the close, but never into this year: else the year stays shut.
        const earlier = await tx.financialYear.findFirst({ where: { tenantId, closeState: 'HARD', endDate: { lt: fy.startDate } }, orderBy: { endDate: 'desc' }, select: { endDate: true } });
        lock = row.priorLockedUntil && row.priorLockedUntil < fy.endDate ? row.priorLockedUntil : earlier?.endDate ?? null;
      }
      await this.closing.cancelAll(tx, u, fy.code, `Year ${fy.code} ${action === 'reject' ? 'sent back' : 're-opened'}: ${reason}`);
      await tx.ledgerMapping.updateMany({ where: { tenantId }, data: { lockedUntil: lock, ...(row.status === 'HARD' ? versionBump(u) : {}) } });
      await this.audit.log({ tenantId, userId: u.userId, action: action === 'reject' ? 'REJECT' : 'REOPEN', entity: DOC, entityId: id, before: { status: row.status }, after: { status, fyCode: fy.code }, reason }, tx);
    }, LONG);
    return this.get(u, id);
  }
}
