import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, MaxLength, Min, ValidateNested } from 'class-validator';
import { SERVICE_NATURE_CODES, SERVICE_REQUEST_STATUSES, SERVICE_TYPE_CODES, VISIT_STATUS_CODES, WARRANTY_STATUS_CODES } from '@erp/shared';
import { ListQuery } from '../common/list';

// ---------------------------------------------------------------- warranty register

export class WarrantyListQuery extends ListQuery {
  /** IN_WARRANTY, OUT_OF_WARRANTY or UNKNOWN on the date `on` (default today). */
  @IsOptional() @IsIn(WARRANTY_STATUS_CODES) warranty?: string;
  @IsOptional() @IsDateString() on?: string;
  @IsOptional() @IsUUID() partyId?: string;
  @IsOptional() @IsUUID() itemId?: string;
  /** Warranty ending between these dates. */
  @IsOptional() @IsDateString() endFrom?: string;
  @IsOptional() @IsDateString() endTo?: string;
}

export class SerialLookupQuery {
  /** The serial number as typed (trimmed, in capitals). */
  @IsString() @MaxLength(60) serialNo: string;
  /** The date warranty is judged on (default today). */
  @IsOptional() @IsDateString() on?: string;
}

// ---------------------------------------------------------------- service request

export class ServiceVisitDto {
  @IsDateString() fromDate: string;
  @IsDateString() toDate: string;
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
  @IsOptional() @IsIn(VISIT_STATUS_CODES) status?: string;
}

export class ServiceRequestDto {
  @IsDateString() docDate: string;
  /** An approved customer. */
  @IsUUID() partyId: string;
  /** The machine's serial in the dispatch serial register; brings the product and the invoice. */
  @IsOptional() @IsUUID() serialId?: string | null;
  /** The product (required without a serial). */
  @IsOptional() @IsUUID() itemId?: string | null;
  /** An issued invoice of the customer (taken from the serial when one is named). */
  @IsOptional() @IsUUID() invoiceId?: string | null;
  @IsIn(SERVICE_TYPE_CODES) serviceType: string;
  @IsIn(SERVICE_NATURE_CODES) serviceNature: string;
  @IsString() @MaxLength(2000) complaint: string;
  @IsOptional() @IsString() @MaxLength(200) complaintBy?: string;
  @IsOptional() @IsString() @MaxLength(20) complaintMobile?: string;
  /** The engineer: an active user working in the branch. */
  @IsUUID() serviceById: string;
  /** Who asked for the service on the company's side (default: the entry user). */
  @IsOptional() @IsUUID() requestById?: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) perDayCharges?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) lumpSum?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) travelCharges?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) boardingCharges?: number;
  @IsOptional() @IsString() @MaxLength(1000) remarks?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => ServiceVisitDto) visits?: ServiceVisitDto[];
  /** Users who go with the engineer. */
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsUUID('all', { each: true }) teamIds?: string[];
}
export class UpdateServiceRequestDto extends ServiceRequestDto { @IsInt() rowVersion: number; }

export class ServiceActDto {
  @IsInt() rowVersion: number;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

/** The engineer's visits while the request is assigned. */
export class ServiceVisitsDto {
  @IsInt() rowVersion: number;
  @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => ServiceVisitDto) visits: ServiceVisitDto[];
}

export class ServiceCloseDto {
  @IsInt() rowVersion: number;
  @IsString() @MaxLength(2000) closingRemarks: string;
  @IsDateString() closedOn: string;
}

export class ServiceRequestListQuery extends ListQuery {
  @IsOptional() @IsIn(SERVICE_REQUEST_STATUSES) status?: string;
  @IsOptional() @IsIn(SERVICE_TYPE_CODES) serviceType?: string;
  @IsOptional() @IsIn(SERVICE_NATURE_CODES) serviceNature?: string;
  @IsOptional() @IsIn(WARRANTY_STATUS_CODES) warranty?: string;
  @IsOptional() @IsUUID() partyId?: string;
  @IsOptional() @IsUUID() itemId?: string;
  @IsOptional() @IsUUID() serviceById?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}
