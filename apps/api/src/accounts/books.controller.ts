import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AuthUser, Context, CurrentUser, RequirePerm, WorkContext } from '../common/auth';
import { exportList } from '../common/list-tools';
import { BooksService, CashBankRow, StatementLine } from './books.service';
import { LedgerViewRow } from './reports.service';
import { BooksQuery, CashBankBookQuery, DayBookQuery } from './books.dto';

/**
 * Books of account (4c-2): each report with its filters (X-Branch or ?allBranches, X-FY, ?from, ?to, ?ledgerGroup),
 * totals and an .xlsx export (audited EXPORT; opening columns left out for a role hiding opening_balance), and the
 * books check. The Ledger report is the Ledger View (GET /accounts/ledger, acc.ledger_entry).
 */
@ApiTags('accounts')
@Controller('accounts/books')
export class BooksController {
  constructor(private svc: BooksService) {}

  @Get('trial-balance') @RequirePerm('acc.trial_balance.view')
  trialBalance(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: BooksQuery) { return this.svc.trialBalance(u, ctx, q); }
  @Get('trial-balance/export') @RequirePerm('acc.trial_balance.export')
  async exportTrialBalance(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: BooksQuery) {
    const r = await this.svc.trialBalance(u, ctx, q);
    return exportList(this.svc.audit, u, 'trial-balance', this.svc.trialBalanceColumns(r.summary.withOpening), async () => r.rows as Record<string, unknown>[], q);
  }

  /** Every ledger row of the period (?voucherTypeId, ?ledgerGroup, q: number, narration or ledger). */
  @Get('day-book') @RequirePerm('acc.day_book.view')
  dayBook(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: DayBookQuery) { return this.svc.dayBook(u, ctx, q); }
  @Get('day-book/export') @RequirePerm('acc.day_book.export')
  exportDayBook(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: DayBookQuery) {
    return exportList(this.svc.audit, u, 'day-book', this.svc.dayBookColumns, (take) => this.svc.dayBookRows(u, ctx, q, take), q);
  }

  /** Without ?ledgerId: each cash and bank ledger's opening, receipts, payments and closing. With it: that ledger's statement. */
  @Get('cash-bank') @RequirePerm('acc.cash_bank_book.view')
  cashBank(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: CashBankBookQuery) {
    return q.ledgerId ? this.svc.cashBankStatement(u, ctx, q, true) : this.svc.cashBankSummary(u, ctx, q);
  }
  @Get('cash-bank/export') @RequirePerm('acc.cash_bank_book.export')
  async exportCashBank(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: CashBankBookQuery) {
    if (q.ledgerId) {
      const r = await this.svc.cashBankStatement(u, ctx, q, false) as { rows: LedgerViewRow[] };
      return exportList<LedgerViewRow>(this.svc.audit, u, 'cash-bank-book', this.svc.reportsLedgerColumns(), async () => r.rows, q);
    }
    const r = await this.svc.cashBankSummary(u, ctx, q);
    return exportList<CashBankRow>(this.svc.audit, u, 'cash-bank-book', this.svc.cashBankColumns(r.summary.withOpening), async () => r.rows, q);
  }

  @Get('profit-loss') @RequirePerm('acc.profit_loss.view')
  profitLoss(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: BooksQuery) { return this.svc.profitAndLoss(u, ctx, q); }
  @Get('profit-loss/export') @RequirePerm('acc.profit_loss.export')
  async exportProfitLoss(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: BooksQuery) {
    const r = await this.svc.profitAndLoss(u, ctx, q);
    return exportList<StatementLine>(this.svc.audit, u, 'profit-and-loss', this.svc.statementColumns, async () => this.svc.profitAndLossLines(r), q);
  }

  /** As on ?to (default the year's last day); ?from is not used (the year to date). */
  @Get('balance-sheet') @RequirePerm('acc.balance_sheet.view')
  balanceSheet(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: BooksQuery) { return this.svc.balanceSheet(u, ctx, q); }
  @Get('balance-sheet/export') @RequirePerm('acc.balance_sheet.export')
  async exportBalanceSheet(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: BooksQuery) {
    const r = await this.svc.balanceSheet(u, ctx, q);
    return exportList<StatementLine>(this.svc.audit, u, 'balance-sheet', this.svc.statementColumns, async () => this.svc.balanceSheetLines(r), q);
  }

  /** Output and input GST by month and branch GSTIN: the tax from the mapped GST ledgers, the taxable value beside it from the document lines. */
  @Get('gst-summary') @RequirePerm('acc.gst_summary.view')
  gst(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: BooksQuery) { return this.svc.gstSummary(u, ctx, q); }
  @Get('gst-summary/export') @RequirePerm('acc.gst_summary.export')
  async exportGst(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: BooksQuery) {
    const r = await this.svc.gstSummary(u, ctx, q);
    return exportList(this.svc.audit, u, 'gst-summary', this.svc.gstColumns, async () => this.svc.gstExportRows(r), q);
  }

  /** Trial Balance balanced, Balance Sheet balanced, party ledgers equal to their open items: each with pass and difference. */
  @Get('check') @RequirePerm('acc.books_check.view')
  check(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: BooksQuery) { return this.svc.booksCheck(u, ctx, q); }
}
