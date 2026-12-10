import { Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsPositive, IsString, IsUUID, Max, MaxLength, Min, ValidateNested,
} from 'class-validator';
import { BOM_STATUSES, PROD_STATUSES } from '@erp/shared';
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
