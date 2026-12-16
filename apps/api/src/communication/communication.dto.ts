import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, MaxLength, ValidateNested } from 'class-validator';
import { BULK_STATUSES, CHANNEL_CODES, MESSAGE_PURPOSE_CODES, MESSAGE_STATUS_CODES } from '@erp/shared';
import { ListQuery } from '../common/list';

export class TemplateDto {
  @IsString() @MaxLength(30) @Matches(/^[A-Za-z0-9_-]+$/, { message: 'Use letters, digits, - and _' }) code: string;
  @IsString() @MaxLength(100) name: string;
  @IsIn(CHANNEL_CODES) channel: string;
  @IsIn(MESSAGE_PURPOSE_CODES) purpose: string;
  /** Required on an email, none on an SMS. */
  @IsOptional() @IsString() @MaxLength(200) subject?: string;
  /** May name {{party_name}}, {{party_code}}, {{company}}, {{branch}} and {{date}}. */
  @IsString() @MaxLength(10_000) body: string;
  @IsOptional() @IsString() @MaxLength(60) dltTemplateId?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class UpdateTemplateDto extends TemplateDto { @IsInt() rowVersion: number; }
export class TemplateListQuery extends ListQuery {
  @IsOptional() @IsIn(CHANNEL_CODES) channel?: string;
  @IsOptional() @IsIn(MESSAGE_PURPOSE_CODES) purpose?: string;
}

/** One message to a party from a template. */
export class SendMessageDto {
  @IsUUID() templateId: string;
  @IsUUID() partyId: string;
}
export class RetryDto { @IsInt() rowVersion: number; }

export class MessageListQuery extends ListQuery {
  @IsOptional() @IsIn(MESSAGE_STATUS_CODES) status?: string;
  @IsOptional() @IsIn(CHANNEL_CODES) channel?: string;
  @IsOptional() @IsUUID() partyId?: string;
  @IsOptional() @IsUUID() bulkId?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}

export class AudienceDto {
  @IsIn(['CUSTOMER', 'VENDOR', 'ALL']) partyType: 'CUSTOMER' | 'VENDOR' | 'ALL';
  @IsOptional() @IsUUID() stateId?: string | null;
  /** Chosen parties only (the other conditions still apply). */
  @IsOptional() @IsArray() @ArrayMaxSize(1000) @IsUUID('all', { each: true }) partyIds?: string[];
}
export class BulkMessageDto {
  @IsDateString() docDate: string;
  @IsUUID() templateId: string;
  @ValidateNested() @Type(() => AudienceDto) audience: AudienceDto;
  @IsOptional() @IsString() @MaxLength(1000) remarks?: string;
}
export class UpdateBulkMessageDto extends BulkMessageDto { @IsInt() rowVersion: number; }
export class BulkActDto {
  @IsInt() rowVersion: number;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}
export class BulkListQuery extends ListQuery {
  @IsOptional() @IsIn(BULK_STATUSES) status?: string;
  @IsOptional() @IsIn(CHANNEL_CODES) channel?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}
