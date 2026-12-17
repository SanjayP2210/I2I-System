import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  BalanceSheet, balanceSheet, balanceSheetCheck, BOOK_NATURE_LABEL, BooksCheck, documentTaxable, drCr, EARLIER_PNL_LABEL, gstSummary, GstSummaryRow, gstSummaryTotals, GstTaxableMonth, LedgerSums,
  OPENING_DOC_TYPE, PartyOpenSide, partyOpenItemsCheck, profitAndLoss, trialBalance, trialBalanceCheck, TrialBalanceRow, trialBalanceTotals, YEAR_CLOSE_DOC,
} from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { listPage, paging } from '../common/list';
import { ExportColumn } from '../common/list-tools';
import { day, fail, num, PostingService, ymd } from './posting.service';
import { AccountsReportService, OPENING_FIELD } from './reports.service';
import type { LedgerViewQuery } from './accounts.dto';
import type { BooksQuery, CashBankBookQuery, DayBookQuery } from './books.dto';

const r2 = (n: number) => Math.round(n * 100) / 100;

/** The branches, year and dates a books report reads. */
export interface BooksScope { tenantId: string; branchIds: string[]; allBranches: boolean; fyCode: string; fyStart: string; fyEnd: string; from: string; to: string; withOpening: boolean; beforeClosing?: boolean }

export interface DayBookRow {
  id: string; txnDate: string; voucherCode: string; voucherName: string; docType: string; docId: string; docNo: string | null;
  ledgerCode: string; ledgerName: string; ledgerGroup: string; partyName: string | null; narration: string | null; debit: number; credit: number; reversal: boolean;
}
export interface CashBankRow { ledgerId: string; code: string; name: string; kind: 'CASH' | 'BANK'; opening?: number; receipts: number; payments: number; closing: number; closingLabel: string }
/** One line of a statement export (Profit and Loss, Balance Sheet): section, ledger and amount. */
export interface StatementLine { section: string; code: string; name: string; amount: number }

/**
 * Books of account (4c-2): Trial Balance, Day Book, Cash and Bank Book, Profit and Loss, Balance Sheet, GST summary and
 * the books check. Read from the append-only acc_ledger_entry, aggregated in SQL by ledger (one row per ledger, never
 * row by row), in the working branch (or every branch the user works in) and the request's financial year. Opening
 * balances (acc_opening_balance, posted as OPB vouchers on the year's first day) are the year's opening. A role hiding
 * opening_balance sees no opening: balances run from zero over the period. The math is in @erp/shared (books.ts).
 */
@Injectable()
export class BooksService {
  constructor(private prisma: PrismaService, readonly audit: AuditService, private posting: PostingService, private reports: AccountsReportService) {}

  /** Branch, year and dates of a report: dates default to the year and must lie in it (DATE_OUTSIDE_YEAR). */
  async scope(u: AuthUser, ctx: WorkContext, q: BooksQuery, wholeYear = false): Promise<BooksScope> {
    const fy = await this.prisma.financialYear.findFirst({ where: { tenantId: u.tenantId, code: ctx.fyCode } });
    if (!fy) throw fail('FY_NOT_FOUND', `Unknown financial year ${ctx.fyCode}`);
    const fyStart = ymd(fy.startDate);
    const fyEnd = ymd(fy.endDate);
    const from = wholeYear ? fyStart : (q.from ?? fyStart).slice(0, 10);
    const to = (q.to ?? fyEnd).slice(0, 10);
    if (from < fyStart || from > fyEnd) throw fail('DATE_OUTSIDE_YEAR', `The from date must be in the financial year ${fy.code}`, 'from');
    if (to < fyStart || to > fyEnd) throw fail('DATE_OUTSIDE_YEAR', `The to date must be in the financial year ${fy.code}`, 'to');
    if (from > to) throw fail('INVALID_DATES', 'The from date is after the to date', 'from');
    const allBranches = q.allBranches === 'true';
    const branchIds = allBranches ? u.branches.map((b) => b.id) : [ctx.branchId];
    return { tenantId: u.tenantId, branchIds, allBranches, fyCode: fy.code, fyStart, fyEnd, from, to, withOpening: !u.hiddenFields.includes(OPENING_FIELD) };
  }

  private scopeSummary(s: BooksScope) {
    return { fyCode: s.fyCode, from: s.from, to: s.to, allBranches: s.allBranches, withOpening: s.withOpening };
  }

  /**
   * Each ledger's sums in the scope, in one SQL statement grouped by ledger (see LedgerSums): rows before the year
   * (earlier), the year's rows before the from date and its opening vouchers (opening), the period's debit and credit.
   */
  async ledgerSums(s: BooksScope, ledgerIds?: string[], db: Prisma.TransactionClient = this.prisma): Promise<LedgerSums[]> {
    if (ledgerIds && !ledgerIds.length) return [];
    const rows = await db.$queryRaw<{ ledger_id: string; code: string; name: string; group: string; earlier: unknown; opening: unknown; debit: unknown; credit: unknown }[]>(Prisma.sql`
      SELECT l."id" AS ledger_id, l."code", l."name", l."group",
        COALESCE(SUM(CASE WHEN e."txn_date" < ${s.fyStart}::date THEN e."debit" - e."credit" ELSE 0 END), 0) AS earlier,
        COALESCE(SUM(CASE WHEN e."txn_date" >= ${s.fyStart}::date AND (e."txn_date" < ${s.from}::date OR e."doc_type" = ${OPENING_DOC_TYPE}) THEN e."debit" - e."credit" ELSE 0 END), 0) AS opening,
        COALESCE(SUM(CASE WHEN e."txn_date" >= ${s.from}::date AND e."doc_type" <> ${OPENING_DOC_TYPE} THEN e."debit" ELSE 0 END), 0) AS debit,
        COALESCE(SUM(CASE WHEN e."txn_date" >= ${s.from}::date AND e."doc_type" <> ${OPENING_DOC_TYPE} THEN e."credit" ELSE 0 END), 0) AS credit
      FROM "acc_ledger_entry" e
      JOIN "mst_ledger" l ON l."id" = e."ledger_id" AND l."tenant_id" = e."tenant_id"
      WHERE e."tenant_id" = ${s.tenantId}::uuid AND e."branch_id" = ANY(${s.branchIds}::uuid[]) AND e."txn_date" <= ${s.to}::date
        ${ledgerIds ? Prisma.sql`AND e."ledger_id" = ANY(${ledgerIds}::uuid[])` : Prisma.empty}
        ${s.beforeClosing ? Prisma.sql`AND e."doc_type" <> ${YEAR_CLOSE_DOC.docType}` : Prisma.empty}
      GROUP BY l."id", l."code", l."name", l."group"`);
    return rows.map((r) => ({ ledgerId: r.ledger_id, code: r.code, name: r.name, group: r.group, earlier: r2(num(r.earlier)), opening: r2(num(r.opening)), debit: r2(num(r.debit)), credit: r2(num(r.credit)) }));
  }

  // ---------------------------------------------------------------- trial balance

  /** Opening, period debit and credit, closing per ledger; totals of every ledger, the shown rows' totals and the check. */
  async trialBalance(u: AuthUser, ctx: WorkContext, q: BooksQuery) {
    const s = await this.scope(u, ctx, q);
    const tb = trialBalance(await this.ledgerSums(s), s.withOpening);
    const shown = q.ledgerGroup ? tb.rows.filter((r) => r.group === q.ledgerGroup) : tb.rows;
    const text = q.q?.trim().toLowerCase();
    const rows = text ? shown.filter((r) => r.code.toLowerCase().includes(text) || r.name.toLowerCase().includes(text)) : shown;
    return {
      rows: rows.map((r) => this.tbRow(r, s.withOpening)),
      summary: { ...this.scopeSummary(s), ledgerGroup: q.ledgerGroup ?? null, totals: this.tbTotals(tb.totals, s.withOpening), shown: this.tbTotals(trialBalanceTotals(rows), s.withOpening), check: trialBalanceCheck(tb.totals) },
    };
  }

  private tbRow(r: TrialBalanceRow, withOpening: boolean) {
    const out = { ...r, natureLabel: BOOK_NATURE_LABEL[r.nature], closingLabel: drCr(r.closing) };
    if (withOpening) return out;
    const { opening: _o, openingDr: _d, openingCr: _c, ...rest } = out;
    return rest;
  }

  private tbTotals<T extends { openingDr: number; openingCr: number }>(t: T, withOpening: boolean) {
    if (withOpening) return t;
    const { openingDr: _d, openingCr: _c, ...rest } = t;
    return rest;
  }

  trialBalanceColumns(withOpening: boolean): ExportColumn<Record<string, unknown>>[] {
    return [
      { header: 'Nature', field: 'natureLabel' }, { header: 'Ledger code', field: 'code' }, { header: 'Ledger', field: 'name' },
      ...(withOpening ? [{ header: 'Opening Dr', field: 'openingDr' }, { header: 'Opening Cr', field: 'openingCr' }] : []),
      { header: 'Debit', field: 'debit' }, { header: 'Credit', field: 'credit' }, { header: 'Closing Dr', field: 'closingDr' }, { header: 'Closing Cr', field: 'closingCr' },
    ];
  }

  // ---------------------------------------------------------------- day book

  private dayBookWhere(s: BooksScope, q: DayBookQuery): Prisma.LedgerEntryWhereInput {
    const text = q.q?.trim();
    return {
      tenantId: s.tenantId, branchId: { in: s.branchIds }, txnDate: { gte: new Date(s.from), lte: new Date(s.to) },
      // With opening_balance hidden the opening vouchers are left out, as from every other report.
      ...(s.withOpening ? {} : { docType: { not: OPENING_DOC_TYPE } }),
      ...(q.voucherTypeId ? { voucherTypeId: q.voucherTypeId } : {}),
      ...(q.ledgerGroup ? { ledger: { group: q.ledgerGroup } } : {}),
      ...(text ? { OR: [{ docNo: { contains: text, mode: 'insensitive' } }, { narration: { contains: text, mode: 'insensitive' } }, { ledger: { name: { contains: text, mode: 'insensitive' } } }] } : {}),
    };
  }

  private readonly dayBookInclude = { voucherType: { select: { code: true, name: true } }, ledger: { select: { code: true, name: true, group: true } }, party: { select: { name: true } } } as const;

  private dayBookRow(e: Prisma.LedgerEntryGetPayload<{ include: BooksService['dayBookInclude'] }>): DayBookRow {
    return {
      id: e.id, txnDate: ymd(e.txnDate), voucherCode: e.voucherType.code, voucherName: e.voucherType.name, docType: e.docType, docId: e.docId, docNo: e.docNo,
      ledgerCode: e.ledger.code, ledgerName: e.ledger.name, ledgerGroup: e.ledger.group, partyName: e.party?.name ?? null, narration: e.narration,
      debit: num(e.debit), credit: num(e.credit), reversal: !!e.reversesId,
    };
  }

  /** Every ledger row of the period in posting order, paged in SQL, with the period's debit and credit totals. */
  async dayBook(u: AuthUser, ctx: WorkContext, q: DayBookQuery) {
    const s = await this.scope(u, ctx, q);
    const p = paging(q, 50);
    const where = this.dayBookWhere(s, q);
    const [items, total, sum] = await Promise.all([
      this.prisma.ledgerEntry.findMany({ where, orderBy: [{ txnDate: 'asc' }, { seq: 'asc' }], skip: p.skip, take: p.take, include: this.dayBookInclude }),
      this.prisma.ledgerEntry.count({ where }),
      this.prisma.ledgerEntry.aggregate({ where, _sum: { debit: true, credit: true } }),
    ]);
    return { ...listPage(items.map((e) => this.dayBookRow(e)), total, p), summary: { ...this.scopeSummary(s), totalDebit: r2(num(sum._sum.debit)), totalCredit: r2(num(sum._sum.credit)) } };
  }

  async dayBookRows(u: AuthUser, ctx: WorkContext, q: DayBookQuery, take: number) {
    const s = await this.scope(u, ctx, q);
    const items = await this.prisma.ledgerEntry.findMany({ where: this.dayBookWhere(s, q), orderBy: [{ txnDate: 'asc' }, { seq: 'asc' }], take, include: this.dayBookInclude });
    return items.map((e) => this.dayBookRow(e));
  }

  readonly dayBookColumns: ExportColumn<DayBookRow>[] = [
    { header: 'Date', field: 'txnDate' }, { header: 'Voucher', field: 'voucherName' }, { header: 'Number', field: 'docNo' }, { header: 'Ledger code', field: 'ledgerCode' },
    { header: 'Ledger', field: 'ledgerName' }, { header: 'Party', field: 'partyName' }, { header: 'Narration', field: 'narration' }, { header: 'Debit', field: 'debit' },
    { header: 'Credit', field: 'credit' }, { header: 'Reversal', field: 'reversal', value: (r) => (r.reversal ? 'Yes' : '') },
  ];

  // ---------------------------------------------------------------- cash and bank book

  /** The cash and bank ledgers of the Ledger Mapping (?kind narrows to one list). */
  private async cashBankLedgers(tenantId: string, kind?: string) {
    const m = await this.posting.mapping(this.prisma, tenantId);
    const list: { id: string; kind: 'CASH' | 'BANK' }[] = [
      ...(kind === 'BANK' ? [] : m.cashLedgerIds.map((id) => ({ id, kind: 'CASH' as const }))),
      ...(kind === 'CASH' ? [] : m.bankLedgerIds.map((id) => ({ id, kind: 'BANK' as const }))),
    ];
    return list;
  }

  /** Each cash and bank ledger's opening, receipts (debits), payments (credits) and closing in the period. */
  async cashBankSummary(u: AuthUser, ctx: WorkContext, q: CashBankBookQuery) {
    const s = await this.scope(u, ctx, q);
    const ledgers = await this.cashBankLedgers(u.tenantId, q.kind);
    const sums = await this.ledgerSums(s, ledgers.map((l) => l.id));
    const named = ledgers.length ? await this.prisma.ledger.findMany({ where: { tenantId: u.tenantId, id: { in: ledgers.map((l) => l.id) } }, select: { id: true, code: true, name: true } }) : [];
    const rows: CashBankRow[] = ledgers.map((l) => {
      const x = sums.find((y) => y.ledgerId === l.id);
      const led = named.find((y) => y.id === l.id);
      const opening = s.withOpening ? r2((x?.earlier ?? 0) + (x?.opening ?? 0)) : 0;
      const closing = r2(opening + (x?.debit ?? 0) - (x?.credit ?? 0));
      return { ledgerId: l.id, code: led?.code ?? '', name: led?.name ?? '', kind: l.kind, ...(s.withOpening ? { opening } : {}), receipts: x?.debit ?? 0, payments: x?.credit ?? 0, closing, closingLabel: drCr(closing) };
    }).sort((a, b) => a.kind.localeCompare(b.kind) || a.code.localeCompare(b.code));
    const sum = (f: 'opening' | 'receipts' | 'payments' | 'closing') => r2(rows.reduce((t, r) => t + (r[f] ?? 0), 0));
    return { rows, summary: { ...this.scopeSummary(s), ...(s.withOpening ? { opening: sum('opening') } : {}), receipts: sum('receipts'), payments: sum('payments'), closing: sum('closing') } };
  }

  /** One cash or bank ledger's statement (the Ledger's rules); refused for any other ledger (NOT_BANK_OR_CASH). */
  async cashBankStatement(u: AuthUser, ctx: WorkContext, q: CashBankBookQuery, paged: boolean) {
    await this.scope(u, ctx, q);
    const ledgers = await this.cashBankLedgers(u.tenantId);
    if (!ledgers.some((l) => l.id === q.ledgerId)) throw fail('NOT_BANK_OR_CASH', 'Choose a cash or bank ledger of the Ledger Mapping', 'ledgerId');
    const lq = { ...q, ledgerId: q.ledgerId! } as LedgerViewQuery;
    return paged ? this.reports.ledgerViewList(u, ctx, lq) : this.reports.ledgerView(u, ctx, lq);
  }

  reportsLedgerColumns() { return this.reports.ledgerColumns; }

  cashBankColumns(withOpening: boolean): ExportColumn<CashBankRow>[] {
    return [
      { header: 'Kind', field: 'kind' }, { header: 'Ledger code', field: 'code' }, { header: 'Ledger', field: 'name' },
      ...(withOpening ? [{ header: 'Opening', field: 'opening' }] : []),
      { header: 'Receipts', field: 'receipts' }, { header: 'Payments', field: 'payments' }, { header: 'Closing', field: 'closingLabel' },
    ];
  }

  // ---------------------------------------------------------------- profit and loss

  /** Last year's closing stock brought into the period: what the reversals of closing-stock journals hold on the stock ledger. */
  private async openingStock(s: BooksScope, ledgerId: string | null): Promise<number> {
    if (!ledgerId) return 0;
    const sum = await this.prisma.ledgerEntry.aggregate({
      where: { tenantId: s.tenantId, branchId: { in: s.branchIds }, ledgerId, txnDate: { gte: new Date(s.from), lte: new Date(s.to) }, voucher: { purpose: 'CLOSING_STOCK_REVERSAL' } }, _sum: { debit: true, credit: true },
    });
    return r2(num(sum._sum.debit) - num(sum._sum.credit));
  }

  async profitAndLoss(u: AuthUser, ctx: WorkContext, q: BooksQuery) {
    const s = await this.scope(u, ctx, q);
    // Before the closing journal (6a): the year's income and expenses, not the zero it leaves; the stock ledger in two lines.
    const { stockChangeLedgerId: ledgerId } = await this.posting.mapping(this.prisma, u.tenantId);
    const pl = profitAndLoss(await this.ledgerSums({ ...s, beforeClosing: true }), { ledgerId, opening: await this.openingStock(s, ledgerId) });
    return {
      ...pl,
      income: q.ledgerGroup && q.ledgerGroup !== 'INCOME' ? [] : pl.income,
      expense: q.ledgerGroup && q.ledgerGroup !== 'EXPENSE' ? [] : pl.expense,
      summary: { ...this.scopeSummary(s), ledgerGroup: q.ledgerGroup ?? null },
    };
  }

  profitAndLossLines(pl: Awaited<ReturnType<BooksService['profitAndLoss']>>): StatementLine[] {
    return [
      ...pl.income.map((r) => ({ section: 'Income', code: r.code, name: r.name, amount: r.amount })),
      { section: 'Income', code: '', name: 'Total income', amount: pl.totalIncome },
      ...pl.expense.map((r) => ({ section: 'Expenses', code: r.code, name: r.name, amount: r.amount })),
      { section: 'Expenses', code: '', name: 'Total expenses', amount: pl.totalExpense },
      { section: 'Result', code: '', name: pl.resultLabel, amount: pl.result },
    ];
  }

  readonly statementColumns: ExportColumn<StatementLine>[] = [
    { header: 'Section', field: 'section' }, { header: 'Ledger code', field: 'code' }, { header: 'Ledger', field: 'name' }, { header: 'Amount', field: 'amount' },
  ];

  // ---------------------------------------------------------------- balance sheet

  /** The Balance Sheet as on ?to (default the year's last day), with the profit and loss carried in. */
  async balanceSheet(u: AuthUser, ctx: WorkContext, q: BooksQuery) {
    const s = await this.scope(u, ctx, q, true);
    const bs = balanceSheet(await this.ledgerSums(s), s.withOpening);
    const pick = <T extends { group: string }>(l: T[], g: string) => (q.ledgerGroup && q.ledgerGroup !== g ? [] : l);
    return {
      ...bs, assets: pick(bs.assets, 'ASSET'), liabilities: pick(bs.liabilities, 'LIABILITY'), unclassified: q.ledgerGroup ? [] : bs.unclassified,
      currentPnlLabel: bs.currentPnl < 0 ? 'Loss of the year to date' : 'Profit of the year to date', earlierPnlLabel: EARLIER_PNL_LABEL,
      check: balanceSheetCheck(bs), summary: { ...this.scopeSummary(s), asOn: s.to, ledgerGroup: q.ledgerGroup ?? null },
    };
  }

  balanceSheetLines(bs: BalanceSheet & { currentPnlLabel: string }): StatementLine[] {
    return [
      ...bs.liabilities.map((r) => ({ section: 'Liabilities and capital', code: r.code, name: r.name, amount: r.amount })),
      { section: 'Liabilities and capital', code: '', name: bs.currentPnlLabel, amount: bs.currentPnl },
      ...(bs.earlierPnl ? [{ section: 'Liabilities and capital', code: '', name: EARLIER_PNL_LABEL, amount: bs.earlierPnl }] : []),
      ...bs.unclassified.map((r) => ({ section: BOOK_NATURE_LABEL.UNCLASSIFIED, code: r.code, name: r.name, amount: r.amount })),
      { section: 'Liabilities and capital', code: '', name: 'Total', amount: bs.totalLiabilitiesAndPnl },
      ...bs.assets.map((r) => ({ section: 'Assets', code: r.code, name: r.name, amount: r.amount })),
      { section: 'Assets', code: '', name: 'Total', amount: bs.totalAssets },
    ];
  }

  // ---------------------------------------------------------------- GST summary

  /**
   * The taxable value of the period's documents by month and branch (the value the GST summary shows beside the tax):
   * authorised sales invoices less credit notes as output, posted vendor and expense bills less debit notes as input.
   * Each document's lines go through the shared line-tax rule (documentTaxable), so the value is what the tax on that
   * document was charged on. Drafts, rejected and cancelled documents are left out; the branch, year and dates are the
   * report's. Only amounts leave here: a role that hides purchase_rate sees bill amounts, so it sees these.
   */
  private async taxableMonths(s: BooksScope): Promise<GstTaxableMonth[]> {
    const where = { tenantId: s.tenantId, branchId: { in: s.branchIds }, fyCode: s.fyCode, status: 'AU', docDate: { gte: day(s.from), lte: day(s.to) } };
    const [invoices, bills, notes] = await Promise.all([
      this.prisma.invoice.findMany({ where, select: { branchId: true, docDate: true, intraState: true, lines: { select: { qty: true, listRate: true, discPct: true, gstRate: true, taxCategory: true } } } }),
      this.prisma.vendorBill.findMany({ where, select: { branchId: true, docDate: true, intraState: true, lines: { select: { qty: true, rate: true, discPct: true, gstRate: true, taxCategory: true } } } }),
      this.prisma.note.findMany({ where, select: { kind: true, branchId: true, docDate: true, intraState: true, lines: { select: { qty: true, rate: true, gstRate: true, taxCategory: true } } } }),
    ]);
    const month = (d: Date) => ymd(d).slice(0, 7);
    const out: GstTaxableMonth[] = [];
    for (const i of invoices) {
      out.push({ month: month(i.docDate), branchId: i.branchId, side: 'OUT', taxable: documentTaxable(i.lines.map((l) => ({ qty: num(l.qty), listRate: num(l.listRate), discPct: num(l.discPct), gstRate: num(l.gstRate), taxCategory: l.taxCategory })), i.intraState) });
    }
    for (const b of bills) {
      out.push({ month: month(b.docDate), branchId: b.branchId, side: 'IN', taxable: documentTaxable(b.lines.map((l) => ({ qty: num(l.qty), listRate: num(l.rate), discPct: num(l.discPct), gstRate: num(l.gstRate), taxCategory: l.taxCategory })), b.intraState) });
    }
    for (const n of notes) {
      // A credit note takes value off the output side, a debit note off the input side.
      out.push({ month: month(n.docDate), branchId: n.branchId, side: n.kind === 'CREDIT' ? 'OUT' : 'IN', taxable: -documentTaxable(n.lines.map((l) => ({ qty: num(l.qty), listRate: num(l.rate), gstRate: num(l.gstRate), taxCategory: l.taxCategory })), n.intraState) });
    }
    return out;
  }

  /**
   * Output and input GST by month and branch GSTIN. The tax is from the GST ledgers of the Ledger Mapping (the books:
   * invoices, credit and debit notes, vendor and expense bills, journals and cancellation reversals all count, so it
   * agrees with the Trial Balance); opening balance vouchers are left out (not the period's tax). The taxable value
   * beside it is from the document lines (taxableMonths), so a journal to a GST ledger has tax but no taxable value.
   */
  async gstSummary(u: AuthUser, ctx: WorkContext, q: BooksQuery) {
    const s = await this.scope(u, ctx, q);
    const m = await this.posting.mapping(this.prisma, u.tenantId);
    const roles = { cgstOut: m.cgstLedgerId, sgstOut: m.sgstLedgerId, igstOut: m.igstLedgerId, cgstIn: m.cgstInLedgerId, sgstIn: m.sgstInLedgerId, igstIn: m.igstInLedgerId };
    const ids = Object.values(roles).filter((x): x is string => !!x);
    const raw = ids.length ? await this.prisma.$queryRaw<{ month: string; branch_id: string; ledger_id: string; debit: unknown; credit: unknown }[]>(Prisma.sql`
      SELECT to_char(e."txn_date", 'YYYY-MM') AS month, e."branch_id", e."ledger_id", SUM(e."debit") AS debit, SUM(e."credit") AS credit
      FROM "acc_ledger_entry" e
      WHERE e."tenant_id" = ${s.tenantId}::uuid AND e."branch_id" = ANY(${s.branchIds}::uuid[]) AND e."ledger_id" = ANY(${ids}::uuid[])
        AND e."txn_date" >= ${s.from}::date AND e."txn_date" <= ${s.to}::date AND e."doc_type" <> ${OPENING_DOC_TYPE}
      GROUP BY 1, 2, 3`) : [];
    const branches = await this.prisma.branch.findMany({ where: { tenantId: u.tenantId, id: { in: s.branchIds } }, select: { id: true, code: true, gstin: true } });
    const rows = gstSummary(raw.map((r) => ({ month: r.month, branchId: r.branch_id, ledgerId: r.ledger_id, debit: num(r.debit), credit: num(r.credit) })), roles, (id) => branches.find((b) => b.id === id)?.gstin ?? null, await this.taxableMonths(s))
      .map((r) => ({ ...r, branchCode: branches.find((b) => b.id === r.branchId)?.code ?? '' }));
    const shown = q.q?.trim() ? rows.filter((r) => (r.gstin ?? '').includes(q.q!.trim().toUpperCase()) || r.branchCode.includes(q.q!.trim().toUpperCase())) : rows;
    return { rows: shown, summary: { ...this.scopeSummary(s), totals: gstSummaryTotals(shown), source: 'Tax: the GST ledgers of the Ledger Mapping. Taxable value: the lines of authorised invoices and posted bills, less credit and debit notes', missing: Object.entries(roles).filter(([, v]) => !v).map(([k]) => k) } };
  }

  readonly gstColumns: ExportColumn<GstSummaryRow & { branchCode: string }>[] = [
    { header: 'Month', field: 'month' }, { header: 'Branch', field: 'branchCode' }, { header: 'GSTIN', field: 'gstin' },
    { header: 'Taxable value (output)', field: 'taxableOut' }, { header: 'CGST output', field: 'cgstOut' }, { header: 'SGST output', field: 'sgstOut' }, { header: 'IGST output', field: 'igstOut' }, { header: 'Output tax', field: 'output' },
    { header: 'Taxable value (input)', field: 'taxableIn' }, { header: 'CGST input', field: 'cgstIn' }, { header: 'SGST input', field: 'sgstIn' }, { header: 'IGST input', field: 'igstIn' }, { header: 'Input tax', field: 'input' },
    { header: 'Net payable', field: 'net' },
  ];

  /** The rows of the export: the months and GSTINs, then one Total row (the same totals the page shows). */
  gstExportRows(r: Awaited<ReturnType<BooksService['gstSummary']>>): (GstSummaryRow & { branchCode: string })[] {
    return [...r.rows, { month: 'Total', branchId: '', branchCode: '', gstin: null, ...r.summary.totals }];
  }

  // ---------------------------------------------------------------- books check

  /** Each party ledger's balance (all dates, in the scope's branches) beside its open items and money on account now. */
  async partyRows(s: BooksScope) {
    const { tenantId, branchIds } = s;
    const ledgers = await this.prisma.$queryRaw<{ party_id: string; balance: unknown }[]>(Prisma.sql`
      SELECT l."party_id", SUM(e."debit" - e."credit") AS balance
      FROM "acc_ledger_entry" e JOIN "mst_ledger" l ON l."id" = e."ledger_id" AND l."tenant_id" = e."tenant_id"
      WHERE e."tenant_id" = ${tenantId}::uuid AND e."branch_id" = ANY(${branchIds}::uuid[]) AND l."party_id" IS NOT NULL
      GROUP BY l."party_id"`);
    const branch = { in: branchIds };
    const [items, receipts, payments, notes] = await Promise.all([
      this.prisma.openItem.groupBy({ by: ['partyId', 'side'], where: { tenantId, branchId: branch, status: 'OPEN' }, _sum: { amount: true, settledAmount: true } }),
      this.prisma.receipt.groupBy({ by: ['partyId'], where: { tenantId, branchId: branch, status: 'AU' }, _sum: { amount: true, allocatedAmount: true } }),
      this.prisma.payment.groupBy({ by: ['partyId'], where: { tenantId, branchId: branch, status: 'AU' }, _sum: { amount: true, allocatedAmount: true } }),
      this.prisma.note.groupBy({ by: ['partyId', 'kind'], where: { tenantId, branchId: branch, status: 'AU' }, _sum: { total: true, adjustedAmount: true } }),
    ]);
    const open = new Map<string, PartyOpenSide>();
    const get = (id: string) => open.get(id) ?? open.set(id, { receivable: 0, payable: 0, receiptsOnAccount: 0, paymentsOnAccount: 0, debitNotesOpen: 0, creditNotesOpen: 0 }).get(id)!;
    for (const i of items) { const o = get(i.partyId); const left = num(i._sum.amount) - num(i._sum.settledAmount); if (i.side === 'P') o.payable += left; else o.receivable += left; }
    for (const r of receipts) get(r.partyId).receiptsOnAccount += num(r._sum.amount) - num(r._sum.allocatedAmount);
    for (const p of payments) get(p.partyId).paymentsOnAccount += num(p._sum.amount) - num(p._sum.allocatedAmount);
    for (const n of notes) { const o = get(n.partyId); const left = num(n._sum.total) - num(n._sum.adjustedAmount); if (n.kind === 'DEBIT') o.debitNotesOpen += left; else o.creditNotesOpen += left; }
    const ids = [...new Set([...ledgers.map((l) => l.party_id), ...open.keys()])];
    const parties = ids.length ? await this.prisma.party.findMany({ where: { tenantId, id: { in: ids } }, select: { id: true, code: true, name: true } }) : [];
    return ids.map((id) => {
      const p = parties.find((x) => x.id === id);
      return { partyId: id, partyCode: p?.code ?? '', partyName: p?.name ?? '', ledgerBalance: num(ledgers.find((l) => l.party_id === id)?.balance), open: get(id) };
    });
  }

  /**
   * The books check: the Trial Balance balances (the year to ?to), the Balance Sheet balances (as on ?to), and each
   * party ledger equals its open items and money on account (now). Each check with pass or fail and the difference.
   */
  async booksCheck(u: AuthUser, ctx: WorkContext, q: BooksQuery) {
    const s = await this.scope(u, ctx, q, true);
    const sums = await this.ledgerSums(s);
    const tb = trialBalance(sums, s.withOpening);
    const bs = balanceSheet(sums, s.withOpening);
    const party = partyOpenItemsCheck(await this.partyRows(s));
    // A role hiding opening_balance sees each failing party's difference, not the balances it comes from.
    const partyCheck: BooksCheck = s.withOpening ? party : { ...party, details: (party.details as { partyId: string; partyCode: string; partyName: string; difference: number }[]).map(({ partyId, partyCode, partyName, difference }) => ({ partyId, partyCode, partyName, difference })) };
    const checks = [trialBalanceCheck(tb.totals), balanceSheetCheck(bs), partyCheck];
    return { checks, pass: checks.every((c) => c.pass), summary: { ...this.scopeSummary(s), asOn: s.to } };
  }
}

