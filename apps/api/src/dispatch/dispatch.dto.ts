import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsPositive, IsString, IsUUID, Matches, MaxLength, ValidateNested } from 'class-validator';
import { INVOICE_STATUSES, INVOICE_TYPE_CODES } from '@erp/shared';
import { ListQuery } from '../common/list';

/** One invoice line: an order line and the quantity invoiced now (rate, discount and HSN come from the order line). */
export class InvoiceLineDto {
  @IsUUID() orderLineId: string;
  @IsNumber({ maxDecimalPlaces: 4 }) @IsPositive() qty: number;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  /** Serial numbers as text until the serial register (Phase 3). */
  @IsOptional() @IsString() @MaxLength(1000) serialNos?: string;
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
}

/** Invoice Entry (08, 12 Sales reference 6B): from an order released by Invoice Clearance. */
export class InvoiceDto {
  @IsUUID() orderId: string;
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
}
