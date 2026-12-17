import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsPositive, IsString, IsUUID, Matches, MaxLength, Min, ValidateIf, ValidateNested,
} from 'class-validator';
import { ACC_DOC_STATUSES, RECEIPT_MODES, RECEIPT_STATUSES } from '@erp/shared';
import { ListQuery } from '../common/list';

const MODES = Object.keys(RECEIPT_MODES);

/** One allocation: an open item of the party and the amount set against it. */
export class AllocationLineDto {
  @IsUUID() openItemId: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @IsPositive() amount: number;
}

/** Instrument details of a receipt: hidden, with the rest of the bank details, from a role that hides bank_details. */
export class BankDetailsDto {
  @IsOptional() @IsString() @MaxLength(60) instrumentNo?: string;
  @IsOptional() @IsDateString() instrumentDate?: string;
  @IsOptional() @IsString() @MaxLength(120) bankName?: string;
}

export class ReceiptDto {
  @IsDateString() docDate: string;
  /** A customer party (approved, active). */
  @IsUUID() partyId: string;
  /** The bank or cash ledger the money went into (one of the Ledger Mapping's bank or cash ledgers). */
  @IsUUID() ledgerId: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @IsPositive() amount: number;
  @IsOptional() @IsIn(MODES) mode?: string;
  /** An advance held for this order of the party (Invoice Clearance counts it). */
  @IsOptional() @IsUUID() orderId?: string | null;
  @IsOptional() @ValidateNested() @Type(() => BankDetailsDto) bankDetails?: BankDetailsDto;
  @IsOptional() @IsString() @MaxLength(1000) remarks?: string;
  /** Left out: oldest open item first. An empty list keeps the whole amount as an advance. */
  @IsOptional() @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => AllocationLineDto) allocations?: AllocationLineDto[];
}

export class UpdateReceiptDto extends ReceiptDto { @IsInt() rowVersion: number; }

/** Allocate a posted receipt's advance: left out, oldest open item first. */
export class AllocateDto {
  @IsInt() rowVersion: number;
  @IsOptional() @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => AllocationLineDto) allocations?: AllocationLineDto[];
}

export class AccActDto {
  @IsInt() rowVersion: number;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

/** Phase 6 follow-up: a receipt the bank sent back. The amount, party and bank ledger are the receipt's. */
export class ChequeReturnDto {
  /** The day the bank returned it, in the working year. */
  @IsDateString() docDate: string;
  /** A posted receipt of this branch, of any year, a closed one too. */
  @IsUUID() receiptId: string;
  @IsString() @MaxLength(300) @Matches(/\S/, { message: 'returnReason: say why the bank returned it' }) returnReason: string;
  @IsOptional() @IsString() @MaxLength(1000) remarks?: string;
}
export class UpdateChequeReturnDto extends ChequeReturnDto { @IsInt() rowVersion: number; }
export class ChequeReturnListQuery extends ListQuery {
  @IsOptional() @IsIn(ACC_DOC_STATUSES) status?: string;
  @IsOptional() @IsUUID() partyId?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}
export class ReturnableReceiptsQuery {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsUUID() receiptId?: string;
}

export class ReceiptListQuery extends ListQuery {
  @IsOptional() @IsIn(RECEIPT_STATUSES) status?: string;
  @IsOptional() @IsUUID() partyId?: string;
  /** 6e: receipts dated from / to. */
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}

/** The receipt form's open items of a party with the default allocation of an amount. */
export class OpenItemsQuery {
  @IsUUID() partyId: string;
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) amount?: number;
}

// ---------------------------------------------------------------- journals

export class JournalLineDto {
  @IsUUID() ledgerId: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) debit: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) credit: number;
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
}

export class JournalDto {
  @IsDateString() docDate: string;
  @IsOptional() @IsString() @MaxLength(60) refNo?: string;
  @IsOptional() @IsString() @MaxLength(1000) narration?: string;
  /** Why the adjustment is made (required). */
  @IsString() @MaxLength(500) adjustReason: string;
  @IsArray() @ArrayMinSize(2) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => JournalLineDto) lines: JournalLineDto[];
}

export class UpdateJournalDto extends JournalDto { @IsInt() rowVersion: number; }

export class JournalListQuery extends ListQuery {
  @IsOptional() @IsIn(ACC_DOC_STATUSES) status?: string;
}

// ---------------------------------------------------------------- settings and reports

export class LedgerMappingDto {
  @IsInt() rowVersion: number;
  @IsOptional() @IsUUID() salesLedgerId?: string | null;
  @IsOptional() @IsUUID() cgstLedgerId?: string | null;
  @IsOptional() @IsUUID() sgstLedgerId?: string | null;
  @IsOptional() @IsUUID() igstLedgerId?: string | null;
  @IsOptional() @IsUUID() roundOffLedgerId?: string | null;
  @IsOptional() @IsUUID() receivableLedgerId?: string | null;
  // 4b: purchases, input GST, payable control, TDS payable, opening suspense.
  @IsOptional() @IsUUID() purchaseLedgerId?: string | null;
  @IsOptional() @IsUUID() cgstInLedgerId?: string | null;
  @IsOptional() @IsUUID() sgstInLedgerId?: string | null;
  @IsOptional() @IsUUID() igstInLedgerId?: string | null;
  @IsOptional() @IsUUID() payableLedgerId?: string | null;
  @IsOptional() @IsUUID() tdsPayableLedgerId?: string | null;
  @IsOptional() @IsUUID() openingSuspenseLedgerId?: string | null;
  /** 6a: the ledger the year's profit or loss moves to at the year-end close. */
  @IsOptional() @IsUUID() reservesLedgerId?: string | null;
  /** 6 follow-up: the closing-stock journal's asset ledger, and its profit and loss ledger (opening and closing stock). */
  @IsOptional() @IsUUID() closingStockLedgerId?: string | null;
  @IsOptional() @IsUUID() stockChangeLedgerId?: string | null;
  @IsArray() @ArrayMaxSize(50) @IsUUID('all', { each: true }) bankLedgerIds: string[];
  @IsArray() @ArrayMaxSize(50) @IsUUID('all', { each: true }) cashLedgerIds: string[];
  /** Books locked up to and including this date; null opens them. */
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsDateString() lockedUntil?: string | null;
}

export class ReceivablesQuery extends ListQuery {
  /** Ageing as on this date (default today). */
  @IsOptional() @IsDateString() asOf?: string;
  @IsOptional() @IsUUID() partyId?: string;
  /** Bucket edges in days past due, rising: 30,60,90 (default). */
  @IsOptional() @IsString() @MaxLength(40) buckets?: string;
  @IsOptional() @IsIn(['true', 'false']) overdueOnly?: string;
}

export class PartyBalanceQuery extends ListQuery {
  @IsOptional() @IsUUID() partyId?: string;
}

export class LedgerViewQuery extends ListQuery {
  @IsUUID() ledgerId: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
  @IsOptional() @IsUUID() voucherTypeId?: string;
  /** Every branch the user works in (default: the working branch only). */
  @IsOptional() @IsIn(['true', 'false']) allBranches?: string;
}
