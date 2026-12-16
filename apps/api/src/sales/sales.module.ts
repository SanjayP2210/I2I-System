import { Body, Controller, Delete, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { withRevision } from '@erp/shared';
import { AuditService } from '../common/audit.service';
import { AuthUser, Context, CurrentUser, RequirePerm, WorkContext } from '../common/auth';
import { ExportColumn, exportList, SavedFilterDto, SavedFiltersService } from '../common/list-tools';
import { MastersModule } from '../masters/masters.module';
import { SalesDocsService } from './sales-docs.service';
import { FromQuotationDto, SalesActDto, SalesDocDto, SalesListQuery, UpdateSalesDocDto } from './sales.dto';
import { MyWorkController, MyWorkService } from './my-work';

const EXPORT: ExportColumn[] = [
  { header: 'Number', field: 'docNo', value: (r) => (r.revision !== undefined ? withRevision(r.docNo, r.revision) : r.docNo) },
  { header: 'Date', field: 'docDate' }, { header: 'Party', field: 'party' }, { header: 'Status', field: 'status' },
  { header: 'Taxable', field: 'taxableTotal' }, { header: 'Tax', field: 'taxTotal' }, { header: 'Total', field: 'grandTotal' },
];

import { ServiceModule } from '../service/service.module';
import { ActivityRow, SalesActivityService } from './activity.service';
import { ActivityCloseDto, ActivityDto, ActivityListQuery, ActivityServiceDto, UpdateActivityDto } from './activity.dto';

@ApiTags('sales')
@Controller('sales/quotations')
export class QuotationsController {
  constructor(private svc: SalesDocsService, private filters: SavedFiltersService, private audit: AuditService) {}

  // Export and saved filters come before :id, so 'export' is not read as an id.
  @Get('export') @RequirePerm('sal.quotation.export')
  export(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: SalesListQuery) { return exportList(this.audit, u, 'quotations', EXPORT, (take) => this.svc.rows(u, ctx, 'quotation', q, take), q); }
  @Get('saved-filters') @RequirePerm('sal.quotation.view') savedFilters(@CurrentUser() u: AuthUser) { return this.filters.list(u, 'quotations'); }
  @Post('saved-filters') @RequirePerm('sal.quotation.view') saveFilter(@CurrentUser() u: AuthUser, @Body() d: SavedFilterDto) { return this.filters.save(u, 'quotations', d); }
  @Delete('saved-filters/:id') @RequirePerm('sal.quotation.view') deleteFilter(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.filters.remove(u, 'quotations', id); }

  @Get() @RequirePerm('sal.quotation.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: SalesListQuery) { return this.svc.list(u, ctx, 'quotation', q); }
  @Get(':id') @RequirePerm('sal.quotation.view') get(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, ctx, 'quotation', id); }
  @Post() @RequirePerm('sal.quotation.create') create(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: SalesDocDto) { return this.svc.create(u, ctx, 'quotation', d); }
  @Put(':id') @RequirePerm('sal.quotation.edit') update(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateSalesDocDto) { return this.svc.update(u, ctx, 'quotation', id, d); }
  @Post(':id/submit') @HttpCode(200) @RequirePerm('sal.quotation.edit') submit(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: SalesActDto) { return this.svc.act(u, ctx, 'quotation', id, 'submit', d); }
  @Post(':id/approve') @HttpCode(200) @RequirePerm('sal.quotation.approve') approve(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: SalesActDto) { return this.svc.act(u, ctx, 'quotation', id, 'approve', d); }
  @Post(':id/reject') @HttpCode(200) @RequirePerm('sal.quotation.approve') reject(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: SalesActDto) { return this.svc.act(u, ctx, 'quotation', id, 'reject', d); }
  @Post(':id/cancel') @HttpCode(200) @RequirePerm('sal.quotation.cancel') cancel(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: SalesActDto) { return this.svc.act(u, ctx, 'quotation', id, 'cancel', d); }
  @Post(':id/close') @HttpCode(200) @RequirePerm('sal.quotation.edit') close(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: SalesActDto) { return this.svc.act(u, ctx, 'quotation', id, 'close', d); }
  /** The customer accepted it: raises quotation.accepted (04 Events). */
  @Post(':id/accept') @HttpCode(200) @RequirePerm('sal.quotation.edit') accept(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: SalesActDto) { return this.svc.act(u, ctx, 'quotation', id, 'accept', d); }
  @Post(':id/revise') @HttpCode(200) @RequirePerm('sal.quotation.edit') revise(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: SalesActDto) { return this.svc.act(u, ctx, 'quotation', id, 'revise', d); }
}

@ApiTags('sales')
@Controller('sales/proformas')
export class ProformasController {
  constructor(private svc: SalesDocsService, private filters: SavedFiltersService, private audit: AuditService) {}

  @Get('export') @RequirePerm('sal.proforma.export')
  export(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: SalesListQuery) { return exportList(this.audit, u, 'proformas', EXPORT, (take) => this.svc.rows(u, ctx, 'proforma', q, take), q); }
  @Get('saved-filters') @RequirePerm('sal.proforma.view') savedFilters(@CurrentUser() u: AuthUser) { return this.filters.list(u, 'proformas'); }
  @Post('saved-filters') @RequirePerm('sal.proforma.view') saveFilter(@CurrentUser() u: AuthUser, @Body() d: SavedFilterDto) { return this.filters.save(u, 'proformas', d); }
  @Delete('saved-filters/:id') @RequirePerm('sal.proforma.view') deleteFilter(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.filters.remove(u, 'proformas', id); }
  /** A draft proforma from an accepted quotation. */
  @Post('from-quotation/:quotationId') @RequirePerm('sal.proforma.create')
  fromQuotation(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('quotationId', ParseUUIDPipe) id: string, @Body() d: FromQuotationDto) { return this.svc.proformaFromQuotation(u, ctx, id, d.docDate); }
  /** A draft proforma from an order of an advance-payment customer (01 #39). */
  @Post('from-order/:orderId') @RequirePerm('sal.proforma.create')
  fromOrder(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('orderId', ParseUUIDPipe) id: string, @Body() d: FromQuotationDto) { return this.svc.proformaFromOrder(u, ctx, id, d.docDate); }

  @Get() @RequirePerm('sal.proforma.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: SalesListQuery) { return this.svc.list(u, ctx, 'proforma', q); }
  @Get(':id') @RequirePerm('sal.proforma.view') get(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, ctx, 'proforma', id); }
  @Put(':id') @RequirePerm('sal.proforma.edit') update(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateSalesDocDto) { return this.svc.update(u, ctx, 'proforma', id, d); }
  @Post(':id/submit') @HttpCode(200) @RequirePerm('sal.proforma.edit') submit(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: SalesActDto) { return this.svc.act(u, ctx, 'proforma', id, 'submit', d); }
  @Post(':id/approve') @HttpCode(200) @RequirePerm('sal.proforma.approve') approve(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: SalesActDto) { return this.svc.act(u, ctx, 'proforma', id, 'approve', d); }
  @Post(':id/reject') @HttpCode(200) @RequirePerm('sal.proforma.approve') reject(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: SalesActDto) { return this.svc.act(u, ctx, 'proforma', id, 'reject', d); }
  @Post(':id/cancel') @HttpCode(200) @RequirePerm('sal.proforma.cancel') cancel(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: SalesActDto) { return this.svc.act(u, ctx, 'proforma', id, 'cancel', d); }
  @Post(':id/close') @HttpCode(200) @RequirePerm('sal.proforma.edit') close(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: SalesActDto) { return this.svc.act(u, ctx, 'proforma', id, 'close', d); }
}

/** Inquiry Entry at /sales/inquiries (sal.inquiry.*; 5f). */
@ApiTags('sales')
@Controller('sales/inquiries')
export class InquiriesController {
  constructor(private svc: SalesActivityService) {}

  @Get() @RequirePerm('sal.inquiry.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: ActivityListQuery) { return this.svc.list(u, ctx, 'INQUIRY', q); }
  @Get('export') @RequirePerm('sal.inquiry.export')
  export(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: ActivityListQuery) { return exportList<ActivityRow>(this.svc.audit, u, 'inquiries', this.svc.columns('INQUIRY'), async (take) => this.svc.exportRows(u, ctx, 'INQUIRY', q, take), q); }
  /** Active users working in the branch: the owner (visit by) and the team. */
  @Get('people') @RequirePerm('sal.inquiry.view') people(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext) { return this.svc.people(u, ctx); }
  @Get(':id') @RequirePerm('sal.inquiry.view') get(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, ctx, 'INQUIRY', id); }
  @Post() @RequirePerm('sal.inquiry.create') create(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: ActivityDto) { return this.svc.create(u, ctx, 'INQUIRY', d); }
  @Put(':id') @RequirePerm('sal.inquiry.edit') update(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateActivityDto) { return this.svc.update(u, ctx, 'INQUIRY', id, d); }
  /** A draft quotation with every line that asks for one and has none yet. */
  @Post(':id/quotation') @HttpCode(200) @RequirePerm('sal.quotation.create') quotation(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: SalesActDto) { return this.svc.makeQuotation(u, ctx, 'INQUIRY', id, d); }
  /** A draft service request for one line that asks for service. */
  @Post(':id/service-request') @HttpCode(200) @RequirePerm('ser.service_request.create') service(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ActivityServiceDto) { return this.svc.makeServiceRequest(u, ctx, 'INQUIRY', id, d); }
  @Post(':id/close') @HttpCode(200) @RequirePerm('sal.inquiry.edit') close(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ActivityCloseDto) { return this.svc.close(u, ctx, 'INQUIRY', id, d); }
  @Post(':id/cancel') @HttpCode(200) @RequirePerm('sal.inquiry.cancel') cancel(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: SalesActDto) { return this.svc.cancel(u, ctx, 'INQUIRY', id, d); }
}

/** Visit Entry at /sales/visits (sal.visit.*; 5f). */
@ApiTags('sales')
@Controller('sales/visits')
export class VisitsController {
  constructor(private svc: SalesActivityService) {}

  @Get() @RequirePerm('sal.visit.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: ActivityListQuery) { return this.svc.list(u, ctx, 'VISIT', q); }
  @Get('export') @RequirePerm('sal.visit.export')
  export(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: ActivityListQuery) { return exportList<ActivityRow>(this.svc.audit, u, 'visit-reports', this.svc.columns('VISIT'), async (take) => this.svc.exportRows(u, ctx, 'VISIT', q, take), q); }
  /** Active users working in the branch: the owner (visit by) and the team. */
  @Get('people') @RequirePerm('sal.visit.view') people(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext) { return this.svc.people(u, ctx); }
  @Get(':id') @RequirePerm('sal.visit.view') get(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, ctx, 'VISIT', id); }
  @Post() @RequirePerm('sal.visit.create') create(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: ActivityDto) { return this.svc.create(u, ctx, 'VISIT', d); }
  @Put(':id') @RequirePerm('sal.visit.edit') update(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateActivityDto) { return this.svc.update(u, ctx, 'VISIT', id, d); }
  /** A draft quotation with every line that asks for one and has none yet. */
  @Post(':id/quotation') @HttpCode(200) @RequirePerm('sal.quotation.create') quotation(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: SalesActDto) { return this.svc.makeQuotation(u, ctx, 'VISIT', id, d); }
  /** A draft service request for one line that asks for service. */
  @Post(':id/service-request') @HttpCode(200) @RequirePerm('ser.service_request.create') service(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ActivityServiceDto) { return this.svc.makeServiceRequest(u, ctx, 'VISIT', id, d); }
  @Post(':id/close') @HttpCode(200) @RequirePerm('sal.visit.edit') close(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ActivityCloseDto) { return this.svc.close(u, ctx, 'VISIT', id, d); }
  @Post(':id/cancel') @HttpCode(200) @RequirePerm('sal.visit.cancel') cancel(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: SalesActDto) { return this.svc.cancel(u, ctx, 'VISIT', id, d); }
}

/** SalesModule (04): inquiries and visit reports (5f); quotation and proforma; My work (first version) lives here until WorkflowModule owns approval requests. */
@Module({
  imports: [MastersModule, ServiceModule],
  providers: [SalesActivityService, SalesDocsService, SavedFiltersService, MyWorkService],
  controllers: [InquiriesController, VisitsController, QuotationsController, ProformasController, MyWorkController],
})
export class SalesModule {}
