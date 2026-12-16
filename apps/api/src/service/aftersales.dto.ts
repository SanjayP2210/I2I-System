import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsPositive, IsString, IsUUID, MaxLength, Min, ValidateNested } from 'class-validator';
import { FR_STATUSES, FR_TYPE_CODES, REPAIR_RESULT_CODES, REPAIR_STATUSES, REPAIR_TYPE_CODES, RETURN_DECISION_CODES, RETURN_REASON_CODES, RETURN_STATUSES } from '@erp/shared';
import { ListQuery } from '../common/list';

/** The date warranty is judged on (default today). */
export class WarrantyOnQuery { @IsOptional() @IsDateString() on?: string; }

/** Picks an issued invoice for an after-sales document (?q= number or customer; any branch of the company). */
export class InvoicePickQuery extends ListQuery {
  @IsOptional() @IsUUID() partyId?: string;
}

// ---------------------------------------------------------------- free replacement (5b)

export class FreeReplacementLineDto {
  /** The machine or part replaced, by its serial in the dispatch serial register (brings its item; quantity 1). */
  @IsOptional() @IsUUID() serialId?: string | null;
  /** The item (required without a serial). */
  @IsOptional() @IsUUID() itemId?: string | null;
  @IsNumber({ maxDecimalPlaces: 4 }) @IsPositive() qty: number;
  /** Default: the item's sales rate. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) rate?: number;
  /** The fault, or what is supplied. */
  @IsOptional() @IsString() @MaxLength(500) description?: string;
}

export class FreeReplacementDto {
  @IsDateString() docDate: string;
  /** The issued invoice the goods were billed on; brings the customer. */
  @IsUUID() invoiceId: string;
  @IsIn(FR_TYPE_CODES) frType: string;
  /** The service request this came from (same customer). */
  @IsOptional() @IsUUID() serviceRequestId?: string | null;
  @IsOptional() @IsUUID() requestById?: string;
  @IsOptional() @IsString() @MaxLength(500) deliveryAddress?: string;
  @IsOptional() @IsString() @MaxLength(1000) customerRemarks?: string;
  @IsOptional() @IsString() @MaxLength(1000) remarks?: string;
  @IsArray() @ArrayMinSize(1, { message: 'Add at least one item' }) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => FreeReplacementLineDto) lines: FreeReplacementLineDto[];
}
export class UpdateFreeReplacementDto extends FreeReplacementDto { @IsInt() rowVersion: number; }

export class FreeReplacementListQuery extends ListQuery {
  @IsOptional() @IsIn(FR_STATUSES) status?: string;
  @IsOptional() @IsIn(FR_TYPE_CODES) frType?: string;
  @IsOptional() @IsUUID() partyId?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}

// ---------------------------------------------------------------- repair job card (5c)

export class RepairLineDto {
  /** A part (issued from stock when the work is done) or a service item (SAC code: labour). */
  @IsUUID() itemId: string;
  @IsNumber({ maxDecimalPlaces: 4 }) @IsPositive() qty: number;
  /** Default: the item's sales rate. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) rate?: number;
  /** Where a part comes from (default: the branch's main godown). */
  @IsOptional() @IsUUID() godownId?: string | null;
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
}

export class RepairJobcardDto {
  @IsDateString() docDate: string;
  /** A line of an authorised repair GRN (voucher REP): the customer's machine on hold. */
  @IsUUID() grnLineId: string;
  /** Default: what is left of the GRN line. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @IsPositive() qty?: number;
  @IsOptional() @IsUUID() serialId?: string | null;
  /** The invoice the machine was sold on (taken from the serial when one is named). */
  @IsOptional() @IsUUID() invoiceId?: string | null;
  @IsOptional() @IsUUID() serviceRequestId?: string | null;
  @IsIn(REPAIR_TYPE_CODES) repairType: string;
  @IsString() @MaxLength(2000) fault: string;
  @IsOptional() @IsString() @MaxLength(500) physicalCondition?: string;
  @IsOptional() @IsString() @MaxLength(500) missingParts?: string;
  @IsOptional() @IsString() @MaxLength(1000) productRemarks?: string;
  @IsOptional() @IsString() @MaxLength(1000) remarks?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => RepairLineDto) lines?: RepairLineDto[];
}
export class UpdateRepairJobcardDto extends RepairJobcardDto { @IsInt() rowVersion: number; }

/** The work done: result, test report, who repaired and tested it; the parts leave stock. */
export class RepairDoneDto {
  @IsInt() rowVersion: number;
  @IsIn(REPAIR_RESULT_CODES) result: string;
  @IsString() @MaxLength(2000) testReport: string;
  @IsOptional() @IsString() @MaxLength(1000) conclusion?: string;
  @IsUUID() repairedById: string;
  @IsDateString() repairedOn: string;
  @IsUUID() testedById: string;
  @IsDateString() testedOn: string;
}

export class RepairListQuery extends ListQuery {
  @IsOptional() @IsIn(REPAIR_STATUSES) status?: string;
  @IsOptional() @IsIn(REPAIR_TYPE_CODES) repairType?: string;
  @IsOptional() @IsUUID() partyId?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}

/** The service item (SAC code) a closed service request's charges are billed under. */
export class ServiceBillDto {
  @IsInt() rowVersion: number;
  @IsUUID() itemId: string;
}

// ---------------------------------------------------------------- sales return (5d)

export class SalesReturnLineDto {
  @IsUUID() invoiceLineId: string;
  /** The machine, when the invoice line has serial numbers (quantity 1). */
  @IsOptional() @IsUUID() serialId?: string | null;
  @IsNumber({ maxDecimalPlaces: 4 }) @IsPositive() qty: number;
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
}

export class SalesReturnDto {
  @IsDateString() docDate: string;
  /** An issued invoice of this branch; brings the customer. */
  @IsUUID() invoiceId: string;
  @IsIn(RETURN_REASON_CODES) returnReason: string;
  @IsIn(RETURN_DECISION_CODES) decision: string;
  @IsOptional() @IsUUID() serviceRequestId?: string | null;
  @IsOptional() @IsString() @MaxLength(60) customerRef?: string;
  @IsOptional() @IsString() @MaxLength(1000) remarks?: string;
  @IsArray() @ArrayMinSize(1, { message: 'Add at least one item' }) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => SalesReturnLineDto) lines: SalesReturnLineDto[];
}
export class UpdateSalesReturnDto extends SalesReturnDto { @IsInt() rowVersion: number; }

/** The draft return GRN (Stores approves it): the godown the goods come into. */
export class ReturnReceiveDto {
  @IsInt() rowVersion: number;
  @IsUUID() godownId: string;
  @IsOptional() @IsUUID() locationId?: string | null;
}
/** Settles a return: its decision, or the other of replace and credit after QC. */
export class ReturnSettleDto {
  @IsInt() rowVersion: number;
  @IsOptional() @IsIn(RETURN_DECISION_CODES) decision?: string;
}

export class SalesReturnListQuery extends ListQuery {
  @IsOptional() @IsIn(RETURN_STATUSES) status?: string;
  @IsOptional() @IsIn(RETURN_REASON_CODES) returnReason?: string;
  @IsOptional() @IsIn(RETURN_DECISION_CODES) decision?: string;
  @IsOptional() @IsUUID() partyId?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}
