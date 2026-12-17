import { Body, Controller, Get, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, MaxLength } from 'class-validator';
import { AuthUser, Context, CurrentUser, RequirePerm, WorkContext } from '../common/auth';
import { PrintService } from './print.service';

/** The letterhead, bank details and closing lines of every print. Lengths and patterns: printProfileProblems (shared). */
export class PrintProfileDto {
  @IsOptional() @IsString() @MaxLength(150) legalName?: string;
  @IsOptional() @IsString() @MaxLength(400) address?: string;
  @IsOptional() @IsString() @MaxLength(60) phone?: string;
  @IsOptional() @IsString() @MaxLength(120) email?: string;
  @IsOptional() @IsString() @MaxLength(120) website?: string;
  @IsOptional() @IsString() @MaxLength(15) gstin?: string;
  @IsOptional() @IsString() @MaxLength(10) pan?: string;
  @IsOptional() @IsString() @MaxLength(21) cin?: string;
  @IsOptional() @IsString() @MaxLength(100) bankName?: string;
  @IsOptional() @IsString() @MaxLength(100) bankBranch?: string;
  @IsOptional() @IsString() @MaxLength(150) bankAccountName?: string;
  @IsOptional() @IsString() @MaxLength(34) bankAccountNo?: string;
  @IsOptional() @IsString() @MaxLength(11) bankIfsc?: string;
  @IsOptional() @IsString() @MaxLength(1500) invoiceTerms?: string;
  @IsOptional() @IsString() @MaxLength(200) footer?: string;
  @IsOptional() @IsString() @MaxLength(100) signatory?: string;
  /** A PNG or JPEG as a data URL (at most 300 KB); null removes it; left out keeps it. */
  @IsOptional() @IsString() @MaxLength(420_000) logo?: string | null;
  @IsInt() rowVersion: number;
}

@ApiTags('settings')
@Controller('settings/print-profile')
export class PrintProfileController {
  constructor(private svc: PrintService) {}
  @Get() @RequirePerm('sys.setting.view') get(@CurrentUser() u: AuthUser) { return this.svc.profile(u); }
  @Put() @RequirePerm('sys.setting.edit') save(@CurrentUser() u: AuthUser, @Body() d: PrintProfileDto) { return this.svc.saveProfile(u, d); }
}

/**
 * GET /print/<document>/:id (6b): the document as a PDF (application/pdf, attachment). One route per document, each with
 * its own print key; branch and year scope and own-party scope as on the document's screen. Audited PRINT.
 */
@ApiTags('print')
@Controller('print')
export class PrintController {
  constructor(private svc: PrintService) {}
  @Get('quotations/:id') @RequirePerm('sal.quotation.print') quotations(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.document(u, ctx, 'quotations', id); }
  @Get('proformas/:id') @RequirePerm('sal.proforma.print') proformas(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.document(u, ctx, 'proformas', id); }
  @Get('orders/:id') @RequirePerm('ord.order.print') orders(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.document(u, ctx, 'orders', id); }
  @Get('invoices/:id') @RequirePerm('dis.invoice.print') invoices(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.document(u, ctx, 'invoices', id); }
  @Get('challans/:id') @RequirePerm('dis.challan.print') challans(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.document(u, ctx, 'challans', id); }
  @Get('gate-passes/:id') @RequirePerm('sto.gate_pass.print') gatePasses(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.document(u, ctx, 'gate-passes', id); }
  @Get('purchase-orders/:id') @RequirePerm('pur.po.print') purchaseOrders(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.document(u, ctx, 'purchase-orders', id); }
  @Get('grn/:id') @RequirePerm('sto.grn.print') grn(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.document(u, ctx, 'grn', id); }
  @Get('qc-inward/:id') @RequirePerm('qc.inward.print') qcInward(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.document(u, ctx, 'qc-inward', id); }
  @Get('issues/:id') @RequirePerm('sto.issue.print') issues(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.document(u, ctx, 'issues', id); }
  @Get('receipts/:id') @RequirePerm('acc.receipt.print') receipts(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.document(u, ctx, 'receipts', id); }
  @Get('payments/:id') @RequirePerm('acc.payment.print') payments(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.document(u, ctx, 'payments', id); }
  @Get('notes/:id') @RequirePerm('acc.note.print') notes(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.document(u, ctx, 'notes', id); }
  @Get('vendor-bills/:id') @RequirePerm('acc.vendor_bill.print') vendorBills(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.document(u, ctx, 'vendor-bills', id); }
  @Get('journals/:id') @RequirePerm('acc.journal.print') journals(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.document(u, ctx, 'journals', id); }
  @Get('indents/:id') @RequirePerm('pur.indent.print') indents(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.document(u, ctx, 'indents', id); }
  @Get('requisitions/:id') @RequirePerm('sto.requisition.print') requisitions(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.document(u, ctx, 'requisitions', id); }
  @Get('job-cards/:id') @RequirePerm('prd.jobcard.print') jobCards(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.document(u, ctx, 'job-cards', id); }
  @Get('production-orders/:id') @RequirePerm('prd.order.print') productionOrders(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.document(u, ctx, 'production-orders', id); }
  @Get('cheque-returns/:id') @RequirePerm('acc.cheque_return.print') chequeReturns(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.document(u, ctx, 'cheque-returns', id); }
  @Get('service-requests/:id') @RequirePerm('ser.service_request.print') serviceRequests(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.document(u, ctx, 'service-requests', id); }
  @Get('repairs/:id') @RequirePerm('ser.repair_jobcard.print') repairs(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.document(u, ctx, 'repairs', id); }
  @Get('sales-returns/:id') @RequirePerm('ser.sales_return.print') salesReturns(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.document(u, ctx, 'sales-returns', id); }
  @Get('cash-vouchers/:id') @RequirePerm('exp.cash_voucher.print') cashVouchers(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.document(u, ctx, 'cash-vouchers', id); }
  @Get('petrol-bills/:id') @RequirePerm('exp.petrol_bill.print') petrolBills(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.document(u, ctx, 'petrol-bills', id); }
  @Get('ta-bills/:id') @RequirePerm('exp.ta_bill.print') taBills(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.document(u, ctx, 'ta-bills', id); }
  @Get('tour-advances/:id') @RequirePerm('exp.tour_advance.print') tourAdvances(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.document(u, ctx, 'tour-advances', id); }
}
