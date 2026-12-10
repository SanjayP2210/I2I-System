import {
  Body, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query, Type, ValidationPipe,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, CurrentUser, RequirePerm } from '../common/auth';
import { validationFailed } from '../common/errors';
import { listPage, paging } from '../common/list';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { ExportColumn, exportList, SavedFilterDto, SavedFiltersService } from '../common/list-tools';

type Tx = Prisma.TransactionClient;
type Row = Record<string, unknown> & { id: string };

/**
 * One simple master (03_DATABASE): rows of one company, unique codes, deactivated rather than deleted, saved with
 * rowVersion (409 when stale) and audited in the same transaction. Party, Item and Ledger follow the same rules by
 * hand; these masters share this code.
 */
export interface MasterConfig {
  /** Prisma delegate, e.g. 'state'. */
  model: string;
  /** Audit entity name. */
  entity: string;
  /** Fields matched by ?q= (case-insensitive contains). */
  search: string[];
  orderBy: Record<string, 'asc' | 'desc'>;
  include?: Record<string, unknown>;
  /** Extra list filters from the query string, e.g. ?stateId= (validated by the query DTO). */
  filters?: (q: Record<string, unknown>) => Record<string, unknown>;
  /**
   * Checks a create or update and returns the row data: references must belong to the company (404), business rules
   * throw 400 with a code. `before` is set on update.
   */
  prepare?: (tx: Tx, tenantId: string, dto: Record<string, unknown>, before?: Row) => Promise<Record<string, unknown>>;
  /** Runs after the row is written, in the same transaction (child rows such as an HSN code's dated rates). */
  afterSave?: (tx: Tx, u: AuthUser, row: Row, dto: Record<string, unknown>, before?: Row) => Promise<void>;
}

export class MasterService {
  constructor(private prisma: PrismaService, readonly audit: AuditService, readonly cfg: MasterConfig) {}

  private table(db: Tx | PrismaService) {
    return (db as unknown as Record<string, any>)[this.cfg.model];
  }

  private where(u: AuthUser, q: Record<string, unknown>) {
    const text = typeof q.q === 'string' && q.q ? q.q : undefined;
    return {
      tenantId: u.tenantId,
      ...(this.cfg.filters?.(q) ?? {}),
      ...(q.isActive === 'true' || q.isActive === 'false' ? { isActive: q.isActive === 'true' } : {}),
      ...(text ? { OR: this.cfg.search.map((f) => ({ [f]: { contains: text, mode: 'insensitive' } })) } : {}),
    };
  }

  /** Rows for an export: the list's filters, no paging. */
  rows(u: AuthUser, q: Record<string, unknown>, take: number): Promise<Row[]> {
    return this.table(this.prisma).findMany({ where: this.where(u, q), orderBy: this.cfg.orderBy, include: this.cfg.include, take });
  }

  /**
   * Export columns of a simple master: its own fields in table order, a linked master by its name, without ids and
   * the standard columns.
   */
  exportColumns(rows: Row[]): ExportColumn[] {
    const skip = new Set(['id', 'tenantId', 'createdAt', 'createdBy', 'updatedAt', 'updatedBy', 'rowVersion']);
    const keys = Object.keys(rows[0] ?? {}).filter((k) => !skip.has(k) && !k.endsWith('Id') && !Array.isArray(rows[0][k]));
    const header = (k: string) => k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
    return keys.map((k) => ({ header: header(k), field: k, ...(k === 'isActive' ? { value: (r: Row) => (r.isActive ? 'Yes' : 'No') } : {}) }));
  }

  async list(u: AuthUser, q: Record<string, unknown>) {
    const p = paging(q as { page?: number; pageSize?: number });
    const where = this.where(u, q);
    const [items, total] = await Promise.all([
      this.table(this.prisma).findMany({ where, orderBy: this.cfg.orderBy, include: this.cfg.include, take: p.take, skip: p.skip }),
      this.table(this.prisma).count({ where }),
    ]);
    return listPage(items, total, p);
  }

  async get(u: AuthUser, id: string) {
    const row = await this.table(this.prisma).findFirst({ where: { id, tenantId: u.tenantId }, include: this.cfg.include });
    if (!row) throw new NotFoundException();
    return row;
  }

  create(u: AuthUser, dto: Record<string, unknown>) {
    return this.prisma.$transaction(async (tx) => {
      const data = this.cfg.prepare ? await this.cfg.prepare(tx, u.tenantId, dto) : dto;
      let row: Row = await this.table(tx).create({ data: { ...data, tenantId: u.tenantId, createdBy: u.userId, updatedBy: u.userId }, include: this.cfg.include });
      if (this.cfg.afterSave) {
        await this.cfg.afterSave(tx, u, row, dto);
        row = await this.table(tx).findFirstOrThrow({ where: { id: row.id }, include: this.cfg.include });
      }
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: this.cfg.entity, entityId: row.id, after: data }, tx);
      return row;
    });
  }

  update(u: AuthUser, id: string, { rowVersion, ...dto }: Record<string, unknown> & { rowVersion: number }) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.table(tx).findFirst({ where: { id, tenantId: u.tenantId } });
      if (!before) throw new NotFoundException();
      const data = this.cfg.prepare ? await this.cfg.prepare(tx, u.tenantId, dto, before) : dto;
      const res = await this.table(tx).updateMany({ where: { id, tenantId: u.tenantId, rowVersion }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      if (this.cfg.afterSave) await this.cfg.afterSave(tx, u, { ...before, ...data, id }, dto, before);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: this.cfg.entity, entityId: id, before, after: data }, tx);
      return this.table(tx).findFirstOrThrow({ where: { id, tenantId: u.tenantId }, include: this.cfg.include });
    });
  }
}

/** Validates a body or query against a DTO class (the global pipe cannot: the parameter type here is generic). */
const pipeFor = (type: Type) => new ValidationPipe({ whitelist: true, transform: true, expectedType: type, exceptionFactory: validationFailed });

/**
 * Controller for a simple master at /masters/<path>, guarded by <permission>.view / .create / .edit.
 * GET list (envelope), GET :id, POST, PUT :id (rowVersion). No delete: masters are deactivated (02 rule 5).
 */
export function masterController(path: string, permission: string, token: string, dtos: { create: Type; update: Type; query: Type }) {
  @ApiTags('masters')
  @Controller(`masters/${path}`)
  class MasterController {
    constructor(@Inject(token) readonly svc: MasterService, readonly filters: SavedFiltersService) {}

    // Export and saved filters come before :id, so 'export' is not read as an id.
    @Get('export') @RequirePerm(`${permission}.export`)
    export(@CurrentUser() u: AuthUser, @Query(pipeFor(dtos.query)) q: Record<string, unknown>) {
      return exportList<Row>(this.svc.audit, u, path, (rows) => this.svc.exportColumns(rows), (take) => this.svc.rows(u, q, take), q);
    }

    @Get('saved-filters') @RequirePerm(`${permission}.view`)
    savedFilters(@CurrentUser() u: AuthUser) { return this.filters.list(u, path); }

    @Post('saved-filters') @RequirePerm(`${permission}.view`)
    saveFilter(@CurrentUser() u: AuthUser, @Body(pipeFor(SavedFilterDto)) d: SavedFilterDto) { return this.filters.save(u, path, d); }

    @Delete('saved-filters/:id') @RequirePerm(`${permission}.view`)
    deleteFilter(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.filters.remove(u, path, id); }

    @Get() @RequirePerm(`${permission}.view`)
    list(@CurrentUser() u: AuthUser, @Query(pipeFor(dtos.query)) q: Record<string, unknown>) { return this.svc.list(u, q); }

    @Get(':id') @RequirePerm(`${permission}.view`)
    get(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, id); }

    @Post() @RequirePerm(`${permission}.create`)
    create(@CurrentUser() u: AuthUser, @Body(pipeFor(dtos.create)) d: Record<string, unknown>) { return this.svc.create(u, d); }

    @Put(':id') @RequirePerm(`${permission}.edit`)
    update(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(pipeFor(dtos.update)) d: Record<string, unknown> & { rowVersion: number }) {
      return this.svc.update(u, id, d);
    }
  }
  Object.defineProperty(MasterController, 'name', { value: `Masters_${path.replace(/-/g, '_')}_Controller` });
  return MasterController;
}

/** Provider for a master's service, by token. */
export const masterProvider = (token: string, cfg: MasterConfig) => ({
  provide: token,
  useFactory: (prisma: PrismaService, audit: AuditService) => new MasterService(prisma, audit, cfg),
  inject: [PrismaService, AuditService],
});
