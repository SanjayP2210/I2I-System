import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AccDocStatus, ACC_VOUCHER, CloseCheck, closingStockLines, closingStockProblem, JOURNAL_DOC, STOCK_VALUATION_LABEL } from '@erp/shared';
import { AuditService } from '../common/audit.service';
import { versionBump } from '../common/versioning';
import { nextOpenYear } from '../common/year-scope';
import { NumberingService } from '../numbering/numbering.service';
import { MasterApprovalService } from '../masters/master-approval';
import { branchStockAt } from '../stores/branch-stock';
import { fail, num, Poster, PostingService, ymd } from './posting.service';

type Tx = Prisma.TransactionClient;
interface Fy { code: string; startDate: Date; endDate: Date; closeState: string }
const DOC = JOURNAL_DOC.docType;
const r2 = (n: number) => Math.round(n * 100) / 100;
type Voucher = { id: string; branchId: string; fyCode: string; docDate: Date; docNo: string | null; status: string; totalDebit: Prisma.Decimal; enteredBy: string | null; adjustReason: string | null };

/** The closing stock of one branch at the year's end: its value, what the books hold, its journal and the reversal. */
export interface ClosingStockRow {
  branchId: string; branchCode: string; value: number; booked: number; problem: string | null;
  journal: { id: string; docNo: string | null; status: AccDocStatus; amount: number } | null; reversalNo: string | null;
}

/**
 * Closing stock in the books (Phase 6 follow-up, docs/17 "Closing stock"). The soft close proposes one journal per branch,
 * dated the year's last day: Dr the closing-stock ledger, Cr the profit and loss stock ledger, at the branch's Stock
 * Valuation by the company's valuation method. It is an ordinary draft on the Journals page, submitted and approved there by
 * two users; its lines are not typed. Approving it also posts its reversal on the first day of the next year, where the same
 * value is the opening stock. The hard close needs it approved and equal to the stock (check CLOSING_STOCK).
 */
@Injectable()
export class ClosingStockService {
  constructor(private audit: AuditService, private posting: PostingService, private numbering: NumberingService, private masters: MasterApprovalService) {}

  private live(db: Tx, tenantId: string, fyCode: string) {
    return db.accVoucher.findMany({ where: { tenantId, fyCode, purpose: 'CLOSING_STOCK', status: { not: 'CN' } }, include: { reversals: { where: { status: 'AU' }, select: { id: true, docNo: true } } } });
  }

  /** Every branch with stock, a journal or a balance on the closing-stock ledger at the year's end. */
  async rows(db: Tx, tenantId: string, fy: Fy, branchIds?: string[]): Promise<ClosingStockRow[]> {
    const m = await this.posting.mapping(db, tenantId);
    const journals = await this.live(db, tenantId, fy.code);
    const out: ClosingStockRow[] = [];
    for (const b of await db.branch.findMany({ where: { tenantId, ...(branchIds ? { id: { in: branchIds } } : {}) }, select: { id: true, code: true }, orderBy: { code: 'asc' } })) {
      const { value } = await branchStockAt(db, tenantId, b.id, fy.endDate);
      const sum = m.closingStockLedgerId ? await db.ledgerEntry.aggregate({ where: { tenantId, branchId: b.id, ledgerId: m.closingStockLedgerId, txnDate: { lte: fy.endDate } }, _sum: { debit: true, credit: true } }) : null;
      const booked = r2(num(sum?._sum.debit) - num(sum?._sum.credit));
      const j = journals.find((x) => x.branchId === b.id);
      if (!value && !booked && !j) continue;
      const journal = j ? { id: j.id, docNo: j.docNo, status: j.status as AccDocStatus, amount: num(j.totalDebit) } : null;
      out.push({ branchId: b.id, branchCode: b.code, value, booked, journal, reversalNo: j?.reversals[0]?.docNo ?? null, problem: closingStockProblem({ value, booked, journal }) });
    }
    return out;
  }

  /** The pre-close checks of the closing stock: its ledgers before the soft close, its approved journals before the hard close. */
  async checks(db: Tx, tenantId: string, fy: Fy): Promise<CloseCheck[]> {
    const m = await this.posting.mapping(db, tenantId);
    const mapped = !!m.closingStockLedgerId && !!m.stockChangeLedgerId;
    const rows = await this.rows(db, tenantId, fy);
    const todo = fy.closeState === 'OPEN' ? [] : rows.filter((r) => r.problem);
    const stocked = rows.filter((r) => r.value).length;
    const message = !stocked && !todo.length ? 'No stock at the year\'s end'
      : fy.closeState === 'OPEN' ? `The soft close proposes a closing-stock journal in ${stocked} branch(es); they are approved before the hard close`
        : todo.length ? `${todo.length} branch(es) have no approved closing-stock journal at the stock's value` : 'The closing stock is in the books at its valuation';
    return [
      { code: 'CLOSING_STOCK_LEDGERS', label: 'The closing-stock ledgers are set', level: 'BLOCK', pass: mapped, count: mapped ? 0 : 1, message: mapped ? 'The closing-stock journal has its ledgers' : 'Choose the closing-stock ledger and the opening and closing stock ledger on the Ledger Mapping page', details: mapped ? [] : [{ label: 'Ledger Mapping', link: '/accounts/ledger-mapping' }] },
      { code: 'CLOSING_STOCK', label: 'Closing stock is in the books', level: 'BLOCK', pass: !todo.length, count: todo.length, message, details: (fy.closeState === 'OPEN' ? rows : todo).map((r) => ({ label: r.problem && fy.closeState !== 'OPEN' ? `${r.branchCode}: ${r.problem}` : r.branchCode, amount: r.value, ...(r.journal ? { link: `/accounts/journals/${r.journal.id}` } : {}) })) },
    ];
  }

  /**
   * Proposes the journals of a soft-closed year: a draft per branch with stock; one not approved yet is brought to today's
   * valuation (and back to draft). An approved journal is never changed: the check says so when the stock moved after it.
   */
  async propose(tx: Tx, u: Poster, fy: Fy): Promise<number> {
    const { tenantId } = u;
    const m = await this.posting.mapping(tx, tenantId);
    if (!m.closingStockLedgerId || !m.stockChangeLedgerId) throw fail('LEDGER_MAPPING_MISSING', 'Choose the closing-stock ledger and the opening and closing stock ledger on the Ledger Mapping page');
    for (const id of [m.closingStockLedgerId, m.stockChangeLedgerId]) await this.masters.assertUsable(tx, 'ledger', tenantId, id);
    const vt = await this.posting.voucherType(tx, tenantId, ACC_VOUCHER.JOURNAL);
    let changed = 0;
    for (const r of await this.rows(tx, tenantId, fy)) {
      if (r.journal?.status === 'AU') continue;
      const lines = closingStockLines(r.value, m.closingStockLedgerId, m.stockChangeLedgerId);
      const amount = lines[0]?.debit ?? 0;
      if (r.journal && r.journal.amount === amount && r.journal.status !== 'RJ') continue;
      changed++;
      const { method } = await branchStockAt(tx, tenantId, r.branchId, fy.endDate);
      const rowsOf = (voucherId: string) => lines.map((l, i) => ({ tenantId, voucherId, seq: i + 1, ...l, createdBy: u.userId, updatedBy: u.userId }));
      const data = {
        docDate: fy.endDate, totalDebit: amount, totalCredit: amount, adjustReason: `Closing stock of the year ${fy.code}`,
        narration: `Stock Valuation of ${r.branchCode} on ${ymd(fy.endDate)}, ${(STOCK_VALUATION_LABEL[method] ?? method).toLowerCase()}. Reversed on the first day of the next year`,
      };
      if (r.journal) {
        const cancel = !amount;
        await tx.accVoucher.updateMany({ where: { id: r.journal.id, tenantId }, data: cancel ? { status: 'CN', reason: 'No stock is left to value', ...versionBump(u) } : { ...data, status: 'DR', enteredBy: u.userId, submittedAt: null, approvalStep: null, approverIds: [], reason: null, ...versionBump(u) } });
        if (!cancel) {
          await tx.accVoucherLine.deleteMany({ where: { voucherId: r.journal.id, tenantId } });
          await tx.accVoucherLine.createMany({ data: rowsOf(r.journal.id) });
        }
        await this.audit.log({ tenantId, userId: u.userId, action: cancel ? 'CANCEL' : 'UPDATE', entity: DOC, entityId: r.journal.id, before: { status: r.journal.status, total: r.journal.amount }, after: { purpose: 'CLOSING_STOCK', status: cancel ? 'CN' : 'DR', total: amount }, reason: 'Proposed again from the Stock Valuation' }, tx);
        continue;
      }
      const row = await tx.accVoucher.create({ data: { ...data, tenantId, branchId: r.branchId, fyCode: fy.code, voucherTypeId: vt.id, status: 'DR', purpose: 'CLOSING_STOCK', enteredBy: u.userId, createdBy: u.userId, updatedBy: u.userId } });
      await tx.accVoucherLine.createMany({ data: rowsOf(row.id) });
      await this.audit.log({ tenantId, userId: u.userId, action: 'CREATE', entity: DOC, entityId: row.id, after: { ...data, purpose: 'CLOSING_STOCK', lines } }, tx);
    }
    return changed;
  }

  /** Before its approval: the year is soft closed and the journal still holds the stock's value. */
  async assertCurrent(tx: Tx, tenantId: string, v: Voucher) {
    const { value } = await branchStockAt(tx, tenantId, v.branchId, v.docDate);
    if (r2(Math.abs(value)) !== num(v.totalDebit)) throw fail('CLOSING_STOCK_CHANGED', 'The stock changed since this journal was proposed: propose it again on the Year-end Closing page');
  }

  /** The reversal of an approved closing-stock journal: a posted journal of its own on the first day of the next year. */
  async postReversal(tx: Tx, u: Poster, v: Voucher) {
    const { tenantId } = u;
    const next = await nextOpenYear(tx, tenantId, v.docDate);
    if (!next) throw fail('NEXT_YEAR_MISSING', 'Add the next financial year first: the closing stock is reversed on its first day');
    await this.posting.assertOpenPeriod(tx, tenantId, next.code, next.startDate, 'docDate', DOC);
    const vt = await this.posting.voucherType(tx, tenantId, ACC_VOUCHER.JOURNAL);
    const docNo = await this.numbering.next({ tenantId, branchId: v.branchId, fyCode: next.code }, vt.seriesCode ?? ACC_VOUCHER.JOURNAL, tx);
    const lines = await tx.accVoucherLine.findMany({ where: { voucherId: v.id, tenantId }, orderBy: { seq: 'asc' } });
    const narration = `Opening stock: reversal of the closing-stock journal ${v.docNo ?? ''} of the year ${v.fyCode}`;
    const row = await tx.accVoucher.create({
      data: {
        tenantId, branchId: v.branchId, fyCode: next.code, voucherTypeId: vt.id, docNo, docDate: next.startDate, refNo: v.docNo, status: 'AU', purpose: 'CLOSING_STOCK_REVERSAL', reversalOfId: v.id,
        adjustReason: `Opening stock of the year ${next.code}`, narration, totalDebit: v.totalDebit, totalCredit: v.totalDebit, enteredBy: v.enteredBy, authBy: u.userId, authAt: new Date(), createdBy: u.userId, updatedBy: u.userId,
        lines: { create: lines.map((l) => ({ tenantId, seq: l.seq, ledgerId: l.ledgerId, debit: l.credit, credit: l.debit, createdBy: u.userId, updatedBy: u.userId })) },
      },
    });
    await this.audit.log({ tenantId, userId: u.userId, action: 'CREATE', entity: DOC, entityId: row.id, after: { purpose: 'CLOSING_STOCK_REVERSAL', docNo, docDate: ymd(next.startDate), reversalOfId: v.id, total: v.totalDebit } }, tx);
    await this.posting.writeEntries(tx, u, row.id, DOC, narration);
  }

  /** Undoes the reversal of a closing-stock journal that is being cancelled, on the reversal's own date. */
  async cancelReversal(tx: Tx, u: Poster, journalId: string, reason: string) {
    for (const r of await tx.accVoucher.findMany({ where: { tenantId: u.tenantId, reversalOfId: journalId, status: 'AU' } })) {
      await this.posting.reverse(tx, u, r.id, reason, r.docDate);
      await tx.accVoucher.updateMany({ where: { id: r.id, tenantId: u.tenantId }, data: { status: 'CN', reason: reason.slice(0, 500), ...versionBump(u) } });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CANCEL', entity: DOC, entityId: r.id, before: { status: 'AU' }, after: { status: 'CN' }, reason }, tx);
    }
  }

  /** The year is open again (sent back or re-opened): its stock may change, so its closing-stock journals are cancelled. */
  async cancelAll(tx: Tx, u: Poster, fyCode: string, reason: string) {
    for (const v of await this.live(tx, u.tenantId, fyCode)) {
      if (v.status === 'AU') {
        await this.posting.reverse(tx, u, v.id, reason, v.docDate);
        await this.cancelReversal(tx, u, v.id, reason);
      }
      await tx.accVoucher.updateMany({ where: { id: v.id, tenantId: u.tenantId }, data: { status: 'CN', reason: reason.slice(0, 500), ...versionBump(u) } });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CANCEL', entity: DOC, entityId: v.id, before: { status: v.status }, after: { status: 'CN' }, reason }, tx);
    }
  }
}
