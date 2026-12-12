import { Body, Controller, Delete, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AuditService } from '../common/audit.service';
import { AuthUser, Context, CurrentUser, RequirePerm, WorkContext } from '../common/auth';
import { ExportColumn, exportList, SavedFilterDto, SavedFiltersService } from '../common/list-tools';
import { MastersModule } from '../masters/masters.module';
import { StoresModule } from '../stores/stores.module';
import {
  ClearanceDto, InvoiceClearanceActDto, InvoiceClearanceListQuery, OrderActDto, OrderDto, OrderListQuery, PaymentStatusDto, PlanDatesDto, ReleaseBlockDto, SplitDto, StockBlockDto,
  StockBlockListQuery, UpdateOrderDto,
} from './orders.dto';
import { InvoiceClearanceListener, InvoiceClearanceService } from './invoice-clearance.service';
import { OrdersService, QuotationHandoff } from './orders.service';
import { StockService } from './stock.service';
import { AccountsModule } from '../accounts/accounts.module';

const EXPORT: ExportColumn[] = [
  { header: 'Number', field: 'docNo' }, { header: 'Date', field: 'docDate' }, { header: 'Party', field: 'party' }, { header: 'Customer PO', field: 'poNo' },
  { header: 'Type', field: 'orderType' }, { header: 'Status', field: 'status' }, { header: 'Delivery', field: 'deliveryDate' },
  { header: 'Taxable', field: 'taxableTotal' }, { header: 'Tax', field: 'taxTotal' }, { header: 'Total', field: 'grandTotal' }, { header: 'Confirmed', field: 'confirmedAmount' }, { header: 'BOM', field: 'bomStatus' },
];

/**
 * OrdersModule (04): Order Entry at /orders, with Order Clearance (gate 1) and Order Stock Block on the order and
 * their worklists. Fixed paths (export, saved filters, clearance, stock blocks) come before :id.
 */
@ApiTags('orders')
@Controller('orders')
export class OrdersController {
  constructor(private svc: OrdersService, private filters: SavedFiltersService, private audit: AuditService, private invClear: InvoiceClearanceService) {}

  @Get('export') @RequirePerm('ord.order.export')
  export(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: OrderListQuery) { return exportList(this.audit, u, 'orders', EXPORT, (take) => this.svc.rows(u, ctx, q, take), q); }
  @Get('saved-filters') @RequirePerm('ord.order.view') savedFilters(@CurrentUser() u: AuthUser) { return this.filters.list(u, 'orders'); }
  @Post('saved-filters') @RequirePerm('ord.order.view') saveFilter(@CurrentUser() u: AuthUser, @Body() d: SavedFilterDto) { return this.filters.save(u, 'orders', d); }
  @Delete('saved-filters/:id') @RequirePerm('ord.order.view') deleteFilter(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.filters.remove(u, 'orders', id); }

  /** Order Clearance worklist: authorised orders waiting for clearance (clearance=pending, the default) or cleared. */
  @Get('clearance') @RequirePerm('ord.clearance.view')
  clearanceList(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: OrderListQuery) { return this.svc.list(u, ctx, { ...q, clearance: q.clearance ?? 'pending' }); }
  /** Production Planning board: orders in planning with their design, purchase and production dates. */
  @Get('planning') @RequirePerm('ord.plan.view')
  planning(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: OrderListQuery) { return this.svc.list(u, ctx, { ...q, planning: 'true' }); }
  /** Order Stock Block list: every block of the branch and year's orders. */
  @Get('stock-blocks') @RequirePerm('ord.stock_block.view')
  blocks(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: StockBlockListQuery) { return this.svc.listBlocks(u, ctx, q); }
  @Post('stock-blocks/:blockId/release') @HttpCode(200) @RequirePerm('ord.stock_block.edit')
  releaseBlock(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('blockId', ParseUUIDPipe) id: string, @Body() d: ReleaseBlockDto) { return this.svc.releaseBlock(u, ctx, id, d); }

  /** Invoice Clearance (gate 2) worklist: requests of the branch and year's orders, pending by default. */
  @Get('invoice-clearance') @RequirePerm('ord.invoice_clearance.view')
  invoiceClearance(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: InvoiceClearanceListQuery) { return this.invClear.list(u, ctx, { ...q, status: q.status ?? 'PENDING' }); }
  @Get('invoice-clearance/:cid') @RequirePerm('ord.invoice_clearance.view')
  invoiceClearanceGet(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('cid', ParseUUIDPipe) id: string) { return this.invClear.get(u, ctx, id); }
  /** Releases the order for invoicing: refused (the hard stop) until the payment rule holds. */
  @Post('invoice-clearance/:cid/release') @HttpCode(200) @RequirePerm('ord.invoice_clearance.approve')
  invoiceClearanceRelease(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('cid', ParseUUIDPipe) id: string, @Body() d: InvoiceClearanceActDto) { return this.invClear.release(u, ctx, id, d); }
  /** Passes the hard stop with a reason, written to sys_override_log. */
  @Post('invoice-clearance/:cid/override') @HttpCode(200) @RequirePerm('ord.invoice_clearance.override')
  invoiceClearanceOverride(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('cid', ParseUUIDPipe) id: string, @Body() d: InvoiceClearanceActDto) { return this.invClear.release(u, ctx, id, d, true); }
  /** Payment received or credit terms met (until Phase 4 receipts). */
  @Put(':id/payment-status') @RequirePerm('ord.payment_status.edit')
  paymentStatus(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: PaymentStatusDto) { return this.invClear.setPaymentStatus(u, ctx, id, d); }
  @Get() @RequirePerm('ord.order.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: OrderListQuery) { return this.svc.list(u, ctx, q); }
  @Get(':id') @RequirePerm('ord.order.view') get(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, ctx, id); }
  /** Entered directly: booked at once, waiting for approval. */
  @Post() @RequirePerm('ord.order.create') create(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: OrderDto) { return this.svc.create(u, ctx, d); }
  @Put(':id') @RequirePerm('ord.order.edit') update(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateOrderDto) { return this.svc.update(u, ctx, id, d); }
  /** A draft from the quotation hand-off becomes a booked order. */
  @Post(':id/book') @HttpCode(200) @RequirePerm('ord.order.edit') book(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: OrderActDto) { return this.svc.act(u, ctx, id, 'book', d); }
  @Post(':id/approve') @HttpCode(200) @RequirePerm('ord.order.approve') approve(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: OrderActDto) { return this.svc.act(u, ctx, id, 'approve', d); }
  @Post(':id/hold') @HttpCode(200) @RequirePerm('ord.order.edit') hold(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: OrderActDto) { return this.svc.act(u, ctx, id, 'hold', d); }
  @Post(':id/release') @HttpCode(200) @RequirePerm('ord.order.edit') release(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: OrderActDto) { return this.svc.act(u, ctx, id, 'release', d); }
  @Post(':id/cancel') @HttpCode(200) @RequirePerm('ord.order.cancel') cancel(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: OrderActDto) { return this.svc.act(u, ctx, id, 'cancel', d); }
  @Post(':id/finish') @HttpCode(200) @RequirePerm('ord.order.edit') finish(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: OrderActDto) { return this.svc.act(u, ctx, id, 'finish', d); }
  @Post(':id/split') @HttpCode(200) @RequirePerm('ord.order.edit') split(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: SplitDto) { return this.svc.split(u, ctx, id, d); }
  /** Order Clearance (gate 1). */
  @Post(':id/clear') @HttpCode(200) @RequirePerm('ord.clearance.create') clear(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ClearanceDto) { return this.svc.clear(u, ctx, id, d); }
  /** Moves a cleared order to Production Planning (refused until cleared). */
  @Post(':id/plan') @HttpCode(200) @RequirePerm('ord.plan.edit') plan(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: OrderActDto) { return this.svc.act(u, ctx, id, 'plan', d); }
  @Put(':id/plan-dates') @RequirePerm('ord.plan.edit') planDates(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: PlanDatesDto) { return this.svc.planDates(u, ctx, id, d); }
  @Post(':id/stock-blocks') @HttpCode(200) @RequirePerm('ord.stock_block.create') block(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: StockBlockDto) { return this.svc.block(u, ctx, id, d); }
}

@Module({
  imports: [MastersModule, StoresModule, AccountsModule],
  providers: [OrdersService, StockService, QuotationHandoff, SavedFiltersService, InvoiceClearanceService, InvoiceClearanceListener],
  controllers: [OrdersController],
  exports: [OrdersService, StockService, InvoiceClearanceService],
})
export class OrdersModule {}
