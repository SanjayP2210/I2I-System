import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ACC_DOC_STATUS_LABEL, ACC_VOUCHER, AccDocStatus, OPENING_DOC, openingRefusal, openingVoucherLines, OpenItemSide } from '@erp/shared';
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
import { FlowAction, refuseStatus, runFlow } from './doc-flow';
import type { OpeningDto, OpeningListQuery } from './payables.dto';
import { readRows } from '../import/sheet-reader';
import { OPENING_FIELD } from './reports.service';

/** The lines of a file by kind and its totals; the suspense is debit minus credit (it goes to the opening suspense ledger). */
export interface OpeningImportBreakdown { ledgerLines: number; customerLines: number; vendorLines: number; totalDebit: number; totalCredit: number; suspense: number }
export interface OpeningBalanceImportReport {
  dryRun: boolean; total: number; valid: number; errors: { row: number; message: string }[]; created: number; docId: string | null;
  branchId: string; fyCode: string; breakdown: OpeningImportBreakdown;
}
class DryRunRollback extends Error {}

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
const DOC = OPENING_DOC.docType;
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Opening Balances (12 Accounts 8.3): the ledger balances a branch starts a financial year with, and the customers'
 * and vendors' open bills (each its own line: number, date, due date). One live entry per branch and year. The lines
 * need not balance: the difference goes to the opening suspense ledger (Ledger Mapping). A party line uses the party's
 * own ledger; a customer's is a debit (it owes us), a vendor's a credit (we owe it). Draft, submit, approve (Approval
 * Rules, maker-checker): the last approval numbers it (OPB series), posts it on the year's first day and makes an open
 * item for each party line (receivable or payable), so receipts and payments settle them. Once approved it is locked:
 * a database trigger refuses any change to the entry or its lines. Branch and year scope; rowVersion; audited.
 */
@Injectable()
export class OpeningService {
  constructor(
    private prisma: PrismaService, private audit: AuditService, private numbering: NumberingService, private approvals: ApprovalService,
    private masters: MasterApprovalService, private posting: PostingService,
  ) {}

  private where(u: AuthUser, ctx: WorkContext, extra: Prisma.OpeningBalanceWhereInput = {}): Prisma.OpeningBalanceWhereInput {
    return { tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, ...extra };
  }

  async list(u: AuthUser, ctx: WorkContext, q: OpeningListQuery) {
    const p = paging(q);
    const where = this.where(u, ctx, q.status ? { status: q.status } : {});
    const [items, total] = await Promise.all([
      this.prisma.openingBalance.findMany({ where, include: { _count: { select: { lines: true } } }, orderBy: { createdAt: 'desc' }, take: p.take, skip: p.skip }),
      this.prisma.openingBalance.count({ where }),
    ]);
    return listPage(items.map(({ _count, ...r }) => ({ ...r, lineCount: _count.lines })), total, p);
  }

  /** The lines of the working branch and year's entries, flat (the legacy list: date, ledger, Dr, Cr), for export. */
  readonly exportColumns: ExportColumn<Record<string, any>>[] = [
    { header: 'Number', field: 'docNo' }, { header: 'Date', field: 'docDate' }, { header: 'Status', field: 'status', value: (r) => ACC_DOC_STATUS_LABEL[r.status as AccDocStatus] ?? r.status },
    { header: 'Ledger code', field: 'ledgerCode' }, { header: 'Ledger', field: 'ledgerName' }, { header: 'Group', field: 'group' }, { header: 'Party', field: 'partyName' },
    { header: 'Bill no', field: 'refNo' }, { header: 'Bill date', field: 'refDate' }, { header: 'Due', field: 'dueDate' }, { header: 'Dr', field: 'debit' }, { header: 'Cr', field: 'credit' },
  ];
  async exportRows(u: AuthUser, ctx: WorkContext, q: OpeningListQuery, take: number) {
    const lines = await this.prisma.openingBalanceLine.findMany({
      where: { opening: this.where(u, ctx, q.status ? { status: q.status } : {}) },
      include: { opening: { select: { docNo: true, docDate: true, status: true } }, ledger: { select: { code: true, name: true, group: true } }, party: { select: { name: true } } },
      orderBy: [{ opening: { createdAt: 'desc' } }, { seq: 'asc' }], take,
    });
    return lines.map((l) => ({
      docNo: l.opening.docNo, docDate: ymd(l.opening.docDate), status: l.opening.status, ledgerCode: l.ledger.code, ledgerName: l.ledger.name, group: l.ledger.group, partyName: l.party?.name ?? '',
      refNo: l.refNo ?? '', refDate: l.refDate ? ymd(l.refDate) : '', dueDate: l.dueDate ? ymd(l.dueDate) : '', debit: num(l.debit), credit: num(l.credit),
    }));
  }

  async load(db: Db, u: AuthUser, ctx: WorkContext, id: string) {
    const row = await db.openingBalance.findFirst({ where: { id, ...this.where(u, ctx) } });
    if (!row) throw new NotFoundException('Opening balance not found');
    return row;
  }

  async get(u: AuthUser, ctx: WorkContext, id: string, db: Db = this.prisma) {
    await this.load(db, u, ctx, id);
    const row = await db.openingBalance.findFirstOrThrow({
      where: { id, ...this.where(u, ctx) },
      include: { lines: { orderBy: { seq: 'asc' }, include: { ledger: { select: { id: true, code: true, name: true, group: true } }, party: { select: { id: true, code: true, name: true, type: true } } } } },
    });
    const ids = [row.enteredBy, row.authBy].filter(Boolean) as string[];
    const users = ids.length ? await db.user.findMany({ where: { tenantId: u.tenantId, id: { in: ids } }, select: { id: true, fullName: true } }) : [];
    const name = (uid: string | null) => users.find((x) => x.id === uid)?.fullName ?? null;
    const m = await this.posting.mapping(db, u.tenantId);
    const suspense = m.openingSuspenseLedgerId ? await db.ledger.findFirst({ where: { tenantId: u.tenantId, id: m.openingSuspenseLedgerId }, select: { id: true, code: true, name: true } }) : null;
    return { ...row, locked: row.status === 'AU', suspenseLedger: suspense, enteredByName: name(row.enteredBy), authByName: name(row.authBy) };
  }

  /** The year's first day: the date every opening balance is posted on. */
  private async yearStart(db: Db, tenantId: string, fyCode: string) {
    const fy = await db.financialYear.findFirst({ where: { tenantId, code: fyCode } });
    if (!fy) throw new NotFoundException('Financial year not found');
    return fy.startDate;
  }

  /**
   * 6a: opening balances are typed once, at go-live. After a year was closed the next year's opening is derived from the
   * rows of the years before it, so an entry would count twice (OPENING_DERIVED).
   */
  private async assertNotDerived(tx: Tx, tenantId: string, ctx: WorkContext, yearStart: Date) {
    if (!ctx.carriedFy?.length) return;
    const earlier = await tx.ledgerEntry.findFirst({ where: { tenantId, branchId: ctx.branchId, txnDate: { lt: yearStart } }, select: { id: true } });
    if (earlier) throw fail('OPENING_DERIVED', `The opening balances of ${ctx.fyCode} come from the closing of the year before: nothing is typed`);
  }

  private async prepare(tx: Tx, u: AuthUser, ctx: WorkContext, dto: OpeningDto) {
    const { tenantId } = u;
    const docDate = await this.yearStart(tx, tenantId, ctx.fyCode);
    await this.assertNotDerived(tx, tenantId, ctx, docDate);
    const lines = [];
    const checks = [];
    for (const [i, l] of dto.lines.entries()) {
      let ledgerId = l.ledgerId;
      let side: OpenItemSide | null = null;
      if (l.partyId) {
        await this.masters.assertUsable(tx, 'party', tenantId, l.partyId);
        const p = await tx.party.findFirstOrThrow({ where: { id: l.partyId, tenantId }, select: { type: true } });
        // A party's open bill sits on its own ledger; BOTH takes the side of the amount.
        ledgerId = await this.posting.partyLedger(tx, tenantId, u.userId, l.partyId);
        side = p.type === 'CUSTOMER' ? 'R' : p.type === 'VENDOR' ? 'P' : l.debit > 0 ? 'R' : 'P';
        if (!l.refNo?.trim()) throw fail('OPENING_REF_REQUIRED', `Line ${i + 1}: give the open bill's number`, `lines.${i}.refNo`);
      } else {
        await this.masters.assertUsable(tx, 'ledger', tenantId, ledgerId);
        if (await tx.ledger.count({ where: { id: ledgerId, partyId: { not: null } } })) throw fail('OPENING_PARTY_LEDGER', `Line ${i + 1}: a party's ledger takes its open bills: choose the party and give each bill`, `lines.${i}.ledgerId`);
      }
      checks.push({ ledgerId, debit: l.debit, credit: l.credit, partySide: side });
      const refDate = l.refDate ? day(l.refDate) : l.partyId ? docDate : null;
      const dueDate = l.dueDate ? day(l.dueDate) : refDate;
      if (refDate && dueDate && ymd(dueDate) < ymd(refDate)) throw fail('INVALID_DATES', `Line ${i + 1}: the due date cannot be before the bill date`, `lines.${i}.dueDate`);
      lines.push({
        tenantId, seq: i + 1, ledgerId, partyId: l.partyId ?? null, refNo: l.refNo?.trim() || null, refDate, dueDate, debit: l.debit, credit: l.credit,
        remarks: l.remarks?.trim() || null, createdBy: u.userId, updatedBy: u.userId,
      });
    }
    const why = openingRefusal(checks);
    if (why) throw fail(why.code, why.message, why.field);
    const totalDebit = r2(lines.reduce((s, l) => s + l.debit, 0));
    const totalCredit = r2(lines.reduce((s, l) => s + l.credit, 0));
    return { data: { docDate, totalDebit, totalCredit, suspense: r2(totalDebit - totalCredit), remarks: dto.remarks?.trim() || null }, lines, sides: checks.map((c) => c.partySide) };
  }

  /**
   * Excel or CSV import (columns: ledger, party, refno, refdate, duedate, debit, credit, remarks; codes as in the masters).
   * Every row is checked on its own; then the whole entry is prepared exactly as a typed one (and rolled back on a dry
   * run). All or nothing: one row error refuses the file, and the entry is saved as a draft of the branch and year.
   */
  async importSheet(u: AuthUser, ctx: WorkContext, buf: Buffer, dryRun: boolean): Promise<OpeningBalanceImportReport> {
    const { tenantId } = u;
    // 01_DECISIONS #32: a role that may not see opening balances may not load them from a file either (refusal audited, outside any transaction).
    if (u.hiddenFields.includes(OPENING_FIELD)) {
      await this.audit.log({ tenantId, userId: u.userId, action: 'IMPORT_REFUSED', entity: DOC, after: { reason: 'FIELD_HIDDEN', field: OPENING_FIELD } });
      throw new ForbiddenException({ code: 'FIELD_HIDDEN', message: 'Your role does not show opening balances, so it cannot import them' });
    }
    const rows = await readRows(buf);
    const uniq = (k: string) => [...new Set(rows.map((r) => (r[k] ?? '').trim()).filter(Boolean))];
    const [ledgers, parties] = await Promise.all([
      this.prisma.ledger.findMany({ where: { tenantId, code: { in: uniq('ledger'), mode: 'insensitive' } }, select: { id: true, code: true } }),
      this.prisma.party.findMany({ where: { tenantId, code: { in: uniq('party'), mode: 'insensitive' } }, select: { id: true, code: true, type: true } }),
    ]);
    const find = <T extends { code: string }>(list: T[], code: string) => list.find((x) => x.code.toLowerCase() === code.trim().toLowerCase());
    const errors: { row: number; message: string }[] = [];
    const lines: OpeningDto['lines'] = [];
    const kinds: ('L' | 'C' | 'V')[] = [];
    const money = (v: string | undefined) => { const t = (v ?? '').replace(/,/g, '').trim(); return t === '' ? 0 : /^[0-9]+(\.[0-9]{1,2})?$/.test(t) ? Number(t) : NaN; };
    const dateOf = (v: string | undefined) => (v ? (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null) : undefined);
    for (const [i, r] of rows.entries()) {
      const row = i + 2;
      const bad = (message: string) => errors.push({ row, message });
      const ledger = find(ledgers, r.ledger ?? '');
      const party = r.party ? find(parties, r.party) : undefined;
      const debit = money(r.debit), credit = money(r.credit);
      const refDate = dateOf(r.refdate), dueDate = dateOf(r.duedate);
      if (!r.ledger) { bad('ledger is required'); continue; }
      if (!ledger) { bad(`Ledger "${r.ledger}" not found: use a ledger code of Ledgers`); continue; }
      if (r.party && !party) { bad(`Party "${r.party}" not found: use a party code of Parties`); continue; }
      if (Number.isNaN(debit) || Number.isNaN(credit)) { bad('debit and credit must be numbers with at most 2 decimals'); continue; }
      if (!(debit > 0) && !(credit > 0)) { bad('one of debit and credit must be above zero'); continue; }
      if (debit > 0 && credit > 0) { bad('a line is either a debit or a credit, not both'); continue; }
      if (refDate === null || dueDate === null) { bad('dates are written YYYY-MM-DD'); continue; }
      kinds.push(!party ? 'L' : party.type === 'VENDOR' || (party.type !== 'CUSTOMER' && credit > 0) ? 'V' : 'C');
      lines.push({ ledgerId: ledger.id, ...(party ? { partyId: party.id } : {}), ...(r.refno ? { refNo: r.refno } : {}), ...(refDate ? { refDate } : {}), ...(dueDate ? { dueDate } : {}), debit, credit, ...(r.remarks ? { remarks: r.remarks } : {}) });
    }
    if (!rows.length) errors.push({ row: 1, message: 'The file has no data rows' });
    // The entry as a whole (one live entry per branch and year, the year not closed, a party line on a party's ledger).
    if (!errors.length) {
      try {
        await this.prisma.$transaction(async (tx) => {
          const live = await tx.openingBalance.findFirst({ where: this.where(u, ctx, { status: { not: 'CN' } }), select: { id: true } });
          if (live) throw fail('OPENING_EXISTS', 'This branch already has an opening balance entry for the year: change that one');
          await this.prepare(tx, u, ctx, { lines });
          throw new DryRunRollback();
        });
      } catch (e) {
        if (!(e instanceof DryRunRollback)) errors.push({ row: 0, message: e instanceof BadRequestException || e instanceof NotFoundException ? String((e.getResponse() as { message?: string }).message ?? e.message) : 'The entry is not valid' });
      }
    }
    if (!dryRun && errors.length) {
      await this.audit.log({ tenantId, userId: u.userId, action: 'IMPORT_REFUSED', entity: DOC, after: { rows: rows.length, errors: errors.length } });
      throw new BadRequestException({ code: 'IMPORT_HAS_ERRORS', message: `Nothing was imported: ${errors.length} problem(s). Correct them and upload the file again`, rows: errors });
    }
    let docId: string | null = null;
    if (!dryRun) {
      // The draft and the IMPORT audit row are written in one transaction: both or neither.
      docId = await this.prisma.$transaction(async (tx) => {
        const saved = await this.createIn(tx, u, ctx, { remarks: `Imported from file (${lines.length} lines)`, lines });
        await this.audit.log({ tenantId, userId: u.userId, action: 'IMPORT', entity: DOC, entityId: saved.id, after: { rows: rows.length, imported: lines.length } }, tx);
        return saved.id;
      });
    }
    const totalDebit = r2(lines.reduce((t, l) => t + l.debit, 0)), totalCredit = r2(lines.reduce((t, l) => t + l.credit, 0));
    const breakdown: OpeningImportBreakdown = {
      ledgerLines: kinds.filter((k) => k === 'L').length, customerLines: kinds.filter((k) => k === 'C').length, vendorLines: kinds.filter((k) => k === 'V').length,
      totalDebit, totalCredit, suspense: r2(totalDebit - totalCredit),
    };
    return { dryRun, total: rows.length, valid: errors.length ? 0 : lines.length, errors, created: docId ? lines.length : 0, docId, branchId: ctx.branchId, fyCode: ctx.fyCode, breakdown };
  }

  async create(u: AuthUser, ctx: WorkContext, dto: OpeningDto) {
    return this.prisma.$transaction((tx) => this.createIn(tx, u, ctx, dto));
  }

  /** One draft entry of the branch and year, with its CREATE audit row, inside the caller's transaction. */
  private async createIn(tx: Tx, u: AuthUser, ctx: WorkContext, dto: OpeningDto) {
    const live = await tx.openingBalance.findFirst({ where: this.where(u, ctx, { status: { not: 'CN' } }), select: { id: true } });
    if (live) throw fail('OPENING_EXISTS', 'This branch already has an opening balance entry for the year: change that one');
    const { data, lines } = await this.prepare(tx, u, ctx, dto);
    const row = await tx.openingBalance.create({ data: { ...data, tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, status: 'DR', enteredBy: u.userId, createdBy: u.userId, updatedBy: u.userId } });
    await tx.openingBalanceLine.createMany({ data: lines.map((l) => ({ ...l, openingId: row.id })) });
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: DOC, entityId: row.id, after: { ...data, lines: lines.length } }, tx);
    return this.get(u, ctx, row.id, tx);
  }

  async update(u: AuthUser, ctx: WorkContext, id: string, { rowVersion, ...dto }: OpeningDto & { rowVersion: number }) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await refuseStatus(this.audit, u, DOC, 'Opening balance', before, 'edit');
      const { data, lines } = await this.prepare(tx, u, ctx, dto);
      const res = await tx.openingBalance.updateMany({ where: { id, tenantId: u.tenantId, rowVersion, status: before.status }, data: { ...data, status: 'DR', approvalStep: null, approverIds: [], ...versionBump(u) } });
      assertVersionMatched(res.count);
      await tx.openingBalanceLine.deleteMany({ where: { openingId: id } });
      await tx.openingBalanceLine.createMany({ data: lines.map((l) => ({ ...l, openingId: id })) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: DOC, entityId: id, before, after: { ...data, status: 'DR', lines: lines.length } }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  async act(u: AuthUser, ctx: WorkContext, id: string, action: FlowAction, dto: { rowVersion: number; reason?: string }) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await runFlow(tx, this.audit, this.approvals, u, before, action, dto, {
        docType: DOC, label: 'Opening balance',
        update: (t, where, data) => t.openingBalance.updateMany({ where, data }),
        amount: (o) => o.totalDebit.toString(),
        post: async (t, o) => {
          await this.posting.assertOpenPeriod(t, u.tenantId, o.fyCode, o.docDate);
          const vt = await this.posting.voucherType(t, u.tenantId, ACC_VOUCHER.OPENING);
          const docNo = await this.numbering.next({ tenantId: u.tenantId, branchId: o.branchId, fyCode: o.fyCode }, vt.seriesCode ?? ACC_VOUCHER.OPENING, t);
          const lines = await t.openingBalanceLine.findMany({ where: { openingId: o.id }, orderBy: { seq: 'asc' }, include: { party: { select: { type: true } } } });
          const m = await this.posting.mapping(t, u.tenantId);
          const v = openingVoucherLines(lines.map((l) => ({ ledgerId: l.ledgerId, debit: num(l.debit), credit: num(l.credit) })), m.openingSuspenseLedgerId);
          if (v.missing.length) throw fail('LEDGER_MAPPING_MISSING', 'Set the opening suspense ledger on the Ledger Mapping page: the entry does not balance');
          const voucher = await this.posting.post(t, u, {
            voucherCode: ACC_VOUCHER.OPENING, branchId: o.branchId, fyCode: o.fyCode, docDate: o.docDate, docNo, sourceType: DOC, sourceId: o.id,
            narration: `Opening balances ${o.fyCode}`, lines: v.lines, enteredBy: o.enteredBy, authBy: u.userId,
          });
          // Each party line is an open bill: receivable for a debit, payable for a credit.
          for (const l of lines.filter((x) => x.partyId)) {
            const side: OpenItemSide = num(l.debit) > 0 ? 'R' : 'P';
            const item = await t.openItem.create({
              data: {
                tenantId: u.tenantId, branchId: o.branchId, fyCode: o.fyCode, side, partyId: l.partyId!, ledgerId: l.ledgerId, docType: DOC, docId: l.id, docNo: l.refNo ?? docNo,
                docDate: l.refDate ?? o.docDate, dueDate: l.dueDate ?? l.refDate ?? o.docDate, voucherId: voucher.id, amount: side === 'R' ? l.debit : l.credit, createdBy: u.userId, updatedBy: u.userId,
              },
            });
            await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: 'acc.open_item', entityId: item.id, after: { side, docType: DOC, docNo: item.docNo, amount: item.amount } }, t);
          }
          return { docNo, voucherId: voucher.id };
        },
        // Approved opening balances are locked: no cancel (cancelPosted not given). A draft may be cancelled.
      });
      return this.get(u, ctx, id, tx);
    });
  }
}
