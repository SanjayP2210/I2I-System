import { Body, Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AuthUser, Context, CurrentUser, RequirePerm, WorkContext } from '../common/auth';
import { MastersModule } from '../masters/masters.module';
import { InvoiceActDto, InvoiceDto, InvoiceListQuery, UpdateInvoiceDto } from './dispatch.dto';
import { InvoiceService } from './invoice.service';

/** DispatchModule (04): Invoice Entry at /dispatch/invoices. Fixed paths come before :id. */
@ApiTags('dispatch')
@Controller('dispatch/invoices')
export class InvoicesController {
  constructor(private svc: InvoiceService) {}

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
}

@Module({
  imports: [MastersModule],
  providers: [InvoiceService],
  controllers: [InvoicesController],
})
export class DispatchModule {}
