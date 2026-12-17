import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { AuthUser, CurrentUser, RequirePerm } from '../common/auth';
import { ListQuery } from '../common/list';
import { YearChecksService } from './year-checks.service';
import { YearProofService } from './year-proof.service';
import { YearCloseService } from './year-close.service';

const FY = /^\d{4}$/;
const FY_MESSAGE = { message: 'fyCode: four digits, for example 2526' };

export class CloseChecksQuery { @Matches(FY, FY_MESSAGE) fyCode: string; }
export class SoftCloseDto {
  @Matches(FY, FY_MESSAGE) fyCode: string;
  /** The rowVersion of the financial year the page showed (409 when someone changed it). */
  @IsInt() rowVersion: number;
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
  /** The warnings of the pre-close checks were read and accepted. */
  @IsOptional() @IsBoolean() acknowledgeWarnings?: boolean;
}
export class YearCloseActDto {
  @IsInt() rowVersion: number;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
  @IsOptional() @IsBoolean() acknowledgeWarnings?: boolean;
}
export const PROOF_SECTIONS = ['ledgers', 'items', 'stock', 'layers'] as const;
export type ProofSection = (typeof PROOF_SECTIONS)[number];
export class ProofQuery extends ListQuery {
  @IsOptional() @IsIn(PROOF_SECTIONS) section?: ProofSection;
  @IsOptional() @IsIn(['true', 'false']) differencesOnly?: string;
}

/** Year-end Closing (6a, docs/17): the years and their state, the pre-close checks, soft and hard close, re-open, the proof. */
@ApiTags('accounts')
@Controller('accounts/year-end')
export class YearCloseController {
  constructor(private svc: YearCloseService, private checker: YearChecksService, private proofs: YearProofService) {}
  @Get() @RequirePerm('acc.year_close.view') years(@CurrentUser() u: AuthUser) { return this.svc.years(u); }
  /** The pre-close checks of a year, read now: blockers, warnings to confirm, and what carries forward. */
  @Get('checks') @RequirePerm('acc.year_close.view') checks(@CurrentUser() u: AuthUser, @Query() q: CloseChecksQuery) { return this.checker.view(u, q.fyCode); }
  /** Soft close: from now on the year takes only adjustment journals and stock journals, with approval. */
  @Post('soft-close') @HttpCode(200) @RequirePerm('acc.year_close.create') soft(@CurrentUser() u: AuthUser, @Body() d: SoftCloseDto) { return this.svc.softClose(u, d); }
  @Get(':id') @RequirePerm('acc.year_close.view') get(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, id); }
  /** Proposes the closing-stock journals again from the Stock Valuation (a soft-closed year; approved journals stay). */
  @Post(':id/closing-stock') @HttpCode(200) @RequirePerm('acc.year_close.create') closingStock(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.proposeClosingStock(u, id); }
  /** Hard close (Admin, another user than the one who soft closed, a reason): posts the closing journals, freezes the closing figures and locks the year. */
  @Post(':id/hard-close') @HttpCode(200) @RequirePerm('acc.year_close.approve') hard(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: YearCloseActDto) { return this.svc.hardClose(u, id, d); }
  /** Sends a soft-closed year back (another user, a reason): the year is open again. */
  @Post(':id/reject') @HttpCode(200) @RequirePerm('acc.year_close.approve') reject(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: YearCloseActDto) { return this.svc.reject(u, id, d); }
  /** Re-opens a soft or hard closed year (Admin, a reason): the closing journals are reversed and the lock is lifted. */
  @Post(':id/reopen') @HttpCode(200) @RequirePerm('acc.year_close.cancel') reopen(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: YearCloseActDto) { return this.svc.reopen(u, id, d); }
  /** The proof: each ledger, open item, stock line and FIFO layer, its frozen closing beside the next year's opening worked out now. */
  @Get(':id/proof') @RequirePerm('acc.year_close.view') proof(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Query() q: ProofQuery) { return this.proofs.list(u, id, q); }
  @Get(':id/proof/export') @RequirePerm('acc.year_close.export') exportProof(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.proofs.export(u, id); }
}
