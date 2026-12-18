import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AccVoucherCode, VoucherLineInput, voucherRefusal, voucherTotals } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { assertYearTakes } from '../common/year-scope';
import { PartyLedgerService } from '../masters/party-ledger';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
/** Who posts: the signed-in user, or the user an event names (the invoice's approver). */
export interface Poster { tenantId: string; userId: string }

export const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
export const ymd = (d: Date) => d.toISOString().slice(0, 10);
export const day = (d: string) => new Date(d.slice(0, 10));
export const fail = (code: string, message: string, field?: string) => new BadRequestException({ code, message, ...(field ? { fieldErrors: [{ field, message }] } : {}) });

export interface PostVoucherInput {
  voucherCode: AccVoucherCode;
  branchId: string; fyCode: string; docDate: Date;
  docNo: string;
  sourceType: string; sourceId: string;
  partyId?: string | null;
  narration?: string | null;
  refNo?: string | null;
  lines: (VoucherLineInput & { remarks?: string | null })[];
  /** The maker and the checker of the source document (they differ: maker-checker). */
  enteredBy: string | null; authBy: string | null;
}

/**
 * The accounting voucher engine (4a). Every posting is a balanced voucher (acc_voucher, acc_voucher_line) whose lines
 * are written to the append-only ledger (acc_ledger_entry) in the caller's transaction, with its audit row. A database
 * trigger refuses changes to posted rows and, at commit, any voucher whose rows do not balance. A correction or a
 * cancellation posts reversing rows. Postings are refused inside the books' locked period and outside the voucher's
 * financial year.
 */
@Injectable()
export class PostingService {
  constructor(private prisma: PrismaService, private audit: AuditService, private partyLedgers: PartyLedgerService) {}

  /** The company's ledger mapping (made with the company; an empty one when missing). */
  async mapping(db: Db, tenantId: string) {
    return (await db.ledgerMapping.findUnique({ where: { tenantId } }))
      ?? { tenantId, salesLedgerId: null, cgstLedgerId: null, sgstLedgerId: null, igstLedgerId: null, roundOffLedgerId: null, receivableLedgerId: null,
      purchaseLedgerId: null, cgstInLedgerId: null, sgstInLedgerId: null, igstInLedgerId: null, payableLedgerId: null, tdsPayableLedgerId: null, openingSuspenseLedgerId: null, reservesLedgerId: null, closingStockLedgerId: null, stockChangeLedgerId: null,
      bankLedgerIds: [] as string[], cashLedgerIds: [] as string[], lockedUntil: null as Date | null, rowVersion: 0 };
  }

  /** An accounting voucher type by code; refused when missing or inactive. */
  async voucherType(db: Db, tenantId: string, code: string) {
    const vt = await db.voucherType.findFirst({ where: { tenantId, code } });
    if (!vt) throw new NotFoundException({ code: 'VOUCHER_TYPE_NOT_FOUND', message: `Voucher type ${code} is not set up: add it on the Voucher Types page` });
    if (!vt.isActive) throw fail('VOUCHER_TYPE_INACTIVE', `Voucher type ${vt.name} (${code}) is inactive`);
    return vt;
  }

  /**
   * Period and year scope: the date must be inside the financial year and after the books' lock date (Ledger Mapping
   * page), and the year must take this kind of document (6a: a hard-closed year nothing, a soft-closed one adjustments
   * only). Codes DATE_OUTSIDE_YEAR, PERIOD_LOCKED, YEAR_HARD_CLOSED, YEAR_SOFT_CLOSED.
   */
  async assertOpenPeriod(db: Db, tenantId: string, fyCode: string, date: Date, field = 'docDate', docType = '') {
    const d = ymd(date);
    await assertYearTakes(db, tenantId, fyCode, date, docType, field);
    const fy = await db.financialYear.findFirst({ where: { tenantId, code: fyCode } });
    if (fy && (d < ymd(fy.startDate) || d > ymd(fy.endDate))) throw fail('DATE_OUTSIDE_YEAR', `The date must be in the financial year ${fy.code}`, field);
    const m = await this.mapping(db, tenantId);
    if (m.lockedUntil && d <= ymd(m.lockedUntil)) throw fail('PERIOD_LOCKED', `The books are locked up to ${ymd(m.lockedUntil)}: nothing is posted on or before that date`, field);
  }

  /** The party's ledger, made when missing (a customer approved before this slice). */
  async partyLedger(tx: Tx, tenantId: string, userId: string | null, partyId: string) {
    const id = await this.partyLedgers.ensure(tx, tenantId, userId, partyId);
    if (!id) throw fail('PARTY_LEDGER_MISSING', 'The party has no ledger: only an approved customer party is posted to');
    return id;
  }

  /** Writes the ledger rows of a voucher's lines (posted vouchers only), with the party of each party ledger. */
  async writeEntries(tx: Tx, u: Poster, voucherId: string, docType: string, narration?: string | null) {
    const v = await tx.accVoucher.findUniqueOrThrow({ where: { tenantId: u.tenantId, id: voucherId }, include: { lines: { orderBy: { seq: 'asc' }, include: { ledger: { select: { partyId: true } } } } } });
    const why = voucherRefusal(v.lines.map((l) => ({ ledgerId: l.ledgerId, debit: num(l.debit), credit: num(l.credit) })));
    if (why) throw fail(why.code, why.message, why.field);
    await tx.ledgerEntry.createMany({
      data: v.lines.map((l) => ({
        tenantId: u.tenantId, branchId: v.branchId, fyCode: v.fyCode, txnDate: v.docDate, voucherId: v.id, voucherLineId: l.id, voucherTypeId: v.voucherTypeId,
        docType, docId: v.sourceId ?? v.id, docNo: v.docNo, ledgerId: l.ledgerId, partyId: l.ledger.partyId ?? v.partyId ?? null,
        debit: l.debit, credit: l.credit, narration: (l.remarks ?? narration ?? v.narration ?? null)?.slice(0, 500) ?? null, createdBy: u.userId, updatedBy: u.userId,
      })),
    });
    await this.assertBalanced(tx);
    await this.audit.log({
      tenantId: u.tenantId, userId: u.userId, action: 'POST', entity: 'acc.ledger_entry', entityId: v.id,
      after: { docType, docNo: v.docNo, voucherTypeId: v.voucherTypeId, rows: v.lines.map((l) => ({ ledgerId: l.ledgerId, debit: l.debit, credit: l.credit })) },
    }, tx);
  }

  /**
   * Makes a posted voucher for a source document (a sales invoice, a receipt) and posts it. The lines must balance
   * (VOUCHER_NOT_BALANCED). One voucher per source (a second call returns the first).
   */
  async post(tx: Tx, u: Poster, i: PostVoucherInput) {
    const existing = await tx.accVoucher.findFirst({ where: { tenantId: u.tenantId, sourceType: i.sourceType, sourceId: i.sourceId } });
    if (existing) return existing;
    const why = voucherRefusal(i.lines);
    if (why) throw fail(why.code, why.message, why.field);
    await this.assertOpenPeriod(tx, u.tenantId, i.fyCode, i.docDate, 'docDate', i.sourceType);
    const vt = await this.voucherType(tx, u.tenantId, i.voucherCode);
    const t = voucherTotals(i.lines);
    const v = await tx.accVoucher.create({
      data: {
        tenantId: u.tenantId, branchId: i.branchId, fyCode: i.fyCode, voucherTypeId: vt.id, docNo: i.docNo, docDate: i.docDate, sourceType: i.sourceType, sourceId: i.sourceId,
        partyId: i.partyId ?? null, narration: i.narration ?? null, refNo: i.refNo ?? null, totalDebit: t.debit, totalCredit: t.credit, status: 'AU',
        enteredBy: i.enteredBy, authBy: i.authBy === i.enteredBy ? null : i.authBy, authAt: new Date(), createdBy: u.userId, updatedBy: u.userId,
        lines: { create: i.lines.map((l, k) => ({ tenantId: u.tenantId, seq: k + 1, ledgerId: l.ledgerId, debit: l.debit, credit: l.credit, remarks: l.remarks ?? null, createdBy: u.userId, updatedBy: u.userId })) },
      },
    });
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: 'acc.voucher', entityId: v.id, after: { voucher: vt.code, docNo: i.docNo, sourceType: i.sourceType, sourceId: i.sourceId, total: t.debit } }, tx);
    await this.writeEntries(tx, u, v.id, i.sourceType, i.narration);
    return v;
  }

  /**
   * Reverses every ledger row of a voucher that is not reversed yet: a new row with debit and credit swapped, dated
   * the reversal date (today by default; refused inside the locked period). The voucher's rows still balance.
   */
  async reverse(tx: Tx, u: Poster, voucherId: string, reason: string, txnDate = day(ymd(new Date()))) {
    const rows = await tx.ledgerEntry.findMany({ where: { tenantId: u.tenantId, voucherId, reversesId: null, reversedBy: { none: {} } }, orderBy: { seq: 'asc' } });
    if (!rows.length) return [];
    await assertYearTakes(tx, u.tenantId, rows[0].fyCode, txnDate, rows[0].docType);
    const m = await this.mapping(tx, u.tenantId);
    if (m.lockedUntil && ymd(txnDate) <= ymd(m.lockedUntil)) throw fail('PERIOD_LOCKED', `The books are locked up to ${ymd(m.lockedUntil)}: nothing is reversed on or before that date`);
    for (const r of rows) {
      await tx.ledgerEntry.create({
        data: {
          tenantId: r.tenantId, branchId: r.branchId, fyCode: r.fyCode, txnDate, voucherId: r.voucherId, voucherLineId: r.voucherLineId, voucherTypeId: r.voucherTypeId,
          docType: r.docType, docId: r.docId, docNo: r.docNo, ledgerId: r.ledgerId, partyId: r.partyId, debit: r.credit, credit: r.debit, reversesId: r.id,
          narration: `Reversal: ${reason}`.slice(0, 500), createdBy: u.userId, updatedBy: u.userId,
        },
      });
    }
    await this.assertBalanced(tx);
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'REVERSE', entity: 'acc.ledger_entry', entityId: voucherId, after: { rows: rows.length, txnDate: ymd(txnDate) }, reason }, tx);
    return rows;
  }

  /**
   * Runs the database's deferred balance check now, inside the transaction, then defers it again. The check also runs
   * at commit, but Prisma does not pass a commit-time error back to an interactive transaction: run here, an unbalanced
   * voucher fails this statement, the transaction rolls back and the error filter answers 422 VOUCHER_NOT_BALANCED.
   */
  async assertBalanced(tx: Tx) {
    await tx.$executeRawUnsafe('SET CONSTRAINTS "acc_ledger_entry_balance" IMMEDIATE');
    await tx.$executeRawUnsafe('SET CONSTRAINTS "acc_ledger_entry_balance" DEFERRED');
  }

  /** A ledger's balance (debit less credit) in a branch, from the ledger rows. */
  async balance(db: Db, tenantId: string, branchId: string, ledgerId: string): Promise<number> {
    const s = await db.ledgerEntry.aggregate({ where: { tenantId, branchId, ledgerId }, _sum: { debit: true, credit: true } });
    return Math.round((num(s._sum.debit) - num(s._sum.credit)) * 100) / 100;
  }
}
