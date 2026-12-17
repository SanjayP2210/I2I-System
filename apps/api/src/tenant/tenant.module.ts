import { BadRequestException, Body, Controller, Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { Prisma } from '@prisma/client';
import { BRANCH_CODE_RE, invalidFinancialYear } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, CurrentUser, RequirePerm } from '../common/auth';
import { listPage, ListQuery, paging } from '../common/list';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { GSTIN_RE } from '../masters/masters.module';

const upper = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value);
const blankToNull = ({ value }: { value: unknown }) => (typeof value === 'string' && !value.trim() ? null : value);

class BranchDto {
  @Transform(upper) @IsString() @Matches(BRANCH_CODE_RE, { message: 'code: 1 to 10 capital letters, digits or "-"' }) code: string;
  @IsString() @MaxLength(100) name: string;
  @IsOptional() @Transform(upper) @Transform(blankToNull) @IsString() @Matches(GSTIN_RE, { message: 'gstin must be 15 characters, e.g. 27ABCDE1234F1Z5' }) gstin?: string | null;
  /** The branch's state (state master); its GST code is kept on the branch for printing. Taken from the GSTIN when not given. */
  @IsOptional() @IsUUID() stateId?: string | null;
  @IsOptional() @Transform(blankToNull) @IsString() @MaxLength(300) address?: string | null;
  /** The main godown (3a-2): an active godown of this branch; dispatch lines start with it. */
  @IsOptional() @Transform(blankToNull) @IsUUID() godownDefaultId?: string | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
class UpdateBranchDto extends BranchDto { @IsInt() rowVersion: number; }

class FyDto {
  /** For example 2627; must match the dates (01 April to 31 March). */
  @IsString() code: string;
  @IsString() startDate: string;
  @IsString() endDate: string;
  @IsOptional() @IsBoolean() isCurrent?: boolean;
  @IsOptional() @IsBoolean() isOpen?: boolean;
}
/** Dates and code of a year never change; only whether it is current, open or active. */
class UpdateFyDto {
  @IsOptional() @IsBoolean() isCurrent?: boolean;
  @IsOptional() @IsBoolean() isOpen?: boolean;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsInt() rowVersion: number;
}

const fail = (code: string, message: string) => new BadRequestException({ code, message });

/**
 * The branch's state comes from the state master: given, it must be the company's and match the GSTIN; not given,
 * the GSTIN names it. Returns stateId and the GST state code copied for printing (null when the state has none).
 */
export async function branchState(tx: Prisma.TransactionClient, tenantId: string, gstin?: string | null, stateId?: string | null) {
  const gstCode = gstin ? gstin.slice(0, 2) : undefined;
  if (stateId) {
    const state = await tx.state.findFirst({ where: { id: stateId, tenantId }, select: { gstStateCode: true, name: true } });
    if (!state) throw new NotFoundException('State not found');
    if (gstCode && state.gstStateCode !== gstCode) throw fail('STATE_CODE_MISMATCH', `The GSTIN is registered in state ${gstCode}, not ${state.name}`);
    return { stateId, stateCode: state.gstStateCode };
  }
  if (gstCode) {
    const state = await tx.state.findFirst({ where: { tenantId, gstStateCode: gstCode }, select: { id: true } });
    if (!state) throw fail('STATE_CODE_MISMATCH', `No state with GST code ${gstCode}: check the GSTIN or add the state in Geography`);
    return { stateId: state.id, stateCode: gstCode };
  }
  return { stateId: stateId ?? null, stateCode: null };
}

const BRANCH_INCLUDE = { state: { select: { id: true, code: true, name: true, gstStateCode: true } }, godownDefault: { select: { id: true, code: true, name: true } } } as const;

/** The main godown must be an active godown of the branch itself (a new branch has none yet). */
async function mainGodown(tx: Prisma.TransactionClient, tenantId: string, branchId: string | null, godownId?: string | null) {
  if (!godownId) return;
  const g = await tx.godown.findFirst({ where: { id: godownId, tenantId } });
  if (!g) throw new NotFoundException('Godown not found');
  if (g.branchId !== branchId) throw fail('GODOWN_NOT_IN_BRANCH', `Godown ${g.code} belongs to another branch`);
  if (!g.isActive) throw fail('GODOWN_INACTIVE', `Godown ${g.code} is inactive`);
}

/** Branches of the company (sys_branch). The person who creates a branch can work in it straight away. */
@Injectable()
export class BranchesService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  async list(u: AuthUser, q: ListQuery) {
    const p = paging(q);
    const where = { tenantId: u.tenantId, ...(q.q ? { OR: [{ name: { contains: q.q, mode: 'insensitive' as const } }, { code: { contains: q.q, mode: 'insensitive' as const } }] } : {}) };
    const [items, total] = await Promise.all([
      this.prisma.branch.findMany({ where, orderBy: { code: 'asc' }, include: BRANCH_INCLUDE, take: p.take, skip: p.skip }),
      this.prisma.branch.count({ where }),
    ]);
    return listPage(items, total, p);
  }

  async get(u: AuthUser, id: string) {
    const row = await this.prisma.branch.findFirst({ where: { id, tenantId: u.tenantId }, include: BRANCH_INCLUDE });
    if (!row) throw new NotFoundException();
    return row;
  }

  create(u: AuthUser, dto: BranchDto) {
    return this.prisma.$transaction(async (tx) => {
      await mainGodown(tx, u.tenantId, null, dto.godownDefaultId);
      const data = { ...dto, ...(await branchState(tx, u.tenantId, dto.gstin, dto.stateId)) };
      const row = await tx.branch.create({ data: { ...data, tenantId: u.tenantId, createdBy: u.userId, updatedBy: u.userId }, include: BRANCH_INCLUDE });
      await tx.userBranch.create({ data: { tenantId: u.tenantId, userId: u.userId, branchId: row.id, createdBy: u.userId, updatedBy: u.userId } });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: 'branch', entityId: row.id, after: data }, tx);
      return row;
    });
  }

  update(u: AuthUser, id: string, { rowVersion, ...dto }: UpdateBranchDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.branch.findFirst({ where: { id, tenantId: u.tenantId } });
      if (!before) throw new NotFoundException();
      // The code is in the X-Branch header, in sessions and possibly in document numbers ({B}): it never changes.
      if (dto.code !== before.code) throw fail('CODE_FIXED', 'A branch code cannot be changed');
      await mainGodown(tx, u.tenantId, id, dto.godownDefaultId);
      const data = { ...dto, ...(await branchState(tx, u.tenantId, dto.gstin, dto.stateId)) };
      if (data.isActive === false && before.isActive) {
        const others = await tx.branch.count({ where: { tenantId: u.tenantId, isActive: true, id: { not: id } } });
        if (!others) throw fail('LAST_BRANCH', 'The company must keep at least one active branch');
      }
      const res = await tx.branch.updateMany({ where: { id, tenantId: u.tenantId, rowVersion }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: 'branch', entityId: id, before, after: data }, tx);
      return tx.branch.findFirstOrThrow({ where: { id, tenantId: u.tenantId }, include: BRANCH_INCLUDE });
    });
  }
}

/** Financial years of the company (sys_fy): 1 April to 31 March; one is current; a closed year takes no new documents. */
@Injectable()
export class FinancialYearsService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  async list(u: AuthUser, q: ListQuery) {
    const p = paging(q);
    const where = { tenantId: u.tenantId, ...(q.q ? { code: { contains: q.q } } : {}) };
    const [items, total] = await Promise.all([
      this.prisma.financialYear.findMany({ where, orderBy: { code: 'desc' }, take: p.take, skip: p.skip }),
      this.prisma.financialYear.count({ where }),
    ]);
    return listPage(items, total, p);
  }

  async get(u: AuthUser, id: string) {
    const row = await this.prisma.financialYear.findFirst({ where: { id, tenantId: u.tenantId } });
    if (!row) throw new NotFoundException();
    return row;
  }

  /** The current year must be open, and there is exactly one: making a year current makes the others not current. */
  private checkCurrent(isCurrent: boolean | undefined, isOpen: boolean, isActive: boolean) {
    if (isCurrent && (!isOpen || !isActive)) throw fail('FY_CLOSED', 'The current year must be open and active');
  }

  create(u: AuthUser, dto: FyDto) {
    const bad = invalidFinancialYear(dto);
    if (bad) throw fail('FY_INVALID', bad);
    this.checkCurrent(dto.isCurrent, dto.isOpen ?? true, true);
    return this.prisma.$transaction(async (tx) => {
      if (dto.isCurrent) await tx.financialYear.updateMany({ where: { tenantId: u.tenantId, isCurrent: true }, data: { isCurrent: false, ...versionBump(u) } });
      const row = await tx.financialYear.create({
        data: {
          tenantId: u.tenantId, code: dto.code, startDate: new Date(dto.startDate), endDate: new Date(dto.endDate),
          isCurrent: dto.isCurrent ?? false, isOpen: dto.isOpen ?? true, createdBy: u.userId, updatedBy: u.userId,
        },
      });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: 'fy', entityId: row.id, after: dto }, tx);
      return row;
    });
  }

  update(u: AuthUser, id: string, { rowVersion, ...dto }: UpdateFyDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.financialYear.findFirst({ where: { id, tenantId: u.tenantId } });
      if (!before) throw new NotFoundException();
      const isCurrent = dto.isCurrent ?? before.isCurrent;
      const isOpen = dto.isOpen ?? before.isOpen;
      const isActive = dto.isActive ?? before.isActive;
      if (before.closeState !== 'OPEN' && (isOpen !== before.isOpen || isActive !== before.isActive)) throw fail('YEAR_CLOSED', 'This year was closed on the Year-end Closing page: re-open it there, with a reason');
      this.checkCurrent(isCurrent, isOpen, isActive);
      if (before.isCurrent && dto.isCurrent === false) throw fail('FY_CURRENT_REQUIRED', 'Make another year current instead');
      if (dto.isCurrent && !before.isCurrent) {
        await tx.financialYear.updateMany({ where: { tenantId: u.tenantId, isCurrent: true, id: { not: id } }, data: { isCurrent: false, ...versionBump(u) } });
      }
      const res = await tx.financialYear.updateMany({ where: { id, tenantId: u.tenantId, rowVersion }, data: { isCurrent, isOpen, isActive, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: 'fy', entityId: id, before, after: dto }, tx);
      return tx.financialYear.findFirstOrThrow({ where: { id, tenantId: u.tenantId } });
    });
  }
}

@ApiTags('branches')
@Controller('branches')
export class BranchesController {
  constructor(private svc: BranchesService) {}
  @Get() @RequirePerm('sys.branch.view') list(@CurrentUser() u: AuthUser, @Query() q: ListQuery) { return this.svc.list(u, q); }
  @Get(':id') @RequirePerm('sys.branch.view') get(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, id); }
  @Post() @RequirePerm('sys.branch.create') create(@CurrentUser() u: AuthUser, @Body() d: BranchDto) { return this.svc.create(u, d); }
  @Put(':id') @RequirePerm('sys.branch.edit') update(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateBranchDto) { return this.svc.update(u, id, d); }
}

@ApiTags('financial-years')
@Controller('financial-years')
export class FinancialYearsController {
  constructor(private svc: FinancialYearsService) {}
  @Get() @RequirePerm('sys.fy.view') list(@CurrentUser() u: AuthUser, @Query() q: ListQuery) { return this.svc.list(u, q); }
  @Get(':id') @RequirePerm('sys.fy.view') get(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, id); }
  @Post() @RequirePerm('sys.fy.create') create(@CurrentUser() u: AuthUser, @Body() d: FyDto) { return this.svc.create(u, d); }
  @Put(':id') @RequirePerm('sys.fy.edit') update(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateFyDto) { return this.svc.update(u, id, d); }
}

/** TenantModule (04_MODULES_AND_EVENTS): branches and financial years. Settings stay in SettingsModule. */
@Module({ providers: [BranchesService, FinancialYearsService], controllers: [BranchesController, FinancialYearsController] })
export class TenantModule {}
