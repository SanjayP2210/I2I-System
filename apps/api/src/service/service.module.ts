import { Body, Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AuthUser, Context, CurrentUser, RequirePerm, WorkContext } from '../common/auth';
import { exportList } from '../common/list-tools';
import { MastersModule } from '../masters/masters.module';
import { DispatchModule } from '../dispatch/dispatch.module';
import { WarrantyRow, WarrantyService } from './warranty.service';
import { ServiceRequestRow, ServiceRequestService } from './service-request.service';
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
  @Post(':id/close') @HttpCode(200) @RequirePerm('ser.service_request.edit') close(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ServiceCloseDto) { return this.svc.close(u, ctx, id, d); }
}

/**
 * ServiceModule (04, H; Phase 5a): warranty from the dispatch serial register (started on invoice.issued), the
 * Warranty Register, and Service Request. Free replacement, repair job card and sales return follow in later slices.
 */
@Module({
  imports: [MastersModule, DispatchModule],
  providers: [WarrantyService, ServiceRequestService],
  controllers: [WarrantyController, ServiceRequestController],
})
export class ServiceModule {}
