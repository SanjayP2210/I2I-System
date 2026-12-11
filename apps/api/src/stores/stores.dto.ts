import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsPositive, IsString, IsUUID, MaxLength, Min, ValidateNested } from 'class-validator';
import { OPENING_STOCK_STATUSES, STOCK_TYPE_CODES } from '@erp/shared';
import { ListQuery } from '../common/list';

/** One opening stock line: item, godown (of the branch), optional location, stock type, quantity and rate. */
export class OpeningStockLineDto {
  @IsUUID() itemId: string;
  @IsUUID() godownId: string;
  @IsOptional() @IsUUID() locationId?: string | null;
  /** FRESH (default), QC_HOLD or REJECTED. */
  @IsOptional() @IsIn(STOCK_TYPE_CODES) stockType?: string;
  @IsNumber({ maxDecimalPlaces: 4 }) @IsPositive() qty: number;
  /** Cost per unit. Blank: the item's purchase rate. Ignored for a user whose role hides the purchase rate. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) rate?: number;
}

export class OpeningStockDto {
  @IsDateString() docDate: string;
  @IsOptional() @IsString() @MaxLength(1000) remarks?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => OpeningStockLineDto) lines: OpeningStockLineDto[];
}

export class UpdateOpeningStockDto extends OpeningStockDto { @IsInt() rowVersion: number; }

export class OpeningStockActDto {
  @IsInt() rowVersion: number;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

export class OpeningStockListQuery extends ListQuery {
  @IsOptional() @IsIn(OPENING_STOCK_STATUSES) status?: string;
}

/** Stock Statement filters (also kept by saved filters and used by the export). */
export class StockStatementQuery extends ListQuery {
  @IsOptional() @IsUUID() itemId?: string;
  @IsOptional() @IsUUID() godownId?: string;
  @IsOptional() @IsUUID() locationId?: string;
  @IsOptional() @IsIn(STOCK_TYPE_CODES) stockType?: string;
  /** Stock as on this date (default today). */
  @IsOptional() @IsDateString() asOf?: string;
  /** 'true': usable stock only (fresh, outside rejected-stock locations). */
  @IsOptional() @IsIn(['true', 'false']) usableOnly?: string;
}

// ---------------------------------------------------------------- stock journal (3a-2)

/** One stock journal line: increase (+1) or decrease (-1) of an item in a godown (of the branch), location and stock type. */
export class StockJournalLineDto {
  @IsUUID() itemId: string;
  @IsUUID() godownId: string;
  @IsOptional() @IsUUID() locationId?: string | null;
  /** FRESH (default), QC_HOLD or REJECTED. */
  @IsOptional() @IsIn(STOCK_TYPE_CODES) stockType?: string;
  /** 1 increases, -1 decreases. */
  @IsIn([1, -1]) direction: number;
  @IsNumber({ maxDecimalPlaces: 4 }) @IsPositive() qty: number;
  /** An increase's cost per unit; blank: the item's purchase rate. A decrease goes out at the valuation cost. Ignored when the role hides the purchase rate. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) rate?: number;
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
}

export class StockJournalDto {
  @IsDateString() docDate: string;
  /** Why the stock is adjusted (count difference, damage, found stock...). */
  @IsString() @MaxLength(500) adjustReason: string;
  @IsOptional() @IsString() @MaxLength(1000) remarks?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => StockJournalLineDto) lines: StockJournalLineDto[];
}

export class UpdateStockJournalDto extends StockJournalDto { @IsInt() rowVersion: number; }

export class StockJournalListQuery extends ListQuery {
  @IsOptional() @IsIn(OPENING_STOCK_STATUSES) status?: string;
}

// ---------------------------------------------------------------- item ledger (3a-2)

/** Item ledger drill-down: one item's stock rows in the branch, by date (default the working year). */
export class ItemLedgerQuery extends ListQuery {
  @IsUUID() itemId: string;
  @IsOptional() @IsUUID() godownId?: string;
  @IsOptional() @IsUUID() locationId?: string;
  @IsOptional() @IsIn(STOCK_TYPE_CODES) stockType?: string;
  @IsOptional() @IsUUID() voucherTypeId?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}
