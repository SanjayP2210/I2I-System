import { Body, Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AuthUser, Context, CurrentUser, RequirePerm, WorkContext } from '../common/auth';
import { exportList } from '../common/list-tools';
import { MastersModule } from '../masters/masters.module';
import { DispatchModule } from '../dispatch/dispatch.module';
import { AccountsModule } from '../accounts/accounts.module';
import { StoresModule } from '../stores/stores.module';
import { OrdersModule } from '../orders/orders.module';
import { WarrantyRow, WarrantyService } from './warranty.service';
import { ServiceRequestRow, ServiceRequestService } from './service-request.service';
import { AfterSalesSource } from './aftersales-source.service';
import { FreeReplacementRow, FreeReplacementService } from './free-replacement.service';
import { RepairJobcardService, RepairRow } from './repair-jobcard.service';
import { SalesReturnRow, SalesReturnService } from './sales-return.service';
import { ReturnReceiveDto, ReturnSettleDto, SalesReturnDto, SalesReturnListQuery, UpdateSalesReturnDto, RepairDoneDto, RepairJobcardDto, RepairListQuery, ServiceBillDto, UpdateRepairJobcardDto, FreeReplacementDto, FreeReplacementListQuery, InvoicePickQuery, UpdateFreeReplacementDto, WarrantyOnQuery } from './aftersales.dto';
import {
  SerialLookupQuery, ServiceActDto, ServiceCloseDto, ServiceRequestDto, ServiceRequestListQuery, ServiceVisitsDto, UpdateServiceRequestDto, WarrantyListQuery,
} from './service.dto';

@ApiTags('service')
@Controller('service/warranty')
export class WarrantyController {
  constructor(private svc: WarrantyService) {}

  /** Warranty Register: machines dispatched from the branch on issued invoices, any year (?warranty=&on=&partyId=&itemId=&endFrom=&endTo=&q=). */
  @Get() @RequirePerm('ser.warranty.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: WarrantyListQuery) { return this.svc.list(u, ctx, q); }
  @Get('export') @RequirePerm('ser.warranty.export')
  export(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: WarrantyListQuery) {
    return exportList<WarrantyRow>(this.svc.audit, u, 'warranty-register', this.svc.columns(), async (take) => this.svc.exportRows(u, ctx, q, take), q);
  }
}

@ApiTags('service')
@Controller('service/requests')
export class ServiceRequestController {
  constructor(private svc: ServiceRequestService, private warranty: WarrantyService) {}

  /** ?status=&serviceType=&serviceNature=&warranty=&partyId=&itemId=&serviceById=&from=&to=&q= */
  @Get() @RequirePerm('ser.service_request.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: ServiceRequestListQuery) { return this.svc.list(u, ctx, q); }
  @Get('export') @RequirePerm('ser.service_request.export')
  export(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: ServiceRequestListQuery) {
    return exportList<ServiceRequestRow>(this.svc.audit, u, 'service-requests', this.svc.columns(), async (take) => this.svc.exportRows(u, ctx, q, take), q);
  }
  /** Finds a machine by its exact serial number across the company: product, customer, invoice, warranty on ?on=, service history. */
  @Get('serial-lookup') @RequirePerm('ser.service_request.view') lookup(@CurrentUser() u: AuthUser, @Query() q: SerialLookupQuery) { return this.warranty.lookup(u, q.serialNo, q.on); }
  /** Active users working in the branch: the engineer (Service By), Request By and the team. */
  @Get('engineers') @RequirePerm('ser.service_request.view') engineers(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext) { return this.svc.engineers(u, ctx); }
  @Get(':id') @RequirePerm('ser.service_request.view') get(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, ctx, id); }
  @Post() @RequirePerm('ser.service_request.create') create(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: ServiceRequestDto) { return this.svc.create(u, ctx, d); }
  @Put(':id') @RequirePerm('ser.service_request.edit') update(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateServiceRequestDto) { return this.svc.update(u, ctx, id, d); }
  @Post(':id/submit') @HttpCode(200) @RequirePerm('ser.service_request.edit') submit(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ServiceActDto) { return this.svc.act(u, ctx, id, 'submit', d); }
  /** Approval Rules on ser.service_request with the estimated charges; the approver is not the entry user. Assigns the engineer. */
  @Post(':id/approve') @HttpCode(200) @RequirePerm('ser.service_request.approve') approve(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ServiceActDto) { return this.svc.act(u, ctx, id, 'approve', d); }
  @Post(':id/reject') @HttpCode(200) @RequirePerm('ser.service_request.approve') reject(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ServiceActDto) { return this.svc.act(u, ctx, id, 'reject', d); }
  @Post(':id/cancel') @HttpCode(200) @RequirePerm('ser.service_request.cancel') cancel(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ServiceActDto) { return this.svc.act(u, ctx, id, 'cancel', d); }
  /** The engineer's visits while assigned. */
  @Put(':id/visits') @RequirePerm('ser.service_request.edit') visits(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ServiceVisitsDto) { return this.svc.visits(u, ctx, id, d); }
  /** Finish: closing remarks and date, every visit done. */
  /** 5c: bills the charges of a closed, chargeable request: an order (BUS_SUP) with the visits' charges under a service item. */
  @Post(':id/bill') @HttpCode(200) @RequirePerm('ser.service_request.edit') bill(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ServiceBillDto) { return this.svc.bill(u, ctx, id, d); }
  @Post(':id/close') @HttpCode(200) @RequirePerm('ser.service_request.edit') close(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ServiceCloseDto) { return this.svc.close(u, ctx, id, d); }
}

@ApiTags('service')
@Controller('service/free-replacements')
export class FreeReplacementController {
  constructor(private svc: FreeReplacementService, private source: AfterSalesSource) {}

  @Get() @RequirePerm('ser.free_replacement.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: FreeReplacementListQuery) { return this.svc.list(u, ctx, q); }
  @Get('export') @RequirePerm('ser.free_replacement.export')
  export(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: FreeReplacementListQuery) {
    return exportList<FreeReplacementRow>(this.svc.audit, u, 'free-replacements', this.svc.columns(), async (take) => this.svc.exportRows(u, ctx, q, take), q);
  }
  /** Issued invoices of the company to pick from (?q= number or customer). */
  @Get('invoices') @RequirePerm('ser.free_replacement.view') invoices(@CurrentUser() u: AuthUser, @Query() q: InvoicePickQuery) { return this.source.invoices(u, q); }
  /** An issued invoice's items and serial numbers with the warranty on ?on= (default today). */
  @Get('invoices/:id') @RequirePerm('ser.free_replacement.view')
  invoiceGoods(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Query() q: WarrantyOnQuery) { return this.source.invoiceGoods(u, id, q.on ?? new Date().toISOString().slice(0, 10)); }
  @Get(':id') @RequirePerm('ser.free_replacement.view') get(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, ctx, id); }
  @Post() @RequirePerm('ser.free_replacement.create') create(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: FreeReplacementDto) { return this.svc.create(u, ctx, d); }
  @Put(':id') @RequirePerm('ser.free_replacement.edit') update(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateFreeReplacementDto) { return this.svc.update(u, ctx, id, d); }
  @Post(':id/submit') @HttpCode(200) @RequirePerm('ser.free_replacement.edit') submit(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ServiceActDto) { return this.svc.act(u, ctx, id, 'submit', d); }
  @Post(':id/approve') @HttpCode(200) @RequirePerm('ser.free_replacement.approve') approve(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ServiceActDto) { return this.svc.act(u, ctx, id, 'approve', d); }
  @Post(':id/reject') @HttpCode(200) @RequirePerm('ser.free_replacement.approve') reject(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ServiceActDto) { return this.svc.act(u, ctx, id, 'reject', d); }
  @Post(':id/cancel') @HttpCode(200) @RequirePerm('ser.free_replacement.cancel') cancel(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ServiceActDto) { return this.svc.act(u, ctx, id, 'cancel', d); }
}

@ApiTags('service')
@Controller('service/repairs')
export class RepairJobcardController {
  constructor(private svc: RepairJobcardService, private source: AfterSalesSource, private warranty: WarrantyService, private requests: ServiceRequestService) {}

  @Get() @RequirePerm('ser.repair_jobcard.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: RepairListQuery) { return this.svc.list(u, ctx, q); }
  @Get('export') @RequirePerm('ser.repair_jobcard.export')
  export(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: RepairListQuery) {
    return exportList<RepairRow>(this.svc.audit, u, 'repair-job-cards', this.svc.columns(), async (take) => this.svc.exportRows(u, ctx, q, take), q);
  }
  /** Issued invoices of the company to pick from (?q= number or customer). */
  @Get('invoices') @RequirePerm('ser.repair_jobcard.view') invoices(@CurrentUser() u: AuthUser, @Query() q: InvoicePickQuery) { return this.source.invoices(u, q); }
  /** An issued invoice's items and serial numbers with the warranty on ?on= (default today). */
  @Get('invoices/:id') @RequirePerm('ser.repair_jobcard.view')
  invoiceGoods(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Query() q: WarrantyOnQuery) { return this.source.invoiceGoods(u, id, q.on ?? new Date().toISOString().slice(0, 10)); }
  /** Finds the machine by its exact serial number across the company, with its warranty on ?on=. */
  @Get('serial-lookup') @RequirePerm('ser.repair_jobcard.view') lookup(@CurrentUser() u: AuthUser, @Query() q: SerialLookupQuery) { return this.warranty.lookup(u, q.serialNo, q.on); }
  /** Active users working in the branch: repaired by and tested by. */
  @Get('engineers') @RequirePerm('ser.repair_jobcard.view') engineers(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext) { return this.requests.engineers(u, ctx); }
  /** Machines on authorised repair GRNs of the branch not yet on a job card (?q= GRN number, customer or item). */
  @Get('pending-grns') @RequirePerm('ser.repair_jobcard.view') pendingGrns(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: InvoicePickQuery) { return this.svc.pendingGrns(u, ctx, q); }
  @Get(':id') @RequirePerm('ser.repair_jobcard.view') get(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, ctx, id); }
  @Post() @RequirePerm('ser.repair_jobcard.create') create(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: RepairJobcardDto) { return this.svc.create(u, ctx, d); }
  @Put(':id') @RequirePerm('ser.repair_jobcard.edit') update(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateRepairJobcardDto) { return this.svc.update(u, ctx, id, d); }
  @Post(':id/submit') @HttpCode(200) @RequirePerm('ser.repair_jobcard.edit') submit(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ServiceActDto) { return this.svc.act(u, ctx, id, 'submit', d); }
  @Post(':id/approve') @HttpCode(200) @RequirePerm('ser.repair_jobcard.approve') approve(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ServiceActDto) { return this.svc.act(u, ctx, id, 'approve', d); }
  @Post(':id/reject') @HttpCode(200) @RequirePerm('ser.repair_jobcard.approve') reject(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ServiceActDto) { return this.svc.act(u, ctx, id, 'reject', d); }
  @Post(':id/cancel') @HttpCode(200) @RequirePerm('ser.repair_jobcard.cancel') cancel(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ServiceActDto) { return this.svc.act(u, ctx, id, 'cancel', d); }
  /** The work done: result, test report, repaired and tested by; the parts leave stock (voucher type RPI). */
  @Post(':id/done') @HttpCode(200) @RequirePerm('ser.repair_jobcard.edit') done(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: RepairDoneDto) { return this.svc.done(u, ctx, id, d); }
  /** The order that bills a chargeable repair (BUS_SUP, service series). */
  @Post(':id/bill') @HttpCode(200) @RequirePerm('ser.repair_jobcard.edit') bill(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ServiceActDto) { return this.svc.bill(u, ctx, id, d); }
  /** A draft repair-return challan with the machine (approved and issued in Dispatch). */
  @Post(':id/return') @HttpCode(200) @RequirePerm('ser.repair_jobcard.edit') returnMachine(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ServiceActDto) { return this.svc.returnMachine(u, ctx, id, d); }
  @Post(':id/close') @HttpCode(200) @RequirePerm('ser.repair_jobcard.edit') close(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ServiceCloseDto) { return this.svc.close(u, ctx, id, d); }
}

@ApiTags('service')
@Controller('service/returns')
export class SalesReturnController {
  constructor(private svc: SalesReturnService, private source: AfterSalesSource) {}

  @Get() @RequirePerm('ser.sales_return.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: SalesReturnListQuery) { return this.svc.list(u, ctx, q); }
  @Get('export') @RequirePerm('ser.sales_return.export')
  export(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: SalesReturnListQuery) {
    return exportList<SalesReturnRow>(this.svc.audit, u, 'sales-returns', this.svc.columns(), async (take) => this.svc.exportRows(u, ctx, q, take), q);
  }
  /** Issued invoices of the branch to pick from (?q= number or customer). */
  @Get('invoices') @RequirePerm('ser.sales_return.view') invoices(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: InvoicePickQuery) { return this.source.invoices(u, q, ctx.branchId); }
  /** An issued invoice's items and serial numbers with the warranty on ?on= (default today). */
  @Get('invoices/:id') @RequirePerm('ser.sales_return.view')
  invoiceGoods(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Query() q: WarrantyOnQuery) { return this.source.invoiceGoods(u, id, q.on ?? new Date().toISOString().slice(0, 10)); }
  @Get(':id') @RequirePerm('ser.sales_return.view') get(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, ctx, id); }
  @Post() @RequirePerm('ser.sales_return.create') create(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: SalesReturnDto) { return this.svc.create(u, ctx, d); }
  @Put(':id') @RequirePerm('ser.sales_return.edit') update(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateSalesReturnDto) { return this.svc.update(u, ctx, id, d); }
  @Post(':id/submit') @HttpCode(200) @RequirePerm('ser.sales_return.edit') submit(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ServiceActDto) { return this.svc.act(u, ctx, id, 'submit', d); }
  @Post(':id/approve') @HttpCode(200) @RequirePerm('ser.sales_return.approve') approve(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ServiceActDto) { return this.svc.act(u, ctx, id, 'approve', d); }
  @Post(':id/reject') @HttpCode(200) @RequirePerm('ser.sales_return.approve') reject(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ServiceActDto) { return this.svc.act(u, ctx, id, 'reject', d); }
  @Post(':id/cancel') @HttpCode(200) @RequirePerm('ser.sales_return.cancel') cancel(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ServiceActDto) { return this.svc.act(u, ctx, id, 'cancel', d); }
  /** Stores: a draft return GRN with what is still to come in (QC hold on its approval). */
  @Post(':id/receive') @HttpCode(200) @RequirePerm('sto.grn.create') receive(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ReturnReceiveDto) { return this.svc.receive(u, ctx, id, d); }
  /** After QC: makes the free order, the repair job cards or the draft credit note for what came in. */
  @Post(':id/settle') @HttpCode(200) @RequirePerm('ser.sales_return.edit') settle(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ReturnSettleDto) { return this.svc.settle(u, ctx, id, d); }
}

/**
 * ServiceModule (04, H; Phase 5): warranty from the dispatch serial register (started on invoice.issued), the Warranty
 * Register and Service Request (5a); Free Replacement Request (5b), which makes its order through OrdersModule;
 * Repair Job Card (5c) with its repair GRN, parts, bill and repair-return challan, and the bill of a chargeable visit;
 * Sales Return (5d) with its return GRN and QC, settled by a free order, repair job cards or a credit note.
 */
@Module({
  imports: [MastersModule, DispatchModule, OrdersModule, StoresModule, AccountsModule],
  providers: [WarrantyService, ServiceRequestService, AfterSalesSource, FreeReplacementService, RepairJobcardService, SalesReturnService],
  exports: [ServiceRequestService],
  controllers: [WarrantyController, ServiceRequestController, FreeReplacementController, RepairJobcardController, SalesReturnController],
})
export class ServiceModule {}
