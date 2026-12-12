import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsPositive, IsString, IsUUID, MaxLength, Min, ValidateNested } from 'class-validator';
import { ISSUE_STATUSES, RETURN_KIND_CODES, STOCK_TYPE_CODES } from '@erp/shared';
import { ListQuery } from '../common/list';

// ---------------------------------------------------------------- issue to production (3f-1)

export class IssueLineDto {
  @IsUUID() itemId: string;
  @IsOptional() @IsUUID() locationId?: string;
  /** Only FRESH is issued; QC hold and rejected stock are refused. */
  @IsOptional() @IsIn(STOCK_TYPE_CODES) stockType?: string;
  @IsOptional() @IsNumber() @Min(0) requestedQty?: number;
  @IsNumber() @Min(0) qty: number;
  @IsOptional() @IsUUID() requisitionLineId?: string;
  @IsOptional() @IsUUID() jobCardLineId?: string;
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
}

export class IssueDto {
  @IsDateString() docDate: string;
  /** Voucher type (Issue for production, ISP by default): its stock effect must reduce stock. */
  @IsOptional() @IsString() @MaxLength(20) voucherCode?: string;
  @IsUUID() godownId: string;
  @IsOptional() @IsUUID() requisitionId?: string;
  @IsOptional() @IsUUID() jobCardId?: string;
  @IsOptional() @IsUUID() prodOrderId?: string;
  @IsOptional() @IsString() @MaxLength(200) issueTo?: string;
  @IsOptional() @IsString() @MaxLength(100) department?: string;
  @IsOptional() @IsString() @MaxLength(1000) serialNos?: string;
  @IsOptional() @IsString() @MaxLength(1000) remarks?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => IssueLineDto) lines: IssueLineDto[];
}
export class UpdateIssueDto extends IssueDto { @IsInt() rowVersion: number; }

export class IssueActDto {
  @IsInt() rowVersion: number;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

export class IssueListQuery extends ListQuery {
  @IsOptional() @IsIn(ISSUE_STATUSES) status?: string;
  @IsOptional() @IsUUID() requisitionId?: string;
  @IsOptional() @IsUUID() jobCardId?: string;
  @IsOptional() @IsUUID() prodOrderId?: string;
}

export class PendingRequisitionQuery extends ListQuery {
  @IsOptional() @IsUUID() requisitionId?: string;
  @IsOptional() @IsUUID() jobCardId?: string;
  /** The issue being edited: its own lines do not count against the requisition. */
  @IsOptional() @IsUUID() issueId?: string;
}

// ---------------------------------------------------------------- issue return and production return (3f-1)

export class IssueReturnLineDto {
  /** MATERIAL (issue return, against an issue line), FINISHED or SCRAP (production return). */
  @IsIn(['MATERIAL', 'FINISHED', 'SCRAP']) purpose: 'MATERIAL' | 'FINISHED' | 'SCRAP';
  @IsOptional() @IsUUID() issueLineId?: string;
  /** Required for scrap; material and finished lines take the issue's item or the job card's item. */
  @IsOptional() @IsUUID() itemId?: string;
  @IsOptional() @IsUUID() locationId?: string;
  @IsNumber() @IsPositive() qty: number;
  /** Scrap only: its value per unit (0 when none). */
  @IsOptional() @IsNumber() @Min(0) rate?: number;
  /** Scrap only (3f-2): the material it came from, issued to the same job card or production order; takes it out of WIP. */
  @IsOptional() @IsUUID() scrapOfItemId?: string;
  /** Scrap only: how much of that material was scrapped (default: the scrap quantity). */
  @IsOptional() @IsNumber() @IsPositive() scrapOfQty?: number;
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
}

export class IssueReturnDto {
  @IsIn(RETURN_KIND_CODES) kind: 'IR' | 'PR';
  @IsDateString() docDate: string;
  @IsOptional() @IsUUID() issueId?: string;
  @IsOptional() @IsUUID() jobCardId?: string;
  @IsOptional() @IsUUID() prodOrderId?: string;
  @IsOptional() @IsUUID() godownId?: string;
  @IsOptional() @IsString() @MaxLength(200) returnFrom?: string;
  @IsOptional() @IsString() @MaxLength(1000) remarks?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => IssueReturnLineDto) lines: IssueReturnLineDto[];
}
export class UpdateIssueReturnDto extends IssueReturnDto { @IsInt() rowVersion: number; }

/** Produce item on a job card: a draft production return of the finished item for the quantity given. */
export class ProduceDto {
  @IsUUID() jobCardId: string;
  @IsNumber() @IsPositive() qty: number;
  @IsOptional() @IsDateString() docDate?: string;
  @IsOptional() @IsUUID() godownId?: string;
}

/** Issue Return All on a job card (3f-2): draft issue returns for all material still in WIP. */
export class ReturnAllDto {
  @IsUUID() jobCardId: string;
  @IsOptional() @IsDateString() docDate?: string;
}

export class IssueReturnListQuery extends ListQuery {
  @IsOptional() @IsIn(ISSUE_STATUSES) status?: string;
  @IsOptional() @IsIn(RETURN_KIND_CODES) kind?: string;
  @IsOptional() @IsUUID() issueId?: string;
  @IsOptional() @IsUUID() jobCardId?: string;
}

// ---------------------------------------------------------------- stock in WIP (3f-1)

export class WipQuery extends ListQuery {
  @IsOptional() @IsUUID() jobCardId?: string;
  @IsOptional() @IsUUID() prodOrderId?: string;
  @IsOptional() @IsUUID() orderId?: string;
  @IsOptional() @IsUUID() itemId?: string;
  /** Include rows with nothing left in WIP. */
  @IsOptional() @IsIn(['true', 'false']) all?: string;
}
