import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  ACC_VOUCHER, claimCancelRefusal, claimLineAmount, claimLineRefusal, claimTotal, claimVoucherLines, EXPENSE_CLAIM_TYPES, EXPENSE_PARTY_DOC, EXPENSE_PAYMENT_STATES, EXPENSE_SERIES, EXPENSE_STATUS_LABEL,
  expenseLedgerRefusal, ExpenseClaimType, ExpenseStatus, paymentState, reportingHeadRefusal, tourRefusal, VENDOR_PARTY_TYPES,
} from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { refuseAudited } from '../common/refusal';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, paging } from '../common/list';
import { ExportColumn } from '../common/list-tools';
import { NumberingService } from '../numbering/numbering.service';
import { ApprovalService } from '../workflow/approval.service';
import { MasterApprovalService } from '../masters/master-approval';
import { PostingService } from '../accounts/posting.service';
import { FlowAction, refuseStatus, runFlow } from '../accounts/doc-flow';
import { assertInYear, dateRange, day, Db, fail, num, Tx, userNames, waitingFor, ymd } from '../service/ser-docs';
import type { ExpenseActDto, ExpenseClaimDto, ExpenseListQuery, UpdateExpenseClaimDto } from './expense.dto';

const INCLUDE = { user: { select: { id: true, fullName: true, reportsToId: true } }, payeeParty: { select: { id: true, code: true, name: true } }, tourAdvance: { select: { id: true, docNo: true, total: true, status: true } } } as const;

export interface ExpenseRow { id: string; docNo: string; docDate: Date; typeLabel: string; claimant: string; purpose: string; total: number; paymentLabel: string; statusLabel: string }

/**
 * Staff Expenses (5h, /expenses; 08; legacy Cash Voucher, Petrol Bill Entry, T.A. Bill Entry, Tour Advance): the claim of
 * the user who enters it. Each kind is its own permission resource, approved through the Approval Rules on the claim
 * total and only by the claimant's reporting head (or, with none, any approver); never by the claimant. Numbered from
 * the EXP series of the branch on saving. A cash voucher, petrol bill or T.A. bill is booked on approval (Dr each
 * expense head, Cr the employee's account in Party Master) and owed to the employee as a payable open item, which
 * Accounts pays with a vendor payment and its allocation; a tour advance is only an approval, paid by Accounts as an
 * advance and allocated to the T.A. bill that settles it. Visibility: your own claims, those of people reporting to you,
 * and every claim to a user who holds the kind's approve key. Branch and year scope; rowVersion; audited in the
 * transaction; refusals audited outside it.
 */
@Injectable()
export class ExpenseClaimService {
  constructor(
    private prisma: PrismaService, readonly audit: AuditService, private numbering: NumberingService, private approvals: ApprovalService, private masters: MasterApprovalService, private posting: PostingService,
  ) {}

  private docType = (type: ExpenseClaimType) => EXPENSE_CLAIM_TYPES[type].docType;
  private sees = (u: AuthUser, type: ExpenseClaimType) => u.permissions.includes(`${this.docType(type)}.approve`);

  /** The users who report to this one, directly or not (the reporting tree below them). */
  private async reports(db: Db, u: AuthUser): Promise<string[]> {
    const rows = await db.$queryRaw<{ id: string }[]>`
      WITH RECURSIVE tree AS (
        SELECT "id" FROM "sys_user" WHERE "reports_to_id" = ${u.userId}::uuid AND "tenant_id" = ${u.tenantId}::uuid
        UNION
        SELECT c."id" FROM "sys_user" c JOIN tree ON c."reports_to_id" = tree."id" WHERE c."tenant_id" = ${u.tenantId}::uuid
      )
      SELECT "id"::text AS "id" FROM tree`;
    return rows.map((r) => r.id);
  }

  private async where(db: Db, u: AuthUser, ctx: WorkContext, type: ExpenseClaimType, extra: Prisma.ExpenseClaimWhereInput = {}): Promise<Prisma.ExpenseClaimWhereInput> {
    const who = this.sees(u, type) ? {} : { userId: { in: [u.userId, ...(await this.reports(db, u))] } };
    return { tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, claimType: type, ...who, AND: [extra] };
  }

  private async listWhere(u: AuthUser, ctx: WorkContext, type: ExpenseClaimType, q: ExpenseListQuery) {
    const text = q.q?.trim();
    const has = { contains: text, mode: 'insensitive' as const };
    return this.where(this.prisma, u, ctx, type, {
      ...(q.status ? { status: q.status } : {}), ...(q.userId ? { userId: q.userId } : {}), ...(q.mine === 'true' ? { userId: u.userId } : {}), ...dateRange(q.from, q.to),
      ...(q.toApprove === 'true' ? { status: 'SB', userId: { not: u.userId }, user: { OR: [{ reportsToId: u.userId }, { reportsToId: null }] } } : {}),
      ...(text ? { OR: [{ docNo: has }, { purpose: has }, { user: { fullName: has } }, { remarks: has }, { lines: { some: { description: has } } }] } : {}),
    });
  }

  private async settled(db: Db, tenantId: string, ids: string[]) {
    const items = ids.length ? await db.openItem.findMany({ where: { tenantId, docType: EXPENSE_PARTY_DOC, docId: { in: ids }, status: { not: 'CANCELLED' } }, select: { id: true, docId: true, amount: true, settledAmount: true } }) : [];
    return (id: string) => items.find((i) => i.docId === id) ?? null;
  }

  async list(u: AuthUser, ctx: WorkContext, type: ExpenseClaimType, q: ExpenseListQuery) {
    const p = paging(q);
    const where = await this.listWhere(u, ctx, type, q);
    const [items, total] = await Promise.all([
      this.prisma.expenseClaim.findMany({ where, orderBy: [{ docDate: 'desc' }, { docNo: 'desc' }], take: p.take, skip: p.skip, include: INCLUDE }), this.prisma.expenseClaim.count({ where }),
    ]);
    const open = await this.settled(this.prisma, u.tenantId, items.map((r) => r.id));
    return listPage(items.map((r) => ({ ...r, paid: num(open(r.id)?.settledAmount), paymentState: type === 'TOUR_ADVANCE' || r.status !== 'AU' ? null : paymentState(num(r.total), num(open(r.id)?.settledAmount)) })), total, p);
  }

  async exportRows(u: AuthUser, ctx: WorkContext, type: ExpenseClaimType, q: ExpenseListQuery, take: number): Promise<ExpenseRow[]> {
    const rows = await this.prisma.expenseClaim.findMany({ where: await this.listWhere(u, ctx, type, q), orderBy: [{ docDate: 'desc' }, { docNo: 'desc' }], take, include: INCLUDE });
    const open = await this.settled(this.prisma, u.tenantId, rows.map((r) => r.id));
    return rows.map((r) => ({
      id: r.id, docNo: r.docNo, docDate: r.docDate, typeLabel: EXPENSE_CLAIM_TYPES[type].label, claimant: r.user.fullName, purpose: r.purpose, total: num(r.total),
      paymentLabel: r.status === 'AU' && type !== 'TOUR_ADVANCE' ? EXPENSE_PAYMENT_STATES[paymentState(num(r.total), num(open(r.id)?.settledAmount))] : '', statusLabel: EXPENSE_STATUS_LABEL[r.status as ExpenseStatus],
    }));
  }
  columns(): ExportColumn<ExpenseRow>[] {
    return [{ header: 'Number', field: 'docNo' }, { header: 'Date', field: 'docDate' }, { header: 'Type', field: 'typeLabel' }, { header: 'Claimant', field: 'claimant' }, { header: 'Purpose', field: 'purpose' }, { header: 'Total', field: 'total' }, { header: 'Payment', field: 'paymentLabel' }, { header: 'Status', field: 'statusLabel' }];
  }

  private async load(db: Db, u: AuthUser, ctx: WorkContext, type: ExpenseClaimType, id: string) {
    const row = await db.expenseClaim.findFirst({ where: await this.where(db, u, ctx, type, { id }), include: { lines: { orderBy: { seq: 'asc' } }, user: { select: { id: true, fullName: true, reportsToId: true } } } });
    if (!row) throw new NotFoundException(`${EXPENSE_CLAIM_TYPES[type].label} not found`);
    return row;
  }

  async get(u: AuthUser, ctx: WorkContext, type: ExpenseClaimType, id: string, db: Db = this.prisma) {
    await this.load(db, u, ctx, type, id);
    const row = await db.expenseClaim.findUniqueOrThrow({
      where: { tenantId: u.tenantId, id }, include: { ...INCLUDE, branch: { select: { code: true, name: true } }, lines: { orderBy: { seq: 'asc' }, include: { ledger: { select: { id: true, code: true, name: true } } } }, advanceBills: { where: { status: { not: 'CN' } }, select: { id: true, docNo: true, status: true, total: true } } },
    });
    const item = (await this.settled(db, u.tenantId, [id]))(id);
    const postings = row.voucherId ? await db.ledgerEntry.findMany({ where: { tenantId: u.tenantId, voucherId: row.voucherId }, orderBy: { seq: 'asc' }, include: { ledger: { select: { code: true, name: true } } } }) : [];
    const name = await userNames(db, u.tenantId, [row.enteredBy, row.authBy]);
    const head = row.user.reportsToId ? (await userNames(db, u.tenantId, [row.user.reportsToId]))(row.user.reportsToId) : null;
    return {
      ...row, enteredByName: name(row.enteredBy), authByName: name(row.authBy), reportingHeadName: head, mine: row.userId === u.userId,
      waitingFor: row.status === 'SB' ? (head ? `${head}, the reporting head` : await waitingFor(this.approvals, db, u.tenantId, this.docType(type), row, num(row.total))) : null,
      owed: item ? { amount: num(item.amount), paid: num(item.settledAmount), state: paymentState(num(item.amount), num(item.settledAmount)) } : null,
      postings: postings.map((e) => ({ id: e.id, txnDate: e.txnDate, ledgerCode: e.ledger.code, ledgerName: e.ledger.name, debit: e.debit, credit: e.credit, reversal: !!e.reversesId })),
    };
  }

  /** The posting control ledgers that are never an expense head (as on a vendor bill). */
  private async reserved(db: Db, tenantId: string): Promise<string[]> {
    const m = await this.posting.mapping(db, tenantId);
    return [
      m.salesLedgerId, m.cgstLedgerId, m.sgstLedgerId, m.igstLedgerId, m.roundOffLedgerId, m.receivableLedgerId, m.purchaseLedgerId, m.cgstInLedgerId, m.sgstInLedgerId, m.igstInLedgerId, m.payableLedgerId,
      m.tdsPayableLedgerId, m.openingSuspenseLedgerId, ...m.bankLedgerIds, ...m.cashLedgerIds,
    ].filter((x): x is string => !!x);
  }

  /**
   * Checks a claim and works out its lines: the date in the year; the employee's account (an approved vendor party);
   * the tour; each line's money and its expense head (an approved expense or asset ledger, not a party's or a control
   * ledger); a T.A. bill's tour advance (approved, the claimant's own, not settled by another live bill).
   */
  private async prepare(tx: Tx, u: AuthUser, ctx: WorkContext, type: ExpenseClaimType, dto: ExpenseClaimDto, exceptId?: string, claimantId = u.userId) {
    const { tenantId } = u;
    const docDate = await assertInYear(tx, tenantId, ctx.fyCode, dto.docDate);
    await this.masters.assertUsable(tx, 'party', tenantId, dto.payeePartyId);
    const party = await tx.party.findFirstOrThrow({ where: { id: dto.payeePartyId, tenantId }, select: { type: true, name: true } });
    if (!(VENDOR_PARTY_TYPES as readonly string[]).includes(party.type)) throw fail('PAYEE_NOT_VENDOR', `${party.name} is not a vendor party: Accounts pays the claim to the employee's vendor account in Party Master`, 'payeePartyId');
    const tourWhy = tourRefusal(type, dto.docDate, dto.tourFrom, dto.tourTo);
    if (tourWhy) throw fail('TOUR_INVALID', tourWhy, 'tourFrom');
    if (type !== 'TA' && dto.tourAdvanceId) throw fail('ADVANCE_NOT_ALLOWED', 'Only a T.A. bill names a tour advance', 'tourAdvanceId');
    if (type !== 'PETROL' && dto.vehicleNo?.trim()) throw fail('VEHICLE_NOT_ALLOWED', 'Only a petrol bill has a vehicle number', 'vehicleNo');
    if (dto.tourAdvanceId) {
      const adv = await tx.expenseClaim.findFirst({ where: { id: dto.tourAdvanceId, tenantId, claimType: 'TOUR_ADVANCE', userId: claimantId, status: 'AU' }, select: { docNo: true, payeePartyId: true } });
      if (!adv) throw fail('ADVANCE_NOT_FOUND', 'Choose one of your own approved tour advances', 'tourAdvanceId');
      if (adv.payeePartyId !== dto.payeePartyId) throw fail('ADVANCE_OTHER_PAYEE', `Tour advance ${adv.docNo} is paid to another account`, 'tourAdvanceId');
      const other = await tx.expenseClaim.findFirst({ where: { tenantId, tourAdvanceId: dto.tourAdvanceId, status: { in: ['DR', 'SB', 'AU'] }, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { docNo: true } });
      if (other) throw fail('ADVANCE_SETTLED', `Tour advance ${adv.docNo} is settled by ${other.docNo}`, 'tourAdvanceId');
    }
    const reserved = await this.reserved(tx, tenantId);
    const lines: Omit<Prisma.ExpenseClaimLineCreateManyInput, 'docId'>[] = [];
    for (const [i, l] of dto.lines.entries()) {
      const bad = claimLineRefusal(type, l, dto.docDate, i);
      if (bad) throw fail(bad.code, bad.message, bad.field);
      if (l.ledgerId) {
        await this.masters.assertUsable(tx, 'ledger', tenantId, l.ledgerId);
        const ledger = await tx.ledger.findFirstOrThrow({ where: { id: l.ledgerId, tenantId }, select: { id: true, group: true, partyId: true } });
        const why = expenseLedgerRefusal(ledger, reserved, i);
        if (why) throw fail(why.code, why.message, why.field);
      }
      const m = claimLineAmount(type, l);
      lines.push({
        tenantId, seq: i + 1, lineDate: l.lineDate ? day(l.lineDate) : null, description: l.description.trim(), ledgerId: l.ledgerId ?? null, fromPlace: l.fromPlace?.trim() || null, toPlace: l.toPlace?.trim() || null,
        mode: l.mode ?? null, ...m, remarks: l.remarks?.trim() || null, createdBy: u.userId, updatedBy: u.userId,
      });
    }
    const header = {
      docDate, claimType: type, payeePartyId: dto.payeePartyId, purpose: dto.purpose.trim(), tourFrom: dto.tourFrom ? day(dto.tourFrom) : null, tourTo: dto.tourTo ? day(dto.tourTo) : null,
      vehicleNo: dto.vehicleNo?.trim().toUpperCase() || null, tourAdvanceId: dto.tourAdvanceId ?? null, remarks: dto.remarks?.trim() || null, total: claimTotal(lines.map((l) => ({ amount: num(l.amount) }))),
    };
    return { header, lines };
  }

  /** Saved as a draft by the user for themselves, numbered from the EXP series of the branch in the same transaction. */
  create(u: AuthUser, ctx: WorkContext, type: ExpenseClaimType, dto: ExpenseClaimDto) {
    return this.prisma.$transaction(async (tx) => {
      const { header, lines } = await this.prepare(tx, u, ctx, type, dto);
      const docNo = await this.numbering.next({ tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode }, EXPENSE_SERIES, tx);
      const row = await tx.expenseClaim.create({ data: { ...header, tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, docNo, userId: u.userId, enteredBy: u.userId, createdBy: u.userId, updatedBy: u.userId } });
      await tx.expenseClaimLine.createMany({ data: lines.map((l) => ({ ...l, docId: row.id })) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: this.docType(type), entityId: row.id, after: { docNo, ...header, lines } }, tx);
      return this.get(u, ctx, type, row.id, tx);
    });
  }

  /** Only the claimant edits, submits or withdraws a claim of their own. */
  private async ownerOnly(u: AuthUser, type: ExpenseClaimType, row: { id: string; userId: string; status: string }, action: string) {
    if (row.userId === u.userId) return;
    await refuseAudited(this.audit, { tenantId: u.tenantId, userId: u.userId, action: 'STATUS_REFUSED', entity: this.docType(type), entityId: row.id, before: { status: row.status }, after: { action }, reason: `only the claimant may ${action} the claim` },
      new ForbiddenException({ code: 'NOT_YOUR_CLAIM', message: `Only the person who made the claim may ${action} it` }));
  }

  /** Changes a draft or rejected claim of one's own (back to draft). */
  update(u: AuthUser, ctx: WorkContext, type: ExpenseClaimType, id: string, { rowVersion, ...dto }: UpdateExpenseClaimDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, type, id);
      await this.ownerOnly(u, type, before, 'change');
      await refuseStatus(this.audit, u, this.docType(type), EXPENSE_CLAIM_TYPES[type].label, before, 'edit');
      const { header, lines } = await this.prepare(tx, u, ctx, type, dto, id);
      const res = await tx.expenseClaim.updateMany({ where: { id, tenantId: u.tenantId, rowVersion, status: before.status }, data: { ...header, status: 'DR', approvalStep: null, approverIds: [], ...versionBump(u) } });
      assertVersionMatched(res.count);
      await tx.expenseClaimLine.deleteMany({ where: { docId: id } });
      await tx.expenseClaimLine.createMany({ data: lines.map((l) => ({ ...l, docId: id })) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: this.docType(type), entityId: id, before, after: { ...header, lines } }, tx);
      return this.get(u, ctx, type, id, tx);
    });
  }

  /** Submit (the claimant); approve and reject (the reporting head, never the claimant); cancel (the claimant, or an approver; an approved one is reversed). */
  act(u: AuthUser, ctx: WorkContext, type: ExpenseClaimType, id: string, action: FlowAction, dto: ExpenseActDto) {
    const docType = this.docType(type);
    const label = EXPENSE_CLAIM_TYPES[type].label;
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, type, id);
      if (action === 'submit') await this.ownerOnly(u, type, before, 'submit');
      if (action === 'cancel' && before.userId !== u.userId && !this.sees(u, type)) await this.ownerOnly(u, type, before, 'cancel');
      // The maker-checker refusal comes first for the claimant; anyone else must be the claimant's reporting head.
      if ((action === 'approve' || action === 'reject') && before.userId !== u.userId) {
        const why = reportingHeadRefusal({ reportsToId: before.user.reportsToId, name: before.user.fullName }, u.userId, action);
        if (why) await refuseAudited(this.audit, { tenantId: u.tenantId, userId: u.userId, action: action === 'approve' ? 'APPROVE_REFUSED' : 'REJECT_REFUSED', entity: docType, entityId: id, reason: why }, new ForbiddenException({ code: 'NOT_REPORTING_HEAD', message: why }));
      }
      await runFlow(tx, this.audit, this.approvals, u, before, action, dto, {
        docType, label, amount: (r) => r.total.toFixed(2), update: (t, where, data) => t.expenseClaim.updateMany({ where, data }),
        // The same checks again: a ledger or the employee's account may have changed since the save. The tour advance is
        // the claimant's own (r.userId), not the approver's who is running this check.
        check: async (t, r) => {
          await this.prepare(t, u, ctx, type, {
            docDate: ymd(r.docDate), payeePartyId: r.payeePartyId, purpose: r.purpose, tourFrom: r.tourFrom && ymd(r.tourFrom), tourTo: r.tourTo && ymd(r.tourTo), vehicleNo: r.vehicleNo ?? undefined, tourAdvanceId: r.tourAdvanceId,
            lines: r.lines.map((l) => ({
              lineDate: l.lineDate && ymd(l.lineDate), description: l.description, ledgerId: l.ledgerId, mode: l.mode ?? undefined, ...(type === 'PETROL' ? { km: num(l.qty), ratePerKm: num(l.rate) } : { amount: num(l.amount) }),
            })),
          }, r.id, r.userId);
        },
        post: async (t, r) => (type === 'TOUR_ADVANCE' ? {} : this.book(t, u, r)),
        cancelPosted: async (t, r, reason) => this.reverse(t, u, r, reason),
      });
      return this.get(u, ctx, type, id, tx);
    });
  }

  /** The approval of a claim: Dr the expense heads, Cr the employee's account, and what is owed as a payable open item. */
  private async book(tx: Tx, u: AuthUser, r: Prisma.ExpenseClaimGetPayload<{ include: { lines: true } }>) {
    await this.posting.assertOpenPeriod(tx, u.tenantId, r.fyCode, r.docDate);
    const party = await this.posting.partyLedger(tx, u.tenantId, u.userId, r.payeePartyId);
    const v = await this.posting.post(tx, u, {
      voucherCode: ACC_VOUCHER.JOURNAL, branchId: r.branchId, fyCode: r.fyCode, docDate: r.docDate, docNo: r.docNo, sourceType: EXPENSE_PARTY_DOC, sourceId: r.id, partyId: r.payeePartyId,
      narration: `${EXPENSE_CLAIM_TYPES[r.claimType as ExpenseClaimType].label} ${r.docNo}: ${r.purpose}`.slice(0, 500), lines: claimVoucherLines(r.lines.map((l) => ({ ledgerId: l.ledgerId!, amount: num(l.amount) })), party), enteredBy: r.enteredBy, authBy: u.userId,
    });
    const item = await tx.openItem.create({
      data: { tenantId: u.tenantId, branchId: r.branchId, fyCode: r.fyCode, side: 'P', partyId: r.payeePartyId, ledgerId: party, docType: EXPENSE_PARTY_DOC, docId: r.id, docNo: r.docNo, docDate: r.docDate, dueDate: day(ymd(new Date())), voucherId: v.id, amount: r.total, createdBy: u.userId, updatedBy: u.userId },
    });
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: 'acc.open_item', entityId: item.id, after: { side: 'P', docType: EXPENSE_PARTY_DOC, docNo: r.docNo, amount: r.total } }, tx);
    return { voucherId: v.id };
  }

  /** Cancel of an approved claim: refused once Accounts has paid any of it; the voucher is reversed and the open item cancelled. */
  private async reverse(tx: Tx, u: AuthUser, r: Prisma.ExpenseClaimGetPayload<{ include: { lines: true } }>, reason: string) {
    if (r.claimType === 'TOUR_ADVANCE') {
      const bill = await tx.expenseClaim.findFirst({ where: { tenantId: u.tenantId, tourAdvanceId: r.id, status: { in: ['DR', 'SB', 'AU'] } }, select: { docNo: true } });
      if (bill) throw fail('ADVANCE_SETTLED', `T.A. bill ${bill.docNo} settles this advance: cancel the bill first`);
      return;
    }
    const item = await tx.openItem.findFirst({ where: { tenantId: u.tenantId, docType: EXPENSE_PARTY_DOC, docId: r.id } });
    const why = claimCancelRefusal(r.status, item ? num(item.settledAmount) : 0);
    if (why || (item && (await tx.allocation.count({ where: { openItemId: item.id, status: { in: ['ACTIVE', 'PLANNED'] } } })))) throw fail('CLAIM_PAID', why ?? 'Accounts has set a payment against this claim: cancel it first');
    if (r.voucherId) {
      await this.posting.reverse(tx, u, r.voucherId, `Claim ${r.docNo} cancelled: ${reason}`);
      await tx.accVoucher.update({ where: { tenantId: u.tenantId, id: r.voucherId }, data: { status: 'CN', reason: reason.slice(0, 500), updatedBy: u.userId, rowVersion: { increment: 1 } } });
    }
    if (item) await tx.openItem.update({ where: { tenantId: u.tenantId, id: item.id }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: reason.slice(0, 500), updatedBy: u.userId, rowVersion: { increment: 1 } } });
  }

  /** Claim types the user may open, for the page's tabs. */
  types(u: AuthUser) { return (Object.keys(EXPENSE_CLAIM_TYPES) as ExpenseClaimType[]).filter((t) => u.permissions.includes(`${this.docType(t)}.view`)); }

  /** The employee's own approved tour advances not yet settled by a T.A. bill, for the T.A. form. */
  async openAdvances(u: AuthUser, ctx: WorkContext) {
    const rows = await this.prisma.expenseClaim.findMany({
      where: { tenantId: u.tenantId, branchId: ctx.branchId, claimType: 'TOUR_ADVANCE', userId: u.userId, status: 'AU', advanceBills: { none: { status: { in: ['DR', 'SB', 'AU'] } } } },
      orderBy: { docDate: 'desc' }, select: { id: true, docNo: true, docDate: true, total: true, purpose: true, payeePartyId: true }, take: 50,
    });
    return { items: rows, total: rows.length };
  }

}
