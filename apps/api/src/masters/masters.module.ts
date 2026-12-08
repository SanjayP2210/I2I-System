import { BadRequestException, Body, Controller, Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, Min } from 'class-validator';
import { LEDGER_GROUPS, PARTY_TYPES } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, CurrentUser, RequirePerm } from '../common/auth';
import { HiddenFieldsService, stripHidden } from '../common/hidden-fields';
import { assertVersionMatched, versionBump } from '../common/versioning';

export const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

class PartyDto {
  @IsString() code: string;
  @IsString() name: string;
  @IsIn(PARTY_TYPES) type: string;
  @IsOptional() @IsString() gstin?: string;
  @IsOptional() @IsString() pan?: string;
  @IsOptional() @IsString() city?: string;
  @IsOptional() @IsString() state?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() email?: string;
  @IsOptional() @IsInt() @Min(0) creditDays?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
class ItemDto {
  @IsString() code: string;
  @IsString() name: string;
  @IsOptional() @IsString() uom?: string;
  @IsOptional() @IsString() hsn?: string;
  @IsOptional() @IsNumber() gstRate?: number;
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

class ListQuery {
  @IsOptional() @IsString() q?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) pageSize?: number;
}

@Injectable()
export class MastersService {
  constructor(private prisma: PrismaService, private audit: AuditService, private hiddenFields: HiddenFieldsService) {}

  private paging(q: ListQuery) {
    const pageSize = Math.min(q.pageSize ?? 25, 100);
    return { take: pageSize, skip: ((q.page ?? 1) - 1) * pageSize };
  }

  // ---------- Party ----------

  async listParties(u: AuthUser, q: ListQuery) {
    const where = { tenantId: u.tenantId, ...(q.q ? { OR: [{ name: { contains: q.q, mode: 'insensitive' as const } }, { code: { contains: q.q, mode: 'insensitive' as const } }, { gstin: { contains: q.q, mode: 'insensitive' as const } }] } : {}) };
    const [rows, total] = await Promise.all([
      this.prisma.party.findMany({ where, orderBy: { name: 'asc' }, ...this.paging(q) }),
      this.prisma.party.count({ where }),
    ]);
    return { rows, total };
  }

  async getParty(u: AuthUser, id: string) {
    const row = await this.prisma.party.findFirst({ where: { id, tenantId: u.tenantId } });
    if (!row) throw new NotFoundException();
    return row;
  }

  private partyData(dto: PartyDto) {
    if (dto.gstin && !GSTIN_RE.test(dto.gstin.toUpperCase())) throw new BadRequestException('Invalid GSTIN format');
    return { ...dto, gstin: dto.gstin ? dto.gstin.toUpperCase() : dto.gstin }; // null clears it
  }

  async createParty(u: AuthUser, dto: PartyDto) {
    const data = this.partyData(dto);
    const row = await this.prisma.party.create({ data: { ...data, tenantId: u.tenantId, createdBy: u.userId, updatedBy: u.userId } });
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: 'party', entityId: row.id, after: data });
    return row;
  }

  async updateParty(u: AuthUser, id: string, { rowVersion, ...dto }: UpdatePartyDto) {
    const data = this.partyData(dto);
    const before = await this.prisma.party.findFirst({ where: { id, tenantId: u.tenantId } });
    if (!before) throw new NotFoundException();
    const res = await this.prisma.party.updateMany({ where: { id, tenantId: u.tenantId, rowVersion }, data: { ...data, ...versionBump(u) } });
    assertVersionMatched(res.count);
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: 'party', entityId: id, before, after: data });
    return this.prisma.party.findFirstOrThrow({ where: { id, tenantId: u.tenantId } });
  }

  // ---------- Item (purchase rate and other role-hidden fields are removed server-side) ----------

  async listItems(u: AuthUser, q: ListQuery) {
    const where = { tenantId: u.tenantId, ...(q.q ? { OR: [{ name: { contains: q.q, mode: 'insensitive' as const } }, { code: { contains: q.q, mode: 'insensitive' as const } }] } : {}) };
    const [rows, total, hidden] = await Promise.all([
      this.prisma.item.findMany({ where, orderBy: { name: 'asc' }, ...this.paging(q) }),
      this.prisma.item.count({ where }),
      this.hiddenFields.forUser(u),
    ]);
    return { rows: rows.map((r) => stripHidden(r, hidden)), total };
  }

  async getItem(u: AuthUser, id: string) {
    const row = await this.prisma.item.findFirst({ where: { id, tenantId: u.tenantId } });
    if (!row) throw new NotFoundException();
    return stripHidden(row, await this.hiddenFields.forUser(u));
  }

  async createItem(u: AuthUser, input: ItemDto) {
    // A role may not write a field it cannot see.
    const hidden = await this.hiddenFields.forUser(u);
    const dto = stripHidden(input, hidden);
    const row = await this.prisma.item.create({ data: { ...dto, tenantId: u.tenantId, createdBy: u.userId, updatedBy: u.userId } });
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: 'item', entityId: row.id, after: dto });
    return stripHidden(row, hidden);
  }

  async updateItem(u: AuthUser, id: string, { rowVersion, ...input }: UpdateItemDto) {
    const hidden = await this.hiddenFields.forUser(u);
    const dto = stripHidden(input, hidden);
    const before = await this.prisma.item.findFirst({ where: { id, tenantId: u.tenantId } });
    if (!before) throw new NotFoundException();
    const res = await this.prisma.item.updateMany({ where: { id, tenantId: u.tenantId, rowVersion }, data: { ...dto, ...versionBump(u) } });
    assertVersionMatched(res.count);
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: 'item', entityId: id, before, after: dto });
    const row = await this.prisma.item.findFirstOrThrow({ where: { id, tenantId: u.tenantId } });
    return stripHidden(row, hidden);
  }

  // ---------- Ledger ----------

  async listLedgers(u: AuthUser, q: ListQuery) {
    const where = { tenantId: u.tenantId, ...(q.q ? { name: { contains: q.q, mode: 'insensitive' as const } } : {}) };
    const [rows, total] = await Promise.all([
      this.prisma.ledger.findMany({ where, orderBy: { name: 'asc' }, ...this.paging(q) }),
      this.prisma.ledger.count({ where }),
    ]);
    return { rows, total };
  }

  async getLedger(u: AuthUser, id: string) {
    const row = await this.prisma.ledger.findFirst({ where: { id, tenantId: u.tenantId } });
    if (!row) throw new NotFoundException();
    return row;
  }

  async createLedger(u: AuthUser, dto: LedgerDto) {
    const row = await this.prisma.ledger.create({ data: { ...dto, tenantId: u.tenantId, createdBy: u.userId, updatedBy: u.userId } });
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: 'ledger', entityId: row.id, after: dto });
    return row;
  }

  async updateLedger(u: AuthUser, id: string, { rowVersion, ...dto }: UpdateLedgerDto) {
    const before = await this.prisma.ledger.findFirst({ where: { id, tenantId: u.tenantId } });
    if (!before) throw new NotFoundException();
    const res = await this.prisma.ledger.updateMany({ where: { id, tenantId: u.tenantId, rowVersion }, data: { ...dto, ...versionBump(u) } });
    assertVersionMatched(res.count);
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: 'ledger', entityId: id, before, after: dto });
    return this.prisma.ledger.findFirstOrThrow({ where: { id, tenantId: u.tenantId } });
  }
}

@ApiTags('masters')
@Controller('masters')
export class MastersController {
  constructor(private svc: MastersService) {}

  @Get('parties') @RequirePerm('mst.party.view') parties(@CurrentUser() u: AuthUser, @Query() q: ListQuery) { return this.svc.listParties(u, q); }
  @Get('parties/:id') @RequirePerm('mst.party.view') party(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.getParty(u, id); }
  @Post('parties') @RequirePerm('mst.party.create') addParty(@CurrentUser() u: AuthUser, @Body() d: PartyDto) { return this.svc.createParty(u, d); }
  @Put('parties/:id') @RequirePerm('mst.party.edit') editParty(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() d: UpdatePartyDto) { return this.svc.updateParty(u, id, d); }

  @Get('items') @RequirePerm('mst.item.view') items(@CurrentUser() u: AuthUser, @Query() q: ListQuery) { return this.svc.listItems(u, q); }
  @Get('items/:id') @RequirePerm('mst.item.view') item(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.getItem(u, id); }
  @Post('items') @RequirePerm('mst.item.create') addItem(@CurrentUser() u: AuthUser, @Body() d: ItemDto) { return this.svc.createItem(u, d); }
  @Put('items/:id') @RequirePerm('mst.item.edit') editItem(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() d: UpdateItemDto) { return this.svc.updateItem(u, id, d); }

  @Get('ledgers') @RequirePerm('mst.ledger.view') ledgers(@CurrentUser() u: AuthUser, @Query() q: ListQuery) { return this.svc.listLedgers(u, q); }
  @Get('ledgers/:id') @RequirePerm('mst.ledger.view') ledger(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.getLedger(u, id); }
  @Post('ledgers') @RequirePerm('mst.ledger.create') addLedger(@CurrentUser() u: AuthUser, @Body() d: LedgerDto) { return this.svc.createLedger(u, d); }
  @Put('ledgers/:id') @RequirePerm('mst.ledger.edit') editLedger(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() d: UpdateLedgerDto) { return this.svc.updateLedger(u, id, d); }
}

@Module({ providers: [MastersService, AuditService, HiddenFieldsService], controllers: [MastersController] })
export class MastersModule {}
