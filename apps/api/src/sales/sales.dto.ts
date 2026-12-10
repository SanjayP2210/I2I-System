import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsEmail, IsIn, IsInt, IsNumber, IsOptional, IsPositive, IsString, IsUUID, Max, MaxLength, Min, ValidateNested,
} from 'class-validator';
import { SALES_DOC_STATUSES } from '@erp/shared';
import { ListQuery } from '../common/list';

export class SalesLineDto {
  @IsUUID() itemId: string;
  @IsNumber({ maxDecimalPlaces: 4 }) @IsPositive() qty: number;
  /** Defaults to the item's sales rate. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) listRate?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) @Max(100) discPct?: number;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @IsOptional() @IsInt() @Min(0) @Max(3650) deliveryDays?: number;
  /** Hideable (cost_price): defaults to the item's purchase rate; removed from the request for roles that hide it. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) costPrice?: number;
}

export class TermDto {
  @IsString() @MaxLength(60) term: string;
  @IsString() @MaxLength(500) text: string;
}

export class SalesDocDto {
  @IsDateString() docDate: string;
  @IsUUID() partyId: string;
  @IsOptional() @IsString() @MaxLength(100) contactName?: string;
  @IsOptional() @IsString() @MaxLength(30) contactPhone?: string;
  @IsOptional() @IsEmail() contactEmail?: string;
  @IsOptional() @IsUUID() paymentTermId?: string;
  @IsOptional() @IsString() @MaxLength(500) deliveryTerms?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => TermDto) terms?: TermDto[];
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  /** Quotation: last day the prices hold. */
  @IsOptional() @IsDateString() validUntil?: string;
  /** Quotation: the sales person who owns it (default: the user saving it). */
  @IsOptional() @IsUUID() quoteById?: string;
  /** Proforma: the customer's PO number and date (may be text such as "verbal"). */
  @IsOptional() @IsString() @MaxLength(60) poNo?: string;
  @IsOptional() @IsDateString() poDate?: string;
  @IsArray() @ArrayMinSize(1, { message: 'Add at least one item' }) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => SalesLineDto) lines: SalesLineDto[];
}

export class UpdateSalesDocDto extends SalesDocDto { @IsInt() rowVersion: number; }

/** Body of every status action; reject and cancel need a reason. */
export class SalesActDto {
  @IsInt() rowVersion: number;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

export class FromQuotationDto { @IsOptional() @IsDateString() docDate?: string; }

export class SalesListQuery extends ListQuery {
  @IsOptional() @IsIn(SALES_DOC_STATUSES) status?: string;
  @IsOptional() @IsUUID() partyId?: string;
  /** Quotations accepted by the customer (true) or not (false). */
  @IsOptional() @IsIn(['true', 'false']) accepted?: string;
}
