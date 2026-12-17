import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsPositive, IsString, IsUUID, Max, MaxLength, Min, ValidateIf, ValidateNested,
} from 'class-validator';
import { ACC_DOC_STATUSES, MASTER_APPROVAL_STATUSES, NOTE_KINDS, NOTE_REASONS, RECEIPT_MODES, TAX_CATEGORY_CODES, TDS_QUARTER_CODES, VENDOR_BILL_KINDS, VENDOR_BILL_LINE_KINDS } from '@erp/shared';
import { ListQuery } from '../common/list';
import { AllocationLineDto, BankDetailsDto } from './accounts.dto';

// ---------------------------------------------------------------- TDS sections

export class TdsSectionDto {
  @IsString() @MaxLength(20) code: string;
  @IsString() @MaxLength(200) name: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) ratePct: number;
  @IsOptional() @IsBoolean() onBasic?: boolean;
  @IsDateString() effectiveFrom: string;
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsDateString() effectiveTo?: string | null;
  /** Keep as a draft instead of submitting it for approval. */
  @IsOptional() @IsBoolean() draft?: boolean;
}
export class UpdateTdsSectionDto extends TdsSectionDto { @IsInt() rowVersion: number; }
/** End an approved rate (a new rate starts the day after on a new row). */
export class EndTdsSectionDto {
  @IsInt() rowVersion: number;
  @IsDateString() effectiveTo: string;
}
export class TdsSectionListQuery extends ListQuery {
  @IsOptional() @IsIn(MASTER_APPROVAL_STATUSES) approvalStatus?: string;
  /** Only rows in force on this date (approved). */
  @IsOptional() @IsDateString() on?: string;
}

// ---------------------------------------------------------------- vendor bills

export class VendorBillLineDto {
  /** GRN (default): a GRN line of stock goods, three-way matched; EXPENSE: an expense or service against an expense ledger, no item (4c-1). */
  @IsOptional() @IsIn(Object.keys(VENDOR_BILL_LINE_KINDS)) kind?: string;
  /** The GRN line billed (its QC accepted quantity is what may be charged for). A GRN line only. */
  @IsOptional() @IsUUID() grnLineId?: string;
  /** The expense head (an approved expense or asset ledger). An expense line only. */
  @IsOptional() @IsUUID() ledgerId?: string;
  /** What the expense or service is (freight, repairs, rent, power, ...). An expense line only. */
  @IsOptional() @IsString() @MaxLength(300) description?: string;
  /** SAC/HSN code of the service (its slab on the bill date gives the GST). An expense line only; a GRN line uses its item's. */
  @IsOptional() @IsUUID() hsnId?: string;
  /** Tax category of an expense line (left out: the code's, else Taxable). */
  @IsOptional() @IsIn(TAX_CATEGORY_CODES) taxCategory?: string;
  @IsNumber({ maxDecimalPlaces: 4 }) @IsPositive() qty: number;
  /** Left out (or hidden by purchase_rate): the PO's rate, else the GRN's. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) rate?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) discPct?: number;
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
}

export class VendorBillDto {
  @IsDateString() docDate: string;
  @IsUUID() vendorId: string;
  /** The PO or GRN the bill is booked against (reference; the lines name the GRN lines). */
  @IsOptional() @IsUUID() poId?: string | null;
  @IsOptional() @IsUUID() grnId?: string | null;
  /** The vendor's invoice number and date. */
  @IsString() @MaxLength(40) billNo: string;
  @IsDateString() billDate: string;
  /** Left out: the bill date plus the PO's payment term days, else the vendor's. */
  @IsOptional() @IsDateString() dueDate?: string;
  /** The vendor's rounding, less than one rupee either way. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) roundOff?: number;
  /** Left out: the vendor's TDS section; null: no TDS. */
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() tdsSectionId?: string | null;
  @IsOptional() @IsString() @MaxLength(1000) remarks?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(300) @ValidateNested({ each: true }) @Type(() => VendorBillLineDto) lines: VendorBillLineDto[];
}
export class UpdateVendorBillDto extends VendorBillDto { @IsInt() rowVersion: number; }

export class VendorBillListQuery extends ListQuery {
  @IsOptional() @IsIn(ACC_DOC_STATUSES) status?: string;
  /** GOODS (against GRN) or EXPENSE (expense or service, no GRN). */
  @IsOptional() @IsIn(Object.keys(VENDOR_BILL_KINDS)) kind?: string;
  @IsOptional() @IsUUID() vendorId?: string;
  @IsOptional() @IsIn(['MATCHED', 'MISMATCH', 'OVERRIDDEN']) matchStatus?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}

/** GRN lines of a vendor still to bill (accepted, not yet on a live bill): ?vendorId with ?poId or ?grnId. */
export class BillableQuery {
  @IsUUID() vendorId: string;
  @IsOptional() @IsUUID() poId?: string;
  @IsOptional() @IsUUID() grnId?: string;
}

// ---------------------------------------------------------------- vendor payments

export class PaymentDto {
  @IsDateString() docDate: string;
  /** A vendor party (VENDOR or BOTH; approved, active). */
  @IsUUID() partyId: string;
  /** The bank or cash ledger paid from (one of the Ledger Mapping's bank or cash ledgers). */
  @IsUUID() ledgerId: string;
  /** Gross amount settled on the vendor's account; with TDS, the bank pays the amount less TDS. */
  @IsNumber({ maxDecimalPlaces: 2 }) @IsPositive() amount: number;
  /** TDS deducted on the payment (an advance usually): an approved section in force on the date. */
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() tdsSectionId?: string | null;
  @IsOptional() @IsIn(Object.keys(RECEIPT_MODES)) mode?: string;
  @IsOptional() @ValidateNested() @Type(() => BankDetailsDto) bankDetails?: BankDetailsDto;
  /** The payee name printed on a cheque. */
  @IsOptional() @IsString() @MaxLength(200) printName?: string;
  @IsOptional() @IsString() @MaxLength(1000) remarks?: string;
  /** Left out: oldest open bill first. Empty: the whole amount is an advance. */
  @IsOptional() @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => AllocationLineDto) allocations?: AllocationLineDto[];
}
export class UpdatePaymentDto extends PaymentDto { @IsInt() rowVersion: number; }

export class PaymentListQuery extends ListQuery {
  @IsOptional() @IsIn(ACC_DOC_STATUSES) status?: string;
  @IsOptional() @IsUUID() partyId?: string;
}

// ---------------------------------------------------------------- notes

export class NoteLineDto {
  /** The vendor bill line (debit note) or invoice line (credit note) the note is about. */
  @IsUUID() sourceLineId: string;
  @IsNumber({ maxDecimalPlaces: 4 }) @IsPositive() qty: number;
  /** Left out: the source line's rate. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) rate?: number;
  /** A QC rejection memo of the bill line's GRN line (debit note for rejected goods). */
  @IsOptional() @IsUUID() rejectionMemoId?: string;
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
}

export class NoteDto {
  @IsIn(Object.keys(NOTE_KINDS)) kind: string;
  @IsDateString() docDate: string;
  /** The vendor bill (debit note) or sales invoice (credit note). */
  @IsUUID() sourceId: string;
  @IsOptional() @IsIn(Object.keys(NOTE_REASONS)) noteReason?: string;
  @IsOptional() @IsString() @MaxLength(60) refNo?: string;
  @IsOptional() @IsDateString() refDate?: string;
  @IsOptional() @IsString() @MaxLength(1000) remarks?: string;
  /** A credit note of a sales return that credits goods QC rejected (a line above the QC accepted quantity): why. Kept on the note and in the audit log. */
  @IsOptional() @IsString() @MaxLength(500) qcRejectedReason?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(300) @ValidateNested({ each: true }) @Type(() => NoteLineDto) lines: NoteLineDto[];
}
export class UpdateNoteDto extends NoteDto { @IsInt() rowVersion: number; }

export class NoteListQuery extends ListQuery {
  @IsOptional() @IsIn(Object.keys(NOTE_KINDS)) kind?: string;
  @IsOptional() @IsIn(ACC_DOC_STATUSES) status?: string;
  @IsOptional() @IsUUID() partyId?: string;
}

/** Bills (debit note) or invoices (credit note) a note may be made against: posted, of the party, in the branch. */
export class NoteSourcesQuery {
  @IsIn(Object.keys(NOTE_KINDS)) kind: string;
  @IsOptional() @IsUUID() partyId?: string;
  @IsOptional() @IsString() @MaxLength(100) q?: string;
}

// ---------------------------------------------------------------- opening balances

export class OpeningLineDto {
  @IsUUID() ledgerId: string;
  /** A customer's or vendor's open bill: the party (its ledger is used) with the bill's number, date and due date. */
  @IsOptional() @IsUUID() partyId?: string | null;
  @IsOptional() @IsString() @MaxLength(40) refNo?: string;
  @IsOptional() @IsDateString() refDate?: string;
  @IsOptional() @IsDateString() dueDate?: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) debit: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) credit: number;
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
}

export class OpeningDto {
  @IsOptional() @IsString() @MaxLength(1000) remarks?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(2000) @ValidateNested({ each: true }) @Type(() => OpeningLineDto) lines: OpeningLineDto[];
}
export class UpdateOpeningDto extends OpeningDto { @IsInt() rowVersion: number; }
export class OpeningListQuery extends ListQuery {
  @IsOptional() @IsIn(ACC_DOC_STATUSES) status?: string;
}

// ---------------------------------------------------------------- payables reports

export class PayablesQuery extends ListQuery {
  @IsOptional() @IsDateString() asOf?: string;
  @IsOptional() @IsUUID() partyId?: string;
  @IsOptional() @IsString() @MaxLength(40) buckets?: string;
  @IsOptional() @IsIn(['true', 'false']) overdueOnly?: string;
}

export class VendorLedgerQuery extends ListQuery {
  @IsUUID() partyId: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}

export class SettlementQuery extends ListQuery {
  @IsOptional() @IsUUID() partyId?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
  /** OPEN: still owed; SETTLED: paid in full. */
  @IsOptional() @IsIn(['OPEN', 'SETTLED']) status?: string;
}

export class TdsReportQuery extends ListQuery {
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
  @IsOptional() @IsString() @MaxLength(20) sectionCode?: string;
  @IsOptional() @IsUUID() partyId?: string;
}

// ---------------------------------------------------------------- TDS challans and the TDS return (4c-1)

export class TdsChallanDto {
  /** An approved TDS section code (194C, 194J, ...). */
  @IsString() @MaxLength(20) sectionCode: string;
  /** The deduction period the challan pays (usually a month). */
  @IsDateString() periodFrom: string;
  @IsDateString() periodTo: string;
  @IsString() @MaxLength(20) challanNo: string;
  @IsDateString() challanDate: string;
  /** The 7-digit BSR code of the bank branch. */
  @IsString() @MaxLength(7) bsrCode: string;
  @IsDateString() paidOn: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @IsPositive() tdsAmount: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) interest?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) fee?: number;
  @IsOptional() @IsString() @MaxLength(1000) remarks?: string;
}
export class UpdateTdsChallanDto extends TdsChallanDto { @IsInt() rowVersion: number; }

export class TdsChallanListQuery extends ListQuery {
  @IsOptional() @IsString() @MaxLength(20) sectionCode?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
  /** true (default), false or all. */
  @IsOptional() @IsIn(['true', 'false', 'all']) isActive?: string;
}

/** The quarter of the working financial year whose Form 26Q file is checked or made. */
export class Tds26qQuery {
  @IsIn([...TDS_QUARTER_CODES]) quarter: string;
}

export class TdsReturnQuery extends ListQuery {
  /** The return's period (a quarter, usually); left out: the working year. */
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
  @IsOptional() @IsString() @MaxLength(20) sectionCode?: string;
}
