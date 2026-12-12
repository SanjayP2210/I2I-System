import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsPositive, IsString, IsUUID, MaxLength, Min, ValidateNested } from 'class-validator';
import { INSPECTION_RESULT_CODES, INSPECTION_SHIFT_CODES, INSPECTION_STATUSES, INSPECTION_SUBJECT_CODES, QC_INWARD_STATUSES, REJECTION_MEMO_STATUSES } from '@erp/shared';
import { ListQuery } from '../common/list';

// ---------------------------------------------------------------- rejection reasons

export class RejectionReasonDto {
  @IsString() @MaxLength(20) code: string;
  @IsString() @MaxLength(200) name: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class UpdateRejectionReasonDto extends RejectionReasonDto { @IsInt() rowVersion: number; }
export class RejectionReasonListQuery extends ListQuery {
  @IsOptional() @IsIn(['true', 'false']) active?: string;
}

// ---------------------------------------------------------------- QC inward (GAM)

/** One GAM line: a GRN line waiting for QC, the accepted and rejected quantity (together the quantity inspected), the reason of a rejection. */
export class QcInwardLineDto {
  @IsUUID() grnLineId: string;
  @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) acceptedQty: number;
  @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) rejectedQty: number;
  /** Required when anything is rejected: an active reason of the Rejection Reasons page. */
  @IsOptional() @IsUUID() rejectionReasonId?: string | null;
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
}

export class QcInwardDto {
  @IsDateString() docDate: string;
  /** An authorised GRN of the branch with goods waiting for QC. */
  @IsUUID() grnId: string;
  /** Where rejected goods go: a rejected-stock location of the GRN's godown (required when anything is rejected). */
  @IsOptional() @IsUUID() rejectedLocationId?: string | null;
  @IsOptional() @IsString() @MaxLength(100) refNo?: string;
  @IsOptional() @IsDateString() refDate?: string;
  @IsOptional() @IsString() @MaxLength(1000) remarks?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => QcInwardLineDto) lines: QcInwardLineDto[];
}
export class UpdateQcInwardDto extends QcInwardDto { @IsInt() rowVersion: number; }

export class QcActDto {
  @IsInt() rowVersion: number;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

export class QcInwardListQuery extends ListQuery {
  @IsOptional() @IsIn(QC_INWARD_STATUSES) status?: string;
  @IsOptional() @IsUUID() grnId?: string;
  @IsOptional() @IsUUID() vendorId?: string;
}

/** QC Pending (/quality/pending): GRN lines of the branch with goods waiting for QC. */
export class QcPendingQuery extends ListQuery {
  @IsOptional() @IsUUID() vendorId?: string;
  @IsOptional() @IsUUID() itemId?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}

// ---------------------------------------------------------------- rejection memos

export class RejectionMemoListQuery extends ListQuery {
  @IsOptional() @IsIn(REJECTION_MEMO_STATUSES) status?: string;
  @IsOptional() @IsUUID() vendorId?: string;
  @IsOptional() @IsUUID() itemId?: string;
  @IsOptional() @IsUUID() qcInwardId?: string;
  /** Authorised memos with goods still to go back to the vendor (any year of the branch). */
  @IsOptional() @IsIn(['true', 'false']) pendingReturn?: string;
}

/** A draft or rejected memo: its reason and remarks may change (the quantity is the GAM's). */
export class UpdateRejectionMemoDto {
  @IsInt() rowVersion: number;
  @IsUUID() rejectionReasonId: string;
  @IsOptional() @IsString() @MaxLength(1000) remarks?: string;
}

/** A return gate pass from a memo: the quantity still to go back unless a smaller one is given. */
export class ReturnGatePassDto {
  @IsOptional() @IsDateString() docDate?: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @IsPositive() qty?: number;
  @IsOptional() @IsString() @MaxLength(50) vehicleNo?: string;
  @IsOptional() @IsString() @MaxLength(1000) remarks?: string;
}

/** The buyer's decision to reopen rejected quantity on the PO for replacement (never automatic). */
export class ReopenOnPoDto {
  @IsInt() rowVersion: number;
  /** Blank: the whole rejected quantity. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @IsPositive() qty?: number;
  @IsString() @MaxLength(500) reason: string;
}

/** Supplier rejection summary: counts and quantities by vendor, item and reason. */
export class SupplierRejectionQuery extends ListQuery {
  @IsOptional() @IsUUID() vendorId?: string;
  @IsOptional() @IsUUID() itemId?: string;
  @IsOptional() @IsUUID() reasonId?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}

// ---------------------------------------------------------------- daily inspection (3f-2)

/** One parameter checked: name, specification, the value measured, pass or fail (a failure needs the value). */
export class InspectionLineDto {
  @IsString() @MaxLength(200) parameter: string;
  @IsOptional() @IsString() @MaxLength(200) specification?: string;
  @IsOptional() @IsString() @MaxLength(200) value?: string;
  @IsIn(INSPECTION_RESULT_CODES) result: string;
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
}

export class InspectionDto {
  @IsDateString() docDate: string;
  @IsIn(INSPECTION_SHIFT_CODES) shift: string;
  /** ITEM (itemId), PROCESS (process) or MACHINE (machineId). */
  @IsIn(INSPECTION_SUBJECT_CODES) subject: string;
  @IsOptional() @IsUUID() itemId?: string | null;
  @IsOptional() @IsString() @MaxLength(200) process?: string | null;
  @IsOptional() @IsUUID() machineId?: string | null;
  /** A job card or production order of the branch the inspection was made for. */
  @IsOptional() @IsUUID() jobCardId?: string | null;
  @IsOptional() @IsUUID() prodOrderId?: string | null;
  /** The inspector (an active user of the company); default: the user entering it. */
  @IsOptional() @IsUUID() inspectorId?: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) qty?: number;
  @IsOptional() @IsString() @MaxLength(1000) remarks?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => InspectionLineDto) lines: InspectionLineDto[];
}
export class UpdateInspectionDto extends InspectionDto { @IsInt() rowVersion: number; }

export class InspectionListQuery extends ListQuery {
  @IsOptional() @IsIn(INSPECTION_STATUSES) status?: string;
  @IsOptional() @IsIn(INSPECTION_RESULT_CODES) result?: string;
  @IsOptional() @IsIn(INSPECTION_SUBJECT_CODES) subject?: string;
  @IsOptional() @IsIn(INSPECTION_SHIFT_CODES) shift?: string;
  @IsOptional() @IsUUID() itemId?: string;
  @IsOptional() @IsUUID() machineId?: string;
  @IsOptional() @IsUUID() jobCardId?: string;
  @IsOptional() @IsUUID() prodOrderId?: string;
  @IsOptional() @IsUUID() inspectorId?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}
