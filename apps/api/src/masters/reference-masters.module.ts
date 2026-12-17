import { BadRequestException, ConflictException, Module, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength,
} from 'class-validator';
import { cleanName, DEFAULT_SERIES, HOME_CURRENCY, locationParentRefusal, nameKey, PAYMENT_TRIGGERS, splitGst, STOCK_EFFECT_CODES, TAX_CATEGORY_CODES } from '@erp/shared';
import { ListQuery } from '../common/list';
import { MasterConfig, masterController, masterProvider } from './master-crud';
import { checkStandardSlab, saveHsnRate } from './gst-rates';
import { HsnRatesController } from './hsn-rates.controller';
import { SavedFiltersService } from '../common/list-tools';

type Tx = Prisma.TransactionClient;
const upper = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value);
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const blankToNull = ({ value }: { value: unknown }) => (typeof value === 'string' && !value.trim() ? null : value);
const fail = (code: string, message: string) => new BadRequestException({ code, message });

/** A referenced row must belong to the caller's company: otherwise 404, as if it did not exist. */
async function mustOwn(tx: Tx, model: string, tenantId: string, id: unknown, what: string) {
  if (typeof id !== 'string') return;
  const found = await (tx as unknown as Record<string, any>)[model].count({ where: { id, tenantId } });
  if (!found) throw new NotFoundException(`${what} not found`);
}

// ---------------------------------------------------------------- Geography: country, state, city

class CountryDto {
  @Transform(upper) @IsString() @Matches(/^[A-Z]{2}$/, { message: 'code is the two-letter ISO country code, e.g. IN' }) code: string;
  @Transform(trim) @IsString() @MaxLength(100) name: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
class StateDto {
  @IsUUID() countryId: string;
  @Transform(upper) @IsString() @Matches(/^[A-Z0-9]{1,3}$/, { message: 'code: 1 to 3 capital letters or digits, e.g. MH' }) code: string;
  @Transform(trim) @IsString() @MaxLength(100) name: string;
  @IsOptional() @Transform(blankToNull) @IsString() @Matches(/^[0-9]{2}$/, { message: 'gstStateCode is two digits, e.g. 27' }) gstStateCode?: string | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
class CityDto {
  @IsUUID() stateId: string;
  @Transform(trim) @IsString() @MaxLength(100) name: string;
  @IsOptional() @Transform(blankToNull) @IsString() @Matches(/^0?[0-9]{2,4}$/, { message: 'stdCode is the telephone STD code, e.g. 020' }) stdCode?: string | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
class StateQuery extends ListQuery { @IsOptional() @IsUUID() countryId?: string; }
class CityQuery extends ListQuery { @IsOptional() @IsUUID() stateId?: string; }

// ---------------------------------------------------------------- Currency, payment terms, UOM

class CurrencyDto {
  @Transform(upper) @IsString() @Matches(/^[A-Z]{3}$/, { message: 'code is the three-letter ISO currency code, e.g. USD' }) code: string;
  @Transform(trim) @IsString() @MaxLength(60) name: string;
  @Transform(trim) @IsString() @MaxLength(5) symbol: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @Min(0.0001) rateToInr?: number | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
class PaymentTermDto {
  @Transform(upper) @IsString() @Matches(/^[A-Z0-9-]{1,20}$/, { message: 'code: up to 20 capital letters, digits or "-"' }) code: string;
  @Transform(trim) @IsString() @MaxLength(100) name: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) advancePct: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) balancePct: number;
  @IsIn(PAYMENT_TRIGGERS) trigger: string;
  @IsInt() @Min(0) @Max(3650) days: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
/** Regions and industries: a name only, unique in the company whatever its case or spacing. */
class NamedDto {
  @Transform(({ value }) => (typeof value === 'string' ? cleanName(value) : value)) @IsString() @MinLength(1) @MaxLength(80) name: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
class UomDto {
  @Transform(upper) @IsString() @Matches(/^[A-Z0-9]{1,10}$/, { message: 'code: up to 10 capital letters or digits, e.g. KGS' }) code: string;
  @Transform(trim) @IsString() @MaxLength(60) name: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

// ---------------------------------------------------------------- GST rates and HSN / SAC

class TaxDto {
  @Transform(upper) @IsString() @Matches(/^[A-Z0-9.-]{1,20}$/, { message: 'code: up to 20 capital letters, digits, "." or "-", e.g. GST18' }) code: string;
  @Transform(trim) @IsString() @MaxLength(60) name: string;
  /** Total GST rate in per cent; CGST, SGST and IGST follow from it. */
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) rate: number;
  @IsOptional() @Transform(blankToNull) @IsDateString() effectiveFrom?: string | null;
  @IsOptional() @Transform(blankToNull) @IsDateString() effectiveTo?: string | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
class HsnDto {
  @Transform(trim) @IsString() @Matches(/^[0-9]{4}([0-9]{2}){0,2}$/, { message: 'code is 4, 6 or 8 digits' }) code: string;
  @Transform(trim) @IsString() @MaxLength(300) description: string;
  @IsOptional() @IsBoolean() isService?: boolean;
  /** TAXABLE (default), NIL_RATED, EXEMPT, NON_GST or ZERO_RATED (01 #41); an item may override it. */
  @IsOptional() @IsIn(TAX_CATEGORY_CODES) taxCategory?: string;
  @IsUUID() taxId: string;
  /** The date taxId applies from: required when the rate changes; on a new code, by default the start of GST. */
  @IsOptional() @Transform(blankToNull) @IsDateString() rateFrom?: string | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
class HsnQuery extends ListQuery { @IsOptional() @IsUUID() taxId?: string; }

// ---------------------------------------------------------------- Godown, machine

class GodownDto {
  @IsUUID() branchId: string;
  @Transform(upper) @IsString() @Matches(/^[A-Z0-9-]{1,20}$/, { message: 'code: up to 20 capital letters, digits or "-"' }) code: string;
  @Transform(trim) @IsString() @MaxLength(100) name: string;
  @IsOptional() @Transform(blankToNull) @IsString() @MaxLength(300) address?: string | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
class GodownQuery extends ListQuery { @IsOptional() @IsUUID() branchId?: string; }
class MachineDto {
  @Transform(trim) @IsString() @MaxLength(60) model: string;
  @Transform(trim) @IsString() @MaxLength(200) name: string;
  @IsOptional() @Transform(blankToNull) @IsString() @MaxLength(100) category?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(240) warrantyMonths?: number | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

// ---------------------------------------------------------------- Stock: voucher types, location types, locations (Phase 3a)

class VoucherTypeDto {
  @Transform(upper) @IsString() @Matches(/^[A-Z0-9-]{1,10}$/, { message: 'code: up to 10 capital letters, digits or "-"' }) code: string;
  @Transform(trim) @IsString() @MaxLength(100) name: string;
  /** The number series of its documents (a series code such as OS or DC); blank for none. */
  @IsOptional() @Transform(blankToNull) @IsString() @MaxLength(10) seriesCode?: string | null;
  /** '1' adds, '0' none, '-1' reduces, 'ADJ' adjusts. */
  @IsIn(STOCK_EFFECT_CODES) stockEffect: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
class LocationTypeDto {
  @Transform(upper) @IsString() @Matches(/^[A-Z0-9-]{1,20}$/, { message: 'code: up to 20 capital letters, digits or "-"' }) code: string;
  @Transform(trim) @IsString() @MaxLength(60) name: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
class LocationDto {
  @IsUUID() godownId: string;
  @IsOptional() @Transform(blankToNull) @IsUUID() parentId?: string | null;
  @IsUUID() locationTypeId: string;
  @Transform(upper) @IsString() @Matches(/^[A-Z0-9-]{1,20}$/, { message: 'code: up to 20 capital letters, digits or "-"' }) code: string;
  @Transform(trim) @IsString() @MaxLength(100) name: string;
  /** Rejected-stock location: stock here is never usable (QC rejections wait here to go back). */
  @IsOptional() @IsBoolean() isRejected?: boolean;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
class LocationQuery extends ListQuery { @IsOptional() @IsUUID() godownId?: string; }

/** A location's parent must be in its godown and not one of its own sub-locations (no loops in the tree). */
async function checkLocation(tx: Tx, tenantId: string, dto: Record<string, unknown>, before?: Record<string, unknown> & { id: string }) {
  await mustOwn(tx, 'godown', tenantId, dto.godownId, 'Godown');
  await mustOwn(tx, 'locationType', tenantId, dto.locationTypeId, 'Location type');
  if (before && dto.godownId !== before.godownId) throw fail('GODOWN_FIXED', 'A location stays in its godown: add a new location in the other godown');
  const parentId = (dto.parentId as string | null | undefined) ?? null;
  if (!parentId) return { ...dto, parentId: null };
  const parent = await tx.location.findFirst({ where: { id: parentId, tenantId } });
  if (!parent) throw new NotFoundException('Parent location not found');
  const ancestors: string[] = [];
  for (let p: string | null = parent.parentId; p && ancestors.length < 50; ) {
    ancestors.push(p);
    p = (await tx.location.findFirst({ where: { id: p, tenantId }, select: { parentId: true } }))?.parentId ?? null;
  }
  const why = locationParentRefusal({ id: before?.id, godownId: dto.godownId as string }, parent, ancestors);
  if (why) throw fail('LOCATION_PARENT', why);
  return dto;
}

/** Update = create + the rowVersion the client loaded. */
function withVersion<T extends new (...args: any[]) => object>(Base: T) {
  class Update extends Base { @Type(() => Number) @IsInt() rowVersion: number; }
  return Update;
}

// ---------------------------------------------------------------- Rules

/** The GST split follows the total; a rate's validity dates must be in order. */
export function taxData(dto: Record<string, unknown>) {
  const rate = String(dto.rate);
  const g = splitGst(rate);
  const from = dto.effectiveFrom as string | null | undefined;
  const to = dto.effectiveTo as string | null | undefined;
  if (from && to && from > to) throw fail('DATES_REVERSED', 'effectiveTo is before effectiveFrom');
  return {
    ...dto, rate, cgstRate: g.cgst, sgstRate: g.sgst, igstRate: g.igst,
    ...(from !== undefined ? { effectiveFrom: from ? new Date(from) : null } : {}),
    ...(to !== undefined ? { effectiveTo: to ? new Date(to) : null } : {}),
  };
}

/** SAC (services) codes are 6 digits starting 99; HSN (goods) codes never start 99. */
export function checkHsnKind(code: string, isService: boolean) {
  const sac = /^99[0-9]{4}$/.test(code);
  if (isService && !sac) throw fail('HSN_KIND', 'A service (SAC) code is 6 digits starting with 99');
  if (!isService && code.startsWith('99')) throw fail('HSN_KIND', 'Codes starting with 99 are SAC codes for services: tick "service"');
}

/** Advance and balance add up to 100 %. */
export function checkPaymentSplit(dto: { advancePct: number; balancePct: number }) {
  if (Math.round((dto.advancePct + dto.balancePct) * 100) !== 10000) {
    throw fail('PAYMENT_SPLIT', `Advance and balance must add up to 100% (now ${dto.advancePct + dto.balancePct}%)`);
  }
}

/** A region or industry whose name differs from another's only in case or spacing is the same one: refused. */
const uniqueName = (model: 'region' | 'industry'): MasterConfig['prepare'] => async (tx, tenantId, dto, before) => {
  const rows: { id: string; name: string }[] = await (tx as unknown as Record<string, any>)[model].findMany({ where: { tenantId }, select: { id: true, name: true } });
  const same = rows.find((r) => r.id !== before?.id && nameKey(r.name) === nameKey(dto.name as string));
  if (same) throw new ConflictException({ code: 'DUPLICATE', message: `${same.name} is already in the list`, fieldErrors: [{ field: 'name', message: 'Already used by another record' }] });
  return dto;
};

const CONFIGS: Record<string, { path: string; permission: string; cfg: MasterConfig; dto: new (...args: any[]) => object; query?: new (...args: any[]) => object }> = {
  country: {
    path: 'countries', permission: 'mst.geography', dto: CountryDto,
    cfg: { model: 'country', entity: 'country', search: ['code', 'name'], orderBy: { name: 'asc' } },
  },
  state: {
    path: 'states', permission: 'mst.geography', dto: StateDto, query: StateQuery,
    cfg: {
      model: 'state', entity: 'state', search: ['code', 'name', 'gstStateCode'], orderBy: { name: 'asc' }, include: { country: { select: { id: true, code: true, name: true } } },
      filters: (q) => (q.countryId ? { countryId: q.countryId } : {}),
      prepare: async (tx, tenantId, dto) => { await mustOwn(tx, 'country', tenantId, dto.countryId, 'Country'); return dto; },
    },
  },
  city: {
    path: 'cities', permission: 'mst.geography', dto: CityDto, query: CityQuery,
    cfg: {
      model: 'city', entity: 'city', search: ['name', 'stdCode'], orderBy: { name: 'asc' }, include: { state: { select: { id: true, code: true, name: true, gstStateCode: true } } },
      filters: (q) => (q.stateId ? { stateId: q.stateId } : {}),
      prepare: async (tx, tenantId, dto) => { await mustOwn(tx, 'state', tenantId, dto.stateId, 'State'); return dto; },
    },
  },
  region: {
    path: 'regions', permission: 'mst.region', dto: NamedDto,
    cfg: { model: 'region', entity: 'region', search: ['name'], orderBy: { name: 'asc' }, prepare: uniqueName('region') },
  },
  industry: {
    path: 'industries', permission: 'mst.industry', dto: NamedDto,
    cfg: { model: 'industry', entity: 'industry', search: ['name'], orderBy: { name: 'asc' }, prepare: uniqueName('industry') },
  },
  currency: {
    path: 'currencies', permission: 'mst.currency', dto: CurrencyDto,
    cfg: {
      model: 'currency', entity: 'currency', search: ['code', 'name'], orderBy: { code: 'asc' },
      prepare: async (_tx, _t, dto, before) => {
        const code = (before?.code as string | undefined) ?? (dto.code as string);
        if (before && dto.code !== before.code) throw fail('CODE_FIXED', 'A currency code cannot be changed');
        // The home currency is the unit of every rate: it is always 1.
        if (code === HOME_CURRENCY && dto.rateToInr !== undefined && dto.rateToInr !== 1) throw fail('HOME_CURRENCY_RATE', 'INR is the home currency: its rate is always 1');
        return dto;
      },
    },
  },
  paymentTerm: {
    path: 'payment-terms', permission: 'mst.payment_term', dto: PaymentTermDto,
    cfg: {
      model: 'paymentTerm', entity: 'payment_term', search: ['code', 'name'], orderBy: { code: 'asc' },
      prepare: async (_tx, _t, dto) => { checkPaymentSplit(dto as { advancePct: number; balancePct: number }); return dto; },
    },
  },
  uom: {
    path: 'uoms', permission: 'mst.uom', dto: UomDto,
    cfg: { model: 'uom', entity: 'uom', search: ['code', 'name'], orderBy: { code: 'asc' } },
  },
  tax: {
    path: 'tax-rates', permission: 'mst.tax', dto: TaxDto,
    cfg: {
      model: 'tax', entity: 'tax', search: ['code', 'name'], orderBy: { rate: 'asc' },
      prepare: async (_tx, _t, dto, before) => { checkStandardSlab(before, dto); return taxData(dto); },
    },
  },
  hsn: {
    path: 'hsn', permission: 'mst.hsn', dto: HsnDto, query: HsnQuery,
    cfg: {
      model: 'hsn', entity: 'hsn', search: ['code', 'description'], orderBy: { code: 'asc' },
      include: {
        tax: { select: { id: true, code: true, name: true, rate: true, isActive: true } },
        rates: { orderBy: { effectiveFrom: 'desc' }, select: { id: true, effectiveFrom: true, tax: { select: { id: true, code: true, name: true, rate: true } } } },
      },
      filters: (q) => (q.taxId ? { taxId: q.taxId } : {}),
      prepare: async (tx, tenantId, { rateFrom: _rateFrom, ...dto }) => {
        checkHsnKind(dto.code as string, !!dto.isService);
        await mustOwn(tx, 'tax', tenantId, dto.taxId, 'GST rate');
        return dto;
      },
      afterSave: (tx, u, row, dto, before) => saveHsnRate(tx, u, row as { id: string; taxId: unknown }, dto, before),
    },
  },
  godown: {
    path: 'godowns', permission: 'mst.godown', dto: GodownDto, query: GodownQuery,
    cfg: {
      model: 'godown', entity: 'godown', search: ['code', 'name'], orderBy: { code: 'asc' },
      include: {
        branch: { select: { id: true, code: true, name: true } },
        // The godown's location tree (parentId links), shown on the godown form.
        locations: { orderBy: { code: 'asc' }, select: { id: true, code: true, name: true, parentId: true, isRejected: true, isActive: true, locationType: { select: { code: true, name: true } } } },
      },
      filters: (q) => (q.branchId ? { branchId: q.branchId } : {}),
      prepare: async (tx, tenantId, dto) => { await mustOwn(tx, 'branch', tenantId, dto.branchId, 'Branch'); return dto; },
    },
  },
  voucherType: {
    path: 'voucher-types', permission: 'sys.voucher_type', dto: VoucherTypeDto,
    cfg: {
      model: 'voucherType', entity: 'voucher_type', search: ['code', 'name'], orderBy: { code: 'asc' },
      prepare: async (_tx, _t, dto, before) => {
        // Documents find their voucher type by code, so a code never changes; the stock effect and series are data.
        if (before && dto.code !== before.code) throw fail('CODE_FIXED', 'A voucher type code cannot be changed');
        const series = dto.seriesCode as string | null | undefined;
        if (series && !(series in DEFAULT_SERIES)) throw fail('UNKNOWN_SERIES', `Series ${series} does not exist: use one of ${Object.keys(DEFAULT_SERIES).join(', ')}`);
        return dto;
      },
    },
  },
  locationType: {
    path: 'location-types', permission: 'sto.location', dto: LocationTypeDto,
    cfg: { model: 'locationType', entity: 'location_type', search: ['code', 'name'], orderBy: { code: 'asc' } },
  },
  location: {
    path: 'locations', permission: 'sto.location', dto: LocationDto, query: LocationQuery,
    cfg: {
      model: 'location', entity: 'location', search: ['code', 'name'], orderBy: [{ godownId: 'asc' }, { code: 'asc' }] as unknown as Record<string, 'asc'>,
      include: {
        godown: { select: { id: true, code: true, name: true, branchId: true } }, parent: { select: { id: true, code: true, name: true } },
        locationType: { select: { id: true, code: true, name: true } },
      },
      filters: (q) => (q.godownId ? { godownId: q.godownId } : {}),
      prepare: (tx, tenantId, dto, before) => checkLocation(tx, tenantId, dto, before),
    },
  },
  machine: {
    path: 'machines', permission: 'mst.machine', dto: MachineDto,
    cfg: { model: 'machine', entity: 'machine', search: ['model', 'name', 'category'], orderBy: { model: 'asc' } },
  },
};

const entries = Object.entries(CONFIGS);
const token = (k: string) => `MASTER_${k}`;

/**
 * Phase 1 reference masters (03_DATABASE, 07 cluster I and G): geography, regions and industries, currency, payment terms, UOM, GST rates,
 * HSN/SAC, godowns and machines. Party, Item and Ledger stay in MastersModule.
 */
@Module({
  providers: [...entries.map(([k, e]) => masterProvider(token(k), e.cfg)), SavedFiltersService],
  controllers: entries.map(([k, e]) => masterController(e.path, e.permission, token(k), {
    create: e.dto, update: withVersion(e.dto as new (...args: any[]) => object), query: e.query ?? ListQuery,
  }) as (new (...args: any[]) => unknown)).concat(HsnRatesController),
})
export class ReferenceMastersModule {}
