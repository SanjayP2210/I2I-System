import { BadRequestException, Body, Controller, Get, Global, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';
import { NumberSeries } from '@prisma/client';
import {
  DEFAULT_SERIES, formatDocNo, invalidSeriesPattern, isInvoiceSeries, patternPadding, patternPrefix, RestartRule, SERIES_LABELS, withPadding,
} from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, CurrentUser, RequirePerm } from '../common/auth';
import { listPage, ListQuery, paging } from '../common/list';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { earlierSeries, NumberingService, seriesStart } from './numbering.service';

class SeriesListQuery extends ListQuery {
  /** The year to show; default: the year of the request (X-FY), else the company's current year. */
  @IsOptional() @IsString() fyCode?: string;
  @IsOptional() @IsString() docType?: string;
  @IsOptional() @IsUUID() branchId?: string;
}

/** Pattern as the page edits it: the running number is a bare {N}; padding is its width. */
class SeriesFormDto {
  @IsString() pattern: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(9) padding: number;
  @IsIn(['FY', 'CONTINUE']) restartRule: RestartRule;
  /** The first number to issue; only while the series has issued none (e.g. to carry on from a legacy system). */
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(99999999) startNo?: number;
}
class CreateSeriesDto extends SeriesFormDto {
  @IsString() docType: string;
  @IsString() fyCode: string;
  /** For an invoice series, any branch on the GSTIN: the series is the GSTIN's (01_DECISIONS #36). */
  @IsUUID() branchId: string;
}
class UpdateSeriesDto extends SeriesFormDto { @IsInt() rowVersion: number; }

const fail = (code: string, message: string, field?: string) =>
  new BadRequestException({ code, message, ...(field ? { fieldErrors: [{ field, message }] } : {}) });

type BranchRow = { id: string; code: string; gstin: string | null };
type Ctx = { tenantCode: string; settings: { numberPatterns?: Record<string, string> } | null; fyCode: string; fyStart: Date; branches: BranchRow[] };

/** One line of the Number Series page: a stored series, or one not yet used (id null) as it would start. */
export interface SeriesView {
  id: string | null; docType: string; label: string; fyCode: string;
  scope: 'BRANCH' | 'GSTIN'; branchId: string; gstin: string | null; branchCodes: string[];
  pattern: string; prefix: string; padding: number; restartRule: RestartRule;
  nextNo: number; issued: number; lastNumber: string | null; nextNumber: string; locked: boolean;
  tenantCode: string; rowVersion: number | null;
}

/** Number Series page (07 /admin/numbering): the series of every document type, per branch or GSTIN, per year. */
@Injectable()
export class SeriesService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  private async ctx(u: AuthUser, fyCode?: string): Promise<Ctx> {
    const [tenant, fy, branches] = await Promise.all([
      this.prisma.tenant.findUniqueOrThrow({ where: { id: u.tenantId }, select: { code: true, settings: true } }),
      this.prisma.financialYear.findFirst({
        where: { tenantId: u.tenantId, isActive: true, ...(fyCode ?? u.fy?.code ? { code: fyCode ?? u.fy!.code } : { isCurrent: true }) },
        select: { code: true, startDate: true },
      }),
      this.prisma.branch.findMany({ where: { tenantId: u.tenantId, isActive: true }, orderBy: { code: 'asc' }, select: { id: true, code: true, gstin: true } }),
    ]);
    if (!fy) throw new NotFoundException({ code: 'FY_NOT_FOUND', message: `Unknown financial year ${fyCode ?? ''}`.trim() });
    return { tenantCode: tenant.code, settings: tenant.settings as Ctx['settings'], fyCode: fy.code, fyStart: fy.startDate, branches };
  }

  private view(c: Ctx, docType: string, scope: { branch: BranchRow; gstin: string | null; branchCodes: string[] }, row: NumberSeries | undefined, earlier: NumberSeries[]): SeriesView {
    const start = row ?? seriesStart(docType, c.settings, earlier)!;
    const fmt = (no: number) => formatDocNo(start.pattern, { tenant: c.tenantCode, branch: scope.branch.code, fy: c.fyCode, no });
    const issued = row ? row.nextNo - row.startNo : 0;
    return {
      id: row?.id ?? null, docType, label: SERIES_LABELS[docType] ?? docType, fyCode: c.fyCode,
      scope: scope.gstin ? 'GSTIN' : 'BRANCH', branchId: scope.branch.id, gstin: scope.gstin, branchCodes: scope.branchCodes,
      pattern: start.pattern, prefix: patternPrefix(start.pattern), padding: patternPadding(start.pattern), restartRule: start.restartRule as RestartRule,
      nextNo: start.nextNo, issued, lastNumber: issued ? fmt(row!.nextNo - 1) : null, nextNumber: fmt(start.nextNo), locked: issued > 0,
      tenantCode: c.tenantCode, rowVersion: row?.rowVersion ?? null,
    };
  }

  /** Every series of the year: one per branch, and for invoices one per GSTIN (branches on it listed). */
  private async build(u: AuthUser, c: Ctx, f: { docType?: string; branchId?: string; q?: string }): Promise<SeriesView[]> {
    const [rows, earlier] = await Promise.all([
      this.prisma.numberSeries.findMany({ where: { tenantId: u.tenantId, fyCode: c.fyCode } }),
      earlierSeries(this.prisma, u.tenantId, c.fyStart, {}),
    ]);
    const q = f.q?.trim().toLowerCase();
    const out: SeriesView[] = [];
    for (const docType of Object.keys(DEFAULT_SERIES)) {
      if (f.docType && f.docType !== docType) continue;
      if (q && !docType.toLowerCase().includes(q) && !(SERIES_LABELS[docType] ?? '').toLowerCase().includes(q)) continue;
      if (isInvoiceSeries(docType)) {
        const gstins = [...new Set(c.branches.filter((b) => b.gstin).map((b) => b.gstin!.toUpperCase()))];
        for (const gstin of gstins) {
          const on = c.branches.filter((b) => b.gstin?.toUpperCase() === gstin);
          if (f.branchId && !on.some((b) => b.id === f.branchId)) continue;
          const match = (r: NumberSeries) => r.docType === docType && r.gstin === gstin;
          out.push(this.view(c, docType, { branch: on[0], gstin, branchCodes: on.map((b) => b.code) }, rows.find(match), earlier.filter(match)));
        }
      } else {
        for (const b of c.branches) {
          if (f.branchId && b.id !== f.branchId) continue;
          const match = (r: NumberSeries) => r.docType === docType && r.branchId === b.id;
          out.push(this.view(c, docType, { branch: b, gstin: null, branchCodes: [b.code] }, rows.find(match), earlier.filter(match)));
        }
      }
    }
    return out;
  }

  async list(u: AuthUser, q: SeriesListQuery) {
    const p = paging(q);
    const all = await this.build(u, await this.ctx(u, q.fyCode), q);
    return listPage(all.slice(p.skip, p.skip + p.take), all.length, p);
  }

  async get(u: AuthUser, id: string) {
    const row = await this.prisma.numberSeries.findFirst({ where: { id, tenantId: u.tenantId } });
    if (!row) throw new NotFoundException();
    const c = await this.ctx(u, row.fyCode);
    const branchId = row.branchId ?? c.branches.find((b) => b.gstin?.toUpperCase() === row.gstin)?.id;
    const found = branchId && (await this.build(u, c, { docType: row.docType, branchId })).find((v) => v.id === id);
    if (!found) throw new NotFoundException({ code: 'NOT_FOUND', message: 'This series has no active branch' });
    return found;
  }

  /** The pattern to store, checked: one bare {N}, then the rules of invalidSeriesPattern. */
  private pattern(docType: string, dto: SeriesFormDto, c: Ctx): string {
    const prefix = dto.pattern.trim();
    if ((prefix.match(/\{N\}/g) ?? []).length !== 1 || /\{N:/.test(prefix)) {
      throw fail('PATTERN_INVALID', 'Put the running number in the pattern once, as {N}; set its width in Padding', 'pattern');
    }
    const pattern = withPadding(prefix, dto.padding);
    const longestBranch = c.branches.reduce((m, b) => (b.code.length > m.length ? b.code : m), '');
    const bad = invalidSeriesPattern(docType, pattern, c.tenantCode, longestBranch, dto.restartRule);
    if (bad) throw fail('PATTERN_INVALID', bad, 'pattern');
    return pattern;
  }

  async create(u: AuthUser, dto: CreateSeriesDto) {
    if (!DEFAULT_SERIES[dto.docType]) throw fail('DOC_TYPE_UNKNOWN', `Unknown document type ${dto.docType}`, 'docType');
    const c = await this.ctx(u, dto.fyCode);
    const branch = c.branches.find((b) => b.id === dto.branchId);
    if (!branch) throw fail('BRANCH_NOT_FOUND', 'Unknown or inactive branch', 'branchId');
    let scope: { branchId: string } | { gstin: string } = { branchId: branch.id };
    if (isInvoiceSeries(dto.docType)) {
      if (!branch.gstin) throw fail('GSTIN_REQUIRED', `Branch ${branch.code} has no GSTIN: invoice series run per GSTIN`, 'branchId');
      scope = { gstin: branch.gstin.toUpperCase() };
    }
    const pattern = this.pattern(dto.docType, dto, c);
    const start = seriesStart(dto.docType, c.settings, await earlierSeries(this.prisma, u.tenantId, c.fyStart, { docType: dto.docType, ...scope }))!;
    const first = dto.startNo ?? start.nextNo;
    const data = { docType: dto.docType, fyCode: c.fyCode, ...scope, pattern, restartRule: dto.restartRule, startNo: first, nextNo: first };
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.numberSeries.create({ data: { ...data, tenantId: u.tenantId, createdBy: u.userId, updatedBy: u.userId } });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: 'number_series', entityId: created.id, after: data }, tx);
      return created;
    });
    return this.get(u, row.id);
  }

  /**
   * Once a series has issued a number, its pattern, padding and next number are fixed for the year: a change would
   * break the gap-free run (the numbers issued and the next ones would no longer read as one series). The restart
   * rule may change: it only decides how next year's series starts.
   */
  async update(u: AuthUser, id: string, { rowVersion, ...dto }: UpdateSeriesDto) {
    const before = await this.prisma.numberSeries.findFirst({ where: { id, tenantId: u.tenantId } });
    if (!before) throw new NotFoundException();
    const c = await this.ctx(u, before.fyCode);
    const pattern = this.pattern(before.docType, dto, c);
    const nextNo = dto.startNo ?? before.nextNo;
    const locksChange = pattern !== before.pattern || nextNo !== before.nextNo;
    const inUse = (row: NumberSeries) => {
      const issued = row.nextNo - row.startNo;
      const branch = c.branches.find((b) => b.id === row.branchId)?.code ?? '';
      const last = formatDocNo(row.pattern, { tenant: c.tenantCode, branch, fy: c.fyCode, no: row.nextNo - 1 });
      return fail('SERIES_IN_USE', `This series has already issued ${issued} number${issued === 1 ? '' : 's'} (last ${last}). `
        + 'Its pattern, padding and next number cannot change now without breaking gap-free numbering. '
        + 'Set the new pattern on next year\'s series instead.');
    };
    const issued = (row: NumberSeries) => row.nextNo > row.startNo;
    if (locksChange && issued(before)) throw inUse(before);
    const data = { pattern, restartRule: dto.restartRule, startNo: locksChange ? nextNo : before.startNo, nextNo };
    await this.prisma.$transaction(async (tx) => {
      // next_no in the condition: a number issued since we read the row makes this update miss instead of re-patterning.
      const res = await tx.numberSeries.updateMany({
        where: { id, tenantId: u.tenantId, rowVersion, ...(locksChange ? { nextNo: before.nextNo } : {}) },
        data: { ...data, ...versionBump(u) },
      });
      if (!res.count && locksChange) {
        const now = await tx.numberSeries.findFirstOrThrow({ where: { id, tenantId: u.tenantId } });
        if (issued(now) && now.rowVersion === rowVersion) throw inUse(now);
      }
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: 'number_series', entityId: id, before, after: data }, tx);
    });
    return this.get(u, id);
  }
}

@ApiTags('numbering')
@Controller('numbering/series')
export class SeriesController {
  constructor(private svc: SeriesService) {}
  @Get() @RequirePerm('sys.numbering.view') list(@CurrentUser() u: AuthUser, @Query() q: SeriesListQuery) { return this.svc.list(u, q); }
  @Get(':id') @RequirePerm('sys.numbering.view') get(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, id); }
  @Post() @RequirePerm('sys.numbering.create') create(@CurrentUser() u: AuthUser, @Body() d: CreateSeriesDto) { return this.svc.create(u, d); }
  @Put(':id') @RequirePerm('sys.numbering.edit') update(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateSeriesDto) { return this.svc.update(u, id, d); }
}

/** NumberingModule (04_MODULES_AND_EVENTS): the numbering service every document uses, and the Number Series page. */
@Global()
@Module({ providers: [NumberingService, SeriesService], controllers: [SeriesController], exports: [NumberingService] })
export class NumberingModule {}

