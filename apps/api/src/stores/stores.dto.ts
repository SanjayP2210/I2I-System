import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsPositive, IsString, IsUUID, MaxLength, Min, ValidateNested } from 'class-validator';
import { GATE_PASS_KIND_CODES, GATE_PASS_STATUSES, GRN_PENDING_VIEW_CODES, GRN_STATUSES, GRN_VOUCHER_CODES, OPENING_STOCK_STATUSES, STOCK_TYPE_CODES } from '@erp/shared';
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

// ---------------------------------------------------------------- gate pass (3d)

/** One gate pass line: item (its unit and HSN code come from the item), quantity, the location it leaves from. */
export class GatePassLineDto {
  @IsUUID() itemId: string;
  @IsOptional() @IsUUID() locationId?: string | null;
  @IsNumber({ maxDecimalPlaces: 4 }) @IsPositive() qty: number;
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
}

export class GatePassDto {
  /** RGP (returnable) or NGP (non-returnable): the voucher type and number series. Fixed once saved. */
  @IsIn(GATE_PASS_KIND_CODES) kind: string;
  @IsDateString() docDate: string;
  /** The vendor, job worker or other party the goods go to. */
  @IsUUID() partyId: string;
  @IsOptional() @IsString() @MaxLength(500) partyAddress?: string;
  /** The godown (of the branch) the goods leave from. */
  @IsUUID() godownId: string;
  @IsOptional() @IsString() @MaxLength(200) purpose?: string;
  /** Returnable passes: when the goods are expected back (on or after the pass date). */
  @IsOptional() @IsDateString() expectedReturnDate?: string | null;
  @IsOptional() @IsString() @MaxLength(30) vehicleNo?: string;
  @IsOptional() @IsString() @MaxLength(1000) remarks?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => GatePassLineDto) lines: GatePassLineDto[];
}
export class UpdateGatePassDto extends GatePassDto { @IsInt() rowVersion: number; }

export class GatePassListQuery extends ListQuery {
  @IsOptional() @IsIn(GATE_PASS_STATUSES) status?: string;
  @IsOptional() @IsIn(GATE_PASS_KIND_CODES) kind?: string;
  @IsOptional() @IsUUID() partyId?: string;
  /** 'true': returnable passes with goods still out. */
  @IsOptional() @IsIn(['true', 'false']) pendingReturn?: string;
}

// ---------------------------------------------------------------- goods receipt note (3d)

export class GrnLineDto {
  @IsUUID() itemId: string;
  @IsOptional() @IsUUID() locationId?: string | null;
  @IsOptional() @IsString() @MaxLength(60) pkgNos?: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) pkgQty?: number | null;
  @IsNumber({ maxDecimalPlaces: 4 }) @IsPositive() receivedQty: number;
  /** Refused at the gate; not taken in. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) rejectedQty?: number;
  /** In the GRN's currency. Left out (or a role hiding rates): the PO line's net rate, else the item's purchase rate. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) rate?: number;
  /** The authorised PO line received against (goods receipt voucher only). */
  @IsOptional() @IsUUID() poLineId?: string | null;
  /** The returnable gate pass line the goods come back on (return gate pass voucher only). */
  @IsOptional() @IsUUID() gatePassLineId?: string | null;
  /** 5d: a line of an authorised sales return (SRN, or REP when it is to be repaired). */
  @IsOptional() @IsUUID() salesReturnLineId?: string | null;
  /** 5e: a line of an issued returnable or sample challan (CHR), and its serial numbers that come back. */
  @IsOptional() @IsUUID() challanLineId?: string | null;
  @IsOptional() @IsArray() @ArrayMaxSize(500) @IsUUID('all', { each: true }) serialIds?: string[];
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
}

export class GrnDto {
  @IsDateString() docDate: string;
  /** GRN (goods receipt), REP (repairing material) or GRG (return gate pass). */
  @IsIn(GRN_VOUCHER_CODES) voucher: string;
  @IsUUID() vendorId: string;
  @IsOptional() @IsString() @MaxLength(500) vendorAddress?: string;
  /** Null or left out: INR (or the PO's currency when the lines come from a PO). */
  @IsOptional() @IsUUID() currencyId?: string | null;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @IsPositive() currencyRate?: number;
  @IsOptional() @IsString() @MaxLength(60) refNo?: string;
  @IsOptional() @IsDateString() refDate?: string | null;
  @IsOptional() @IsString() @MaxLength(120) transporter?: string;
  @IsOptional() @IsString() @MaxLength(60) gateEntryNo?: string;
  @IsOptional() @IsString() @MaxLength(30) vehicleNo?: string;
  @IsOptional() @IsString() @MaxLength(120) driverName?: string;
  @IsOptional() @IsString() @MaxLength(60) lrNo?: string;
  @IsOptional() @IsDateString() lrDate?: string | null;
  /** The godown (of the branch) the goods are received into. */
  @IsUUID() godownId: string;
  @IsOptional() @IsString() @MaxLength(60) department?: string;
  @IsOptional() @IsString() @MaxLength(60) challanNo?: string;
  /** Why goods are received without a purchase order (goods receipt lines without a PO line). */
  @IsOptional() @IsString() @MaxLength(500) noPoReason?: string;
  @IsOptional() @IsString() @MaxLength(1000) remarks?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => GrnLineDto) lines: GrnLineDto[];
}
export class UpdateGrnDto extends GrnDto { @IsInt() rowVersion: number; }

export class GrnListQuery extends ListQuery {
  @IsOptional() @IsIn(GRN_STATUSES) status?: string;
  @IsOptional() @IsIn(GRN_VOUCHER_CODES) voucher?: string;
  @IsOptional() @IsUUID() vendorId?: string;
  @IsOptional() @IsUUID() poId?: string;
}

/** Pending PO items (GRN form): authorised PO lines of the branch still to receive, for a vendor. */
export class PendingPoQuery extends ListQuery {
  @IsOptional() @IsUUID() vendorId?: string;
  @IsOptional() @IsUUID() poId?: string;
  @IsOptional() @IsUUID() itemId?: string;
  /** The GRN being edited: its own lines do not count as received elsewhere. */
  @IsOptional() @IsUUID() grnId?: string;
}

/** Pending gate pass (return gate pass GRN): authorised returnable pass lines with goods still out, for a party. */
export class PendingGatePassQuery extends ListQuery {
  @IsOptional() @IsUUID() partyId?: string;
  @IsOptional() @IsUUID() grnId?: string;
}

/** GRN and Pending Views (/stores/grn-pending): po (pending PO items by vendor), qc (waiting for QC), bill (not yet billed). */
export class GrnPendingQuery extends ListQuery {
  @IsIn(GRN_PENDING_VIEW_CODES) view: string;
  @IsOptional() @IsUUID() vendorId?: string;
  @IsOptional() @IsUUID() itemId?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
  /** Pending PO items: only lines past their delivery date. */
  @IsOptional() @IsIn(['true', 'false']) overdue?: string;
}
