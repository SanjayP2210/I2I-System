import { IsDateString, IsIn, IsOptional, IsUUID } from 'class-validator';
import { LEDGER_GROUPS } from '@erp/shared';
import { ListQuery } from '../common/list';

/**
 * Filters every books report takes (4c-2). The financial year is the request's (X-FY) and the branch the working one
 * (X-Branch); ?allBranches=true reads every branch the user works in. Dates default to the year and must lie in it.
 * ?ledgerGroup shows one group's ledgers (the totals and checks of the whole report are still given).
 */
export class BooksQuery extends ListQuery {
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
  @IsOptional() @IsIn(['true', 'false']) allBranches?: string;
  @IsOptional() @IsIn([...LEDGER_GROUPS]) ledgerGroup?: string;
}

export class DayBookQuery extends BooksQuery {
  @IsOptional() @IsUUID() voucherTypeId?: string;
}

export class CashBankBookQuery extends BooksQuery {
  /** One cash or bank ledger's statement; left out, the summary of every cash and bank ledger. */
  @IsOptional() @IsUUID() ledgerId?: string;
  @IsOptional() @IsIn(['CASH', 'BANK']) kind?: string;
}
