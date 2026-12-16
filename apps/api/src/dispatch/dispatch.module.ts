import { Body, Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AuthUser, Context, CurrentUser, RequirePerm, WorkContext } from '../common/auth';
import { MastersModule } from '../masters/masters.module';
import { ChallanDto, ChallanListQuery, ChallanReceiveDto, ChallanReturnQuery, InvoiceActDto, InvoiceDto, InvoiceListQuery, RowVersionDto, SerialListQuery, SerialsDto, UpdateChallanDto, UpdateInvoiceDto } from './dispatch.dto';
import { InvoiceService } from './invoice.service';
import { exportList } from '../common/list-tools';
import { ChallanReturnRow, ChallanService } from './challan.service';
import { SerialService } from './serial.service';
import { IntegrationsModule } from '../integrations/integrations.module';
import { StoresModule } from '../stores/stores.module';
import { AccountsModule } from '../accounts/accounts.module';
import { EinvoiceService } from '../integrations/einvoice.service';
import { StockLedgerService } from '../stores/stock-ledger.service';

const ids = (v?: string) => (v ?? '').split(',').map((x) => x.trim()).filter((x) => /^[0-9a-f-]{36}$/i.test(x));

/** DispatchModule (04): Invoice Entry at /dispatch/invoices. Fixed paths come before :id. */
@ApiTags('dispatch')
@Controller('dispatch/invoices')
export class InvoicesController {
  constructor(private svc: InvoiceService, private einvoice: EinvoiceService, private stock: StockLedgerService) {}

  /** Godowns of the branch, its main godown and usable stock of ?itemIds= (comma-separated), for the line godown picker (3a-2). */
  @Get('godowns') @RequirePerm('dis.invoice.view') godowns(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query('itemIds') itemIds?: string) { return this.stock.places(u.tenantId, ctx.branchId, ids(itemIds)); }

  @Get() @RequirePerm('dis.invoice.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: InvoiceListQuery) { return this.svc.list(u, ctx, q); }
  /** Orders released by Invoice Clearance with something left to invoice: the order picker of a new invoice. */
  @Get('eligible') @RequirePerm('dis.invoice.create') eligible(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext) { return this.svc.eligible(u, ctx); }
  /** The order's lines and what is left to invoice, for a new invoice. */
  @Get('from-order/:orderId') @RequirePerm('dis.invoice.create')
  fromOrder(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('orderId', ParseUUIDPipe) id: string) { return this.svc.fromOrder(u, ctx, id); }
  @Get(':id') @RequirePerm('dis.invoice.view') get(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, ctx, id); }
  @Post() @RequirePerm('dis.invoice.create') create(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: InvoiceDto) { return this.svc.create(u, ctx, d); }
  @Put(':id') @RequirePerm('dis.invoice.edit') update(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateInvoiceDto) { return this.svc.update(u, ctx, id, d); }
  @Post(':id/submit') @HttpCode(200) @RequirePerm('dis.invoice.edit') submit(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: InvoiceActDto) { return this.svc.act(u, ctx, id, 'submit', d); }
  /** Approves; the last approval numbers and issues the invoice. */
  @Post(':id/approve') @HttpCode(200) @RequirePerm('dis.invoice.approve') approve(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: InvoiceActDto) { return this.svc.act(u, ctx, id, 'approve', d); }
  @Post(':id/reject') @HttpCode(200) @RequirePerm('dis.invoice.approve') reject(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: InvoiceActDto) { return this.svc.act(u, ctx, id, 'reject', d); }
  @Post(':id/cancel') @HttpCode(200) @RequirePerm('dis.invoice.cancel') cancel(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: InvoiceActDto) { return this.svc.act(u, ctx, id, 'cancel', d); }
  /** Serial numbers of lines not made from a challan. */
  @Put(':id/serials') @RequirePerm('dis.serial.create') serials(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: SerialsDto) { return this.svc.recordSerials(u, ctx, id, d); }
  /** The e-invoice jobs of the invoice (int_einvoice_log), newest first. */
  @Get(':id/einvoice') @RequirePerm('dis.einvoice.view')
  async einvoiceJobs(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { await this.svc.visible(u, ctx, id); return this.einvoice.jobs(u.tenantId, id); }
  /** Retries a failed e-invoice job (generate or cancel) in the background. */
  @Post(':id/einvoice/retry') @HttpCode(200) @RequirePerm('dis.einvoice.create')
  async einvoiceRetry(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: RowVersionDto) {
    await this.svc.visible(u, ctx, id);
    await this.einvoice.retry(u, id, d.rowVersion);
    return this.svc.get(u, ctx, id);
  }
}

/** Issued invoices whose IRN or its cancellation is pending or failed (the pending-IRN list). */
@ApiTags('dispatch')
@Controller('dispatch/einvoice')
export class EinvoiceController {
  constructor(private svc: InvoiceService) {}
  @Get('pending') @RequirePerm('dis.einvoice.view') pending(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: InvoiceListQuery) { return this.svc.einvoicePending(u, ctx, q); }
}

/** Dispatch Challan at /dispatch/challans (dis.challan.*). Fixed paths come before :id. */
@ApiTags('dispatch')
@Controller('dispatch/challans')
export class ChallansController {
  constructor(private svc: ChallanService, private invoices: InvoiceService, private stock: StockLedgerService) {}

  /** Godowns of the branch, its main godown and usable stock of ?itemIds= (comma-separated), for the line godown picker (3a-2). */
  @Get('godowns') @RequirePerm('dis.challan.view') godowns(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query('itemIds') itemIds?: string) { return this.stock.places(u.tenantId, ctx.branchId, ids(itemIds)); }

  @Get() @RequirePerm('dis.challan.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: ChallanListQuery) { return this.svc.list(u, ctx, q); }
  /** 5e: lines of issued returnable and sample challans (any year) with what is still out, overdue first (?state=PENDING|OVERDUE|RETURNED&partyId=&q=). */
  @Get('returns') @RequirePerm('dis.challan.view') returns(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: ChallanReturnQuery) { return this.svc.returns(u, ctx, q); }
  @Get('returns/export') @RequirePerm('dis.challan.export')
  exportReturns(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: ChallanReturnQuery) { return exportList<ChallanReturnRow>(this.svc.audit, u, 'challan-returns', this.svc.returnColumns, async (take) => (await this.svc.returnRows(u, ctx, q)).slice(0, take), q); }
  /** Stores: a draft challan return GRN for goods that came back. */
  @Post(':id/receive') @HttpCode(200) @RequirePerm('sto.grn.create') receive(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ChallanReceiveDto) { return this.svc.receive(u, ctx, id, d); }
  @Get('eligible') @RequirePerm('dis.challan.create') eligible(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext) { return this.svc.eligible(u, ctx); }
  @Get('from-order/:orderId') @RequirePerm('dis.challan.create')
  fromOrder(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('orderId', ParseUUIDPipe) id: string) { return this.svc.fromOrder(u, ctx, id); }
  /** One click from a released order: a draft challan with everything left to dispatch. */
  @Post('from-order/:orderId') @RequirePerm('dis.challan.create')
  createFromOrder(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('orderId', ParseUUIDPipe) id: string) { return this.svc.createFromOrder(u, ctx, id); }
  @Get(':id') @RequirePerm('dis.challan.view') get(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, ctx, id); }
  @Post() @RequirePerm('dis.challan.create') create(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: ChallanDto) { return this.svc.create(u, ctx, d); }
  @Put(':id') @RequirePerm('dis.challan.edit') update(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateChallanDto) { return this.svc.update(u, ctx, id, d); }
  @Post(':id/submit') @HttpCode(200) @RequirePerm('dis.challan.edit') submit(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: InvoiceActDto) { return this.svc.act(u, ctx, id, 'submit', d); }
  @Post(':id/approve') @HttpCode(200) @RequirePerm('dis.challan.approve') approve(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: InvoiceActDto) { return this.svc.act(u, ctx, id, 'approve', d); }
  @Post(':id/reject') @HttpCode(200) @RequirePerm('dis.challan.approve') reject(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: InvoiceActDto) { return this.svc.act(u, ctx, id, 'reject', d); }
  @Post(':id/cancel') @HttpCode(200) @RequirePerm('dis.challan.cancel') cancel(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: InvoiceActDto) { return this.svc.act(u, ctx, id, 'cancel', d); }
  @Put(':id/serials') @RequirePerm('dis.serial.create') serials(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: SerialsDto) { return this.svc.recordSerials(u, ctx, id, d); }
  /** One click from an issued challan: its draft invoice (dis.invoice.create). */
  @Post(':id/invoice') @RequirePerm('dis.invoice.create')
  toInvoice(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.invoices.createFromChallan(u, ctx, id); }
}

/** The dispatch serial register at /dispatch/serials. */
@ApiTags('dispatch')
@Controller('dispatch/serials')
export class SerialsController {
  constructor(private svc: SerialService) {}
  @Get() @RequirePerm('dis.serial.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: SerialListQuery) { return this.svc.list(u, ctx, q); }
}

@Module({
  imports: [MastersModule, IntegrationsModule, StoresModule, AccountsModule],
  providers: [InvoiceService, ChallanService, SerialService],
  exports: [SerialService, ChallanService],
  controllers: [InvoicesController, EinvoiceController, ChallansController, SerialsController],
})
export class DispatchModule {}
