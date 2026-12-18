import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, MaxLength, Min } from 'class-validator';
import { MASTER_APPROVAL_STATUSES, masterDecisionRefusal, MasterApprovalStatus, VENDOR_PRICE_DOC, vendorPriceOn, vendorPriceRefusal, vendorPricesOverlap, VendorPriceRow } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, CurrentUser, RequirePerm } from '../common/auth';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { ListQuery, listPage, paging } from '../common/list';
import { ExportColumn, exportList } from '../common/list-tools';
import { ApprovalService } from '../workflow/approval.service';
import { MasterApprovalService } from './master-approval';

type Db = Prisma.TransactionClient | PrismaService;
const DOC = VENDOR_PRICE_DOC.docType;
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const ymd = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const day = (d: string) => new Date(d.slice(0, 10));
const fail = (code: string, message: string, field?: string) => new BadRequestException({ code, message, ...(field ? { fieldErrors: [{ field, message }] } : {}) });
/** A role hiding the purchase rate sees no vendor rate and cannot set one (05 Hidden fields). */
const hidesRate = (u: AuthUser) => u.hiddenFields.includes('purchase_rate');

export class VendorPriceDto {
  @IsUUID() vendorId: string;
  @IsUUID() itemId: string;
  /** Null or left out: the company's currency (INR). */
  @IsOptional() @IsUUID() currencyId?: string | null;
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) rate: number;
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) minQty?: number;
  @IsDateString() validFrom: string;
  @IsOptional() @IsDateString() validTo?: string | null;
  @IsOptional() @IsString() @MaxLength(60) vendorPartCode?: string;
  @IsOptional() @IsString() @MaxLength(500) remarks?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
  /** Keep as a draft instead of submitting it for approval. */
  @IsOptional() @IsBoolean() draft?: boolean;
}
export class UpdateVendorPriceDto extends VendorPriceDto { @IsInt() rowVersion: number; }
export class VendorPriceActDto {
  @IsInt() rowVersion: number;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}
export class VendorPriceQuery extends ListQuery {
  @IsOptional() @IsUUID() vendorId?: string;
  @IsOptional() @IsUUID() itemId?: string;
  @IsOptional() @IsIn(MASTER_APPROVAL_STATUSES) approvalStatus?: string;
  /** Prices valid on this date. */
  @IsOptional() @IsDateString() validOn?: string;
}
export class BestPriceQuery {
  @IsUUID() itemId: string;
  @IsOptional() @IsUUID() vendorId?: string;
  @IsDateString() on: string;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) qty?: number;
  @IsOptional() @IsUUID() currencyId?: string;
}

/**
 * Vendor price master (3c; 12 Stores "Item Vendor Price"; 03 mst_item_vendor_price): a vendor's rate for an item from a
 * minimum quantity, valid from and to a date, in the item's unit and a currency. A new or changed price waits for
 * another user's approval (maker-checker through ApprovalService, document type mst.vendor_price, amount 0); only an
 * approved, active price is a PO line's default rate. Prices of one vendor, item, currency and minimum quantity may not
 * overlap in time. Roles hiding purchase_rate see no rate and cannot save one. Audited in the same transaction.
 */
@Injectable()
export class VendorPriceService {
  constructor(private prisma: PrismaService, readonly audit: AuditService, private masters: MasterApprovalService, private approvals: ApprovalService) {}

  private include = {
    vendor: { select: { id: true, code: true, name: true } }, item: { select: { id: true, code: true, name: true } },
    uom: { select: { id: true, code: true } }, currency: { select: { id: true, code: true } },
  } as const;

  private shape<T extends Record<string, unknown>>(u: AuthUser, row: T): T {
    if (!hidesRate(u)) return row;
    const { rate: _r, ...rest } = row;
    return rest as unknown as T;
  }

  private where(u: AuthUser, q: VendorPriceQuery): Prisma.VendorPriceWhereInput {
    const text = q.q?.trim();
    const on = q.validOn ? day(q.validOn) : null;
    return {
      tenantId: u.tenantId, ...(q.vendorId ? { vendorId: q.vendorId } : {}), ...(q.itemId ? { itemId: q.itemId } : {}),
      ...(q.approvalStatus ? { approvalStatus: q.approvalStatus } : {}), ...(q.isActive ? { isActive: q.isActive === 'true' } : {}),
      ...(on ? { validFrom: { lte: on }, OR: [{ validTo: null }, { validTo: { gte: on } }] } : {}),
      ...(text ? { AND: [{ OR: [
        { item: { code: { contains: text, mode: 'insensitive' } } }, { item: { name: { contains: text, mode: 'insensitive' } } },
        { vendor: { code: { contains: text, mode: 'insensitive' } } }, { vendor: { name: { contains: text, mode: 'insensitive' } } },
        { vendorPartCode: { contains: text, mode: 'insensitive' } },
      ] }] } : {}),
    };
  }

  async rows(u: AuthUser, q: VendorPriceQuery, take: number, skip = 0) {
    const rows = await this.prisma.vendorPrice.findMany({ where: this.where(u, q), include: this.include, orderBy: [{ item: { code: 'asc' } }, { vendor: { name: 'asc' } }, { minQty: 'asc' }, { validFrom: 'desc' }], take, skip });
    return (await this.masters.withNames(u.tenantId, rows)).map((r) => this.shape(u, r));
  }

  async list(u: AuthUser, q: VendorPriceQuery) {
    const p = paging(q);
    const [items, total] = await Promise.all([this.rows(u, q, p.take, p.skip), this.prisma.vendorPrice.count({ where: this.where(u, q) })]);
    return listPage(items, total, p);
  }

  columns(u: AuthUser): ExportColumn[] {
    return [
      { header: 'Item code', field: 'item', value: (r) => r.item.code }, { header: 'Item', field: 'itemName', value: (r) => r.item.name },
      { header: 'Vendor', field: 'vendor' }, { header: 'Vendor part code', field: 'vendorPartCode' }, { header: 'Unit', field: 'uom', value: (r) => r.uom.code },
      { header: 'Currency', field: 'currency', value: (r) => r.currency?.code ?? 'INR' }, ...(hidesRate(u) ? [] : [{ header: 'Rate', field: 'rate', value: (r: { rate: unknown }) => r.rate }]),
      { header: 'Minimum quantity', field: 'minQty' }, { header: 'Valid from', field: 'validFrom' }, { header: 'Valid to', field: 'validTo' },
      { header: 'Approval', field: 'approvalStatus' }, { header: 'Active', field: 'isActive' },
    ];
  }

  async get(u: AuthUser, id: string) {
    const row = await this.prisma.vendorPrice.findFirst({ where: { id, tenantId: u.tenantId }, include: this.include });
    if (!row) throw new NotFoundException('Vendor price not found');
    return this.shape(u, (await this.masters.withNames(u.tenantId, [row]))[0]);
  }

  /** The vendor (an approved supplier), the item (approved), the currency, the price's own rule and no overlap. */
  private async check(tx: Prisma.TransactionClient, u: AuthUser, dto: VendorPriceDto, excludeId?: string) {
    if (hidesRate(u)) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Your role hides purchase rates, so it cannot set a vendor price' });
    await this.masters.assertUsable(tx, 'party', u.tenantId, dto.vendorId);
    const vendor = await tx.party.findFirstOrThrow({ where: { tenantId: u.tenantId, id: dto.vendorId }, select: { type: true } });
    if (vendor.type === 'CUSTOMER') throw fail('PARTY_NOT_VENDOR', 'The party is a customer only: prices are kept for suppliers', 'vendorId');
    await this.masters.assertUsable(tx, 'item', u.tenantId, dto.itemId);
    const item = await tx.item.findFirstOrThrow({ where: { tenantId: u.tenantId, id: dto.itemId }, select: { uomId: true } });
    let currencyId: string | null = null;
    if (dto.currencyId) {
      const c = await tx.currency.findFirst({ where: { id: dto.currencyId, tenantId: u.tenantId, isActive: true }, select: { code: true } });
      if (!c) throw new NotFoundException('Currency not found');
      currencyId = c.code === 'INR' ? null : dto.currencyId;
    }
    const data = {
      vendorId: dto.vendorId, itemId: dto.itemId, uomId: item.uomId, currencyId, rate: dto.rate, minQty: dto.minQty ?? 0,
      validFrom: day(dto.validFrom), validTo: dto.validTo ? day(dto.validTo) : null, vendorPartCode: dto.vendorPartCode?.trim() || null, remarks: dto.remarks?.trim() || null,
      ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
    };
    const why = vendorPriceRefusal({ rate: data.rate, minQty: data.minQty, validFrom: dto.validFrom, validTo: dto.validTo });
    if (why) throw fail(why.code, why.message, why.field);
    if (data.isActive !== false) {
      const others = await tx.vendorPrice.findMany({
        where: { tenantId: u.tenantId, vendorId: data.vendorId, itemId: data.itemId, isActive: true, approvalStatus: { not: 'REJECTED' }, ...(excludeId ? { id: { not: excludeId } } : {}) },
        select: { vendorId: true, itemId: true, minQty: true, validFrom: true, validTo: true, currencyId: true },
      });
      const mine = { ...data, validFrom: dto.validFrom, validTo: dto.validTo ?? null };
      if (others.some((o) => vendorPricesOverlap(mine, { ...o, minQty: num(o.minQty), validFrom: ymd(o.validFrom)!, validTo: ymd(o.validTo) }))) {
        throw fail('PRICE_OVERLAP', 'This vendor already has a price for the item from the same minimum quantity in these dates: end that one first', 'validFrom');
      }
    }
    return data;
  }

  create(u: AuthUser, dto: VendorPriceDto) {
    return this.prisma.$transaction(async (tx) => {
      const data = await this.check(tx, u, dto);
      const row = await tx.vendorPrice.create({
        data: { ...data, tenantId: u.tenantId, approvalStatus: dto.draft ? 'DRAFT' : 'SUBMITTED', enteredBy: u.userId, createdBy: u.userId, updatedBy: u.userId },
      });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: DOC, entityId: row.id, after: { ...data, approvalStatus: row.approvalStatus } }, tx);
      return row;
    }).then((r) => this.get(u, r.id));
  }

  /** A change (an approved price too) waits for approval again; an approved price stays out of POs until then. */
  update(u: AuthUser, id: string, { rowVersion, ...dto }: UpdateVendorPriceDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.vendorPrice.findFirst({ where: { id, tenantId: u.tenantId } });
      if (!before) throw new NotFoundException('Vendor price not found');
      const data = await this.check(tx, u, dto, id);
      const stamp = { approvalStatus: dto.draft ? 'DRAFT' : 'SUBMITTED', enteredBy: u.userId, approvedBy: null, approvedAt: null, rejectReason: null };
      const res = await tx.vendorPrice.updateMany({ where: { id, tenantId: u.tenantId, rowVersion }, data: { ...data, ...stamp, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: DOC, entityId: id, before, after: { ...data, approvalStatus: stamp.approvalStatus } }, tx);
    }).then(() => this.get(u, id));
  }

  /** Submits a draft for approval (the user becomes the maker). */
  submit(u: AuthUser, id: string, dto: VendorPriceActDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.vendorPrice.findFirst({ where: { id, tenantId: u.tenantId } });
      if (!before) throw new NotFoundException('Vendor price not found');
      if (before.approvalStatus !== 'DRAFT') throw fail('INVALID_STATUS', 'Only a draft price is submitted; change a rejected one to submit it again');
      const res = await tx.vendorPrice.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion }, data: { approvalStatus: 'SUBMITTED', enteredBy: u.userId, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'SUBMIT', entity: DOC, entityId: id, before: { approvalStatus: 'DRAFT' }, after: { approvalStatus: 'SUBMITTED' } }, tx);
    }).then(() => this.get(u, id));
  }

  /** Approve or reject (with a reason) a submitted price: another user than the maker (ApprovalService and maker-checker). */
  decide(u: AuthUser, id: string, action: 'approve' | 'reject', dto: VendorPriceActDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.vendorPrice.findFirst({ where: { id, tenantId: u.tenantId } });
      if (!before) throw new NotFoundException('Vendor price not found');
      const refusal = masterDecisionRefusal({ status: before.approvalStatus as MasterApprovalStatus, enteredBy: action === 'reject' ? before.enteredBy : null, userId: u.userId, reject: action === 'reject', reason: dto.reason });
      if (refusal) {
        if (action === 'reject') await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'REJECT_REFUSED', entity: DOC, entityId: id, reason: refusal.message });
        throw refusal.code === 'MAKER_CHECKER' ? new ForbiddenException(refusal) : new BadRequestException(refusal);
      }
      let data: Prisma.VendorPriceUpdateManyMutationInput;
      if (action === 'approve') {
        const d = await this.approvals.approve(u, { docType: DOC, docId: id, amount: 0, entryUserId: before.enteredBy }, tx);
        if (d.outcome !== 'APPROVED') throw fail('NOT_APPROVED', 'The approval rules need another step for this price');
        data = { approvalStatus: 'APPROVED', approvedBy: u.userId, approvedAt: new Date(), rejectReason: null };
      } else {
        data = { approvalStatus: 'REJECTED', approvedBy: u.userId, approvedAt: new Date(), rejectReason: dto.reason!.trim() };
        await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'REJECT', entity: DOC, entityId: id, before: { approvalStatus: before.approvalStatus }, after: { approvalStatus: 'REJECTED' }, reason: dto.reason!.trim() }, tx);
      }
      const res = await tx.vendorPrice.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, approvalStatus: 'SUBMITTED' }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
    }).then(() => this.get(u, id));
  }

  /** Approved, active prices of these items valid on a date, as the pure rule reads them. */
  async candidates(db: Db, tenantId: string, itemIds: string[], on: string): Promise<(VendorPriceRow & { vendorName: string; vendorCode: string })[]> {
    if (!itemIds.length) return [];
    const d = day(on);
    const rows = await db.vendorPrice.findMany({
      where: { tenantId, itemId: { in: itemIds }, approvalStatus: 'APPROVED', isActive: true, validFrom: { lte: d }, OR: [{ validTo: null }, { validTo: { gte: d } }], vendor: { isActive: true, approvalStatus: 'APPROVED' } },
      include: { vendor: { select: { code: true, name: true } } },
    });
    return rows.map((r) => ({
      id: r.id, vendorId: r.vendorId, itemId: r.itemId, rate: num(r.rate), minQty: num(r.minQty), validFrom: ymd(r.validFrom)!, validTo: ymd(r.validTo),
      approvalStatus: r.approvalStatus, isActive: r.isActive, currencyId: r.currencyId, vendorName: r.vendor.name, vendorCode: r.vendor.code,
    }));
  }

  /** The price a PO line takes by default (vendorPriceOn), or null: then the item's purchase rate. */
  async best(db: Db, tenantId: string, q: { itemId: string; vendorId?: string | null; on: string; qty?: number; currencyId?: string | null }) {
    return vendorPriceOn(await this.candidates(db, tenantId, [q.itemId], q.on), q);
  }

  async bestFor(u: AuthUser, q: BestPriceQuery) {
    let currencyId: string | null = null;
    if (q.currencyId) currencyId = (await this.prisma.currency.findFirst({ where: { id: q.currencyId, tenantId: u.tenantId }, select: { code: true } }))?.code === 'INR' ? null : q.currencyId;
    const p = await this.best(this.prisma, u.tenantId, { ...q, currencyId });
    if (!p) return { price: null };
    return { price: this.shape(u, { id: p.id, vendorId: p.vendorId, vendorName: p.vendorName, itemId: p.itemId, rate: p.rate, minQty: p.minQty, validFrom: p.validFrom, validTo: p.validTo }) };
  }
}

@ApiTags('masters')
@Controller('masters/vendor-prices')
export class VendorPriceController {
  constructor(private svc: VendorPriceService) {}

  /** ?vendorId, itemId, approvalStatus, isActive, validOn, q (item, vendor or vendor part code). */
  @Get() @RequirePerm('mst.vendor_price.view') list(@CurrentUser() u: AuthUser, @Query() q: VendorPriceQuery) { return this.svc.list(u, q); }
  @Get('export') @RequirePerm('mst.vendor_price.export')
  export(@CurrentUser() u: AuthUser, @Query() q: VendorPriceQuery) { return exportList(this.svc.audit, u, 'vendor-prices', this.svc.columns(u), (take) => this.svc.rows(u, q, take), q); }
  /** The default rate of a PO line: the best approved price valid on the date (null: the item's purchase rate). */
  @Get('best') @RequirePerm('pur.po.view') best(@CurrentUser() u: AuthUser, @Query() q: BestPriceQuery) { return this.svc.bestFor(u, q); }
  @Get(':id') @RequirePerm('mst.vendor_price.view') get(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, id); }
  @Post() @RequirePerm('mst.vendor_price.create') create(@CurrentUser() u: AuthUser, @Body() d: VendorPriceDto) { return this.svc.create(u, d); }
  @Put(':id') @RequirePerm('mst.vendor_price.edit') update(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateVendorPriceDto) { return this.svc.update(u, id, d); }
  @Post(':id/submit') @HttpCode(200) @RequirePerm('mst.vendor_price.edit') submit(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: VendorPriceActDto) { return this.svc.submit(u, id, d); }
  @Post(':id/approve') @HttpCode(200) @RequirePerm('mst.vendor_price.approve') approve(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: VendorPriceActDto) { return this.svc.decide(u, id, 'approve', d); }
  @Post(':id/reject') @HttpCode(200) @RequirePerm('mst.vendor_price.approve') reject(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: VendorPriceActDto) { return this.svc.decide(u, id, 'reject', d); }
}
