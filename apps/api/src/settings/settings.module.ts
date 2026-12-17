import { BadRequestException, Body, Controller, Get, Injectable, Module, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsEmail, IsIn, IsInt, IsNumber, IsObject, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateIf, ValidateNested } from 'class-validator';
import { DEDUCTOR_TYPE_CODES, gspSettingsOf, gspAddressRefusal, messagingSettingsOf, providersFor, SMTP_PORTS, PAN_PATTERN, TAN_PATTERN, tdsReturnSettingsOf } from '@erp/shared';
import { Type } from 'class-transformer';
import { CONFIGURABLE_SERIES, DEFAULT_SETTINGS, invalidSeriesPattern, isConfigurableSeries, partCodePatternRefusal, TenantSettings } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, CurrentUser, RequirePerm } from '../common/auth';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { isStaging, realProviders, STAGING_PROVIDER_REFUSAL } from '../common/runtime';

/** A TAN or PAN may be typed in small letters: it is kept in capitals (cleanTdsReturn). */
const TAN_ANY_CASE = new RegExp(TAN_PATTERN.source, 'i');
const PAN_ANY_CASE = new RegExp(PAN_PATTERN.source, 'i');

class GspDto {
  @IsString() provider: string;
  @IsString() username: string;
  @IsBoolean() enabled: boolean;
  /** Attempts per e-invoice job before it is marked failed (1 to 10). */
  @IsOptional() @IsInt() @Min(1) @Max(10) maxAttempts?: number;
  /** Hours after generation within which an IRN may be cancelled on the GST portal (1 to 72). */
  @IsOptional() @IsInt() @Min(1) @Max(72) irnCancelHours?: number;
  /** 6c, provider HTTP: the GSP's https address and paths (blank: the government API's), and the seconds to wait for an answer. */
  @IsOptional() @IsString() @MaxLength(300) baseUrl?: string;
  @IsOptional() @IsString() @MaxLength(200) authPath?: string;
  @IsOptional() @IsString() @MaxLength(200) generatePath?: string;
  @IsOptional() @IsString() @MaxLength(200) cancelPath?: string;
  @IsOptional() @IsIn(['', 'standard']) profile?: string;
  @IsOptional() @IsInt() @Min(5) @Max(120) timeoutSeconds?: number;
}
class MessagingDto {
  @IsIn(['', ...providersFor('EMAIL')]) emailProvider: string;
  @ValidateIf((_o, v) => !!v) @IsEmail() emailFrom: string;
  @IsString() @MaxLength(100) emailFromName: string;
  @IsIn(['', ...providersFor('SMS')]) smsProvider: string;
  @IsString() @MaxLength(11) smsSenderId: string;
  /** Attempts per message before it is marked failed (1 to 10). */
  @IsOptional() @IsInt() @Min(1) @Max(10) maxAttempts?: number;
  /** The most recipients one bulk message may have (1 to 10000). */
  @IsOptional() @IsInt() @Min(1) @Max(10_000) bulkMaxRecipients?: number;
  /** 6c: the mail server (provider SMTP). The password goes to /settings/email-credentials. */
  @IsOptional() @ValidateIf((_o, v) => !!v) @Matches(/^[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/, { message: 'smtpHost: the name of the mail server, for example mail.company.com' }) smtpHost?: string;
  @IsOptional() @IsIn(SMTP_PORTS) smtpPort?: number;
  @IsOptional() @IsIn(['STARTTLS', 'TLS']) smtpSecurity?: 'STARTTLS' | 'TLS';
  @IsOptional() @IsString() @MaxLength(200) smtpUsername?: string;
}
/** The deductor of the TDS return file (Form 26Q). Every box may be blank (a company that files no return); the file refuses what it needs. */
class TdsReturnDto {
  @IsOptional() @ValidateIf((_o, v) => !!v) @Matches(TAN_ANY_CASE, { message: 'tan: 4 letters, 5 digits and a letter' }) tan?: string;
  @IsOptional() @ValidateIf((_o, v) => !!v) @Matches(PAN_ANY_CASE, { message: 'pan: 5 letters, 4 digits and a letter' }) pan?: string;
  @IsOptional() @IsIn(['', ...DEDUCTOR_TYPE_CODES]) deductorType?: string;
  @IsOptional() @IsString() @MaxLength(75) name?: string;
  @IsOptional() @IsString() @MaxLength(75) branchDivision?: string;
  @IsOptional() @IsString() @MaxLength(25) address1?: string;
  @IsOptional() @IsString() @MaxLength(25) address2?: string;
  @IsOptional() @IsString() @MaxLength(25) address3?: string;
  @IsOptional() @IsString() @MaxLength(25) address4?: string;
  @IsOptional() @IsString() @MaxLength(25) city?: string;
  @IsOptional() @ValidateIf((_o, v) => !!v) @Matches(/^\d{2}$/, { message: 'stateCode: two digits' }) stateCode?: string;
  @IsOptional() @ValidateIf((_o, v) => !!v) @Matches(/^\d{6}$/, { message: 'pin: six digits' }) pin?: string;
  @IsOptional() @ValidateIf((_o, v) => !!v) @IsEmail() email?: string;
  @IsOptional() @IsString() @MaxLength(6) stdCode?: string;
  @IsOptional() @IsString() @MaxLength(15) phone?: string;
  @IsOptional() @IsString() @MaxLength(75) personName?: string;
  @IsOptional() @IsString() @MaxLength(75) personDesignation?: string;
  @IsOptional() @ValidateIf((_o, v) => !!v) @Matches(PAN_ANY_CASE, { message: 'personPan: 5 letters, 4 digits and a letter' }) personPan?: string;
  @IsOptional() @IsString() @MaxLength(15) personMobile?: string;
}
class SettingsDto {
  @IsOptional() @IsBoolean() challanRequiredBeforeInvoice?: boolean;
  @IsOptional() @IsIn(['FIFO', 'WEIGHTED_AVG']) stockValuation?: 'FIFO' | 'WEIGHTED_AVG';
  /** Allow dispatch beyond the usable stock (stock goes below zero). Off by default. */
  @IsOptional() @IsBoolean() allowNegativeStock?: boolean;
  @IsOptional() @ValidateNested() @Type(() => GspDto) gsp?: GspDto;
  /** Email and SMS (5g). */
  @IsOptional() @ValidateNested() @Type(() => MessagingDto) messaging?: MessagingDto;
  /** The deductor and the person responsible, for the TDS return file (Form 26Q). */
  @IsOptional() @ValidateNested() @Type(() => TdsReturnDto) tdsReturn?: TdsReturnDto;
  /** The company's number patterns for invoices and gate passes; a blank one goes back to the default. */
  @IsOptional() @IsObject() numberPatterns?: Record<string, string>;
  /** Registered Devices: a sign-in from a new device waits for an Admin (Admins and a new company's first sign-in excepted). */
  @IsOptional() @IsBoolean() deviceApprovalRequired?: boolean;
  /** Master approval: new and changed parties, items and ledgers wait for another user to approve them. */
  @IsOptional() @IsBoolean() masterApprovalRequired?: boolean;
  /** Part code naming rule ({G}{T}{YY}{N:4}); empty means codes are typed by hand. */
  @IsOptional() @IsString() @MaxLength(40) partCodePattern?: string;
  /** Sign-in security: shortest password (8 to 64), failed sign-ins before a lock (3 to 20), lock length in minutes (1 to 1440). */
  @IsOptional() @IsInt() @Min(8) @Max(64) passwordMinLength?: number;
  @IsOptional() @IsInt() @Min(3) @Max(20) loginMaxFailures?: number;
  @IsOptional() @IsInt() @Min(1) @Max(1440) loginLockMinutes?: number;
  /** Round invoice totals to the nearest rupee (round-off shown on the invoice). */
  @IsOptional() @IsBoolean() invoiceRoundOff?: boolean;
  /** GRN over-receipt tolerance, % of a PO line (0 to 100; 0 = no over-receipt). */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) grnOverReceiptPct?: number;
  /** Months of warranty of a machine whose item names none, from the invoice date (0 to 240; 0 = none). */
  @IsOptional() @IsInt() @Min(0) @Max(240) defaultWarrantyMonths?: number;
  /** 4b: vendor bill three-way match tolerances, % above the QC accepted quantity and above the PO rate (0 = none). */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) billQtyTolerancePct?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) billRateTolerancePct?: number;
  /** The rowVersion the client loaded; a mismatch means someone else saved first (409). */
  @IsInt() rowVersion: number;
}

/** Settings as the API returns them: the company's settings plus the rowVersion to send back on save. */
export type SettingsView = TenantSettings & { rowVersion: number };

/** The deductor details trimmed, with the TAN, the PANs and the deductor type in capitals. */
export function cleanTdsReturn(input: Partial<TenantSettings['tdsReturn']>): TenantSettings['tdsReturn'] {
  const t = tdsReturnSettingsOf(input);
  const out = Object.fromEntries(Object.entries(t).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v])) as TenantSettings['tdsReturn'];
  return { ...out, tan: out.tan.toUpperCase(), pan: out.pan.toUpperCase(), personPan: out.personPan.toUpperCase(), deductorType: out.deductorType.toUpperCase() };
}

/** Checks every pattern and drops blank ones (blank = use the default). Throws 400 naming the series. */
export function cleanNumberPatterns(input: Record<string, unknown>, tenantCode: string): TenantSettings['numberPatterns'] {
  const out: TenantSettings['numberPatterns'] = {};
  const fieldErrors: { field: string; message: string }[] = [];
  for (const [docType, value] of Object.entries(input)) {
    const field = `numberPatterns.${docType}`;
    if (!isConfigurableSeries(docType)) { fieldErrors.push({ field, message: `${docType} is not a series a company can change` }); continue; }
    if (typeof value !== 'string') { fieldErrors.push({ field, message: 'Must be text' }); continue; }
    if (!value.trim()) continue;
    const bad = invalidSeriesPattern(docType, value, tenantCode);
    if (bad) fieldErrors.push({ field, message: `${CONFIGURABLE_SERIES[docType]}: ${bad}` });
    else out[docType] = value.trim();
  }
  if (fieldErrors.length) {
    throw new BadRequestException({ code: 'VALIDATION_FAILED', message: fieldErrors.map((e) => e.message).join('; '), fieldErrors });
  }
  return out;
}

@Injectable()
export class SettingsService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  async get(tenantId: string): Promise<SettingsView> {
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } });
    const s = { ...DEFAULT_SETTINGS, ...(t.settings as object) } as TenantSettings;
    // GSP credentials are not settings: they are stored encrypted apart (/settings/gsp-credentials) and never returned.
    return { ...s, gsp: gspSettingsOf(s.gsp), messaging: messagingSettingsOf(s.messaging), tdsReturn: tdsReturnSettingsOf(s.tdsReturn), rowVersion: t.rowVersion };
  }

  async update(u: AuthUser, { rowVersion, ...dto }: SettingsDto): Promise<SettingsView> {
    const tenant = await this.prisma.tenant.findUniqueOrThrow({ where: { id: u.tenantId }, select: { code: true } });
    const { rowVersion: _loaded, ...before } = await this.get(u.tenantId);
    if (dto.partCodePattern !== undefined) {
      dto.partCodePattern = dto.partCodePattern.trim();
      const bad = partCodePatternRefusal(dto.partCodePattern);
      if (bad) throw new BadRequestException({ code: 'VALIDATION_FAILED', message: `Part code rule: ${bad}`, fieldErrors: [{ field: 'partCodePattern', message: bad }] });
    }
    const after: TenantSettings = {
      ...before, ...dto,
      numberPatterns: dto.numberPatterns ? cleanNumberPatterns(dto.numberPatterns, tenant.code) : before.numberPatterns,
      gsp: dto.gsp ? gspSettingsOf({ ...before.gsp, ...dto.gsp }) : before.gsp,
      messaging: dto.messaging ? messagingSettingsOf({ ...before.messaging, ...dto.messaging }) : before.messaging,
      // The TAN and PANs are kept in capitals, text trimmed, as the file carries them.
      tdsReturn: dto.tdsReturn ? cleanTdsReturn({ ...before.tdsReturn, ...dto.tdsReturn }) : before.tdsReturn,
    };
    // 6c: an address outside the GSP's own public https host is never saved, whichever provider is chosen.
    const bad = after.gsp.baseUrl.trim() ? gspAddressRefusal(after.gsp) : null;
    if (bad) throw new BadRequestException({ code: 'VALIDATION_FAILED', message: `GSP address: ${bad}`, fieldErrors: [{ field: 'gsp.baseUrl', message: bad }] });
    // Staging (APP_ENV=staging) never saves a real provider: it would refuse to start with one (common/runtime.ts).
    const real = isStaging() ? realProviders(after) : [];
    if (real.length) throw new BadRequestException({ code: 'STAGING_TEST_PROVIDERS_ONLY', message: `${STAGING_PROVIDER_REFUSAL} (${real.join(', ')})` });
    await this.prisma.$transaction(async (tx) => {
      // Optimistic locking on the company row: a stale rowVersion changes nothing and gets 409.
      const res = await tx.tenant.updateMany({ where: { id: u.tenantId, rowVersion }, data: { settings: after as object, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: 'settings', before, after }, tx);
    });
    return this.get(u.tenantId);
  }
}

@ApiTags('settings')
@Controller('settings')
export class SettingsController {
  constructor(private svc: SettingsService) {}
  @Get() @RequirePerm('sys.setting.view') get(@CurrentUser() u: AuthUser) { return this.svc.get(u.tenantId); }
  @Put() @RequirePerm('sys.setting.edit') update(@CurrentUser() u: AuthUser, @Body() d: SettingsDto) { return this.svc.update(u, d); }
}

@Module({ providers: [SettingsService], controllers: [SettingsController], exports: [SettingsService] })
export class SettingsModule {}
