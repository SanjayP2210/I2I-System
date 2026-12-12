import { Body, Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AuthUser, Context, CurrentUser, RequirePerm, WorkContext } from '../common/auth';
import { exportList } from '../common/list-tools';
import { MastersModule } from '../masters/masters.module';
import { StoresModule } from '../stores/stores.module';
import { GatePassService } from '../stores/gate-pass.service';
import { GrnService, PendingRow } from '../stores/grn.service';
import { QcInwardService } from './qc-inward.service';
import { InspectionRow, InspectionService } from './inspection.service';
import { RejectionMemoService, RejectionReasonService, SupplierRejectionRow } from './rejection-memo.service';
import {
  InspectionDto, InspectionListQuery, QcActDto, QcInwardDto, QcInwardListQuery, QcPendingQuery, RejectionMemoListQuery, RejectionReasonDto, RejectionReasonListQuery, ReopenOnPoDto, ReturnGatePassDto,
  SupplierRejectionQuery, UpdateInspectionDto, UpdateQcInwardDto, UpdateRejectionMemoDto, UpdateRejectionReasonDto,
} from './quality.dto';

@ApiTags('quality')
@Controller('quality/rejection-reasons')
export class RejectionReasonController {
  constructor(private svc: RejectionReasonService) {}

  /** ?q=&active=true|false */
  @Get() @RequirePerm('qc.rejection_reason.view') list(@CurrentUser() u: AuthUser, @Query() q: RejectionReasonListQuery) { return this.svc.list(u, q); }
  @Get(':id') @RequirePerm('qc.rejection_reason.view') get(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, id); }
  @Post() @RequirePerm('qc.rejection_reason.create') create(@CurrentUser() u: AuthUser, @Body() d: RejectionReasonDto) { return this.svc.create(u, d); }
  @Put(':id') @RequirePerm('qc.rejection_reason.edit') update(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateRejectionReasonDto) { return this.svc.update(u, id, d); }
}

@ApiTags('quality')
@Controller('quality/inward')
export class QcInwardController {
  constructor(private svc: QcInwardService) {}

  /** ?status=&grnId=&vendorId=&q= */
  @Get() @RequirePerm('qc.inward.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: QcInwardListQuery) { return this.svc.list(u, ctx, q); }
  /** The GRN a GAM starts from: its lines still waiting for QC and the godown's rejected-stock locations (?gamId= when editing). */
  @Get('from-grn/:grnId') @RequirePerm('qc.inward.create')
  fromGrn(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('grnId', ParseUUIDPipe) grnId: string, @Query('gamId') gamId?: string) { return this.svc.fromGrn(u, ctx, grnId, gamId); }
  @Get(':id') @RequirePerm('qc.inward.view') get(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, ctx, id); }
  @Post() @RequirePerm('qc.inward.create') create(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: QcInwardDto) { return this.svc.create(u, ctx, d); }
  @Put(':id') @RequirePerm('qc.inward.edit') update(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateQcInwardDto) { return this.svc.update(u, ctx, id, d); }
  /** The inspector submits: QC By. */
  @Post(':id/submit') @HttpCode(200) @RequirePerm('qc.inward.edit') submit(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: QcActDto) { return this.svc.act(u, ctx, id, 'submit', d); }
  /** Auth By (another user than QC By); the last approval moves the stock and makes the rejection memos; qc.accepted and qc.rejected after the commit. */
  @Post(':id/approve') @HttpCode(200) @RequirePerm('qc.inward.approve') approve(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: QcActDto) { return this.svc.act(u, ctx, id, 'approve', d); }
  @Post(':id/reject') @HttpCode(200) @RequirePerm('qc.inward.approve') reject(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: QcActDto) { return this.svc.act(u, ctx, id, 'reject', d); }
  /** Cancels with a reason; an authorised GAM's stock moves are reversed (refused once goods are used, returned or reopened). */
  @Post(':id/cancel') @HttpCode(200) @RequirePerm('qc.inward.cancel') cancel(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: QcActDto) { return this.svc.act(u, ctx, id, 'cancel', d); }
}

@ApiTags('quality')
@Controller('quality/pending')
export class QcPendingController {
  constructor(private grns: GrnService) {}

  /** QC Pending: GRN lines of the branch with goods waiting for QC, with their age (?vendorId=&itemId=&from=&to=&q=). */
  @Get() @RequirePerm('qc.inward.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: QcPendingQuery) { return this.grns.pending(u, ctx, { ...q, view: 'qc' }); }
  @Get('export') @RequirePerm('qc.inward.export')
  export(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: QcPendingQuery) {
    return exportList<PendingRow>(this.grns.audit, u, 'qc-pending', this.grns.pendingColumns(u, 'qc'), async (take) => this.grns.pendingRows(u, ctx, { ...q, view: 'qc' }, take), q);
  }
}

@ApiTags('quality')
@Controller('quality/rejection-memos')
export class RejectionMemoController {
  constructor(private svc: RejectionMemoService, private gatePasses: GatePassService) {}

  /** ?status=&vendorId=&itemId=&qcInwardId=&pendingReturn=true&q= */
  @Get() @RequirePerm('qc.rejection_memo.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: RejectionMemoListQuery) { return this.svc.list(u, ctx, q); }
  /** Supplier rejection summary: counts and quantities by vendor, item and reason (?vendorId=&itemId=&reasonId=&from=&to=). */
  @Get('supplier-summary') @RequirePerm('qc.rejection_memo.view') summary(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: SupplierRejectionQuery) { return this.svc.summary(u, ctx, q); }
  @Get('supplier-summary/export') @RequirePerm('qc.rejection_memo.export')
  summaryExport(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: SupplierRejectionQuery) {
    return exportList<SupplierRejectionRow>(this.svc.audit, u, 'supplier-rejections', this.svc.summaryColumns(u), async (take) => this.svc.summaryRows(u, ctx, q, take), q);
  }
  @Get(':id') @RequirePerm('qc.rejection_memo.view') get(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, ctx, id); }
  @Put(':id') @RequirePerm('qc.rejection_memo.edit') update(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateRejectionMemoDto) { return this.svc.update(u, ctx, id, d); }
  @Post(':id/submit') @HttpCode(200) @RequirePerm('qc.rejection_memo.edit') submit(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: QcActDto) { return this.svc.act(u, ctx, id, 'submit', d); }
  @Post(':id/approve') @HttpCode(200) @RequirePerm('qc.rejection_memo.approve') approve(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: QcActDto) { return this.svc.act(u, ctx, id, 'approve', d); }
  @Post(':id/reject') @HttpCode(200) @RequirePerm('qc.rejection_memo.approve') reject(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: QcActDto) { return this.svc.act(u, ctx, id, 'reject', d); }
  /** Stores makes the return gate pass (non-returnable, voucher type RTV) that sends the rejected goods back; its approval clears the rejected balance. */
  @Post(':id/return-gate-pass') @RequirePerm('sto.gate_pass.create')
  async returnPass(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ReturnGatePassDto) {
    await this.svc.assertReturnable(u, ctx, id);
    return this.gatePasses.createReturn(u, ctx, id, d);
  }
  /** The buyer's decision (purchase right): reopen the rejected quantity on the PO for replacement, with a reason. Never automatic. */
  @Post(':id/reopen-po') @HttpCode(200) @RequirePerm('pur.po.edit') reopen(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ReopenOnPoDto) { return this.svc.reopen(u, ctx, id, d); }
}

@ApiTags('quality')
@Controller('quality/daily-inspections')
export class InspectionController {
  constructor(private svc: InspectionService) {}

  /** ?status=&result=PASS|FAIL&subject=&shift=&itemId=&machineId=&jobCardId=&prodOrderId=&inspectorId=&from=&to=&q= */
  @Get() @RequirePerm('qc.inspection.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: InspectionListQuery) { return this.svc.list(u, ctx, q); }
  @Get('export') @RequirePerm('qc.inspection.export')
  export(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: InspectionListQuery) {
    return exportList<InspectionRow>(this.svc.audit, u, 'daily-inspections', this.svc.columns(), async (take) => this.svc.exportRows(u, ctx, q, take), q);
  }
  @Get(':id') @RequirePerm('qc.inspection.view') get(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, ctx, id); }
  @Post() @RequirePerm('qc.inspection.create') create(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: InspectionDto) { return this.svc.create(u, ctx, d); }
  @Put(':id') @RequirePerm('qc.inspection.edit') update(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateInspectionDto) { return this.svc.update(u, ctx, id, d); }
  @Post(':id/submit') @HttpCode(200) @RequirePerm('qc.inspection.edit') submit(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: QcActDto) { return this.svc.act(u, ctx, id, 'submit', d); }
  /** Approval Rules on qc.inspection; the approver differs from the inspector and the entry user. */
  @Post(':id/approve') @HttpCode(200) @RequirePerm('qc.inspection.approve') approve(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: QcActDto) { return this.svc.act(u, ctx, id, 'approve', d); }
  @Post(':id/reject') @HttpCode(200) @RequirePerm('qc.inspection.approve') reject(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: QcActDto) { return this.svc.act(u, ctx, id, 'reject', d); }
  @Post(':id/cancel') @HttpCode(200) @RequirePerm('qc.inspection.cancel') cancel(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: QcActDto) { return this.svc.act(u, ctx, id, 'cancel', d); }
}

/**
 * QualityModule (04, D; 3e; 3f-2 Daily Inspection): QC Inward (GAM), QC Pending, Rejection Reasons, Rejection Memos with the supplier rejection
 * summary, the return gate pass of rejected goods (made by StoresModule's gate pass service) and the buyer's reopen on
 * the PO. Stock moves go through StoresModule's stock ledger.
 */
@Module({
  imports: [MastersModule, StoresModule],
  providers: [QcInwardService, RejectionReasonService, RejectionMemoService, InspectionService],
  controllers: [RejectionReasonController, QcInwardController, QcPendingController, RejectionMemoController, InspectionController],
  exports: [QcInwardService],
})
export class QualityModule {}
