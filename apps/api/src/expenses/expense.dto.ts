import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsPositive, IsString, IsUUID, MaxLength, ValidateNested } from 'class-validator';
import { EXPENSE_STATUSES, TRAVEL_MODE_CODES } from '@erp/shared';
import { ListQuery } from '../common/list';

export class ExpenseLineDto {
  /** Not on a tour advance. */
  @IsOptional() @IsDateString() lineDate?: string | null;
  @IsString() @MaxLength(300) description: string;
  /** The expense head (an approved expense or asset ledger); none on a tour advance. */
  @IsOptional() @IsUUID() ledgerId?: string | null;
  /** Every claim but a petrol bill: the amount. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @IsPositive() amount?: number;
  /** A petrol bill: kilometres and the rate per kilometre. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @IsPositive() km?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @IsPositive() ratePerKm?: number;
  @IsOptional() @IsString() @MaxLength(100) fromPlace?: string;
  @IsOptional() @IsString() @MaxLength(100) toPlace?: string;
  @IsOptional() @IsIn(TRAVEL_MODE_CODES) mode?: string;
  @IsOptional() @IsString() @MaxLength(300) remarks?: string;
}

export class ExpenseClaimDto {
  @IsDateString() docDate: string;
  /** The employee's account in Party Master (a vendor party): where Accounts pays the claim. */
  @IsUUID() payeePartyId: string;
  @IsString() @MaxLength(500) purpose: string;
  @IsOptional() @IsDateString() tourFrom?: string | null;
  @IsOptional() @IsDateString() tourTo?: string | null;
  @IsOptional() @IsString() @MaxLength(20) vehicleNo?: string;
  /** A T.A. bill: the approved tour advance it settles. */
  @IsOptional() @IsUUID() tourAdvanceId?: string | null;
  @IsOptional() @IsString() @MaxLength(1000) remarks?: string;
  @IsArray() @ArrayMinSize(1, { message: 'Add at least one line' }) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => ExpenseLineDto) lines: ExpenseLineDto[];
}
export class UpdateExpenseClaimDto extends ExpenseClaimDto { @IsInt() rowVersion: number; }

export class ExpenseActDto {
  @IsInt() rowVersion: number;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

export class ExpenseListQuery extends ListQuery {
  @IsOptional() @IsIn(EXPENSE_STATUSES) status?: string;
  /** Claims waiting for the signed-in user as reporting head. */
  @IsOptional() @IsIn(['true']) toApprove?: string;
  /** Only the signed-in user's own. */
  @IsOptional() @IsIn(['true']) mine?: string;
  @IsOptional() @IsUUID() userId?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}
