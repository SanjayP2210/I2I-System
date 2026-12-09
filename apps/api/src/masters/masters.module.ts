import { BadRequestException, Body, Controller, Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID } from 'class-validator';
import { Prisma } from '@prisma/client';
import { LEDGER_GROUPS, PARTY_TYPES } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, CurrentUser, RequirePerm } from '../common/auth';
import { listPage, ListQuery, paging } from '../common/list';
import { assertVersionMatched, versionBump } from '../common/versioning';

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
  @IsOptional() @IsUUID() paymentTermId?: string | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
class ItemDto {
  @IsString() code: string;
  @IsString() name: string;
  /** Unit (UOM master). */
  @IsUUID() uomId: string;
  /** HSN or SAC code (HSN master); the item's GST rate is this code's rate. */
  @IsOptional() @IsUUID() hsnId?: string | null;
  @IsOptional() @IsNumber() salesRate?: number;
  @IsOptional() @IsNumber() purchaseRate?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
class LedgerDto {
  @IsString() code: string;
  @IsString() name: string;
  @IsIn(LEDGER_GROUPS) group: string;
  @IsOptional() @IsNumber() openingBalance?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
/** Updates carry the rowVersion the client loaded (optimistic locking, 409 on mismatch). */
class UpdatePartyDto extends PartyDto { @IsInt() rowVersion: number; }
class UpdateItemDto extends ItemDto { @IsInt() rowVersion: number; }
class UpdateLedgerDto extends LedgerDto { @IsInt() rowVersion: number; }


@Injectable()
export class MastersService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  // Hidden fields (purchase rate and the rest) are removed from every request and response by
  // HiddenFieldsInterceptor, so this service never sees a hidden field a role may not write.
  // Every change and its audit row are saved in one transaction.

  // ---------- Party ----------

  async listParties(u: AuthUser, q: ListQuery) {
    const p = paging(q);
    const where = { tenantId: u.tenantId, ...(q.q ? { OR: [{ name: { contains: q.q, mode: 'insensitive' as const } }, { code: { contains: q.q, mode: 'insensitive' as const } }, { gstin: { contains: q.q, mode: 'insensitive' as const } }] } : {}) };
    const [items, total] = await Promise.all([
      this.prisma.party.findMany({ where, orderBy: { name: 'asc' }, include: this.partyInclude, take: p.take, skip: p.skip }),
      this.prisma.party.count({ where }),
    ]);
    return listPage(items, total, p);
  }

  async getParty(u: AuthUser, id: string) {
    const row = await this.prisma.party.findFirst({ where: { id, tenantId: u.tenantId }, include: this.partyInclude });
    if (!row) throw new NotFoundException();
    return row;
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
    return { ...dto, gstin, ...(stateId !== undefined ? { stateId } : {}) };
  }

  private readonly partyInclude = {
    city: { select: { id: true, name: true } },
    state: { select: { id: true, code: true, name: true, gstStateCode: true } },
    paymentTerm: { select: { id: true, code: true, name: true } },
  } as const;

  private readonly itemInclude = {
    uom: { select: { id: true, code: true, name: true } },
    hsn: { select: { id: true, code: true, description: true, isService: true, tax: { select: { id: true, code: true, rate: true, cgstRate: true, sgstRate: true, igstRate: true } } } },
  } as const;

  /** An item's unit and HSN code must be the company's own. */
  private async itemRefs(tx: Prisma.TransactionClient, tenantId: string, dto: { uomId?: string; hsnId?: string | null }) {
    if (dto.uomId && !(await tx.uom.count({ where: { id: dto.uomId, tenantId } }))) throw new NotFoundException('Unit not found');
    if (dto.hsnId && !(await tx.hsn.count({ where: { id: dto.hsnId, tenantId } }))) throw new NotFoundException('HSN code not found');
  }

  createParty(u: AuthUser, dto: PartyDto) {
    return this.prisma.$transaction(async (tx) => {
      const data = await this.partyData(tx, u.tenantId, dto);
      const row = await tx.party.create({ data: { ...data, tenantId: u.tenantId, createdBy: u.userId, updatedBy: u.userId }, include: this.partyInclude });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: 'party', entityId: row.id, after: data }, tx);
      return row;
    });
  }

  updateParty(u: AuthUser, id: string, { rowVersion, ...dto }: UpdatePartyDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.party.findFirst({ where: { id, tenantId: u.tenantId } });
      if (!before) throw new NotFoundException();
      const data = await this.partyData(tx, u.tenantId, dto);
      const res = await tx.party.updateMany({ where: { id, tenantId: u.tenantId, rowVersion }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: 'party', entityId: id, before, after: data }, tx);
      return tx.party.findFirstOrThrow({ where: { id, tenantId: u.tenantId }, include: this.partyInclude });
    });
  }

  // ---------- Item ----------

  async listItems(u: AuthUser, q: ListQuery) {
    const p = paging(q);
    const where = { tenantId: u.tenantId, ...(q.q ? { OR: [{ name: { contains: q.q, mode: 'insensitive' as const } }, { code: { contains: q.q, mode: 'insensitive' as const } }] } : {}) };
    const [items, total] = await Promise.all([
      this.prisma.item.findMany({ where, orderBy: { name: 'asc' }, include: this.itemInclude, take: p.take, skip: p.skip }),
      this.prisma.item.count({ where }),
    ]);
    return listPage(items, total, p);
  }

  async getItem(u: AuthUser, id: string) {
    const row = await this.prisma.item.findFirst({ where: { id, tenantId: u.tenantId }, include: this.itemInclude });
    if (!row) throw new NotFoundException();
    return row;
  }

  createItem(u: AuthUser, dto: ItemDto) {
    return this.prisma.$transaction(async (tx) => {
      await this.itemRefs(tx, u.tenantId, dto);
      const row = await tx.item.create({ data: { ...dto, tenantId: u.tenantId, createdBy: u.userId, updatedBy: u.userId }, include: this.itemInclude });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: 'item', entityId: row.id, after: dto }, tx);
      return row;
    });
  }

  updateItem(u: AuthUser, id: string, { rowVersion, ...dto }: UpdateItemDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.item.findFirst({ where: { id, tenantId: u.tenantId } });
      if (!before) throw new NotFoundException();
      await this.itemRefs(tx, u.tenantId, dto);
      const res = await tx.item.updateMany({ where: { id, tenantId: u.tenantId, rowVersion }, data: { ...dto, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: 'item', entityId: id, before, after: dto }, tx);
      return tx.item.findFirstOrThrow({ where: { id, tenantId: u.tenantId }, include: this.itemInclude });
    });
  }

  // ---------- Ledger ----------

  async listLedgers(u: AuthUser, q: ListQuery) {
    const p = paging(q);
    const where = { tenantId: u.tenantId, ...(q.q ? { OR: [{ name: { contains: q.q, mode: 'insensitive' as const } }, { code: { contains: q.q, mode: 'insensitive' as const } }] } : {}) };
    const [items, total] = await Promise.all([
      this.prisma.ledger.findMany({ where, orderBy: { name: 'asc' }, take: p.take, skip: p.skip }),
      this.prisma.ledger.count({ where }),
    ]);
    return listPage(items, total, p);
  }

  async getLedger(u: AuthUser, id: string) {
    const row = await this.prisma.ledger.findFirst({ where: { id, tenantId: u.tenantId } });
    if (!row) throw new NotFoundException();
    return row;
  }

  createLedger(u: AuthUser, dto: LedgerDto) {
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.ledger.create({ data: { ...dto, tenantId: u.tenantId, createdBy: u.userId, updatedBy: u.userId } });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: 'ledger', entityId: row.id, after: dto }, tx);
      return row;
    });
  }

  updateLedger(u: AuthUser, id: string, { rowVersion, ...dto }: UpdateLedgerDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.ledger.findFirst({ where: { id, tenantId: u.tenantId } });
      if (!before) throw new NotFoundException();
      const res = await tx.ledger.updateMany({ where: { id, tenantId: u.tenantId, rowVersion }, data: { ...dto, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: 'ledger', entityId: id, before, after: dto }, tx);
      return tx.ledger.findFirstOrThrow({ where: { id, tenantId: u.tenantId } });
    });
  }
}

@ApiTags('masters')
@Controller('masters')
export class MastersController {
  constructor(private svc: MastersService) {}

  @Get('parties') @RequirePerm('mst.party.view') parties(@CurrentUser() u: AuthUser, @Query() q: ListQuery) { return this.svc.listParties(u, q); }
  @Get('parties/:id') @RequirePerm('mst.party.view') party(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.getParty(u, id); }
  @Post('parties') @RequirePerm('mst.party.create') addParty(@CurrentUser() u: AuthUser, @Body() d: PartyDto) { return this.svc.createParty(u, d); }
  @Put('parties/:id') @RequirePerm('mst.party.edit') editParty(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdatePartyDto) { return this.svc.updateParty(u, id, d); }

  @Get('items') @RequirePerm('mst.item.view') items(@CurrentUser() u: AuthUser, @Query() q: ListQuery) { return this.svc.listItems(u, q); }
  @Get('items/:id') @RequirePerm('mst.item.view') item(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.getItem(u, id); }
  @Post('items') @RequirePerm('mst.item.create') addItem(@CurrentUser() u: AuthUser, @Body() d: ItemDto) { return this.svc.createItem(u, d); }
  @Put('items/:id') @RequirePerm('mst.item.edit') editItem(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateItemDto) { return this.svc.updateItem(u, id, d); }

  @Get('ledgers') @RequirePerm('mst.ledger.view') ledgers(@CurrentUser() u: AuthUser, @Query() q: ListQuery) { return this.svc.listLedgers(u, q); }
  @Get('ledgers/:id') @RequirePerm('mst.ledger.view') ledger(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.getLedger(u, id); }
  @Post('ledgers') @RequirePerm('mst.ledger.create') addLedger(@CurrentUser() u: AuthUser, @Body() d: LedgerDto) { return this.svc.createLedger(u, d); }
  @Put('ledgers/:id') @RequirePerm('mst.ledger.edit') editLedger(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateLedgerDto) { return this.svc.updateLedger(u, id, d); }
}

@Module({ providers: [MastersService], controllers: [MastersController] })
export class MastersModule {}
