import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsPositive, IsString, IsUUID, Matches, MaxLength, Min, ValidateNested } from 'class-validator';
import { CHALLAN_STATUSES, CHALLAN_TYPE_CODES, EINVOICE_STATUS_CODES, INVOICE_STATUSES, INVOICE_TYPE_CODES } from '@erp/shared';
import { ListQuery } from '../common/list';

/** One invoice line: an order line and the quantity invoiced now (rate, discount and HSN come from the order line). */
export class InvoiceLineDto {
  @IsUUID() orderLineId: string;
  /** Where the goods leave from (3a-2): a godown of the branch, default the branch's main godown, and optionally a location in it. */
  @IsOptional() @IsUUID() godownId?: string | null;
  @IsOptional() @IsUUID() locationId?: string | null;
  @IsNumber({ maxDecimalPlaces: 4 }) @IsPositive() qty: number;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  /** Serial numbers as text until the serial register (Phase 3). */
  @IsOptional() @IsString() @MaxLength(1000) serialNos?: string;
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
}

/** Invoice Entry (08, 12 Sales reference 6B): from an order released by Invoice Clearance. */
export class InvoiceDto {
  @IsUUID() orderId: string;
  /** The issued challan the invoice is made from (required when the setting challanRequiredBeforeInvoice is on); its lines and quantities. */
  @IsOptional() @IsUUID() challanId?: string;
  @IsIn(INVOICE_TYPE_CODES) invoiceType: string;
  @IsDateString() docDate: string;
  @IsOptional() @IsString() @MaxLength(500) billToAddress?: string;
  /** Ship-to party when the goods go to another party than the bill-to one. */
  @IsOptional() @IsUUID() shipToId?: string;
  @IsOptional() @IsString() @MaxLength(500) shipToAddress?: string;
  @IsOptional() @IsString() @MaxLength(120) transporterName?: string;
  @IsOptional() @Matches(/^[0-9A-Z]{15}$/, { message: 'A GSTIN has 15 letters and digits' }) transporterGstin?: string;
  @IsOptional() @IsIn(['ROAD', 'RAIL', 'AIR', 'SHIP']) transportMode?: string;
  @IsOptional() @IsString() @MaxLength(20) vehicleNo?: string;
  @IsOptional() @IsString() @MaxLength(30) lrNo?: string;
  @IsOptional() @IsDateString() lrDate?: string;
  @IsOptional() @IsString() @MaxLength(1000) remarks?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => InvoiceLineDto) lines: InvoiceLineDto[];
}

export class UpdateInvoiceDto extends InvoiceDto { @IsInt() rowVersion: number; }

/** Body of every status action; reject and cancel need a reason. */
export class InvoiceActDto {
  @IsInt() rowVersion: number;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

export class InvoiceListQuery extends ListQuery {
  @IsOptional() @IsIn(INVOICE_STATUSES) status?: string;
  @IsOptional() @IsIn(INVOICE_TYPE_CODES) invoiceType?: string;
  @IsOptional() @IsUUID() orderId?: string;
  @IsOptional() @IsIn(EINVOICE_STATUS_CODES) einvoiceStatus?: string;
  /** 6e: invoices dated from / to. */
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}

// ---------------------------------------------------------------- Dispatch Challan

/** A challan line: an order line (against an order) or an item (sample, returnable, repair return). */
export class ChallanLineDto {
  @IsOptional() @IsUUID() orderLineId?: string;
  @IsOptional() @IsUUID() itemId?: string;
  /** Where the goods leave from (3a-2): a godown of the branch, default the branch's main godown, and optionally a location in it. */
  @IsOptional() @IsUUID() godownId?: string | null;
  @IsOptional() @IsUUID() locationId?: string | null;
  @IsNumber({ maxDecimalPlaces: 4 }) @IsPositive() qty: number;
  /** Value per unit for a challan without an order (for the e-way bill); default the item's sales rate. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) rate?: number;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
}

export class ChallanDto {
  @IsIn(CHALLAN_TYPE_CODES) challanType: string;
  /** Required for a challan against an order: an order released by Invoice Clearance. */
  @IsOptional() @IsUUID() orderId?: string;
  /** Required for a challan without an order. */
  @IsOptional() @IsUUID() partyId?: string;
  @IsDateString() docDate: string;
  @IsOptional() @IsString() @MaxLength(500) shipToAddress?: string;
  @IsOptional() @IsString() @MaxLength(120) transporterName?: string;
  @IsOptional() @IsString() @MaxLength(20) vehicleNo?: string;
  @IsOptional() @IsString() @MaxLength(30) lrNo?: string;
  @IsOptional() @IsDateString() lrDate?: string;
  @IsOptional() @Matches(/^[0-9]{12}$/, { message: 'An e-way bill number has 12 digits' }) ewayNo?: string;
  @IsOptional() @IsString() @MaxLength(1000) remarks?: string;
  /** When the goods are expected back (required for RETURNABLE, optional for SAMPLE; 5e). */
  @IsOptional() @IsDateString() expectedReturnDate?: string | null;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => ChallanLineDto) lines: ChallanLineDto[];
}

export class UpdateChallanDto extends ChallanDto { @IsInt() rowVersion: number; }

/** Goods that come back against an issued returnable or sample challan (5e). */
export class ChallanReturnLineDto {
  @IsUUID() challanLineId: string;
  @IsNumber({ maxDecimalPlaces: 4 }) @IsPositive() qty: number;
  /** The serial numbers that come back, when the line has them. */
  @IsOptional() @IsArray() @ArrayMaxSize(500) @IsString({ each: true }) serialNos?: string[];
}
export class ChallanReceiveDto {
  @IsUUID() godownId: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => ChallanReturnLineDto) lines: ChallanReturnLineDto[];
}
export class ChallanReturnQuery extends ListQuery {
  @IsOptional() @IsIn(['PENDING', 'OVERDUE', 'RETURNED']) state?: string;
  @IsOptional() @IsUUID() partyId?: string;
}

export class ChallanListQuery extends ListQuery {
  @IsOptional() @IsIn(CHALLAN_STATUSES) status?: string;
  @IsOptional() @IsIn(CHALLAN_TYPE_CODES) challanType?: string;
  @IsOptional() @IsUUID() orderId?: string;
}

// ---------------------------------------------------------------- serials and e-invoice

/** Serial numbers of one line: a list, or text with one per line or comma-separated. Empty clears the line. */
export class SerialLineDto {
  @IsUUID() lineId: string;
  @IsArray() @ArrayMaxSize(1000) @IsString({ each: true }) serials: string[];
}
export class SerialsDto {
  @IsInt() rowVersion: number;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => SerialLineDto) lines: SerialLineDto[];
}

export class SerialListQuery extends ListQuery {
  @IsOptional() @IsIn(['LIVE', 'RELEASED']) status?: string;
  @IsOptional() @IsUUID() itemId?: string;
}

export class RowVersionDto { @IsInt() rowVersion: number; }
