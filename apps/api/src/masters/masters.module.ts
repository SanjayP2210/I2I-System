import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { Prisma } from '@prisma/client';
import { TAX_CATEGORY_CODES, ITEM_SOURCES, LEDGER_GROUPS, MASTER_APPROVAL_STATUSES, MasterApprovalStatus, nextPartCode, PARTY_TYPES, partCodePrefix } from '@erp/shared';
import { tenantSettings } from '../common/password';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, CurrentUser, RequirePerm } from '../common/auth';
import { listPage, ListQuery, paging } from '../common/list';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { MasterApprovalService } from './master-approval';
import { LEDGER_PARTY_TYPES, PartyLedgerService } from './party-ledger';
import { ExportColumn, exportList, SavedFilterDto, SavedFiltersService } from '../common/list-tools';
import { partyScope, scopeUserIds } from '../common/sales-scope';
import { VendorPriceController, VendorPriceService } from './vendor-price';

export const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

class PartyDto {
  @IsString() code: string;
  @IsString() name: string;
  @IsIn(PARTY_TYPES) type: string;
  @IsOptional() @IsString() gstin?: string;
  @IsOptional() @IsString() pan?: string;
  /** The city (from the Geography master); the state follows from it when not given. */
  @IsOptional() @IsUUID() cityId?: string | null;
  /** The state; must match the city's state and the GSTIN's state code. Taken from the GSTIN when not given. */
  @IsOptional() @IsUUID() stateId?: string | null;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() email?: string;
  /** The sales region (blank: the state stands for it) and the industry, from their masters: the Order and Invoice Reports group by them. */
  @IsOptional() @IsUUID() regionId?: string | null;
  @IsOptional() @IsUUID() industryId?: string | null;
  /** 5g: the party asked for no promotional messages. */
  @IsOptional() @IsBoolean() noPromotions?: boolean;
  @IsOptional() @IsUUID() paymentTermId?: string | null;
  /** 4b: a credit client's credit limit (Invoice Clearance stops above it); null: no limit. */
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) creditLimit?: number | null;
  /** 4b: the TDS section deducted on the vendor's bills (an approved row of TDS Sections); null: none. */
  @IsOptional() @IsUUID() tdsSectionId?: string | null;
  /** The marketing user who owns the party (Sales scope). A Sales user's own parties default to themselves. */
  @IsOptional() @IsUUID() marketingUserId?: string | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
  /** With master approval on: keep as a draft instead of submitting it. */
  @IsOptional() @IsBoolean() draft?: boolean;
}
export class ItemDto {
  /** Part code. Left blank on a new item, it comes from the company's part code rule (Settings: partCodePattern). */
  @IsOptional() @IsString() @MaxLength(40) code?: string;
  @IsString() name: string;
  /** Item group code (e.g. 03) and type code (e.g. TP): parts of the part code rule ({G}, {T}). */
  @IsOptional() @IsString() @MaxLength(10) itemGroup?: string | null;
  @IsOptional() @IsString() @MaxLength(10) itemType?: string | null;
  /** MFG_INHOUSE, MFG_OUTSOURCE or BOUGHT_OUT (12 Stores reference, Item Master): make or buy. */
  @IsOptional() @IsIn([...Object.keys(ITEM_SOURCES), null]) source?: string | null;
  /** Overrides the HSN code's tax category for this item (01 #41); null = the HSN code's. */
  @IsOptional() @IsIn([...TAX_CATEGORY_CODES, null]) taxCategory?: string | null;
  /** Months of warranty from the invoice date (5a); null = the company's default (Settings: defaultWarrantyMonths). */
  @IsOptional() @IsInt() @Min(0) @Max(240) warrantyMonths?: number | null;
  /** Unit (UOM master). */
  @IsUUID() uomId: string;
  /** HSN or SAC code (HSN master); the item's GST rate is this code's rate. */
  @IsOptional() @IsUUID() hsnId?: string | null;
  @IsOptional() @IsNumber() salesRate?: number;
  @IsOptional() @IsNumber() purchaseRate?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
  /** With master approval on: keep as a draft instead of submitting it. */
  @IsOptional() @IsBoolean() draft?: boolean;
}
class LedgerDto {
  @IsString() code: string;
  @IsString() name: string;
  @IsIn(LEDGER_GROUPS) group: string;
  @IsOptional() @IsNumber() openingBalance?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
  /** With master approval on: keep as a draft instead of submitting it. */
  @IsOptional() @IsBoolean() draft?: boolean;
}
/** Master lists: ?approvalStatus= (e.g. SUBMITTED for approvers), ?usable=true (approved and active: document pickers). */
class MasterListQuery extends ListQuery {
  @IsOptional() @IsIn(MASTER_APPROVAL_STATUSES) approvalStatus?: MasterApprovalStatus;
  @IsOptional() @IsIn(['true', 'false']) usable?: string;
  /** Parties: CUSTOMER, VENDOR or BOTH. */
  @IsOptional() @IsIn(PARTY_TYPES) type?: string;
  /** Parties: 'true' lists customers only (CUSTOMER or BOTH), as receipts take (4a). */
  @IsOptional() @IsIn(['true', 'false']) customer?: string;
  /** 4b: vendors only (VENDOR or BOTH): the vendor bill and payment party picker. */
  @IsOptional() @IsIn(['true', 'false']) vendor?: string;
  /** Ledgers: ASSET, LIABILITY, INCOME or EXPENSE. */
  @IsOptional() @IsIn(LEDGER_GROUPS) group?: string;
}
class DecideDto { @IsInt() rowVersion: number; }
class RejectDto { @IsInt() rowVersion: number; @IsString() @MaxLength(500) reason: string; }
/** Updates carry the rowVersion the client loaded (optimistic locking, 409 on mismatch). */
class UpdatePartyDto extends PartyDto { @IsInt() rowVersion: number; }
class UpdateItemDto extends ItemDto { @IsInt() rowVersion: number; }
class UpdateLedgerDto extends LedgerDto { @IsInt() rowVersion: number; }


@Injectable()
export class MastersService {
  constructor(private prisma: PrismaService, private audit: AuditService, private approval: MasterApprovalService, private partyLedgers: PartyLedgerService) {}

  /** List filters shared by the three masters. */
  private filters(q: MasterListQuery) {
    return {
      ...(q.approvalStatus ? { approvalStatus: q.approvalStatus } : {}),
      ...(q.isActive ? { isActive: q.isActive === 'true' } : {}),
      ...(q.usable === 'true' ? { approvalStatus: 'APPROVED', isActive: true } : {}),
    };
  }

  // Hidden fields (purchase rate and the rest) are removed from every request and response by
  // HiddenFieldsInterceptor, so this service never sees a hidden field a role may not write.
  // Every change and its audit row are saved in one transaction.

  // ---------- Party ----------

  /** Party filters, inside the user's Sales scope (05): only parties they or their reports market, when limited. */
  async partyWhere(u: AuthUser, q: MasterListQuery) {
    return { tenantId: u.tenantId, ...partyScope(await scopeUserIds(this.prisma, u)), ...this.filters(q), ...(q.type ? { type: q.type } : q.customer === 'true' ? { type: { in: [...LEDGER_PARTY_TYPES] } } : q.vendor === 'true' ? { type: { in: ['VENDOR', 'BOTH'] } } : {}), ...(q.q ? { OR: [{ name: { contains: q.q, mode: 'insensitive' as const } }, { code: { contains: q.q, mode: 'insensitive' as const } }, { gstin: { contains: q.q, mode: 'insensitive' as const } }] } : {}) };
  }

  /** Rows for an export: the list's filters, no paging. */
  async partyRows(u: AuthUser, q: MasterListQuery, take: number) {
    return this.prisma.party.findMany({ where: await this.partyWhere(u, q), orderBy: { name: 'asc' }, include: this.partyInclude, take });
  }

  async listParties(u: AuthUser, q: MasterListQuery) {
    const p = paging(q);
    const where = await this.partyWhere(u, q);
    const [items, total] = await Promise.all([
      this.prisma.party.findMany({ where, orderBy: { name: 'asc' }, include: this.partyInclude, take: p.take, skip: p.skip }),
      this.prisma.party.count({ where }),
    ]);
    return listPage(await this.approval.withNames(u.tenantId, items), total, p);
  }

  async getParty(u: AuthUser, id: string) {
    const row = await this.prisma.party.findFirst({ where: { id, tenantId: u.tenantId, ...partyScope(await scopeUserIds(this.prisma, u)) }, include: this.partyInclude });
    if (!row) throw new NotFoundException();
    return (await this.approval.withNames(u.tenantId, [row]))[0];
  }

  /**
   * Checks a party's references (all the company's own, else 404) and fills its state: the city's state, or the state
   * the GSTIN names. A city in another state, or a GSTIN of another state, is refused.
   */
  private async partyData(tx: Prisma.TransactionClient, tenantId: string, dto: PartyDto) {
    const gstin = dto.gstin ? dto.gstin.toUpperCase() : dto.gstin; // null clears it
    if (gstin && !GSTIN_RE.test(gstin)) throw new BadRequestException({ code: 'VALIDATION_FAILED', message: 'Invalid GSTIN format', fieldErrors: [{ field: 'gstin', message: 'Invalid GSTIN format' }] });
    let stateId = dto.stateId;
    if (dto.cityId) {
      const city = await tx.city.findFirst({ where: { id: dto.cityId, tenantId }, select: { stateId: true } });
      if (!city) throw new NotFoundException('City not found');
      if (stateId && stateId !== city.stateId) throw new BadRequestException({ code: 'CITY_STATE_MISMATCH', message: 'The city is in another state' });
      stateId = city.stateId;
    }
    if (stateId) {
      const state = await tx.state.findFirst({ where: { id: stateId, tenantId }, select: { gstStateCode: true, name: true } });
      if (!state) throw new NotFoundException('State not found');
      if (gstin && state.gstStateCode && gstin.slice(0, 2) !== state.gstStateCode) {
        throw new BadRequestException({ code: 'GSTIN_STATE_MISMATCH', message: `The GSTIN is registered in state ${gstin.slice(0, 2)}, not ${state.name} (${state.gstStateCode})` });
      }
    } else if (gstin && stateId === undefined) {
      stateId = (await tx.state.findFirst({ where: { tenantId, gstStateCode: gstin.slice(0, 2) }, select: { id: true } }))?.id ?? null;
    }
    if (dto.paymentTermId && !(await tx.paymentTerm.count({ where: { id: dto.paymentTermId, tenantId } }))) throw new NotFoundException('Payment term not found');
    if (dto.regionId && !(await tx.region.count({ where: { id: dto.regionId, tenantId } }))) throw new NotFoundException('Region not found');
    if (dto.industryId && !(await tx.industry.count({ where: { id: dto.industryId, tenantId } }))) throw new NotFoundException('Industry not found');
    if (dto.tdsSectionId && !(await tx.tdsSection.count({ where: { id: dto.tdsSectionId, tenantId, approvalStatus: 'APPROVED', isActive: true } }))) {
      throw new BadRequestException({ code: 'MASTER_NOT_APPROVED', message: 'Choose an approved, active TDS section', fieldErrors: [{ field: 'tdsSectionId', message: 'Not approved' }] });
    }
    return { ...dto, gstin, ...(stateId !== undefined ? { stateId } : {}) };
  }

  /**
   * The party's marketing user: a user of the company. A user limited to own parties may only name themselves or a
   * report (so they cannot hand a party out of their own sight) and, on a new party, defaults to themselves.
   */
  private async marketing(tx: Prisma.TransactionClient, u: AuthUser, id: string | null | undefined, isNew: boolean) {
    const scope = await scopeUserIds(tx, u);
    if (id === undefined) return isNew && scope ? { marketingUserId: u.userId } : {};
    if (id === null) {
      if (scope) throw new BadRequestException({ code: 'MARKETING_USER_REQUIRED', message: 'Name the marketing user: yourself or someone reporting to you' });
      return { marketingUserId: null };
    }
    if (!(await tx.user.count({ where: { id, tenantId: u.tenantId } }))) throw new NotFoundException('Marketing user not found');
    if (scope && !scope.includes(id)) throw new BadRequestException({ code: 'OUT_OF_SCOPE', message: 'You can name only yourself or someone reporting to you as the marketing user' });
    return { marketingUserId: id };
  }

  /** Users who can be a party's marketing user: active users, or the user's own scope when limited. */
  async marketingUsers(u: AuthUser) {
    const scope = await scopeUserIds(this.prisma, u);
    const rows = await this.prisma.user.findMany({ where: { tenantId: u.tenantId, isActive: true, ...(scope ? { id: { in: scope } } : {}) }, select: { id: true, fullName: true, username: true }, orderBy: { fullName: 'asc' } });
    return listPage(rows, rows.length, { page: 1, pageSize: rows.length });
  }

  private readonly partyInclude = {
    marketingUser: { select: { id: true, fullName: true } },
    city: { select: { id: true, name: true } },
    state: { select: { id: true, code: true, name: true, gstStateCode: true } },
    paymentTerm: { select: { id: true, code: true, name: true } },
    region: { select: { id: true, name: true } },
    industry: { select: { id: true, name: true } },
    // 4a: the party's own ledger (made when a customer is approved).
    ledger: { select: { id: true, code: true, name: true } },
  } as const;

  private readonly itemInclude = {
    uom: { select: { id: true, code: true, name: true } },
    hsn: { select: { id: true, code: true, description: true, isService: true, taxCategory: true, tax: { select: { id: true, code: true, rate: true, cgstRate: true, sgstRate: true, igstRate: true } } } },
  } as const;

  /** An item's unit and HSN code must be the company's own. */
  private async itemRefs(tx: Prisma.TransactionClient, tenantId: string, dto: { uomId?: string; hsnId?: string | null }) {
    if (dto.uomId && !(await tx.uom.count({ where: { id: dto.uomId, tenantId } }))) throw new NotFoundException('Unit not found');
    if (dto.hsnId && !(await tx.hsn.count({ where: { id: dto.hsnId, tenantId } }))) throw new NotFoundException('HSN code not found');
  }

  createParty(u: AuthUser, { draft, ...dto }: PartyDto) {
    return this.prisma.$transaction(async (tx) => {
      const data = { ...(await this.partyData(tx, u.tenantId, dto)), ...(await this.marketing(tx, u, dto.marketingUserId, true)), ...(await this.approval.stamp(tx, u, draft)) };
      const row = await tx.party.create({ data: { ...data, tenantId: u.tenantId, createdBy: u.userId, updatedBy: u.userId }, include: this.partyInclude });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: 'party', entityId: row.id, after: data }, tx);
      // 4a: an approved customer gets its own ledger at once.
      if (data.approvalStatus === 'APPROVED' && (await this.partyLedgers.ensure(tx, u.tenantId, u.userId, row.id))) {
        return tx.party.findFirstOrThrow({ where: { id: row.id, tenantId: u.tenantId }, include: this.partyInclude });
      }
      return row;
    });
  }

  updateParty(u: AuthUser, id: string, { rowVersion, draft, ...dto }: UpdatePartyDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.party.findFirst({ where: { id, tenantId: u.tenantId, ...partyScope(await scopeUserIds(tx, u)) } });
      if (!before) throw new NotFoundException();
      const data = { ...(await this.partyData(tx, u.tenantId, dto)), ...(await this.marketing(tx, u, dto.marketingUserId, false)), ...(await this.approval.stamp(tx, u, draft)) };
      const res = await tx.party.updateMany({ where: { id, tenantId: u.tenantId, rowVersion }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: 'party', entityId: id, before, after: data }, tx);
      if (data.approvalStatus === 'APPROVED') await this.partyLedgers.ensure(tx, u.tenantId, u.userId, id);
      return tx.party.findFirstOrThrow({ where: { id, tenantId: u.tenantId }, include: this.partyInclude });
    });
  }

  // ---------- Item ----------

  itemWhere(u: AuthUser, q: MasterListQuery) {
    return { tenantId: u.tenantId, ...this.filters(q), ...(q.q ? { OR: [{ name: { contains: q.q, mode: 'insensitive' as const } }, { code: { contains: q.q, mode: 'insensitive' as const } }] } : {}) };
  }

  itemRows(u: AuthUser, q: MasterListQuery, take: number) {
    return this.prisma.item.findMany({ where: this.itemWhere(u, q), orderBy: { name: 'asc' }, include: this.itemInclude, take });
  }

  async listItems(u: AuthUser, q: MasterListQuery) {
    const p = paging(q);
    const where = this.itemWhere(u, q);
    const [items, total] = await Promise.all([
      this.prisma.item.findMany({ where, orderBy: { name: 'asc' }, include: this.itemInclude, take: p.take, skip: p.skip }),
      this.prisma.item.count({ where }),
    ]);
    return listPage(await this.approval.withNames(u.tenantId, items), total, p);
  }

  async getItem(u: AuthUser, id: string) {
    const row = await this.prisma.item.findFirst({ where: { id, tenantId: u.tenantId }, include: this.itemInclude });
    if (!row) throw new NotFoundException();
    return (await this.approval.withNames(u.tenantId, [row]))[0];
  }

  /**
   * Part code of a new item whose code is left blank (Design creates part codes before the BOM): the company's rule
   * (partCodePattern) with the item's group and type, today's date and the next serial after the highest one used
   * with the same prefix. Codes of one prefix are taken one at a time (an advisory lock), so two saves never clash.
   */
  private async partCode(tx: Prisma.TransactionClient, tenantId: string, dto: ItemDto): Promise<string> {
    const code = dto.code?.trim();
    if (code) return code;
    const { partCodePattern } = await tenantSettings(tx, tenantId);
    if (!partCodePattern) throw new BadRequestException({ code: 'VALIDATION_FAILED', message: 'Enter the part code: the company has no part code rule', fieldErrors: [{ field: 'code', message: 'Required' }] });
    const p = partCodePrefix(partCodePattern, { group: dto.itemGroup, type: dto.itemType, date: new Date() });
    if ('error' in p) throw new BadRequestException({ code: 'VALIDATION_FAILED', message: p.error, fieldErrors: [{ field: p.error.includes('type') ? 'itemType' : 'itemGroup', message: p.error }] });
    const key = `part:${tenantId}:${p.prefix}`;
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${key}))`;
    const used = await tx.item.findMany({ where: { tenantId, code: { startsWith: p.prefix } }, select: { code: true } });
    return nextPartCode(p.prefix, p.width, used.map((i) => i.code));
  }

  createItem(u: AuthUser, dto: ItemDto) {
    return this.prisma.$transaction((tx) => this.createItemIn(tx, u, dto));
  }

  /** Creates an item inside a caller's transaction (a new part code made from a manual indent, 3b). */
  async createItemIn(tx: Prisma.TransactionClient, u: AuthUser, { draft, ...dto }: ItemDto) {
    await this.itemRefs(tx, u.tenantId, dto);
    dto.code = await this.partCode(tx, u.tenantId, dto);
    const row = await tx.item.create({ data: { ...dto, code: dto.code!, ...(await this.approval.stamp(tx, u, draft)), tenantId: u.tenantId, createdBy: u.userId, updatedBy: u.userId }, include: this.itemInclude });
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: 'item', entityId: row.id, after: dto }, tx);
    return row;
  }

  updateItem(u: AuthUser, id: string, { rowVersion, draft, ...dto }: UpdateItemDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.item.findFirst({ where: { id, tenantId: u.tenantId } });
      if (!before) throw new NotFoundException();
      await this.itemRefs(tx, u.tenantId, dto);
      dto.code = dto.code?.trim() || before.code;
      const res = await tx.item.updateMany({ where: { id, tenantId: u.tenantId, rowVersion }, data: { ...dto, ...(await this.approval.stamp(tx, u, draft)), ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: 'item', entityId: id, before, after: dto }, tx);
      return tx.item.findFirstOrThrow({ where: { id, tenantId: u.tenantId }, include: this.itemInclude });
    });
  }

  // ---------- Ledger ----------

  ledgerWhere(u: AuthUser, q: MasterListQuery) {
    return { tenantId: u.tenantId, ...this.filters(q), ...(q.group ? { group: q.group } : {}), ...(q.q ? { OR: [{ name: { contains: q.q, mode: 'insensitive' as const } }, { code: { contains: q.q, mode: 'insensitive' as const } }] } : {}) };
  }

  ledgerRows(u: AuthUser, q: MasterListQuery, take: number) {
    return this.prisma.ledger.findMany({ where: this.ledgerWhere(u, q), orderBy: { name: 'asc' }, take });
  }

  async listLedgers(u: AuthUser, q: MasterListQuery) {
    const p = paging(q);
    const where = this.ledgerWhere(u, q);
    const [items, total] = await Promise.all([
      this.prisma.ledger.findMany({ where, orderBy: { name: 'asc' }, take: p.take, skip: p.skip }),
      this.prisma.ledger.count({ where }),
    ]);
    return listPage(await this.approval.withNames(u.tenantId, items), total, p);
  }

  async getLedger(u: AuthUser, id: string) {
    const row = await this.prisma.ledger.findFirst({ where: { id, tenantId: u.tenantId } });
    if (!row) throw new NotFoundException();
    return (await this.approval.withNames(u.tenantId, [row]))[0];
  }

  createLedger(u: AuthUser, { draft, ...dto }: LedgerDto) {
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.ledger.create({ data: { ...dto, ...(await this.approval.stamp(tx, u, draft)), tenantId: u.tenantId, createdBy: u.userId, updatedBy: u.userId } });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: 'ledger', entityId: row.id, after: dto }, tx);
      return row;
    });
  }

  updateLedger(u: AuthUser, id: string, { rowVersion, draft, ...dto }: UpdateLedgerDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.ledger.findFirst({ where: { id, tenantId: u.tenantId } });
      if (!before) throw new NotFoundException();
      const res = await tx.ledger.updateMany({ where: { id, tenantId: u.tenantId, rowVersion }, data: { ...dto, ...(await this.approval.stamp(tx, u, draft)), ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: 'ledger', entityId: id, before, after: dto }, tx);
      return tx.ledger.findFirstOrThrow({ where: { id, tenantId: u.tenantId } });
    });
  }
}

/** Export columns; a column whose field the user may not see is dropped (hidden fields). */
const COMMON_EXPORT: ExportColumn[] = [
  { header: 'Active', field: 'isActive', value: (r) => (r.isActive ? 'Yes' : 'No') },
  { header: 'Approval', field: 'approvalStatus' },
];
const PARTY_EXPORT: ExportColumn[] = [
  { header: 'Code', field: 'code' }, { header: 'Name', field: 'name' }, { header: 'Type', field: 'type' }, { header: 'GSTIN', field: 'gstin' },
  { header: 'PAN', field: 'pan' }, { header: 'City', field: 'city' }, { header: 'State', field: 'state' }, { header: 'Region', field: 'region' }, { header: 'Industry', field: 'industry' }, { header: 'Payment terms', field: 'paymentTerm' },
  { header: 'Phone', field: 'phone' }, { header: 'Email', field: 'email' }, ...COMMON_EXPORT,
];
const ITEM_EXPORT: ExportColumn[] = [
  { header: 'Code', field: 'code' }, { header: 'Name', field: 'name' }, { header: 'Unit', field: 'uom', value: (r) => r.uom?.code },
  { header: 'HSN/SAC', field: 'hsn', value: (r) => r.hsn?.code }, { header: 'GST %', field: 'gstRate', value: (r) => r.hsn?.tax?.rate },
  { header: 'Sales rate', field: 'salesRate' }, { header: 'Purchase rate', field: 'purchaseRate' }, ...COMMON_EXPORT,
];
const LEDGER_EXPORT: ExportColumn[] = [
  { header: 'Code', field: 'code' }, { header: 'Name', field: 'name' }, { header: 'Group', field: 'group' },
  { header: 'Opening balance', field: 'openingBalance' }, ...COMMON_EXPORT,
];

@ApiTags('masters')
@Controller('masters')
export class MastersController {
  constructor(private svc: MastersService, private approval: MasterApprovalService, private filters: SavedFiltersService, private audit: AuditService) {}
  /** Every master response carries the maker's and checker's names, as lists and reads do. */
  private async named<T extends { enteredBy: string | null; approvedBy: string | null }>(u: AuthUser, row: Promise<T>) { return (await this.approval.withNames(u.tenantId, [await row]))[0]; }

  // Export and saved filters come before the :id routes, so 'export' is not read as an id.
  @Get('parties/export') @RequirePerm('mst.party.export') exportParties(@CurrentUser() u: AuthUser, @Query() q: MasterListQuery) { return exportList(this.audit, u, 'parties', PARTY_EXPORT, (take) => this.svc.partyRows(u, q, take), q); }
  /** Users who may be named as a party's marketing user (the Party form's picker). */
  @Get('parties/marketing-users') @RequirePerm('mst.party.view') marketingUsers(@CurrentUser() u: AuthUser) { return this.svc.marketingUsers(u); }
  @Get('parties/saved-filters') @RequirePerm('mst.party.view') partyFilters(@CurrentUser() u: AuthUser) { return this.filters.list(u, 'parties'); }
  @Post('parties/saved-filters') @RequirePerm('mst.party.view') savePartyFilter(@CurrentUser() u: AuthUser, @Body() d: SavedFilterDto) { return this.filters.save(u, 'parties', d); }
  @Delete('parties/saved-filters/:id') @RequirePerm('mst.party.view') deletePartyFilter(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.filters.remove(u, 'parties', id); }
  @Get('parties') @RequirePerm('mst.party.view') parties(@CurrentUser() u: AuthUser, @Query() q: MasterListQuery) { return this.svc.listParties(u, q); }
  @Get('parties/:id') @RequirePerm('mst.party.view') party(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.getParty(u, id); }
  @Post('parties') @RequirePerm('mst.party.create') addParty(@CurrentUser() u: AuthUser, @Body() d: PartyDto) { return this.named(u, this.svc.createParty(u, d)); }
  @Put('parties/:id') @RequirePerm('mst.party.edit') editParty(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdatePartyDto) { return this.named(u, this.svc.updateParty(u, id, d)); }
  @Post('parties/:id/approve') @HttpCode(200) @RequirePerm('mst.party.approve') approveparty(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: DecideDto) { return this.approval.approve(u, 'party', id, d.rowVersion); }
  @Post('parties/:id/reject') @HttpCode(200) @RequirePerm('mst.party.approve') rejectparty(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: RejectDto) { return this.approval.reject(u, 'party', id, d.rowVersion, d.reason); }

  @Get('items/export') @RequirePerm('mst.item.export') exportItems(@CurrentUser() u: AuthUser, @Query() q: MasterListQuery) { return exportList(this.audit, u, 'items', ITEM_EXPORT, (take) => this.svc.itemRows(u, q, take), q); }
  @Get('items/saved-filters') @RequirePerm('mst.item.view') itemFilters(@CurrentUser() u: AuthUser) { return this.filters.list(u, 'items'); }
  @Post('items/saved-filters') @RequirePerm('mst.item.view') saveItemFilter(@CurrentUser() u: AuthUser, @Body() d: SavedFilterDto) { return this.filters.save(u, 'items', d); }
  @Delete('items/saved-filters/:id') @RequirePerm('mst.item.view') deleteItemFilter(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.filters.remove(u, 'items', id); }
  @Get('items') @RequirePerm('mst.item.view') items(@CurrentUser() u: AuthUser, @Query() q: MasterListQuery) { return this.svc.listItems(u, q); }
  @Get('items/:id') @RequirePerm('mst.item.view') item(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.getItem(u, id); }
  @Post('items') @RequirePerm('mst.item.create') addItem(@CurrentUser() u: AuthUser, @Body() d: ItemDto) { return this.named(u, this.svc.createItem(u, d)); }
  @Put('items/:id') @RequirePerm('mst.item.edit') editItem(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateItemDto) { return this.named(u, this.svc.updateItem(u, id, d)); }
  @Post('items/:id/approve') @HttpCode(200) @RequirePerm('mst.item.approve') approveitem(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: DecideDto) { return this.approval.approve(u, 'item', id, d.rowVersion); }
  @Post('items/:id/reject') @HttpCode(200) @RequirePerm('mst.item.approve') rejectitem(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: RejectDto) { return this.approval.reject(u, 'item', id, d.rowVersion, d.reason); }

  @Get('ledgers/export') @RequirePerm('mst.ledger.export') exportLedgers(@CurrentUser() u: AuthUser, @Query() q: MasterListQuery) { return exportList(this.audit, u, 'ledgers', LEDGER_EXPORT, (take) => this.svc.ledgerRows(u, q, take), q); }
  @Get('ledgers/saved-filters') @RequirePerm('mst.ledger.view') ledgerFilters(@CurrentUser() u: AuthUser) { return this.filters.list(u, 'ledgers'); }
  @Post('ledgers/saved-filters') @RequirePerm('mst.ledger.view') saveLedgerFilter(@CurrentUser() u: AuthUser, @Body() d: SavedFilterDto) { return this.filters.save(u, 'ledgers', d); }
  @Delete('ledgers/saved-filters/:id') @RequirePerm('mst.ledger.view') deleteLedgerFilter(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.filters.remove(u, 'ledgers', id); }
  @Get('ledgers') @RequirePerm('mst.ledger.view') ledgers(@CurrentUser() u: AuthUser, @Query() q: MasterListQuery) { return this.svc.listLedgers(u, q); }
  @Get('ledgers/:id') @RequirePerm('mst.ledger.view') ledger(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.getLedger(u, id); }
  @Post('ledgers') @RequirePerm('mst.ledger.create') addLedger(@CurrentUser() u: AuthUser, @Body() d: LedgerDto) { return this.named(u, this.svc.createLedger(u, d)); }
  @Put('ledgers/:id') @RequirePerm('mst.ledger.edit') editLedger(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateLedgerDto) { return this.named(u, this.svc.updateLedger(u, id, d)); }
  @Post('ledgers/:id/approve') @HttpCode(200) @RequirePerm('mst.ledger.approve') approveledger(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: DecideDto) { return this.approval.approve(u, 'ledger', id, d.rowVersion); }
  @Post('ledgers/:id/reject') @HttpCode(200) @RequirePerm('mst.ledger.approve') rejectledger(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: RejectDto) { return this.approval.reject(u, 'ledger', id, d.rowVersion, d.reason); }
}

@Module({ providers: [MastersService, MasterApprovalService, PartyLedgerService, SavedFiltersService, VendorPriceService], controllers: [MastersController, VendorPriceController], exports: [MasterApprovalService, MastersService, PartyLedgerService, VendorPriceService] })
export class MastersModule {}
