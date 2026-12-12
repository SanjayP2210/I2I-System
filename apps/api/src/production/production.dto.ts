import { Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsPositive, IsString, IsUUID, Max, MaxLength, Min, ValidateNested,
} from 'class-validator';
import { BOM_STATUSES, JOB_CARD_STATUSES, JOB_CARD_TYPE_CODES, PROD_STATUSES } from '@erp/shared';
import { ListQuery } from '../common/list';

export class BomLineDto {
  @IsUUID() itemId: string;
  /** Per one unit of the product. */
  @IsNumber() @IsPositive() qty: number;
  /** Scrap allowance in percent, 0 to below 100. */
  @IsOptional() @IsNumber() @Min(0) @Max(99.9999) scrapPct?: number;
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
}

/** A master BOM: the product model (an item), its name and its lines. The unit of each line is its item's unit. */
export class BomDto {
  @IsUUID() itemId: string;
  @IsOptional() @IsString() @MaxLength(200) name?: string;
  @IsOptional() @IsString() @MaxLength(1000) remarks?: string;
  @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => BomLineDto) lines: BomLineDto[];
}
export class UpdateBomDto extends BomDto { @IsInt() rowVersion: number; }

/** Body of a status action: the rowVersion the client loaded, and a reason where the action needs one. */
export class ActDto {
  @IsInt() rowVersion: number;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

export class BomListQuery extends ListQuery {
  @IsOptional() @IsIn(BOM_STATUSES) status?: string;
  @IsOptional() @IsUUID() itemId?: string;
}

export class OrderBomLineDto extends BomLineDto {
  /** An existing line of this order BOM (kept or changed); none for a line Design adds. */
  @IsOptional() @IsUUID() id?: string;
  /** The order's product this part builds. */
  @IsUUID() productItemId: string;
}
export class OrderBomDto {
  /** The order BOM's rowVersion. */
  @IsInt() rowVersion: number;
  @IsOptional() @IsString() @MaxLength(1000) remarks?: string;
  @IsArray() @ArrayMaxSize(1000) @ValidateNested({ each: true }) @Type(() => OrderBomLineDto) lines: OrderBomLineDto[];
}
export class CopyMasterDto {
  /** The order BOM's rowVersion, when it exists. */
  @IsOptional() @IsInt() rowVersion?: number;
}
export class OrderBomListQuery extends ListQuery {
  /** Orders with no BOM lines yet (red on the list). */
  @IsOptional() @IsIn(['true']) missing?: string;
}

export class ProdOrderDto {
  @IsUUID() orderId: string;
  /** The order's product to make. */
  @IsUUID() itemId: string;
  @IsNumber() @IsPositive() qty: number;
  @IsDateString() docDate: string;
  @IsOptional() @IsDateString() plannedStart?: string;
  @IsOptional() @IsDateString() plannedEnd?: string;
  @IsOptional() @IsString() @MaxLength(1000) remarks?: string;
}
export class UpdateProdOrderDto extends ProdOrderDto { @IsInt() rowVersion: number; }

export class ProgressDto {
  @IsInt() rowVersion: number;
  @IsDateString() entryDate: string;
  @IsNumber() @IsPositive() qty: number;
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
}

export class ProdOrderListQuery extends ListQuery {
  @IsOptional() @IsIn(PROD_STATUSES) status?: string;
  @IsOptional() @IsUUID() orderId?: string;
}

// ---------------------------------------------------------------- manufacturing job card (3f-1)

/** A process line: labour or machine time with its cost per hour. Hours come from the times, or as entered without them. */
export class ProcessLineDto {
  @IsString() @MaxLength(200) process: string;
  @IsOptional() @IsDateString() startAt?: string;
  @IsOptional() @IsDateString() endAt?: string;
  @IsOptional() @IsNumber() @Min(0) hours?: number;
  @IsOptional() @IsNumber() @Min(0) costRate?: number;
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
}

export class JobCardDto {
  @IsDateString() docDate: string;
  @IsOptional() @IsIn(JOB_CARD_TYPE_CODES) jcType?: 'IN_HOUSE' | 'SUB_ASSEMBLY';
  @IsUUID() prodOrderId: string;
  @IsOptional() @IsUUID() parentProdOrderId?: string;
  /** Defaults to the production order's item (in-house); a part of it for a sub-assembly. */
  @IsOptional() @IsUUID() itemId?: string;
  @IsOptional() @IsUUID() bomId?: string;
  @IsOptional() @IsUUID() machineId?: string;
  @IsOptional() @IsUUID() godownId?: string;
  @IsNumber() @IsPositive() qty: number;
  @IsOptional() @IsString() @MaxLength(1000) remarks?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => ProcessLineDto) processes?: ProcessLineDto[];
}
export class UpdateJobCardDto extends JobCardDto { @IsInt() rowVersion: number; }
export class JobCardProcessesDto {
  @IsInt() rowVersion: number;
  @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => ProcessLineDto) processes: ProcessLineDto[];
}
export class JobCardActDto extends ActDto {}
export class JobCardListQuery extends ListQuery {
  @IsOptional() @IsIn(JOB_CARD_STATUSES) status?: string;
  @IsOptional() @IsUUID() prodOrderId?: string;
  @IsOptional() @IsUUID() orderId?: string;
}
