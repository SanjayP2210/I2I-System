import { Body, Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AuthUser, Context, CurrentUser, RequirePerm, WorkContext } from '../common/auth';
import { exportList } from '../common/list-tools';
import { MastersModule } from '../masters/masters.module';
import { ProductionModule } from '../production/production.module';
import { StoresModule } from './stores.module';
import { IssueService } from './issue.service';
import { IssueReturnService } from './issue-return.service';
import { WipRow, WipService } from './wip.service';
import {
  IssueActDto, IssueDto, IssueListQuery, IssueReturnDto, IssueReturnListQuery, PendingRequisitionQuery, ProduceDto, ReturnAllDto, UpdateIssueDto, UpdateIssueReturnDto, WipQuery,
} from './issue.dto';

type Id = string;
const id = () => Param('id', ParseUUIDPipe);

/** Issue Entry at /stores/issues (Stores; 3f-1). Fixed paths come before :id. */
@ApiTags('stores')
@Controller('stores/issues')
export class IssueController {
  constructor(private svc: IssueService) {}
  /** ?status=&requisitionId=&jobCardId=&prodOrderId=&q= */
  @Get() @RequirePerm('sto.issue.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: IssueListQuery) { return this.svc.list(u, ctx, q); }
  /** Pending Requisition: open requisition lines of the branch still to issue (?requisitionId=&jobCardId=&issueId=). */
  @Get('pending-requisitions') @RequirePerm('sto.issue.view') pending(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: PendingRequisitionQuery) { return this.svc.pendingRequisitions(u, ctx, q); }
  @Get(':id') @RequirePerm('sto.issue.view') get(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @id() i: Id) { return this.svc.get(u, ctx, i); }
  @Post() @RequirePerm('sto.issue.create') create(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: IssueDto) { return this.svc.create(u, ctx, d); }
  @Put(':id') @RequirePerm('sto.issue.edit') update(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @id() i: Id, @Body() d: UpdateIssueDto) { return this.svc.update(u, ctx, i, d); }
  @Post(':id/submit') @HttpCode(200) @RequirePerm('sto.issue.edit') submit(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @id() i: Id, @Body() d: IssueActDto) { return this.svc.act(u, ctx, i, 'submit', d); }
  /** Approves; the last approval posts the stock out of the godown through the voucher type (ISP). */
  @Post(':id/approve') @HttpCode(200) @RequirePerm('sto.issue.approve') approve(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @id() i: Id, @Body() d: IssueActDto) { return this.svc.act(u, ctx, i, 'approve', d); }
  @Post(':id/reject') @HttpCode(200) @RequirePerm('sto.issue.approve') reject(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @id() i: Id, @Body() d: IssueActDto) { return this.svc.act(u, ctx, i, 'reject', d); }
  /** Cancels with a reason; a posted issue gets its stock back (refused once material came back against it). */
  @Post(':id/cancel') @HttpCode(200) @RequirePerm('sto.issue.cancel') cancel(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @id() i: Id, @Body() d: IssueActDto) { return this.svc.act(u, ctx, i, 'cancel', d); }
}

/** Issue Return and Production Return at /stores/issue-returns (Stores, Production; 3f-1). */
@ApiTags('stores')
@Controller('stores/issue-returns')
export class IssueReturnController {
  constructor(private svc: IssueReturnService) {}
  /** ?status=&kind=IR|PR&issueId=&jobCardId=&q= */
  @Get() @RequirePerm('sto.issue_return.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: IssueReturnListQuery) { return this.svc.list(u, ctx, q); }
  /** Produce item on a job card: a draft production return of the finished item. */
  @Post('produce') @RequirePerm('sto.issue_return.create') produce(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: ProduceDto) { return this.svc.produce(u, ctx, d); }
  /** Issue Return All on a job card: draft issue returns for all its material still in WIP (one per issue). */
  @Post('return-all') @RequirePerm('sto.issue_return.create') returnAll(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: ReturnAllDto) { return this.svc.returnAll(u, ctx, d); }
  @Get(':id') @RequirePerm('sto.issue_return.view') get(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @id() i: Id) { return this.svc.get(u, ctx, i); }
  @Post() @RequirePerm('sto.issue_return.create') create(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: IssueReturnDto) { return this.svc.create(u, ctx, d); }
  @Put(':id') @RequirePerm('sto.issue_return.edit') update(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @id() i: Id, @Body() d: UpdateIssueReturnDto) { return this.svc.update(u, ctx, i, d); }
  @Post(':id/submit') @HttpCode(200) @RequirePerm('sto.issue_return.edit') submit(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @id() i: Id, @Body() d: IssueActDto) { return this.svc.act(u, ctx, i, 'submit', d); }
  /** Approves; the last approval posts the stock in through the voucher type (IR or PR). */
  @Post(':id/approve') @HttpCode(200) @RequirePerm('sto.issue_return.approve') approve(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @id() i: Id, @Body() d: IssueActDto) { return this.svc.act(u, ctx, i, 'approve', d); }
  @Post(':id/reject') @HttpCode(200) @RequirePerm('sto.issue_return.approve') reject(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @id() i: Id, @Body() d: IssueActDto) { return this.svc.act(u, ctx, i, 'reject', d); }
  @Post(':id/cancel') @HttpCode(200) @RequirePerm('sto.issue_return.cancel') cancel(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @id() i: Id, @Body() d: IssueActDto) { return this.svc.act(u, ctx, i, 'cancel', d); }
}

/** Stock in WIP at /stores/wip (Stores, Production; 3f-1). */
@ApiTags('stores')
@Controller('stores/wip')
export class WipController {
  constructor(private svc: WipService) {}
  /** ?jobCardId=&prodOrderId=&orderId=&itemId=&all=true&q= */
  @Get() @RequirePerm('sto.stock.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: WipQuery) { return this.svc.list(u, ctx, q); }
  @Get('export') @RequirePerm('sto.stock.export')
  export(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: WipQuery) {
    return exportList<WipRow>(this.svc.audit, u, 'stock-in-wip', this.svc.columns(u), async () => this.svc.rows(u, ctx, q), q);
  }
}

/**
 * IssueModule (04, D; 3f-1): Issue to production, Issue and Production Return, Stock in WIP. Built on StoresModule's
 * stock ledger and ProductionModule's job card and production order (which raises production.completed).
 */
@Module({
  imports: [MastersModule, StoresModule, ProductionModule],
  providers: [IssueService, IssueReturnService, WipService],
  controllers: [IssueController, IssueReturnController, WipController],
  exports: [IssueService],
})
export class IssueModule {}
