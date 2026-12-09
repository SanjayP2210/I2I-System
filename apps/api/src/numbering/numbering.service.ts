import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { formatDocNo, seriesPattern } from '@erp/shared';
import { PrismaService } from '../prisma.service';

/** Where a document is numbered: the company, the branch and financial year of the request (X-Branch, X-FY). */
export interface NumberingContext { tenantId: string; branchId: string; fyCode: string }

@Injectable()
export class NumberingService {
  constructor(private prisma: PrismaService) {}

  /**
   * Next document number of a series: gap-free and race-safe. Every branch has its own series per financial year.
   * Pass the document's transaction so the number is issued in the same transaction as the document (02 rule 8).
   * Refuses a branch that is not an active branch of the company, and a financial year that is unknown or closed.
   * The pattern is the company's own for the configurable series (Settings), otherwise the default.
   */
  next(ctx: NumberingContext, docType: string, tx?: Prisma.TransactionClient): Promise<string> {
    const { tenantId, branchId, fyCode } = ctx;
    const run = async (db: Prisma.TransactionClient) => {
      const [tenant, branch, fy] = await Promise.all([
        db.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { code: true, settings: true } }),
        db.branch.findFirst({ where: { id: branchId, tenantId, isActive: true }, select: { code: true } }),
        db.financialYear.findFirst({ where: { tenantId, code: fyCode }, select: { isOpen: true, isActive: true } }),
      ]);
      if (!branch) throw new BadRequestException({ code: 'BRANCH_NOT_FOUND', message: 'Unknown or inactive branch' });
      if (!fy || !fy.isActive) throw new BadRequestException({ code: 'FY_NOT_FOUND', message: `Unknown financial year ${fyCode}` });
      if (!fy.isOpen) throw new BadRequestException({ code: 'FY_CLOSED', message: `Financial year ${fyCode} is closed: it takes no new documents` });
      const pattern = seriesPattern(docType, tenant.settings as { numberPatterns?: Record<string, string> } | null);
      if (!pattern) throw new BadRequestException(`Unknown document type ${docType}`);
      // One INSERT ... ON CONFLICT DO UPDATE: the row is locked while next_no moves, so two callers never get the same number.
      const series = await db.numberSeries.upsert({
        where: { tenantId_branchId_docType_fyCode: { tenantId, branchId, docType, fyCode } },
        create: { tenantId, branchId, docType, fyCode, pattern, nextNo: 2 },
        update: { nextNo: { increment: 1 }, pattern },
      });
      return formatDocNo(pattern, { tenant: tenant.code, branch: branch.code, fy: fyCode, no: series.nextNo - 1 });
    };
    return tx ? run(tx) : this.prisma.$transaction(run);
  }
}
