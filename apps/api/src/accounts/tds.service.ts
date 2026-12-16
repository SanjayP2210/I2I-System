import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { TDS_SECTION_DOC, tdsSectionOn, tdsSectionRefusal } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser } from '../common/auth';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, paging } from '../common/list';
import { ExportColumn } from '../common/list-tools';
import { day, fail, num, ymd } from './posting.service';
import type { EndTdsSectionDto, TdsSectionDto, TdsSectionListQuery } from './payables.dto';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
const DOC = TDS_SECTION_DOC.docType;

/**
 * TDS Sections (12 Accounts 5.2, 03 acc_tds_section): a section code with its rate in force for a period. Every row is
 * approved by another user before bills and payments may use it (maker-checker). A rate change is a new row starting
 * later; the old row is ended first (no two rows of a code overlap). Company-wide master; rowVersion; audited.
 */
@Injectable()
export class TdsService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  private shape<T extends { effectiveFrom: Date; effectiveTo: Date | null }>(r: T) {
    return { ...r, effectiveFrom: ymd(r.effectiveFrom), effectiveTo: r.effectiveTo ? ymd(r.effectiveTo) : null };
  }

  private listWhere(u: AuthUser, q: TdsSectionListQuery): Prisma.TdsSectionWhereInput {
    const text = q.q?.trim();
    return {
      tenantId: u.tenantId,
      ...(q.approvalStatus ? { approvalStatus: q.approvalStatus } : {}),
      ...(q.on ? { approvalStatus: 'APPROVED', isActive: true, effectiveFrom: { lte: day(q.on) }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: day(q.on) } }] } : {}),
      ...(text ? { AND: [{ OR: [{ code: { contains: text, mode: 'insensitive' } }, { name: { contains: text, mode: 'insensitive' } }] }] } : {}),
    };
  }

  async list(u: AuthUser, q: TdsSectionListQuery) {
    const p = paging(q);
    const where = this.listWhere(u, q);
    const [items, total] = await Promise.all([
      this.prisma.tdsSection.findMany({ where, orderBy: [{ code: 'asc' }, { effectiveFrom: 'desc' }], take: p.take, skip: p.skip }),
      this.prisma.tdsSection.count({ where }),
    ]);
    return listPage(items.map((r) => this.shape(r)), total, p);
  }

  readonly exportColumns: ExportColumn<ReturnType<TdsService['shape']> & Record<string, any>>[] = [
    { header: 'Section', field: 'code' }, { header: 'Name', field: 'name' }, { header: 'Rate %', field: 'ratePct' }, { header: 'On basic amount', field: 'onBasic', value: (r) => (r.onBasic ? 'Yes' : 'No') },
    { header: 'From', field: 'effectiveFrom' }, { header: 'To', field: 'effectiveTo', value: (r) => r.effectiveTo ?? '' }, { header: 'Status', field: 'approvalStatus' },
  ];
  async exportRows(u: AuthUser, q: TdsSectionListQuery, take: number) {
    return (await this.prisma.tdsSection.findMany({ where: this.listWhere(u, q), orderBy: [{ code: 'asc' }, { effectiveFrom: 'desc' }], take })).map((r) => this.shape(r));
  }

  private async load(db: Db, u: AuthUser, id: string) {
    const r = await db.tdsSection.findFirst({ where: { id, tenantId: u.tenantId } });
    if (!r) throw new NotFoundException('TDS section not found');
    return r;
  }

  async get(u: AuthUser, id: string) { return this.shape(await this.load(this.prisma, u, id)); }

  /** The other live rows of the code, for the overlap check (rejected rows never come into force). */
  private async others(tx: Tx, tenantId: string, code: string) {
    const rows = await tx.tdsSection.findMany({ where: { tenantId, code, approvalStatus: { not: 'REJECTED' }, isActive: true } });
    return rows.map((r) => ({ id: r.id, code: r.code, ratePct: num(r.ratePct), effectiveFrom: ymd(r.effectiveFrom), effectiveTo: r.effectiveTo ? ymd(r.effectiveTo) : null }));
  }

  private async check(tx: Tx, tenantId: string, dto: TdsSectionDto, id?: string) {
    const code = dto.code.trim().toUpperCase();
    const row = { id, code, ratePct: dto.ratePct, effectiveFrom: dto.effectiveFrom.slice(0, 10), effectiveTo: dto.effectiveTo?.slice(0, 10) ?? null };
    const why = tdsSectionRefusal(row, await this.others(tx, tenantId, code));
    if (why) throw fail(why.code, why.message, why.field);
    return {
      code, name: dto.name.trim(), ratePct: dto.ratePct, onBasic: dto.onBasic ?? true, effectiveFrom: day(row.effectiveFrom), effectiveTo: row.effectiveTo ? day(row.effectiveTo) : null,
      approvalStatus: dto.draft ? 'DRAFT' : 'SUBMITTED', enteredBy: undefined as string | undefined,
    };
  }

  async create(u: AuthUser, dto: TdsSectionDto) {
    return this.prisma.$transaction(async (tx) => {
      const data = { ...(await this.check(tx, u.tenantId, dto)), enteredBy: u.userId };
      const row = await tx.tdsSection.create({ data: { ...data, tenantId: u.tenantId, createdBy: u.userId, updatedBy: u.userId } });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: DOC, entityId: row.id, after: data }, tx);
      return this.shape(row);
    });
  }

  /** A draft or rejected row is changed (and submitted again unless kept as a draft). */
  async update(u: AuthUser, id: string, { rowVersion, ...dto }: TdsSectionDto & { rowVersion: number }) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, id);
      if (before.approvalStatus !== 'DRAFT' && before.approvalStatus !== 'REJECTED') throw fail('INVALID_STATUS', 'Only a draft or rejected TDS rate is changed: end an approved rate and add a new one');
      const data = { ...(await this.check(tx, u.tenantId, dto, id)), enteredBy: u.userId, approvedBy: null, approvedAt: null, rejectReason: null };
      const res = await tx.tdsSection.updateMany({ where: { id, tenantId: u.tenantId, rowVersion }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: DOC, entityId: id, before, after: data }, tx);
      return this.shape(await this.load(tx, u, id));
    });
  }

  /** Approve or reject a submitted row: another user than its maker (MAKER_CHECKER). */
  async decide(u: AuthUser, id: string, approve: boolean, dto: { rowVersion: number; reason?: string }) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, id);
      if (before.approvalStatus !== 'SUBMITTED') throw fail('INVALID_STATUS', 'Only a TDS rate waiting for approval is approved or rejected');
      if (before.enteredBy === u.userId) {
        const verb = approve ? 'approve' : 'reject';
        await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: approve ? 'APPROVE_REFUSED' : 'REJECT_REFUSED', entity: DOC, entityId: id, reason: `maker cannot ${verb} own entry` });
        throw new ForbiddenException({ code: 'MAKER_CHECKER', message: `You entered this TDS rate, so another user must ${verb} it` });
      }
      const reason = dto.reason?.trim() || null;
      if (!approve && !reason) throw fail('REASON_REQUIRED', 'Give a reason to reject the TDS rate', 'reason');
      const data = approve ? { approvalStatus: 'APPROVED', approvedBy: u.userId, approvedAt: new Date(), rejectReason: null } : { approvalStatus: 'REJECTED', approvedBy: u.userId, approvedAt: new Date(), rejectReason: reason };
      const res = await tx.tdsSection.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: approve ? 'APPROVE' : 'REJECT', entity: DOC, entityId: id, before: { approvalStatus: before.approvalStatus }, after: data, reason: reason ?? undefined }, tx);
      return this.shape(await this.load(tx, u, id));
    });
  }

  /** Ends an approved rate on a date (a new rate is then added from the next day). */
  async end(u: AuthUser, id: string, dto: EndTdsSectionDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, id);
      if (before.approvalStatus !== 'APPROVED') throw fail('INVALID_STATUS', 'Only an approved TDS rate is ended');
      if (dto.effectiveTo.slice(0, 10) < ymd(before.effectiveFrom)) throw fail('INVALID_DATES', 'The end date must be on or after the start date', 'effectiveTo');
      const res = await tx.tdsSection.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion }, data: { effectiveTo: day(dto.effectiveTo), ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: DOC, entityId: id, before: { effectiveTo: before.effectiveTo }, after: { effectiveTo: dto.effectiveTo }, reason: 'Rate ended' }, tx);
      return this.shape(await this.load(tx, u, id));
    });
  }

  /**
   * The approved rate in force on a date for a section (given by any of its rows: the party's, or the one chosen):
   * TDS_NOT_IN_FORCE when the code has no approved row covering the date.
   */
  async inForce(db: Db, tenantId: string, sectionId: string, on: Date) {
    const any = await db.tdsSection.findFirst({ where: { id: sectionId, tenantId } });
    if (!any) throw new NotFoundException('TDS section not found');
    const rows = await db.tdsSection.findMany({ where: { tenantId, code: any.code, approvalStatus: 'APPROVED', isActive: true } });
    const hit = tdsSectionOn(rows.map((r) => ({ ...r, ratePct: num(r.ratePct), effectiveFrom: ymd(r.effectiveFrom), effectiveTo: r.effectiveTo ? ymd(r.effectiveTo) : null })), any.code, ymd(on));
    if (!hit) throw fail('TDS_NOT_IN_FORCE', `TDS section ${any.code} has no approved rate in force on ${ymd(on)}`, 'tdsSectionId');
    return hit;
  }
}
