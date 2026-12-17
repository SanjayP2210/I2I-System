import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { balanceSheet, balanceSheetCheck, CheckLevel, CloseCheck, closeRefusal, partyOpenItemsCheck, SALES_POSTING, trialBalance, trialBalanceCheck } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuthUser } from '../common/auth';
import { nextOpenYear, PENDING_STATUSES } from '../common/year-scope';
import { hidesCost } from '../stores/opening-stock.service';
import { ClosingStockService } from './closing-stock.service';
import { BooksScope, BooksService } from './books.service';
import { num, PostingService, ymd } from './posting.service';

type Db = Prisma.TransactionClient;
export type Year = NonNullable<Awaited<ReturnType<PrismaService['financialYear']['findFirst']>>>;
/** Stock values in the checks are purchase cost: left out for a role that hides it. */
export const checksFor = (u: AuthUser, checks: CloseCheck[]): CloseCheck[] =>
  (hidesCost(u) ? checks.map((c) => (c.code === 'CLOSING_STOCK' ? { ...c, details: c.details.map(({ amount: _a, ...d }) => d) } : c)) : checks);

/** Documents that post to the books or the stock, or are numbered in the year: none may be left as a draft, waiting or rejected. */
const POSTING_DOCS: readonly { model: string; label: string; link: string; where?: object }[] = [
  { model: 'invoice', label: 'Invoices', link: '/dispatch/invoices' }, { model: 'challan', label: 'Dispatch challans', link: '/dispatch/challans' },
  { model: 'grn', label: 'Goods receipt notes', link: '/stores/grn' }, { model: 'qcInward', label: 'QC inward', link: '/quality/inward' }, { model: 'rejectionMemo', label: 'Rejection memos', link: '/quality/rejection-memos' },
  { model: 'gatePass', label: 'Gate passes', link: '/stores/gate-passes' }, { model: 'issue', label: 'Issues to production', link: '/stores/issues' }, { model: 'issueReturn', label: 'Issue and production returns', link: '/stores/issue-returns' },
  { model: 'stockJournal', label: 'Stock journals', link: '/stores/stock-journal' }, { model: 'openingStock', label: 'Opening stock', link: '/stores/opening-stock' },
  { model: 'accVoucher', label: 'Journals', link: '/accounts/journals', where: { sourceType: null, purpose: null } }, { model: 'receipt', label: 'Receipts', link: '/accounts/receipts' }, { model: 'chequeReturn', label: 'Cheque returns', link: '/accounts/cheque-returns' },
  { model: 'payment', label: 'Vendor payments', link: '/accounts/vendor-payments' }, { model: 'vendorBill', label: 'Vendor and expense bills', link: '/accounts/vendor-bills' }, { model: 'note', label: 'Debit and credit notes', link: '/accounts/notes' },
  { model: 'openingBalance', label: 'Opening balances', link: '/accounts/opening-balances' }, { model: 'expenseClaim', label: 'Staff expense claims', link: '/expenses' }, { model: 'salesReturn', label: 'Sales returns', link: '/service/returns' },
];
/** Documents that stay valid and are worked in the next year. */
const CARRIED_DOCS: readonly { model: string; label: string; link: string; pending: readonly string[] }[] = [
  { model: 'quotation', label: 'Quotations', link: '/sales/quotations', pending: PENDING_STATUSES.salesDoc }, { model: 'order', label: 'Sales orders', link: '/orders', pending: PENDING_STATUSES.order },
  { model: 'purchaseOrder', label: 'Purchase orders', link: '/purchase/orders', pending: PENDING_STATUSES.purchase }, { model: 'indent', label: 'Indents', link: '/purchase/indents', pending: PENDING_STATUSES.purchase },
  { model: 'requisition', label: 'Requisitions', link: '/stores/requisitions', pending: PENDING_STATUSES.requisition }, { model: 'prodOrder', label: 'Production orders', link: '/production/orders', pending: PENDING_STATUSES.production },
  { model: 'jobCard', label: 'Job cards', link: '/production/job-cards', pending: PENDING_STATUSES.production }, { model: 'serviceRequest', label: 'Service requests', link: '/service/requests', pending: PENDING_STATUSES.service },
  { model: 'repairJobcard', label: 'Repair job cards', link: '/service/repairs', pending: PENDING_STATUSES.repair },
];
type Counter = { groupBy(a: object): Promise<{ status: string; _count: { _all: number } }[]>; count(a: object): Promise<number> };

/**
 * The pre-close checks of a financial year (6a, docs/17 "Readiness check"): what blocks the close, what must be
 * confirmed, and what carries forward. Read only; run when the page is shown, at the soft close and again at the hard
 * close. Company wide: one close covers every branch.
 */
@Injectable()
export class YearChecksService {
  constructor(private prisma: PrismaService, private posting: PostingService, private books: BooksService, private closing: ClosingStockService) {}

  async year(db: Db, tenantId: string, fyCode: string): Promise<Year> {
    const fy = await db.financialYear.findFirst({ where: { tenantId, code: fyCode, isActive: true } });
    if (!fy) throw new NotFoundException({ code: 'FY_NOT_FOUND', message: `Unknown financial year ${fyCode}` });
    return fy;
  }

  /** The open year that starts the day after this one ends. */
  nextYear(db: Db, tenantId: string, fy: Year) {
    return nextOpenYear(db, tenantId, fy.endDate);
  }

  /** The books scope of one or more branches over the whole year. */
  scope(tenantId: string, branchIds: string[], fy: { code: string; startDate: Date; endDate: Date }): BooksScope {
    const [from, to] = [ymd(fy.startDate), ymd(fy.endDate)];
    return { tenantId, branchIds, allBranches: false, fyCode: fy.code, fyStart: from, fyEnd: to, from, to, withOpening: true };
  }

  async view(u: AuthUser, fyCode: string) {
    const fy = await this.year(this.prisma, u.tenantId, fyCode);
    const checks = await this.run(this.prisma, u.tenantId, fy);
    return { fyCode, closeState: fy.closeState, rowVersion: fy.rowVersion, checks: checksFor(u, checks), canClose: !closeRefusal(checks, true), needsAcknowledge: closeRefusal(checks, false)?.code === 'WARNINGS_NOT_ACKNOWLEDGED' };
  }

  async run(db: Db, tenantId: string, fy: Year): Promise<CloseCheck[]> {
    const out: CloseCheck[] = [];
    const add = (code: string, label: string, level: CheckLevel, pass: boolean, message: string, details: CloseCheck['details'] = [], count = details.length) => { out.push({ code, label, level, pass, count, message, details }); };
    const sum = (l: CloseCheck['details']) => l.reduce((t, x) => t + (x.count ?? 0), 0);
    const end = ymd(fy.endDate);

    const ended = ymd(new Date()) > end;
    add('YEAR_ENDED', 'The year has ended', 'BLOCK', ended, ended ? `The year ended on ${end}` : `The year runs up to ${end}`);
    const next = await this.nextYear(db, tenantId, fy);
    add('NEXT_YEAR', 'The next financial year exists and is open', 'BLOCK', !!next, next ? `The closing carries into ${next.code}` : 'Add the next financial year, starting the day after this one ends', next ? [] : [{ label: 'Financial Years', link: '/admin/financial-years' }]);

    const open: string[] = [];
    for (const y of await db.financialYear.findMany({ where: { tenantId, isActive: true, startDate: { lt: fy.startDate }, closeState: { not: 'HARD' } }, orderBy: { startDate: 'asc' } })) {
      const where = { tenantId, txnDate: { gte: y.startDate, lte: y.endDate } };
      if (await db.ledgerEntry.findFirst({ where, select: { id: true } }) ?? await db.stockLedger.findFirst({ where, select: { id: true } })) open.push(y.code);
    }
    add('EARLIER_YEARS', 'Earlier years are hard closed', 'BLOCK', !open.length, open.length ? `Close ${open.join(', ')} first` : 'No earlier year is open', open.map((label) => ({ label })));

    const m = await this.posting.mapping(db, tenantId);
    add('RESERVES_LEDGER', 'The reserves ledger is set', 'BLOCK', !!m.reservesLedgerId, m.reservesLedgerId ? 'The profit or loss goes to the mapped reserves ledger' : 'Choose the profit and loss (reserves) ledger on the Ledger Mapping page', m.reservesLedgerId ? [] : [{ label: 'Ledger Mapping', link: '/accounts/ledger-mapping' }]);

    // Unapproved documents and open drafts of everything that posts or takes a number in the year.
    const models = db as unknown as Record<string, Counter>;
    const waiting: CloseCheck['details'] = [];
    const drafts: CloseCheck['details'] = [];
    for (const d of POSTING_DOCS) {
      const groups = await models[d.model].groupBy({ by: ['status'], where: { tenantId, fyCode: fy.code, status: { in: ['DR', 'SB', 'RJ'] }, ...(d.where ?? {}) }, _count: { _all: true } });
      const of = (s: string[]) => groups.filter((g) => s.includes(g.status)).reduce((t, g) => t + g._count._all, 0);
      if (of(['SB'])) waiting.push({ label: d.label, count: of(['SB']), link: d.link });
      if (of(['DR', 'RJ'])) drafts.push({ label: d.label, count: of(['DR', 'RJ']), link: d.link });
    }
    add('UNAPPROVED', 'Documents waiting for approval', 'BLOCK', !waiting.length, waiting.length ? `${sum(waiting)} document(s) wait for approval` : 'None', waiting, sum(waiting));
    add('OPEN_DRAFTS', 'Open drafts and rejected documents', 'BLOCK', !drafts.length, drafts.length ? `${sum(drafts)} draft(s) must be posted or cancelled` : 'None', drafts, sum(drafts));

    const bad = await db.$queryRaw<{ doc_no: string | null; diff: unknown }[]>(Prisma.sql`
      SELECT MAX(e."doc_no") AS doc_no, SUM(e."debit" - e."credit") AS diff FROM "acc_ledger_entry" e
      WHERE e."tenant_id" = ${tenantId}::uuid AND e."txn_date" BETWEEN ${ymd(fy.startDate)}::date AND ${end}::date
      GROUP BY e."voucher_id", e."txn_date" HAVING SUM(e."debit") <> SUM(e."credit") LIMIT 50`);
    add('UNBALANCED', 'Every voucher balances', 'BLOCK', !bad.length, bad.length ? `${bad.length} voucher(s) do not balance` : 'All vouchers balance', bad.map((b) => ({ label: b.doc_no ?? 'No number', amount: num(b.diff) })));

    const unposted = await db.$queryRaw<{ doc_no: string | null; total: unknown }[]>(Prisma.sql`
      SELECT i."doc_no", i."invoice_total" AS total FROM "dis_invoice" i
      WHERE i."tenant_id" = ${tenantId}::uuid AND i."fy_code" = ${fy.code} AND i."status" = 'AU' AND i."invoice_total" > 0
        AND NOT EXISTS (SELECT 1 FROM "acc_voucher" v WHERE v."tenant_id" = i."tenant_id" AND v."source_type" = ${SALES_POSTING.docType} AND v."source_id" = i."id") LIMIT 50`);
    add('UNPOSTED_INVOICES', 'Every issued invoice is in the books', 'BLOCK', !unposted.length, unposted.length ? `${unposted.length} invoice(s) are not in the books: post them from the Ledger Mapping page` : 'All posted', unposted.map((i) => ({ label: i.doc_no ?? '', amount: num(i.total), link: '/accounts/ledger-mapping' })));

    const wrong: CloseCheck['details'] = [];
    for (const b of await db.branch.findMany({ where: { tenantId }, select: { id: true, code: true }, orderBy: { code: 'asc' } })) {
      const s = this.scope(tenantId, [b.id], fy);
      const sums = await this.books.ledgerSums(s, undefined, db);
      for (const c of [trialBalanceCheck(trialBalance(sums).totals), balanceSheetCheck(balanceSheet(sums)), partyOpenItemsCheck(await this.books.partyRows(s))]) if (!c.pass) wrong.push({ label: `${b.code}: ${c.label}`, amount: c.difference, link: '/accounts/books-check' });
    }
    add('BOOKS_CHECK', 'The books check passes in every branch', 'BLOCK', !wrong.length, wrong.length ? `${wrong.length} books check(s) fail` : 'Trial Balance, Balance Sheet and party ledgers agree', wrong);

    const negative = await db.$queryRaw<{ item: string; godown: string; qty: unknown }[]>(Prisma.sql`
      SELECT i."code" AS item, g."code" AS godown, SUM(s."qty_in" - s."qty_out") AS qty FROM "sto_stock_ledger" s
      JOIN "mst_item" i ON i."id" = s."item_id" JOIN "mst_godown" g ON g."id" = s."godown_id"
      WHERE s."tenant_id" = ${tenantId}::uuid AND s."txn_date" <= ${end}::date
      GROUP BY i."code", g."code", s."branch_id", s."location_id", s."stock_type" HAVING SUM(s."qty_in" - s."qty_out") < 0 LIMIT 50`);
    const settings = (await db.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } })).settings as { allowNegativeStock?: boolean } | null;
    add('NEGATIVE_STOCK', 'No stock is below zero', settings?.allowNegativeStock ? 'WARN' : 'BLOCK', !negative.length, negative.length ? `${negative.length} stock line(s) are below zero: correct them with a stock journal` : 'None', negative.map((n) => ({ label: `${n.item} in ${n.godown}`, count: num(n.qty), link: '/stores/stock-journal' })));

    const qc = await db.$queryRaw<{ item: string; qty: unknown }[]>(Prisma.sql`
      SELECT i."code" AS item, SUM(s."qty_in" - s."qty_out") AS qty FROM "sto_stock_ledger" s JOIN "mst_item" i ON i."id" = s."item_id"
      WHERE s."tenant_id" = ${tenantId}::uuid AND s."txn_date" <= ${end}::date AND s."stock_type" = 'QC_HOLD'
      GROUP BY i."code" HAVING SUM(s."qty_in" - s."qty_out") > 0 LIMIT 50`);
    add('PENDING_QC', 'No goods wait for QC', 'WARN', !qc.length, qc.length ? `${qc.length} item(s) are on QC hold: they carry forward on hold and are inspected in the next year` : 'None', qc.map((q) => ({ label: q.item, count: num(q.qty), link: '/quality/inward' })));

    out.push(...await this.closing.checks(db, tenantId, fy));

    const carried: CloseCheck['details'] = [];
    for (const d of CARRIED_DOCS) {
      const n = await models[d.model].count({ where: { tenantId, fyCode: fy.code, status: { in: [...d.pending] } } });
      if (n) carried.push({ label: d.label, count: n, link: d.link });
    }
    add('CARRIED_DOCUMENTS', 'Pending orders and requests carry forward', 'INFO', true, carried.length ? `${sum(carried)} pending document(s) stay valid and are worked in the next year` : 'None', carried, sum(carried));
    return out;
  }
}
