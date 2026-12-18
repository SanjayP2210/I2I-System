import { BadRequestException, Injectable } from '@nestjs/common';
import { NumberSeries, Prisma } from '@prisma/client';
import { ADJUSTMENT_SERIES, formatDocNo, isInvoiceSeries, RestartRule, seriesPattern, yearLockRefusal } from '@erp/shared';
import { PrismaService } from '../prisma.service';

/** Where a document is numbered: the company, the branch and financial year of the request (X-Branch, X-FY). */
export interface NumberingContext { tenantId: string; branchId: string; fyCode: string }

/** A series is one branch's, or (invoices) one GSTIN registration's. */
export type SeriesScope = { branchId: string; gstin?: undefined } | { gstin: string; branchId?: undefined };

type Settings = { numberPatterns?: Record<string, string> } | null;

/**
 * How a series not yet used in a year starts (06_FLOWS "Number series"). When the same series in the latest earlier
 * year has the restart rule CONTINUE, the new year carries on from it, with its pattern and rule; otherwise it starts
 * at 1 with the company's pattern from Settings, else the default. `earlier` is that series in earlier years, latest first.
 */
export function seriesStart(docType: string, settings: Settings, earlier: Pick<NumberSeries, 'pattern' | 'nextNo' | 'restartRule'>[]):
  { pattern: string; restartRule: RestartRule; nextNo: number } | null {
  const prev = earlier[0];
  if (prev?.restartRule === 'CONTINUE') return { pattern: prev.pattern, restartRule: 'CONTINUE', nextNo: prev.nextNo };
  const pattern = seriesPattern(docType, settings);
  return pattern ? { pattern, restartRule: 'FY', nextNo: 1 } : null;
}

/** The series rows of earlier years for these scopes, latest year first. */
export async function earlierSeries(db: Prisma.TransactionClient, tenantId: string, fyStart: Date, where: Prisma.NumberSeriesWhereInput) {
  const years = await db.financialYear.findMany({ where: { tenantId, startDate: { lt: fyStart } }, orderBy: { startDate: 'desc' }, select: { code: true } });
  if (!years.length) return [];
  const order = years.map((y) => y.code);
  const rows = await db.numberSeries.findMany({ where: { ...where, tenantId, fyCode: { in: order } } });
  return rows.sort((a, b) => order.indexOf(a.fyCode) - order.indexOf(b.fyCode));
}

@Injectable()
export class NumberingService {
  constructor(private prisma: PrismaService) {}

  /**
   * Next document number of a series: gap-free and race-safe, per financial year.
   * Invoices (INV, SINV, FOC) run in one series per GSTIN registration: branches sharing a GSTIN share it, so they
   * never issue the same invoice number, as GST requires; a branch without a GSTIN cannot number invoices.
   * Every other document has its own series per branch (01_DECISIONS #36).
   * Pass the document's transaction so the number is issued in the same transaction as the document (02 rule 8).
   * Refuses a branch that is not an active branch of the company, and a financial year that is unknown or closed.
   * A series keeps its own pattern (Number Series page); a series first used takes it as seriesStart says.
   */
  next(ctx: NumberingContext, docType: string, tx?: Prisma.TransactionClient): Promise<string> {
    const { tenantId, branchId, fyCode } = ctx;
    const run = async (db: Prisma.TransactionClient) => {
      const [tenant, branch, fy] = await Promise.all([
        db.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { code: true, settings: true } }),
        db.branch.findFirst({ where: { id: branchId, tenantId, isActive: true }, select: { code: true, gstin: true } }),
        db.financialYear.findFirst({ where: { tenantId, code: fyCode }, select: { isOpen: true, isActive: true, startDate: true, closeState: true } }),
      ]);
      if (!branch) throw new BadRequestException({ code: 'BRANCH_NOT_FOUND', message: 'Unknown or inactive branch' });
      if (!fy || !fy.isActive) throw new BadRequestException({ code: 'FY_NOT_FOUND', message: `Unknown financial year ${fyCode}` });
      // 6a: a year closed at year end takes no number (hard), or only an adjustment's (soft).
      const locked = yearLockRefusal(fyCode, fy.closeState, ADJUSTMENT_SERIES.includes(docType));
      if (locked) throw new BadRequestException({ code: locked.code, message: locked.message });
      if (!fy.isOpen) throw new BadRequestException({ code: 'FY_CLOSED', message: `Financial year ${fyCode} is closed: it takes no new documents` });
      if (!seriesPattern(docType, null)) throw new BadRequestException(`Unknown document type ${docType}`);
      let scope: SeriesScope = { branchId };
      if (isInvoiceSeries(docType)) {
        if (!branch.gstin) {
          throw new BadRequestException({ code: 'GSTIN_REQUIRED', message: `Branch ${branch.code} has no GSTIN: add it in Branches before issuing invoices` });
        }
        scope = { gstin: branch.gstin.toUpperCase() };
      }
      const key = scope.gstin
        ? { tenantId_gstin_docType_fyCode: { tenantId, gstin: scope.gstin, docType, fyCode } }
        : { tenantId_branchId_docType_fyCode: { tenantId, branchId, docType, fyCode } };
      // UPDATE ... SET next_no = next_no + 1 locks the row while next_no moves, so two callers never get the same number.
      const bump = { nextNo: { increment: 1 } };
      const existing = await db.numberSeries.findUnique({ where: key, select: { id: true } });
      let series: NumberSeries;
      if (existing) {
        series = await db.numberSeries.update({ where: { tenantId, id: existing.id }, data: bump });
      } else {
        const start = seriesStart(docType, tenant.settings as Settings, await earlierSeries(db, tenantId, fy.startDate, { docType, ...scope }))!;
        // Two first callers at once: one creates, the other's upsert bumps the row the first created.
        series = await db.numberSeries.upsert({
          where: key,
          create: { tenantId, ...scope, docType, fyCode, pattern: start.pattern, restartRule: start.restartRule, startNo: start.nextNo, nextNo: start.nextNo + 1 },
          update: bump,
        });
      }
      return formatDocNo(series.pattern, { tenant: tenant.code, branch: branch.code, fy: fyCode, no: series.nextNo - 1 });
    };
    return tx ? run(tx) : this.prisma.$transaction(run);
  }
}
