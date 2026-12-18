import { BadRequestException, Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import type { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { checkedUpload, uploadOptions } from '../common/uploads';
import { ApiTags } from '@nestjs/swagger';
import { NoteKind } from '@erp/shared';
import { AuditService } from '../common/audit.service';
import { AuthUser, Context, CurrentUser, RequirePerm, WorkContext } from '../common/auth';
import { exportList, exportSheets } from '../common/list-tools';
import { RowVersionDto } from '../dispatch/dispatch.dto';
import { AccActDto, AllocateDto, OpenItemsQuery } from './accounts.dto';
import {
  BillableQuery, EndTdsSectionDto, NoteDto, NoteListQuery, NoteSourcesQuery, OpeningDto, OpeningListQuery, PayablesQuery, PaymentDto, PaymentListQuery, SettlementQuery, TdsReportQuery,
  Tds26qQuery, TdsChallanDto, TdsChallanListQuery, TdsReturnQuery, TdsSectionDto, TdsSectionListQuery, UpdateNoteDto, UpdateTdsChallanDto, UpdateOpeningDto, UpdatePaymentDto, UpdateTdsSectionDto, UpdateVendorBillDto, VendorBillDto, VendorBillListQuery, VendorLedgerQuery,
} from './payables.dto';
import { TdsService } from './tds.service';
import { TdsChallanService } from './tds-challan.service';
import { VendorBillService } from './vendor-bill.service';
import { PaymentService } from './payment.service';
import { NoteService } from './note.service';
import { OpeningService } from './opening.service';
import { PrismaService } from '../prisma.service';
import { allowedValues, buildTemplate } from '../import/templates';
import { PayablesReportService, SettlementRow, TdsRow } from './payables-reports.service';
import { ReceivableRow } from './reports.service';

@ApiTags('accounts')
@Controller('accounts/tds-sections')
export class TdsSectionsController {
  constructor(private svc: TdsService, private audit: AuditService) {}
  @Get('export') @RequirePerm('acc.tds_section.export')
  export(@CurrentUser() u: AuthUser, @Query() q: TdsSectionListQuery) { return exportList(this.audit, u, 'tds-sections', this.svc.exportColumns, (take) => this.svc.exportRows(u, q, take), q); }
  /** Sections and their dated rates (?on=date: approved rows in force that day). */
  @Get() @RequirePerm('acc.tds_section.view') list(@CurrentUser() u: AuthUser, @Query() q: TdsSectionListQuery) { return this.svc.list(u, q); }
  @Get(':id') @RequirePerm('acc.tds_section.view') get(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, id); }
  @Post() @RequirePerm('acc.tds_section.create') create(@CurrentUser() u: AuthUser, @Body() d: TdsSectionDto) { return this.svc.create(u, d); }
  @Put(':id') @RequirePerm('acc.tds_section.edit') update(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateTdsSectionDto) { return this.svc.update(u, id, d); }
  @Post(':id/approve') @HttpCode(200) @RequirePerm('acc.tds_section.approve') approve(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: AccActDto) { return this.svc.decide(u, id, true, d); }
  @Post(':id/reject') @HttpCode(200) @RequirePerm('acc.tds_section.approve') reject(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: AccActDto) { return this.svc.decide(u, id, false, d); }
  /** Ends an approved rate on a date. */
  @Post(':id/end') @HttpCode(200) @RequirePerm('acc.tds_section.edit') end(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: EndTdsSectionDto) { return this.svc.end(u, id, d); }
}

@ApiTags('accounts')
@Controller('accounts/vendor-bills')
export class VendorBillsController {
  constructor(private svc: VendorBillService, private audit: AuditService) {}
  @Get('export') @RequirePerm('acc.vendor_bill.export')
  export(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: VendorBillListQuery) {
    return exportList(this.audit, u, 'vendor-bills', this.svc.exportColumns, (take) => this.svc.exportRows(u, ctx, q, take), q);
  }
  @Get() @RequirePerm('acc.vendor_bill.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: VendorBillListQuery) { return this.svc.list(u, ctx, q); }
  /** GRN lines of the vendor still to bill, with QC accepted quantity and PO rate (?vendorId, ?poId, ?grnId). */
  @Get('billable') @RequirePerm('acc.vendor_bill.view') billable(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: BillableQuery) { return this.svc.billable(u, ctx, q); }
  @Get(':id') @RequirePerm('acc.vendor_bill.view') get(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, ctx, id); }
  @Post() @RequirePerm('acc.vendor_bill.create') create(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: VendorBillDto) { return this.svc.create(u, ctx, d); }
  @Put(':id') @RequirePerm('acc.vendor_bill.edit') update(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateVendorBillDto) { return this.svc.update(u, ctx, id, d); }
  /** Submits; refused on a three-way match mismatch not overridden (MATCH_FAILED). */
  @Post(':id/submit') @HttpCode(200) @RequirePerm('acc.vendor_bill.edit') submit(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: AccActDto) { return this.svc.act(u, ctx, id, 'submit', d); }
  /** Approves; the last approval matches again, numbers it, posts it and makes the payable open item. */
  @Post(':id/approve') @HttpCode(200) @RequirePerm('acc.vendor_bill.approve') approve(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: AccActDto) { return this.svc.act(u, ctx, id, 'approve', d); }
  @Post(':id/reject') @HttpCode(200) @RequirePerm('acc.vendor_bill.approve') reject(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: AccActDto) { return this.svc.act(u, ctx, id, 'reject', d); }
  @Post(':id/cancel') @HttpCode(200) @RequirePerm('acc.vendor_bill.cancel') cancel(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: AccActDto) { return this.svc.act(u, ctx, id, 'cancel', d); }
  /** Admin only: passes a three-way match mismatch with a reason (sys_override_log). */
  @Post(':id/override-match') @HttpCode(200) @RequirePerm('acc.vendor_bill.override') override(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: AccActDto) { return this.svc.overrideMatch(u, ctx, id, d); }
}

@ApiTags('accounts')
@Controller('accounts/payments')
export class PaymentsController {
  constructor(private svc: PaymentService, private audit: AuditService) {}
  @Get('export') @RequirePerm('acc.payment.export')
  export(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: PaymentListQuery) {
    return exportList(this.audit, u, 'payments', this.svc.exportColumns, (take) => this.svc.exportRows(u, ctx, q, take), q);
  }
  @Get() @RequirePerm('acc.payment.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: PaymentListQuery) { return this.svc.list(u, ctx, q); }
  /** A vendor's open bills in the branch and the default (oldest first) allocation of ?amount. */
  @Get('open-items') @RequirePerm('acc.payment.view') openItems(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: OpenItemsQuery) { return this.svc.openItemsFor(u, ctx, q); }
  @Get(':id') @RequirePerm('acc.payment.view') get(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, ctx, id); }
  @Post() @RequirePerm('acc.payment.create') create(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: PaymentDto) { return this.svc.create(u, ctx, d); }
  @Put(':id') @RequirePerm('acc.payment.edit') update(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdatePaymentDto) { return this.svc.update(u, ctx, id, d); }
  @Post(':id/submit') @HttpCode(200) @RequirePerm('acc.payment.edit') submit(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: AccActDto) { return this.svc.act(u, ctx, id, 'submit', d); }
  /** Approves; the last approval numbers it, posts it (Dr vendor, Cr bank or cash and TDS) and settles the bills. */
  @Post(':id/approve') @HttpCode(200) @RequirePerm('acc.payment.approve') approve(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: AccActDto) { return this.svc.act(u, ctx, id, 'approve', d); }
  @Post(':id/reject') @HttpCode(200) @RequirePerm('acc.payment.approve') reject(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: AccActDto) { return this.svc.act(u, ctx, id, 'reject', d); }
  /** Cancels with a reason; a posted payment is reversed and its bills owe again. */
  @Post(':id/cancel') @HttpCode(200) @RequirePerm('acc.payment.cancel') cancel(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: AccActDto) { return this.svc.act(u, ctx, id, 'cancel', d); }
  @Post(':id/allocate') @HttpCode(200) @RequirePerm('acc.payment.edit') allocate(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: AllocateDto) { return this.svc.allocate(u, ctx, id, d); }
}

@ApiTags('accounts')
@Controller('accounts/notes')
export class NotesController {
  constructor(private svc: NoteService, private audit: AuditService) {}
  @Get('export') @RequirePerm('acc.note.export')
  export(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: NoteListQuery) {
    return exportList(this.audit, u, 'notes', this.svc.exportColumns, (take) => this.svc.exportRows(u, ctx, q, take), q);
  }
  @Get() @RequirePerm('acc.note.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: NoteListQuery) { return this.svc.list(u, ctx, q); }
  /** Posted bills (?kind=DEBIT) or issued invoices (CREDIT) a note may be made against, with room left. */
  @Get('sources') @RequirePerm('acc.note.view') sources(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: NoteSourcesQuery) { return this.svc.sources(u, ctx, q); }
  @Get('sources/:kind/:id') @RequirePerm('acc.note.view')
  source(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('kind') kind: string, @Param('id', ParseUUIDPipe) id: string, @Query('exceptNoteId') except?: string) {
    return this.svc.sourceDetail(u, ctx, (kind === 'CREDIT' ? 'CREDIT' : 'DEBIT') as NoteKind, id, except);
  }
  /** A draft debit note for a QC rejection memo, against the posted bill that charged for its GRN line. */
  @Post('from-rejection/:memoId') @RequirePerm('acc.note.create') fromRejection(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('memoId', ParseUUIDPipe) id: string) { return this.svc.fromRejection(u, ctx, id); }
  @Get(':id') @RequirePerm('acc.note.view') get(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, ctx, id); }
  @Post() @RequirePerm('acc.note.create') create(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: NoteDto) { return this.svc.create(u, ctx, d); }
  @Put(':id') @RequirePerm('acc.note.edit') update(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateNoteDto) { return this.svc.update(u, ctx, id, d); }
  @Post(':id/submit') @HttpCode(200) @RequirePerm('acc.note.edit') submit(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: AccActDto) { return this.svc.act(u, ctx, id, 'submit', d); }
  @Post(':id/approve') @HttpCode(200) @RequirePerm('acc.note.approve') approve(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: AccActDto) { return this.svc.act(u, ctx, id, 'approve', d); }
  @Post(':id/reject') @HttpCode(200) @RequirePerm('acc.note.approve') reject(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: AccActDto) { return this.svc.act(u, ctx, id, 'reject', d); }
  @Post(':id/cancel') @HttpCode(200) @RequirePerm('acc.note.cancel') cancel(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: AccActDto) { return this.svc.act(u, ctx, id, 'cancel', d); }
  /** The party's open bills (debit note) or invoices (credit note) the note's unadjusted amount may settle, with the default (oldest first). */
  @Get(':id/applicable') @RequirePerm('acc.note.view') applicable(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.applicable(u, ctx, id); }
  /** Applies a posted note's unadjusted amount to other open bills or invoices of the party (left out: oldest first). */
  @Post(':id/apply') @HttpCode(200) @RequirePerm('acc.note.edit') apply(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: AllocateDto) { return this.svc.apply(u, ctx, id, d); }
  /** A credit note's e-invoice jobs, newest first. */
  @Get(':id/einvoice') @RequirePerm('acc.note_einvoice.view') einvoice(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.einvoiceJobs(u, ctx, id); }
  /** Retries a failed IRN job of a credit note (rowVersion of the note). */
  @Post(':id/einvoice/retry') @HttpCode(200) @RequirePerm('acc.note_einvoice.create')
  einvoiceRetry(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: RowVersionDto) { return this.svc.einvoiceRetry(u, ctx, id, d.rowVersion); }
}

@ApiTags('accounts')
@Controller('accounts/tds-challans')
export class TdsChallansController {
  constructor(private svc: TdsChallanService, private audit: AuditService) {}
  @Get('export') @RequirePerm('acc.tds_challan.export')
  export(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: TdsChallanListQuery) {
    return exportList(this.audit, u, 'tds-challans', this.svc.exportColumns, (take) => this.svc.exportRows(u, ctx, q, take), q);
  }
  @Get() @RequirePerm('acc.tds_challan.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: TdsChallanListQuery) { return this.svc.list(u, ctx, q); }
  @Get(':id') @RequirePerm('acc.tds_challan.view') get(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, ctx, id); }
  @Post() @RequirePerm('acc.tds_challan.create') create(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: TdsChallanDto) { return this.svc.create(u, ctx, d); }
  @Put(':id') @RequirePerm('acc.tds_challan.edit') update(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateTdsChallanDto) { return this.svc.update(u, ctx, id, d); }
  /** Deactivates a challan entered by mistake, with a reason. */
  @Post(':id/deactivate') @HttpCode(200) @RequirePerm('acc.tds_challan.edit') deactivate(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: AccActDto) { return this.svc.deactivate(u, ctx, id, d); }
}

@ApiTags('accounts')
@Controller('accounts/tds-return')
export class TdsReturnController {
  constructor(private svc: TdsChallanService, private audit: AuditService) {}
  /** Section-wise deductions with their challan, the challans and the section summary (?from, ?to: default the working year; ?sectionCode). */
  @Get() @RequirePerm('acc.tds_return.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: TdsReturnQuery) { return this.svc.tdsReturnList(u, ctx, q); }
  /** The return as one workbook: Deductions, Challans and Summary sheets. */
  @Get('export') @RequirePerm('acc.tds_return.export')
  async export(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: TdsReturnQuery) {
    return exportSheets(this.audit, u, 'tds-return', await this.svc.tdsReturnSheets(u, ctx, q), q);
  }
  /** Whether the Form 26Q file of a quarter of the working year can be made, and what stops it (?quarter=Q1 to Q4). */
  @Get('26q/check') @RequirePerm('acc.tds_return.view')
  check26q(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: Tds26qQuery) { return this.svc.tds26qCheck(u, ctx, q); }
  /** The Form 26Q text file of the quarter, for the File Validation Utility; refused (TDS_RETURN_NOT_READY) while a deduction has no challan or a challan does not match. */
  @Get('26q') @RequirePerm('acc.tds_return.export')
  file26q(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: Tds26qQuery) { return this.svc.tds26qFile(u, ctx, q); }
}

@ApiTags('accounts')
@Controller('accounts/opening-balances')
export class OpeningBalancesController {
  constructor(private svc: OpeningService, private audit: AuditService, private prisma: PrismaService) {}
  /**
   * GET /accounts/opening-balances/template?format=xlsx|csv|values: the import template (columns, an invented example row)
   * with the company's ledger and party codes as allowed values. Same permission as the import, so an accountant
   * without the Data Import page can still get it.
   */
  @Get('template') @RequirePerm('acc.opening_balance.create')
  async template(@CurrentUser() u: AuthUser, @Res({ passthrough: true }) res: Response, @Query('format') format = 'xlsx') {
    if (!['xlsx', 'csv', 'values'].includes(format)) throw new BadRequestException({ code: 'BAD_FORMAT', message: 'format is xlsx, csv or values' });
    const t = await buildTemplate('opening-balances', await allowedValues(this.prisma, u.tenantId), format as 'xlsx' | 'csv' | 'values');
    res.setHeader('Content-Type', t.type);
    res.setHeader('Content-Disposition', `attachment; filename="${t.name}"`);
    return typeof t.body === 'string' ? t.body : new StreamableFile(t.body);
  }
  /** Every line of the branch and year's entries (date, ledger, group, party, Dr, Cr). */
  @Get('export') @RequirePerm('acc.opening_balance.export')
  export(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: OpeningListQuery) {
    return exportList(this.audit, u, 'opening-balances', this.svc.exportColumns, (take) => this.svc.exportRows(u, ctx, q, take), q);
  }
  /** POST /accounts/opening-balances/import?dryRun=true to check a .xlsx or .csv; ?dryRun=false saves it as one draft entry. All or nothing. */
  @Post('import') @HttpCode(200) @RequirePerm('acc.opening_balance.create') @UseInterceptors(FileInterceptor('file', uploadOptions(['xlsx', 'csv'])))
  importSheet(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @UploadedFile() f: Express.Multer.File, @Query('dryRun') dryRun = 'true') {
    checkedUpload(f, ['xlsx', 'csv']);
    return this.svc.importSheet(u, ctx, f.buffer, dryRun !== 'false');
  }
  @Get() @RequirePerm('acc.opening_balance.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: OpeningListQuery) { return this.svc.list(u, ctx, q); }
  @Get(':id') @RequirePerm('acc.opening_balance.view') get(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, ctx, id); }
  @Post() @RequirePerm('acc.opening_balance.create') create(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: OpeningDto) { return this.svc.create(u, ctx, d); }
  @Put(':id') @RequirePerm('acc.opening_balance.edit') update(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateOpeningDto) { return this.svc.update(u, ctx, id, d); }
  @Post(':id/submit') @HttpCode(200) @RequirePerm('acc.opening_balance.edit') submit(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: AccActDto) { return this.svc.act(u, ctx, id, 'submit', d); }
  /** Approves; the last approval posts it on the year's first day, makes the open bills and locks it. */
  @Post(':id/approve') @HttpCode(200) @RequirePerm('acc.opening_balance.approve') approve(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: AccActDto) { return this.svc.act(u, ctx, id, 'approve', d); }
  @Post(':id/reject') @HttpCode(200) @RequirePerm('acc.opening_balance.approve') reject(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: AccActDto) { return this.svc.act(u, ctx, id, 'reject', d); }
  /** A draft or rejected entry may be cancelled; an approved one is locked. */
  @Post(':id/cancel') @HttpCode(200) @RequirePerm('acc.opening_balance.edit') cancel(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: AccActDto) { return this.svc.act(u, ctx, id, 'cancel', d); }
}

@ApiTags('accounts')
@Controller('accounts')
export class PayablesReportsController {
  constructor(private svc: PayablesReportService) {}
  /** Payable open items by vendor: bills, outstanding, overdue, advances, net (?asOf, ?partyId, ?overdueOnly, q). */
  @Get('vendor-outstanding') @RequirePerm('acc.payable.view') outstanding(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: PayablesQuery) { return this.svc.payablesList(u, ctx, q); }
  @Get('vendor-outstanding/export') @RequirePerm('acc.payable.export')
  async exportOutstanding(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: PayablesQuery) {
    const r = await this.svc.payables(u, ctx, q);
    return exportList<ReceivableRow>(this.svc.audit, u, 'vendor-outstanding', this.svc.outstandingColumns, async () => r.rows, q);
  }
  /** Payables ageing by vendor in buckets of days past due (?buckets=30,60,90). */
  @Get('payables-ageing') @RequirePerm('acc.payable.view') ageing(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: PayablesQuery) { return this.svc.payablesList(u, ctx, q); }
  @Get('payables-ageing/items') @RequirePerm('acc.payable.view') items(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: PayablesQuery) { return this.svc.payableItems(u, ctx, q); }
  @Get('payables-ageing/export') @RequirePerm('acc.payable.export')
  async exportAgeing(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: PayablesQuery) {
    const r = await this.svc.payables(u, ctx, q);
    return exportList<ReceivableRow>(this.svc.audit, u, 'payables-ageing', this.svc.ageingColumns(r.buckets), async () => r.rows, q);
  }
  /** A vendor's ledger rows with running balance (?partyId; from, to default the working year). */
  @Get('vendor-ledger') @RequirePerm('acc.payable.view') ledger(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: VendorLedgerQuery) { return this.svc.vendorLedgerList(u, ctx, q); }
  @Get('vendor-ledger/export') @RequirePerm('acc.payable.export')
  async exportLedger(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: VendorLedgerQuery) {
    const r = await this.svc.vendorLedger(u, ctx, q);
    return exportList(this.svc.audit, u, 'vendor-ledger', this.svc.ledgerColumns(), async () => r.rows, q);
  }
  /** Each vendor bill with what paid it and what notes adjusted (?partyId, ?from, ?to, ?status OPEN or SETTLED). */
  @Get('bill-settlement') @RequirePerm('acc.payable.view') settlement(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: SettlementQuery) { return this.svc.settlementsList(u, ctx, q); }
  @Get('bill-settlement/export') @RequirePerm('acc.payable.export')
  exportSettlement(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: SettlementQuery) {
    return exportList<SettlementRow>(this.svc.audit, u, 'bill-settlement', this.svc.settlementColumns, async () => this.svc.settlements(u, ctx, q), q);
  }
  /** TDS deducted on posted bills and payments (?from, ?to: default the working year; ?sectionCode; ?partyId), totals by section. */
  @Get('tds-report') @RequirePerm('acc.payable.view') tds(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: TdsReportQuery) { return this.svc.tdsList(u, ctx, q); }
  @Get('tds-report/export') @RequirePerm('acc.payable.export')
  async exportTds(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: TdsReportQuery) {
    const r = await this.svc.tds(u, ctx, q);
    return exportList<TdsRow>(this.svc.audit, u, 'tds-report', this.svc.tdsColumns, async () => r.rows, q);
  }
}
