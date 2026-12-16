import { Body, Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { EXPENSE_CLAIM_TYPES, ExpenseClaimType } from '@erp/shared';
import { AuthUser, Context, CurrentUser, RequirePerm, WorkContext } from '../common/auth';
import { exportList } from '../common/list-tools';
import { MastersModule } from '../masters/masters.module';
import { AccountsModule } from '../accounts/accounts.module';
import { ExpenseClaimService, ExpenseRow } from './expense.service';
import { ExpenseActDto, ExpenseClaimDto, ExpenseListQuery, UpdateExpenseClaimDto } from './expense.dto';

/**
 * One controller per kind of claim, so each has its own permission resource (exp.cash_voucher, exp.petrol_bill,
 * exp.ta_bill, exp.tour_advance) on every route, checked on the server.
 */
function claimController(type: ExpenseClaimType) {
  const { docType: perm, path, plural } = EXPENSE_CLAIM_TYPES[type];
  @ApiTags('expenses')
  @Controller(`expenses/${path}`)
  class ClaimController {
    constructor(readonly svc: ExpenseClaimService) {}
    /** ?status=&toApprove=true&mine=true&userId=&from=&to=&q= */
    @Get() @RequirePerm(`${perm}.view`) list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: ExpenseListQuery) { return this.svc.list(u, ctx, type, q); }
    @Get('export') @RequirePerm(`${perm}.export`)
    export(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: ExpenseListQuery) { return exportList<ExpenseRow>(this.svc.audit, u, path, this.svc.columns(), async (take) => this.svc.exportRows(u, ctx, type, q, take), q); }
    /** The signed-in user's approved tour advances not yet settled by a T.A. bill. */
    @Get('open-advances') @RequirePerm(`${perm}.view`) openAdvances(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext) { return this.svc.openAdvances(u, ctx); }
    @Get(':id') @RequirePerm(`${perm}.view`) get(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, ctx, type, id); }
    @Post() @RequirePerm(`${perm}.create`) create(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: ExpenseClaimDto) { return this.svc.create(u, ctx, type, d); }
    @Put(':id') @RequirePerm(`${perm}.edit`) update(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateExpenseClaimDto) { return this.svc.update(u, ctx, type, id, d); }
    @Post(':id/submit') @HttpCode(200) @RequirePerm(`${perm}.edit`) submit(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ExpenseActDto) { return this.svc.act(u, ctx, type, id, 'submit', d); }
    /** Only the claimant's reporting head (Approval Rules on the total; never the claimant). */
    @Post(':id/approve') @HttpCode(200) @RequirePerm(`${perm}.approve`) approve(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ExpenseActDto) { return this.svc.act(u, ctx, type, id, 'approve', d); }
    @Post(':id/reject') @HttpCode(200) @RequirePerm(`${perm}.approve`) reject(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ExpenseActDto) { return this.svc.act(u, ctx, type, id, 'reject', d); }
    @Post(':id/cancel') @HttpCode(200) @RequirePerm(`${perm}.cancel`) cancel(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: ExpenseActDto) { return this.svc.act(u, ctx, type, id, 'cancel', d); }
  }
  // Distinct class names keep the OpenAPI operation ids apart.
  Object.defineProperty(ClaimController, 'name', { value: `${plural.replace(/[^A-Za-z]/g, '')}Controller` });
  return ClaimController;
}

/** ExpenseModule (04, I; exp_; Phase 5h): staff expense claims, approved by the reporting head and paid through Accounts. */
@Module({
  imports: [MastersModule, AccountsModule],
  providers: [ExpenseClaimService],
  controllers: [claimController('CASH_VOUCHER'), claimController('PETROL'), claimController('TA'), claimController('TOUR_ADVANCE')],
  exports: [ExpenseClaimService],
})
export class ExpenseModule {}
