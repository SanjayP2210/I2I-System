import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsPositive, IsString, IsUUID, Max, MaxLength, Min, ValidateNested,
} from 'class-validator';
import {
  INDENT_DEPARTMENT_CODES, INDENT_SOURCE_CODES, INDENT_STATUSES, PO_STATUSES, PO_TAX_TYPE_CODES, PO_TYPE_CODES, QC_TYPE_CODES, REQUISITION_STATUSES, SHORTAGE_STATUSES,
} from '@erp/shared';
import { ListQuery } from '../common/list';

// ---------------------------------------------------------------- shortage

/** Material Shortage List filters (also used by the export). */
export class ShortageQuery extends ListQuery {
  @IsOptional() @IsUUID() orderId?: string;
  @IsOptional() @IsUUID() itemId?: string;
  /** Orders dated from / to (order date). */
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
  @IsOptional() @IsIn(Object.keys(SHORTAGE_STATUSES)) status?: string;
  /** SHORTAGE (order BOM lines) or MIN_STOCK. */
  @IsOptional() @IsIn(['SHORTAGE', 'MIN_STOCK']) source?: string;
}

export class RaiseLineDto {
  /** The shortage line's key from the list. */
  @IsString() @MaxLength(80) key: string;
  /** Default: the whole shortage. Never more than the line is still short (no duplicate indent). */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @IsPositive() qty?: number;
}

export class RaiseIndentDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => RaiseLineDto) lines: RaiseLineDto[];
  @IsOptional() @IsIn(INDENT_DEPARTMENT_CODES) department?: string;
  @IsOptional() @IsDateString() requiredDate?: string;
}

// ---------------------------------------------------------------- indent

/** A new part code made from a manual indent: blank code takes the company's part code rule. */
export class NewPartDto {
  @IsOptional() @IsString() @MaxLength(40) code?: string;
  @IsString() @MaxLength(200) name: string;
  @IsUUID() uomId: string;
  @IsOptional() @IsString() @MaxLength(10) itemGroup?: string;
  @IsOptional() @IsString() @MaxLength(10) itemType?: string;
}

export class IndentLineDto {
  /** The item; or newPart to make a part code (manual lines only). */
  @IsOptional() @IsUUID() itemId?: string;
  @IsOptional() @ValidateNested() @Type(() => NewPartDto) newPart?: NewPartDto;
  @IsNumber({ maxDecimalPlaces: 4 }) @IsPositive() qty: number;
  @IsOptional() @IsDateString() requiredDate?: string;
  /** MANUAL (default from the form), SHORTAGE or MIN_STOCK (kept when a raised indent is edited). */
  @IsOptional() @IsIn(INDENT_SOURCE_CODES) source?: string;
  @IsOptional() @IsUUID() requisitionLineId?: string;
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
}

export class IndentDto {
  @IsDateString() docDate: string;
  @IsIn(INDENT_DEPARTMENT_CODES) department: string;
  @IsOptional() @IsUUID() orderId?: string | null;
  @IsOptional() @IsUUID() prodOrderId?: string | null;
  @IsOptional() @IsString() @MaxLength(500) machineDetails?: string;
  /** Why parts are indented by hand: required when a line is manual. */
  @IsOptional() @IsString() @MaxLength(500) manualReason?: string;
  @IsOptional() @IsString() @MaxLength(1000) remarks?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => IndentLineDto) lines: IndentLineDto[];
}

export class UpdateIndentDto extends IndentDto { @IsInt() rowVersion: number; }

export class ActDto {
  @IsInt() rowVersion: number;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

export class IndentListQuery extends ListQuery {
  @IsOptional() @IsIn(INDENT_STATUSES) status?: string;
  @IsOptional() @IsUUID() orderId?: string;
}

// ---------------------------------------------------------------- stock levels

export class StockLevelDto {
  @IsUUID() itemId: string;
  @IsUUID() godownId: string;
  @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) minQty: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) maxQty?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) batchQty?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class UpdateStockLevelDto extends StockLevelDto { @IsInt() rowVersion: number; }
export class StockLevelQuery extends ListQuery {
  @IsOptional() @IsUUID() godownId?: string;
  @IsOptional() @IsUUID() itemId?: string;
}

// ---------------------------------------------------------------- requisition

export class RequisitionLineDto {
  @IsUUID() itemId: string;
  @IsNumber({ maxDecimalPlaces: 4 }) @IsPositive() qty: number;
  @IsOptional() @IsDateString() requiredDate?: string;
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
}

export class RequisitionDto {
  @IsDateString() docDate: string;
  @IsOptional() @IsDateString() requiredDate?: string;
  @IsOptional() @IsUUID() godownId?: string | null;
  @IsOptional() @IsString() @MaxLength(60) department?: string;
  @IsOptional() @IsUUID() orderId?: string | null;
  @IsOptional() @IsUUID() prodOrderId?: string | null;
  /** The job card the material is for (3f-1: a real link; the number is kept on the requisition for search). */
  @IsOptional() @IsUUID() jobCardId?: string;
  /** Older requisitions named a job card by number only; kept for them. */
  @IsOptional() @IsString() @MaxLength(60) jobCardNo?: string;
  @IsOptional() @IsString() @MaxLength(1000) remarks?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => RequisitionLineDto) lines: RequisitionLineDto[];
}
export class UpdateRequisitionDto extends RequisitionDto { @IsInt() rowVersion: number; }
export class RequisitionListQuery extends ListQuery {
  @IsOptional() @IsIn(REQUISITION_STATUSES) status?: string;
}

// ---------------------------------------------------------------- purchase order (3c)

export class PoTermDto {
  @IsString() @MaxLength(100) head: string;
  @IsString() @MaxLength(1000) text: string;
}

export class PoLineDto {
  @IsUUID() itemId: string;
  /** The approved indent line this line orders (Pending indents); left out for a line added by hand. */
  @IsOptional() @IsUUID() indentLineId?: string | null;
  @IsNumber({ maxDecimalPlaces: 4 }) @IsPositive() qty: number;
  /** In the PO's currency. Left out (or a role hiding rates): the vendor price master, else the item's purchase rate. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) rate?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) discPct?: number;
  @IsOptional() @IsInt() @Min(0) @Max(3650) deliveryDays?: number;
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
}

export class PoDto {
  @IsDateString() docDate: string;
  @IsUUID() vendorId: string;
  @IsOptional() @IsString() @MaxLength(500) vendorAddress?: string;
  @IsOptional() @IsIn(PO_TYPE_CODES) poType?: string;
  @IsOptional() @IsIn(PO_TAX_TYPE_CODES) taxType?: string;
  @IsOptional() @IsString() @MaxLength(60) refNo?: string;
  @IsOptional() @IsDateString() refDate?: string;
  @IsOptional() @IsDateString() requiredDate?: string;
  @IsOptional() @IsDateString() deliveryDate?: string;
  @IsOptional() @IsIn(QC_TYPE_CODES) qcType?: string;
  /** Null or left out: INR. */
  @IsOptional() @IsUUID() currencyId?: string | null;
  /** Rate of the currency to INR; default the Currency Master's. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @IsPositive() currencyRate?: number;
  @IsOptional() @IsUUID() paymentTermId?: string | null;
  /** The sales order the purchase serves. */
  @IsOptional() @IsUUID() orderId?: string | null;
  @IsOptional() @IsString() @MaxLength(500) machineDetails?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => PoTermDto) terms?: PoTermDto[];
  @IsOptional() @IsString() @MaxLength(1000) remarks?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => PoLineDto) lines: PoLineDto[];
}
export class UpdatePoDto extends PoDto { @IsInt() rowVersion: number; }

export class PoListQuery extends ListQuery {
  /** SB: Pending Authorisation (oldest first). */
  @IsOptional() @IsIn(PO_STATUSES) status?: string;
  @IsOptional() @IsUUID() vendorId?: string;
  @IsOptional() @IsUUID() orderId?: string;
}

export class PendingIndentQuery extends ListQuery {
  /** Also show this vendor's price on each line. */
  @IsOptional() @IsUUID() vendorId?: string;
  @IsOptional() @IsUUID() itemId?: string;
  @IsOptional() @IsUUID() orderId?: string;
  /** The date prices are read on (default today). */
  @IsOptional() @IsDateString() on?: string;
}

export class FromIndentLineDto {
  @IsUUID() indentLineId: string;
  /** Default: what is left on the line; less makes a partial order. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @IsPositive() qty?: number;
  /** Default: the vendor of the best approved price. */
  @IsOptional() @IsUUID() vendorId?: string;
}

export class FromIndentsDto {
  @IsOptional() @IsDateString() docDate?: string;
  @IsOptional() @IsIn(QC_TYPE_CODES) qcType?: string;
  @IsOptional() @IsIn(PO_TAX_TYPE_CODES) taxType?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => FromIndentLineDto) lines: FromIndentLineDto[];
}

export class PoLinesQuery extends ListQuery {
  @IsOptional() @IsUUID() vendorId?: string;
  @IsOptional() @IsUUID() itemId?: string;
  @IsOptional() @IsUUID() orderId?: string;
  @IsOptional() @IsIn(PO_STATUSES) status?: string;
  /** Only lines with quantity still to receive. */
  @IsOptional() @IsIn(['true', 'false']) pendingOnly?: string;
  /** Only authorised lines past their delivery date with quantity still to receive. */
  @IsOptional() @IsIn(['true', 'false']) overdue?: string;
  /** PO dated from / to. */
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}
