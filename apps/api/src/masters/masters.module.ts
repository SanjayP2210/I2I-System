import { BadRequestException, Body, Controller, Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, Min } from 'class-validator';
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
      this.prisma.party.findMany({ where, orderBy: { name: 'asc' }, take: p.take, skip: p.skip }),
      this.prisma.party.count({ where }),
    ]);
    return listPage(items, total, p);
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

  createParty(u: AuthUser, dto: PartyDto) {
    const data = this.partyData(dto);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.party.create({ data: { ...data, tenantId: u.tenantId, createdBy: u.userId, updatedBy: u.userId } });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: 'party', entityId: row.id, after: data }, tx);
      return row;
    });
  }

  updateParty(u: AuthUser, id: string, { rowVersion, ...dto }: UpdatePartyDto) {
    const data = this.partyData(dto);
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.party.findFirst({ where: { id, tenantId: u.tenantId } });
      if (!before) throw new NotFoundException();
      const res = await tx.party.updateMany({ where: { id, tenantId: u.tenantId, rowVersion }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: 'party', entityId: id, before, after: data }, tx);
      return tx.party.findFirstOrThrow({ where: { id, tenantId: u.tenantId } });
    });
  }

  // ---------- Item ----------

  async listItems(u: AuthUser, q: ListQuery) {
    const p = paging(q);
    const where = { tenantId: u.tenantId, ...(q.q ? { OR: [{ name: { contains: q.q, mode: 'insensitive' as const } }, { code: { contains: q.q, mode: 'insensitive' as const } }] } : {}) };
    const [items, total] = await Promise.all([
      this.prisma.item.findMany({ where, orderBy: { name: 'asc' }, take: p.take, skip: p.skip }),
      this.prisma.item.count({ where }),
    ]);
    return listPage(items, total, p);
  }

  async getItem(u: AuthUser, id: string) {
    const row = await this.prisma.item.findFirst({ where: { id, tenantId: u.tenantId } });
    if (!row) throw new NotFoundException();
    return row;
  }

  createItem(u: AuthUser, dto: ItemDto) {
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.item.create({ data: { ...dto, tenantId: u.tenantId, createdBy: u.userId, updatedBy: u.userId } });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: 'item', entityId: row.id, after: dto }, tx);
      return row;
    });
  }

  updateItem(u: AuthUser, id: string, { rowVersion, ...dto }: UpdateItemDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.item.findFirst({ where: { id, tenantId: u.tenantId } });
      if (!before) throw new NotFoundException();
      const res = await tx.item.updateMany({ where: { id, tenantId: u.tenantId, rowVersion }, data: { ...dto, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: 'item', entityId: id, before, after: dto }, tx);
      return tx.item.findFirstOrThrow({ where: { id, tenantId: u.tenantId } });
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
