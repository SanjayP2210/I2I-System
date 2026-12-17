import { Body, Controller, Get, HttpCode, Injectable, Module, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, Context, CurrentUser, RequirePerm, WorkContext } from '../common/auth';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { exportList } from '../common/list-tools';
import { MastersModule } from '../masters/masters.module';
import { MasterApprovalService } from '../masters/master-approval';
import {
  AccActDto, AllocateDto, ChequeReturnDto, ChequeReturnListQuery, JournalDto, ReturnableReceiptsQuery, UpdateChequeReturnDto, JournalListQuery, LedgerMappingDto, LedgerViewQuery, OpenItemsQuery, PartyBalanceQuery, ReceiptDto, ReceiptListQuery, ReceivablesQuery,
  UpdateJournalDto, UpdateReceiptDto,
} from './accounts.dto';
import { day, fail, PostingService, ymd } from './posting.service';
import { OpenItemService } from './open-items.service';
import { ReceiptService } from './receipt.service';
import { ChequeReturnService } from './cheque-return.service';
import { JournalService } from './journal.service';
import { AccountsReportService, LedgerViewRow, PartyBalanceRow, ReceivableRow } from './reports.service';
import { TdsService } from './tds.service';
import { VendorBillService } from './vendor-bill.service';
import { PaymentService } from './payment.service';
import { NoteService } from './note.service';
import { OpeningService } from './opening.service';
import { PayablesReportService } from './payables-reports.service';
import {
  NotesController, OpeningBalancesController, PayablesReportsController, PaymentsController, TdsChallansController, TdsReturnController, TdsSectionsController, VendorBillsController,
} from './payables.controller';
import { TdsChallanService } from './tds-challan.service';
import { BooksService } from './books.service';
import { BooksController } from './books.controller';
import { ClosingStockService } from './closing-stock.service';
import { YearChecksService } from './year-checks.service';
import { YearProofService } from './year-proof.service';
import { YearCloseService } from './year-close.service';
import { YearCloseController } from './year-close.controller';
import { IntegrationsModule } from '../integrations/integrations.module';

const MAPPING = 'acc.ledger_mapping';
const SINGLE = [
  'salesLedgerId', 'cgstLedgerId', 'sgstLedgerId', 'igstLedgerId', 'roundOffLedgerId', 'receivableLedgerId',
  // 4b
  'purchaseLedgerId', 'cgstInLedgerId', 'sgstInLedgerId', 'igstInLedgerId', 'payableLedgerId', 'tdsPayableLedgerId', 'openingSuspenseLedgerId',
  // 6a
  'reservesLedgerId',
  // 6 follow-up
  'closingStockLedgerId', 'stockChangeLedgerId',
] as const;
const LEDGER = { select: { id: true, code: true, name: true, group: true } } as const;

/**
 * Ledger Mapping (4a): the ledgers postings use (sales, CGST, SGST, IGST, round-off, the receivable control), the bank
 * and cash ledgers receipts may use, and the books lock date. One row per company, made with the company. Each
 * ledger must be the company's, approved and active. rowVersion; audited.
 */
@Injectable()
export class LedgerMappingService {
  constructor(private prisma: PrismaService, private audit: AuditService, private masters: MasterApprovalService, private posting: PostingService) {}

  async get(u: AuthUser) {
    const m = await this.prisma.ledgerMapping.findUnique({
      where: { tenantId: u.tenantId },
      include: {
        salesLedger: LEDGER, cgstLedger: LEDGER, sgstLedger: LEDGER, igstLedger: LEDGER, roundOffLedger: LEDGER, receivableLedger: LEDGER,
        purchaseLedger: LEDGER, cgstInLedger: LEDGER, sgstInLedger: LEDGER, igstInLedger: LEDGER, payableLedger: LEDGER, tdsPayableLedger: LEDGER, openingSuspenseLedger: LEDGER, reservesLedger: LEDGER,
        closingStockLedger: LEDGER, stockChangeLedger: LEDGER,
      },
    });
    const ids = [...(m?.bankLedgerIds ?? []), ...(m?.cashLedgerIds ?? [])];
    const ledgers = ids.length ? await this.prisma.ledger.findMany({ where: { tenantId: u.tenantId, id: { in: ids } }, select: LEDGER.select }) : [];
    const pick = (list: string[]) => list.map((id) => ledgers.find((l) => l.id === id)).filter(Boolean);
    const base = m ?? (await this.posting.mapping(this.prisma, u.tenantId));
    return { ...base, lockedUntil: base.lockedUntil ? ymd(base.lockedUntil) : null, bankLedgers: pick(base.bankLedgerIds), cashLedgers: pick(base.cashLedgerIds) };
  }

  async update(u: AuthUser, dto: LedgerMappingDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.ledgerMapping.findUnique({ where: { tenantId: u.tenantId } });
      // 6a: the lock date of a hard-closed year moves back only by re-opening the year.
      const closed = await tx.financialYear.findFirst({ where: { tenantId: u.tenantId, closeState: 'HARD' }, orderBy: { endDate: 'desc' }, select: { code: true, endDate: true } });
      if (closed && (!dto.lockedUntil || dto.lockedUntil.slice(0, 10) < ymd(closed.endDate))) throw fail('YEAR_HARD_CLOSED', `Financial year ${closed.code} is closed: the books stay locked up to ${ymd(closed.endDate)}. Re-open the year to move the date back`, 'lockedUntil');
      const ids = [...SINGLE.map((k) => dto[k]).filter((x): x is string => !!x), ...dto.bankLedgerIds, ...dto.cashLedgerIds];
      for (const id of new Set(ids)) await this.masters.assertUsable(tx, 'ledger', u.tenantId, id);
      // The closing stock is an asset, its other side a profit and loss ledger: the statements depend on it.
      for (const [field, groups, what] of [['closingStockLedgerId', ['ASSET'], 'an asset'], ['stockChangeLedgerId', ['INCOME', 'EXPENSE'], 'an income or expense']] as const) {
        if (dto[field] && !(await tx.ledger.findFirst({ where: { id: dto[field]!, tenantId: u.tenantId, group: { in: [...groups] } }, select: { id: true } }))) throw fail('LEDGER_GROUP', `Choose ${what} ledger`, field);
      }
      const data = {
        // A ledger left out keeps its mapping (a client written before 4b sends only its own fields); null clears it.
        ...Object.fromEntries(SINGLE.map((k) => [k, dto[k] === undefined ? (before?.[k] ?? null) : dto[k]])),
        bankLedgerIds: [...new Set(dto.bankLedgerIds)], cashLedgerIds: [...new Set(dto.cashLedgerIds)], lockedUntil: dto.lockedUntil ? day(dto.lockedUntil) : null,
      } as Prisma.LedgerMappingUncheckedUpdateInput;
      if (!before) {
        if (dto.rowVersion !== 0) assertVersionMatched(0);
        await tx.ledgerMapping.create({ data: { ...(data as Prisma.LedgerMappingUncheckedCreateInput), tenantId: u.tenantId, createdBy: u.userId, updatedBy: u.userId } });
      } else {
        const res = await tx.ledgerMapping.updateMany({ where: { tenantId: u.tenantId, rowVersion: dto.rowVersion }, data: { ...(data as Prisma.LedgerMappingUncheckedUpdateManyInput), ...versionBump(u) } });
        assertVersionMatched(res.count);
      }
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: MAPPING, entityId: before?.id, before, after: data }, tx);
      return null;
    }).then(() => this.get(u));
  }
}

@ApiTags('accounts')
@Controller('accounts/ledger-mapping')
export class LedgerMappingController {
  constructor(private svc: LedgerMappingService, private openItems: OpenItemService) {}
  @Get() @RequirePerm('acc.ledger_mapping.view') get(@CurrentUser() u: AuthUser) { return this.svc.get(u); }
  @Put() @RequirePerm('acc.ledger_mapping.edit') update(@CurrentUser() u: AuthUser, @Body() d: LedgerMappingDto) { return this.svc.update(u, d); }
  /** Posts issued invoices whose sales posting failed (for example before the mapping was complete). */
  @Post('post-pending') @HttpCode(200) @RequirePerm('acc.ledger_mapping.edit') postPending(@CurrentUser() u: AuthUser) { return this.openItems.postPending(u); }
}

@ApiTags('accounts')
@Controller('accounts/receipts')
export class ReceiptsController {
  constructor(private svc: ReceiptService, private audit: AuditService) {}
  /** The list as .xlsx (same filters); instrument columns left out for a role hiding bank_details. Audited EXPORT. */
  @Get('export') @RequirePerm('acc.receipt.export')
  export(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: ReceiptListQuery) {
    return exportList(this.audit, u, 'receipts', this.svc.exportColumns, (take) => this.svc.exportRows(u, ctx, q, take), q);
  }
  @Get() @RequirePerm('acc.receipt.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: ReceiptListQuery) { return this.svc.list(u, ctx, q); }
  /** A party's open bills in the branch and the default (oldest first) allocation of ?amount. */
  @Get('open-items') @RequirePerm('acc.receipt.view') openItems(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: OpenItemsQuery) { return this.svc.openItemsFor(u, ctx, q); }
  @Get(':id') @RequirePerm('acc.receipt.view') get(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, ctx, id); }
  @Post() @RequirePerm('acc.receipt.create') create(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: ReceiptDto) { return this.svc.create(u, ctx, d); }
  @Put(':id') @RequirePerm('acc.receipt.edit') update(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateReceiptDto) { return this.svc.update(u, ctx, id, d); }
  @Post(':id/submit') @HttpCode(200) @RequirePerm('acc.receipt.edit') submit(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: AccActDto) { return this.svc.act(u, ctx, id, 'submit', d); }
  /** Approves; the last approval numbers it, posts it (Dr bank or cash, Cr party) and settles the allocated bills. */
  @Post(':id/approve') @HttpCode(200) @RequirePerm('acc.receipt.approve') approve(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: AccActDto) { return this.svc.act(u, ctx, id, 'approve', d); }
  @Post(':id/reject') @HttpCode(200) @RequirePerm('acc.receipt.approve') reject(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: AccActDto) { return this.svc.act(u, ctx, id, 'reject', d); }
  /** Cancels; a posted receipt is reversed and its allocations released. */
  @Post(':id/cancel') @HttpCode(200) @RequirePerm('acc.receipt.cancel') cancel(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: AccActDto) { return this.svc.act(u, ctx, id, 'cancel', d); }
  /** Allocates a posted receipt's advance to open bills (left out: oldest first). */
  @Post(':id/allocate') @HttpCode(200) @RequirePerm('acc.receipt.edit') allocate(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: AllocateDto) { return this.svc.allocate(u, ctx, id, d); }
}

@ApiTags('accounts')
@Controller('accounts/cheque-returns')
export class ChequeReturnsController {
  constructor(private svc: ChequeReturnService, private audit: AuditService) {}
  /** The list as .xlsx (same filters). Audited EXPORT. */
  @Get('export') @RequirePerm('acc.cheque_return.export')
  export(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: ChequeReturnListQuery) {
    return exportList(this.audit, u, 'cheque-returns', this.svc.exportColumns, (take) => this.svc.exportRows(u, ctx, q, take), q);
  }
  @Get() @RequirePerm('acc.cheque_return.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: ChequeReturnListQuery) { return this.svc.list(u, ctx, q); }
  /** Posted receipts of the branch, of any year, that can still be returned (?q: number or party). */
  @Get('receipts') @RequirePerm('acc.cheque_return.view') returnable(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: ReturnableReceiptsQuery) { return this.svc.returnable(u, ctx, q); }
  @Get(':id') @RequirePerm('acc.cheque_return.view') get(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, ctx, id); }
  @Post() @RequirePerm('acc.cheque_return.create') create(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: ChequeReturnDto) { return this.svc.create(u, ctx, d); }
  @Put(':id') @RequirePerm('acc.cheque_return.edit') update(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateChequeReturnDto) { return this.svc.update(u, ctx, id, d); }
  @Post(':id/submit') @HttpCode(200) @RequirePerm('acc.cheque_return.edit') submit(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: AccActDto) { return this.svc.act(u, ctx, id, 'submit', d); }
  /** Approves; the last approval numbers it, posts Dr party, Cr bank in the working year, opens the bills again and marks the receipt Returned. */
  @Post(':id/approve') @HttpCode(200) @RequirePerm('acc.cheque_return.approve') approve(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: AccActDto) { return this.svc.act(u, ctx, id, 'approve', d); }
  @Post(':id/reject') @HttpCode(200) @RequirePerm('acc.cheque_return.approve') reject(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: AccActDto) { return this.svc.act(u, ctx, id, 'reject', d); }
  /** Cancels with a reason; a posted one is reversed and the receipt is money on account again. */
  @Post(':id/cancel') @HttpCode(200) @RequirePerm('acc.cheque_return.cancel') cancel(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: AccActDto) { return this.svc.act(u, ctx, id, 'cancel', d); }
}

@ApiTags('accounts')
@Controller('accounts/journals')
export class JournalsController {
  constructor(private svc: JournalService, private audit: AuditService) {}
  /** The list as .xlsx (same filters). Audited EXPORT. */
  @Get('export') @RequirePerm('acc.journal.export')
  export(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: JournalListQuery) {
    return exportList(this.audit, u, 'journals', this.svc.exportColumns, (take) => this.svc.exportRows(u, ctx, q, take), q);
  }
  @Get() @RequirePerm('acc.journal.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: JournalListQuery) { return this.svc.list(u, ctx, q); }
  @Get(':id') @RequirePerm('acc.journal.view') get(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, ctx, id); }
  @Post() @RequirePerm('acc.journal.create') create(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: JournalDto) { return this.svc.create(u, ctx, d); }
  @Put(':id') @RequirePerm('acc.journal.edit') update(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateJournalDto) { return this.svc.update(u, ctx, id, d); }
  @Post(':id/submit') @HttpCode(200) @RequirePerm('acc.journal.edit') submit(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: AccActDto) { return this.svc.act(u, ctx, id, 'submit', d); }
  /** Approves; the last approval numbers it from the JV series and posts its lines. */
  @Post(':id/approve') @HttpCode(200) @RequirePerm('acc.journal.approve') approve(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: AccActDto) { return this.svc.act(u, ctx, id, 'approve', d); }
  @Post(':id/reject') @HttpCode(200) @RequirePerm('acc.journal.approve') reject(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: AccActDto) { return this.svc.act(u, ctx, id, 'reject', d); }
  /** Cancels; a posted journal gets reversing rows. */
  @Post(':id/cancel') @HttpCode(200) @RequirePerm('acc.journal.cancel') cancel(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: AccActDto) { return this.svc.act(u, ctx, id, 'cancel', d); }
}

@ApiTags('accounts')
@Controller('accounts')
export class AccountsReportsController {
  constructor(private svc: AccountsReportService) {}
  /** Open items by party with ageing buckets (?asOf, ?buckets=30,60,90, ?partyId, ?overdueOnly, q). */
  @Get('receivables') @RequirePerm('acc.open_item.view') receivables(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: ReceivablesQuery) { return this.svc.receivablesList(u, ctx, q); }
  @Get('receivables/items') @RequirePerm('acc.open_item.view') items(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: ReceivablesQuery) { return this.svc.receivableItems(u, ctx, q); }
  @Get('receivables/export') @RequirePerm('acc.open_item.export')
  async exportReceivables(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: ReceivablesQuery) {
    const r = await this.svc.receivables(u, ctx, q);
    return exportList<ReceivableRow>(this.svc.audit, u, 'receivables', this.svc.receivableColumns(r.buckets), async () => r.rows, q);
  }
  @Get('party-balance') @RequirePerm('acc.open_item.view') partyBalance(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: PartyBalanceQuery) { return this.svc.partyBalanceList(u, ctx, q); }
  @Get('party-balance/export') @RequirePerm('acc.open_item.export')
  exportPartyBalance(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: PartyBalanceQuery) {
    return exportList<PartyBalanceRow>(this.svc.audit, u, 'party-balance', this.svc.partyBalanceColumns, async () => this.svc.partyBalances(u, ctx, q), q);
  }
  /** A ledger's rows with running balance (?ledgerId required; from, to: default the working year; voucherTypeId). */
  @Get('ledger') @RequirePerm('acc.ledger_entry.view') ledger(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: LedgerViewQuery) { return this.svc.ledgerViewList(u, ctx, q); }
  @Get('ledger/export') @RequirePerm('acc.ledger_entry.export')
  async exportLedger(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: LedgerViewQuery) {
    const r = await this.svc.ledgerView(u, ctx, q);
    return exportList<LedgerViewRow>(this.svc.audit, u, 'ledger', this.svc.ledgerColumns, async () => r.rows, q);
  }
}

/**
 * AccountsModule (04, G; Phase 4a): the voucher engine (PostingService), open items and the sales posting of issued
 * invoices (OpenItemService, exported to Dispatch for cancellations and to Orders for Invoice Clearance), receipts
 * with allocation, journals, ledger mapping and the receivables, party balance and ledger reports. Phase 4b: TDS
 * sections, vendor bills (three-way match), vendor payments, debit and credit notes, opening balances and the payables
 * reports.
 */
@Module({
  imports: [MastersModule, IntegrationsModule],
  providers: [
    PostingService, OpenItemService, ReceiptService, JournalService, LedgerMappingService, AccountsReportService,
    // 4b
    TdsService, VendorBillService, PaymentService, NoteService, OpeningService, PayablesReportService,
    // 4c-1
    TdsChallanService,
    // 4c-2
    BooksService,
    // 6a
    YearChecksService, YearProofService, YearCloseService,
    // 6 follow-up
    ClosingStockService, ChequeReturnService,
  ],
  controllers: [
    LedgerMappingController, ReceiptsController, ChequeReturnsController, JournalsController, AccountsReportsController,
    TdsSectionsController, VendorBillsController, PaymentsController, NotesController, OpeningBalancesController, PayablesReportsController,
    TdsChallansController, TdsReturnController,
    BooksController,
    YearCloseController,
  ],
  exports: [PostingService, OpenItemService, NoteService],
})
export class AccountsModule {}
