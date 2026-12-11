import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsPositive, IsString, IsUUID, Max, MaxLength, Min, ValidateNested,
} from 'class-validator';
import { BUSINESS_TERM_TYPES, ORDER_STATUSES, ORDER_TYPE_CODES, PAYMENT_STATUS_CODES, PaymentStatus } from '@erp/shared';
import { ListQuery } from '../common/list';

export class OrderLineDto {
  @IsUUID() itemId: string;
  @IsNumber({ maxDecimalPlaces: 4 }) @IsPositive() qty: number;
  /** Defaults to the item's sales rate. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) listRate?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) @Max(100) discPct?: number;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
  /** Hideable (cost_price): defaults to the item's purchase rate; removed from the request for roles that hide it. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) costPrice?: number;
}

export class OrderTermDto {
  @IsIn(BUSINESS_TERM_TYPES, { message: 'Choose one of the business term types' }) term: string;
  @IsString() @MaxLength(500) text: string;
}

/** Order Entry (12 Sales reference 3.1 to 3.5). PO number and date and the delivery date are required to book. */
export class OrderDto {
  @IsDateString() docDate: string;
  @IsDateString() deliveryDate: string;
  @IsUUID() partyId: string;
  /** Billing party; the customer when left out. */
  @IsOptional() @IsUUID() invoiceToId?: string;
  @IsOptional() @IsString() @MaxLength(500) deliveryAddress?: string;
  @IsOptional() @IsString() @MaxLength(500) invoiceAddress?: string;
  @IsString() @MaxLength(60) poNo: string;
  @IsDateString() poDate: string;
  @IsIn(ORDER_TYPE_CODES) orderType: string;
  @IsOptional() @IsString() @MaxLength(500) dispatchRemarks?: string;
  /** Owner (default: the user saving it) and support sales person. */
  @IsOptional() @IsUUID() orderById?: string;
  @IsOptional() @IsUUID() orderBy2Id?: string;
  @IsOptional() @IsUUID() paymentTermId?: string;
  /** Default: the payment term's advance percentage and days. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) advancePct?: number;
  @IsOptional() @IsInt() @Min(0) @Max(3650) creditDays?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => OrderTermDto) terms?: OrderTermDto[];
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @IsArray() @ArrayMinSize(1, { message: 'Add at least one item' }) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => OrderLineDto) lines: OrderLineDto[];
}

export class UpdateOrderDto extends OrderDto { @IsInt() rowVersion: number; }

/** Body of every status action; hold and cancel need a reason. */
export class OrderActDto {
  @IsInt() rowVersion: number;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

export class QtyMoveDto {
  @IsUUID() lineId: string;
  @IsNumber({ maxDecimalPlaces: 4 }) @IsPositive() qty: number;
}

export class SplitDto {
  @IsInt() rowVersion: number;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => QtyMoveDto) lines: QtyMoveDto[];
}

/** Order Clearance (gate 1). */
export class ClearanceDto {
  @IsInt() rowVersion: number;
  @IsBoolean() paymentTermsConfirmed: boolean;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) advanceReceived: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) confirmedAmount: number;
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
}

export class StockBlockDto {
  @IsInt() rowVersion: number;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => QtyMoveDto) lines: QtyMoveDto[];
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
}

export class ReleaseBlockDto {
  @IsInt() rowVersion: number;
  @IsString() @MaxLength(500) reason: string;
}

export class OrderListQuery extends ListQuery {
  @IsOptional() @IsIn(Object.keys(ORDER_STATUSES)) status?: string;
  @IsOptional() @IsUUID() partyId?: string;
  @IsOptional() @IsIn(ORDER_TYPE_CODES) orderType?: string;
  @IsOptional() @IsIn(['true', 'false']) draft?: string;
  /** Order Clearance worklist: authorised and not cleared (pending), or cleared. */
  @IsOptional() @IsIn(['pending', 'cleared']) clearance?: string;
  /** Production Planning board: orders moved to planning and still live. */
  @IsOptional() @IsIn(['true']) planning?: string;
}

/** Production Planning dates (each optional; null clears one). Each end must be on or after its start. */
export class PlanDatesDto {
  @IsInt() rowVersion: number;
  @IsOptional() @IsDateString() designStart?: string | null;
  @IsOptional() @IsDateString() designEnd?: string | null;
  @IsOptional() @IsDateString() purchaseStart?: string | null;
  @IsOptional() @IsDateString() purchaseEnd?: string | null;
  @IsOptional() @IsDateString() productionStart?: string | null;
  @IsOptional() @IsDateString() productionEnd?: string | null;
}

export class StockBlockListQuery extends ListQuery {
  @IsOptional() @IsIn(['ACTIVE', 'RELEASED']) status?: string;
  @IsOptional() @IsUUID() orderId?: string;
}

/** Payment status of an order (until Phase 4 receipts), set by a user with ord.payment_status.edit. */
export class PaymentStatusDto {
  @IsInt() rowVersion: number;
  @IsIn(PAYMENT_STATUS_CODES) paymentStatus: PaymentStatus;
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
}

/** Release or override of an Invoice Clearance request; the override needs a reason. */
export class InvoiceClearanceActDto {
  @IsInt() rowVersion: number;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
}

export class InvoiceClearanceListQuery extends ListQuery {
  /** PENDING (default on the worklist), RELEASED (released or overridden) or OVERRIDDEN. */
  @IsOptional() @IsIn(['PENDING', 'RELEASED', 'OVERRIDDEN']) status?: 'PENDING' | 'RELEASED' | 'OVERRIDDEN';
}
