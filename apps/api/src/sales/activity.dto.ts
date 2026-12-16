import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsEmail, IsIn, IsInt, IsNumber, IsOptional, IsPositive, IsString, IsUUID, MaxLength, ValidateNested } from 'class-validator';
import { ACTIVITY_STATUSES, INQUIRY_SOURCE_CODES, SERVICE_NATURE_CODES, SERVICE_TYPE_CODES, VISIT_TYPE_CODES } from '@erp/shared';
import { ListQuery } from '../common/list';

export class ActivityLineDto {
  /** The saved line, so it keeps the quotation and service request it made. */
  @IsOptional() @IsUUID() id?: string;
  @IsUUID() itemId: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @IsPositive() qty?: number;
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
  @IsOptional() @IsBoolean() quotationRequired?: boolean;
  @IsOptional() @IsBoolean() serviceRequired?: boolean;
}

export class ActivityDto {
  @IsDateString() docDate: string;
  /** A customer, or the name of a prospect not in Party Master yet. */
  @IsOptional() @IsUUID() partyId?: string | null;
  @IsOptional() @IsString() @MaxLength(200) prospectName?: string;
  @IsOptional() @IsString() @MaxLength(100) contactPerson?: string;
  @IsOptional() @IsString() @MaxLength(30) contactPhone?: string;
  @IsOptional() @IsEmail() contactEmail?: string;
  @IsOptional() @IsString() @MaxLength(500) address?: string;
  /** Required on an inquiry. */
  @IsOptional() @IsIn(INQUIRY_SOURCE_CODES) source?: string;
  @IsOptional() @IsString() @MaxLength(200) exhibition?: string;
  /** Required on a visit. */
  @IsOptional() @IsIn(VISIT_TYPE_CODES) visitType?: string;
  /** The inquiry a visit follows up. */
  @IsOptional() @IsUUID() inquiryId?: string | null;
  /** Who owns it (Visit By); default: the entry user. */
  @IsOptional() @IsUUID() ownerId?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsUUID('all', { each: true }) teamIds?: string[];
  @IsOptional() @IsString() @MaxLength(2000) introRemarks?: string;
  @IsOptional() @IsString() @MaxLength(2000) conclusion?: string;
  @IsOptional() @IsString() @MaxLength(2000) remarks?: string;
  @IsOptional() @IsString() @MaxLength(500) nextAction?: string;
  @IsOptional() @IsDateString() nextActionOn?: string | null;
  @IsOptional() @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => ActivityLineDto) lines?: ActivityLineDto[];
}
export class UpdateActivityDto extends ActivityDto { @IsInt() rowVersion: number; }

export class ActivityCloseDto {
  @IsInt() rowVersion: number;
  @IsString() @MaxLength(2000) closeRemarks: string;
}

/** The service request a line asks for: its engineer, service type and type of service. */
export class ActivityServiceDto {
  @IsInt() rowVersion: number;
  @IsUUID() lineId: string;
  @IsUUID() serviceById: string;
  @IsIn(SERVICE_TYPE_CODES) serviceType: string;
  @IsIn(SERVICE_NATURE_CODES) serviceNature: string;
  @IsString() @MaxLength(2000) complaint: string;
}

export class ActivityListQuery extends ListQuery {
  @IsOptional() @IsIn(ACTIVITY_STATUSES) status?: string;
  @IsOptional() @IsIn(INQUIRY_SOURCE_CODES) source?: string;
  @IsOptional() @IsIn(VISIT_TYPE_CODES) visitType?: string;
  @IsOptional() @IsUUID() partyId?: string;
  @IsOptional() @IsUUID() ownerId?: string;
  /** Active ones with a next action due today or earlier. */
  @IsOptional() @IsIn(['true']) due?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}
