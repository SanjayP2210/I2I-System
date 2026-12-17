import { Injectable, NotFoundException, StreamableFile } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  challanTotal, TDS_CHALLAN_DOC, tdsChallanRefusal, TdsChallanRef, tds26q, TdsQuarter, tdsQuarterWindow, tdsReturn, tdsReturnSettingsOf, TdsReturnRow, TdsReturnSection, TdsReturnSettings,
} from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, paging } from '../common/list';
import { ExportColumn, ExportSheet } from '../common/list-tools';
import { day, fail, num, ymd } from './posting.service';
import { PayablesReportService } from './payables-reports.service';
import type { Tds26qQuery, TdsChallanDto, TdsChallanListQuery, TdsReportQuery, TdsReturnQuery } from './payables.dto';

type Tx = Prisma.TransactionClient;
const DOC = TDS_CHALLAN_DOC.docType;
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * TDS challans (4c-1): the tax deducted, paid to the government, as the user enters it from the bank's counterfoil:
 * the section, the deduction period it pays, the challan serial number and date, the BSR code of the bank branch,
 * the date paid, the TDS, interest and fee. Kept per branch and year (acc.tds_challan, RECORD: no approval step, it
 * posts nothing); unique per company by BSR code, date and number while active; rowVersion; deactivated with a
 * reason, never deleted; audited in the transaction. The TDS return matches each deduction to its challan.
 */
@Injectable()
export class TdsChallanService {
  constructor(private prisma: PrismaService, private audit: AuditService, private payables: PayablesReportService) {}

  private where(u: AuthUser, ctx: WorkContext, extra: Prisma.TdsChallanWhereInput = {}): Prisma.TdsChallanWhereInput {
    return { tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, ...extra };
  }

  private listWhere(u: AuthUser, ctx: WorkContext, q: TdsChallanListQuery) {
    const text = q.q?.trim();
    return this.where(u, ctx, {
      ...(q.isActive === 'false' ? { isActive: false } : q.isActive === 'all' ? {} : { isActive: true }),
      ...(q.sectionCode ? { sectionCode: q.sectionCode.toUpperCase() } : {}),
      ...(q.from || q.to ? { challanDate: { ...(q.from ? { gte: day(q.from) } : {}), ...(q.to ? { lte: day(q.to) } : {}) } } : {}),
      ...(text ? { OR: [{ challanNo: { contains: text, mode: 'insensitive' } }, { bsrCode: { contains: text } }] } : {}),
    });
  }

  async list(u: AuthUser, ctx: WorkContext, q: TdsChallanListQuery) {
    const p = paging(q);
    const where = this.listWhere(u, ctx, q);
    const [items, total, sum] = await Promise.all([
      this.prisma.tdsChallan.findMany({ where, orderBy: [{ challanDate: 'desc' }, { createdAt: 'desc' }], take: p.take, skip: p.skip }),
      this.prisma.tdsChallan.count({ where }),
      this.prisma.tdsChallan.aggregate({ where, _sum: { tdsAmount: true, total: true } }),
    ]);
    return { ...listPage(items, total, p), summary: { tdsAmount: num(sum._sum.tdsAmount).toFixed(2), total: num(sum._sum.total).toFixed(2) } };
  }

  readonly exportColumns: ExportColumn<Record<string, any>>[] = [
    { header: 'Section', field: 'sectionCode' }, { header: 'Period from', field: 'periodFrom' }, { header: 'Period to', field: 'periodTo' }, { header: 'Challan no', field: 'challanNo' },
    { header: 'Challan date', field: 'challanDate' }, { header: 'BSR code', field: 'bsrCode' }, { header: 'Paid on', field: 'paidOn' }, { header: 'TDS', field: 'tdsAmount' },
    { header: 'Interest', field: 'interest' }, { header: 'Fee', field: 'fee' }, { header: 'Total', field: 'total' }, { header: 'Active', field: 'isActive' },
  ];
  exportRows(u: AuthUser, ctx: WorkContext, q: TdsChallanListQuery, take: number) {
    return this.prisma.tdsChallan.findMany({ where: this.listWhere(u, ctx, q), orderBy: [{ challanDate: 'desc' }, { createdAt: 'desc' }], take });
  }

  async get(u: AuthUser, ctx: WorkContext, id: string, db: Tx | PrismaService = this.prisma) {
    const row = await db.tdsChallan.findFirst({ where: { id, ...this.where(u, ctx) } });
    if (!row) throw new NotFoundException('TDS challan not found');
    return row;
  }

  private async prepare(tx: Tx, u: AuthUser, dto: TdsChallanDto, id?: string) {
    const input = {
      sectionCode: dto.sectionCode.trim().toUpperCase(), periodFrom: dto.periodFrom, periodTo: dto.periodTo, challanNo: dto.challanNo.trim(), challanDate: dto.challanDate,
      bsrCode: dto.bsrCode.trim(), paidOn: dto.paidOn, tdsAmount: dto.tdsAmount, interest: dto.interest ?? 0, fee: dto.fee ?? 0,
    };
    const why = tdsChallanRefusal(input);
    if (why) throw fail(why.code, why.message, why.field);
    if (!(await tx.tdsSection.count({ where: { tenantId: u.tenantId, code: input.sectionCode, approvalStatus: 'APPROVED' } }))) {
      throw fail('TDS_SECTION_UNKNOWN', `Section ${input.sectionCode} is not an approved TDS section of the company`, 'sectionCode');
    }
    const dup = await tx.tdsChallan.findFirst({ where: { tenantId: u.tenantId, bsrCode: input.bsrCode, challanDate: day(input.challanDate), challanNo: input.challanNo, isActive: true, ...(id ? { id: { not: id } } : {}) }, select: { id: true } });
    if (dup) throw fail('DUPLICATE_CHALLAN', `Challan ${input.challanNo} of ${input.challanDate.slice(0, 10)} (BSR ${input.bsrCode}) is already entered`, 'challanNo');
    return {
      sectionCode: input.sectionCode, periodFrom: day(input.periodFrom), periodTo: day(input.periodTo), challanNo: input.challanNo, challanDate: day(input.challanDate), bsrCode: input.bsrCode,
      paidOn: day(input.paidOn), tdsAmount: input.tdsAmount, interest: input.interest, fee: input.fee, total: challanTotal(input), remarks: dto.remarks?.trim() || null,
    };
  }

  async create(u: AuthUser, ctx: WorkContext, dto: TdsChallanDto) {
    return this.prisma.$transaction(async (tx) => {
      const data = await this.prepare(tx, u, dto);
      const row = await tx.tdsChallan.create({ data: { ...data, tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, enteredBy: u.userId, createdBy: u.userId, updatedBy: u.userId } });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: DOC, entityId: row.id, after: data }, tx);
      return row;
    });
  }

  async update(u: AuthUser, ctx: WorkContext, id: string, { rowVersion, ...dto }: TdsChallanDto & { rowVersion: number }) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.get(u, ctx, id, tx);
      if (!before.isActive) throw fail('INVALID_STATUS', 'An inactive challan is kept as it was: enter it again if needed');
      const data = await this.prepare(tx, u, dto, id);
      const res = await tx.tdsChallan.updateMany({ where: { id, tenantId: u.tenantId, rowVersion }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: DOC, entityId: id, before, after: data }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /** Deactivates a challan entered by mistake, with a reason (never deleted). */
  async deactivate(u: AuthUser, ctx: WorkContext, id: string, dto: { rowVersion: number; reason?: string }) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.get(u, ctx, id, tx);
      const reason = dto.reason?.trim();
      if (!reason) throw fail('REASON_REQUIRED', 'Give a reason to deactivate the challan', 'reason');
      if (!before.isActive) throw fail('INVALID_STATUS', 'The challan is already inactive');
      const res = await tx.tdsChallan.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion }, data: { isActive: false, inactiveReason: reason.slice(0, 500), ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'DEACTIVATE', entity: DOC, entityId: id, before: { isActive: true }, after: { isActive: false }, reason }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  // ---------------------------------------------------------------- the TDS return

  /**
   * The TDS return of the branch for a period (default: the working year): every TDS deducted on posted bills and
   * payments (the TDS report's rows), each with the challan of its section whose period holds the deduction date,
   * the active challans of the period, and per section what was deducted, deposited and is still to deposit.
   */
  async tdsReturn(u: AuthUser, ctx: WorkContext, q: TdsReturnQuery): Promise<{ rows: TdsReturnRow[]; challans: TdsChallanRef[]; sections: TdsReturnSection[]; totals: { base: number; deducted: number; deposited: number; difference: number } }> {
    const { rows: deductions } = await this.payables.tds(u, ctx, { from: q.from, to: q.to, sectionCode: q.sectionCode } as TdsReportQuery);
    const overlap = q.from || q.to ? { ...(q.to ? { periodFrom: { lte: day(q.to) } } : {}), ...(q.from ? { periodTo: { gte: day(q.from) } } : {}) } : { fyCode: ctx.fyCode };
    const found = await this.prisma.tdsChallan.findMany({
      where: { tenantId: u.tenantId, branchId: ctx.branchId, isActive: true, ...overlap, ...(q.sectionCode ? { sectionCode: q.sectionCode.toUpperCase() } : {}) },
      orderBy: [{ challanDate: 'asc' }, { challanNo: 'asc' }],
    });
    const challans: TdsChallanRef[] = found.map((c) => ({
      id: c.id, sectionCode: c.sectionCode, periodFrom: ymd(c.periodFrom), periodTo: ymd(c.periodTo), challanNo: c.challanNo, challanDate: ymd(c.challanDate), bsrCode: c.bsrCode,
      paidOn: ymd(c.paidOn), tdsAmount: num(c.tdsAmount), interest: num(c.interest), fee: num(c.fee),
    }));
    const r = tdsReturn(deductions, challans);
    const sum = (f: 'base' | 'deducted' | 'deposited' | 'difference') => r2(r.sections.reduce((s, x) => s + x[f], 0));
    return { ...r, challans, totals: { base: sum('base'), deducted: sum('deducted'), deposited: sum('deposited'), difference: sum('difference') } };
  }

  async tdsReturnList(u: AuthUser, ctx: WorkContext, q: TdsReturnQuery) {
    const p = paging(q);
    const r = await this.tdsReturn(u, ctx, q);
    return { ...listPage(r.rows.slice(p.skip, p.skip + p.take), r.rows.length, p), summary: { sections: r.sections, totals: r.totals, challans: r.challans } };
  }

  /** The return's sheets: section-wise deductions with their challan, the challans, and the section summary. */
  async tdsReturnSheets(u: AuthUser, ctx: WorkContext, q: TdsReturnQuery): Promise<ExportSheet[]> {
    const r = await this.tdsReturn(u, ctx, q);
    const rows = [...r.rows].sort((a, b) => a.sectionCode.localeCompare(b.sectionCode) || a.docDate.localeCompare(b.docDate) || (a.docNo ?? '').localeCompare(b.docNo ?? ''));
    const deductions: ExportColumn<TdsReturnRow>[] = [
      { header: 'Section', field: 'sectionCode' }, { header: 'Deductee code', field: 'partyCode' }, { header: 'Deductee', field: 'partyName' }, { header: 'PAN', field: 'pan' },
      { header: 'Document', field: 'docType', value: (x) => (x.docType === 'BILL' ? 'Vendor bill' : 'Payment') }, { header: 'Number', field: 'docNo' }, { header: 'Date of deduction', field: 'docDate' },
      { header: 'Amount paid or credited', field: 'base' }, { header: 'Rate %', field: 'ratePct' }, { header: 'TDS', field: 'tds' },
      { header: 'Challan no', field: 'challanNo' }, { header: 'Challan date', field: 'challanDate' }, { header: 'BSR code', field: 'bsrCode' }, { header: 'Deposited on', field: 'paidOn' },
    ];
    const challans: ExportColumn<TdsChallanRef>[] = [
      { header: 'Section', field: 'sectionCode' }, { header: 'Period from', field: 'periodFrom' }, { header: 'Period to', field: 'periodTo' }, { header: 'Challan no', field: 'challanNo' },
      { header: 'Challan date', field: 'challanDate' }, { header: 'BSR code', field: 'bsrCode' }, { header: 'Paid on', field: 'paidOn' }, { header: 'TDS deposited', field: 'tdsAmount' },
    ];
    const summary: ExportColumn<TdsReturnSection>[] = [
      { header: 'Section', field: 'sectionCode' }, { header: 'Deductions', field: 'deductions' }, { header: 'Amount paid or credited', field: 'base' }, { header: 'TDS deducted', field: 'deducted' },
      { header: 'Challans', field: 'challans' }, { header: 'TDS deposited', field: 'deposited' }, { header: 'To deposit', field: 'difference' },
    ];
    return [
      { name: 'Deductions', columns: deductions, rows },
      { name: 'Challans', columns: challans, rows: r.challans },
      { name: 'Summary', columns: summary, rows: r.sections },
    ];
  }

  // ---------------------------------------------------------------- the 26Q file

  /**
   * The Form 26Q file of a quarter of the working year, for the branch: the quarter's deductions with their challans
   * (the return above), the deductor from the company settings, and the checks the file needs (every deduction on a
   * challan, each challan equal to its deductions). The text is made only when nothing stops it.
   */
  private async build26q(u: AuthUser, ctx: WorkContext, q: Tds26qQuery) {
    const quarter = q.quarter as TdsQuarter;
    const fy = await this.prisma.financialYear.findFirst({ where: { tenantId: u.tenantId, code: ctx.fyCode } });
    if (!fy) throw fail('FY_NOT_FOUND', `Unknown financial year ${ctx.fyCode}`);
    const { from, to } = tdsQuarterWindow(ymd(fy.startDate), quarter);
    const r = await this.tdsReturn(u, ctx, { from, to } as TdsReturnQuery);
    const tenant = await this.prisma.tenant.findUniqueOrThrow({ where: { id: u.tenantId }, select: { name: true, settings: true } });
    const settings = tdsReturnSettingsOf((tenant.settings as { tdsReturn?: Partial<TdsReturnSettings> } | null)?.tdsReturn);
    const file = tds26q({ settings, companyName: tenant.name, fyStart: ymd(fy.startDate), quarter, createdOn: ymd(new Date()), rows: r.rows, challans: r.challans });
    return { file, from, to, fyCode: fy.code, quarter };
  }

  /** Whether the quarter's Form 26Q file can be made, and what stops it, without making it. */
  async tds26qCheck(u: AuthUser, ctx: WorkContext, q: Tds26qQuery) {
    const { file, from, to, quarter } = await this.build26q(u, ctx, q);
    return { quarter, from, to, ready: !!file.text, problems: file.problems, warnings: file.warnings, counts: file.counts, totals: file.totals, fileName: file.fileName };
  }

  /** The Form 26Q text file of the quarter. TDS_RETURN_NOT_READY (with every problem) while something stops it; audited as EXPORT. */
  async tds26qFile(u: AuthUser, ctx: WorkContext, q: Tds26qQuery): Promise<StreamableFile> {
    const { file, fyCode, quarter } = await this.build26q(u, ctx, q);
    if (!file.text) {
      const shown = file.problems.slice(0, 6).join('; ');
      throw fail('TDS_RETURN_NOT_READY', `The ${quarter} return is not ready for filing: ${shown}${file.problems.length > 6 ? `; and ${file.problems.length - 6} more` : ''}`);
    }
    await this.audit.log({
      tenantId: u.tenantId, userId: u.userId, action: 'EXPORT', entity: 'tds-return-26q',
      after: { format: '26Q', fyCode, quarter, fileName: file.fileName, challans: file.counts.challans, deductees: file.counts.deductees, deducted: file.totals.deducted, deposited: file.totals.deposited, warnings: file.warnings.length },
    });
    const buf = Buffer.from(file.text, 'utf8');
    return new StreamableFile(buf, { type: 'text/plain; charset=utf-8', disposition: `attachment; filename="${file.fileName}"`, length: buf.length });
  }

}
