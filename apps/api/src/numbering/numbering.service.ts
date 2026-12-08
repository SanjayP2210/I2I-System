import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { formatDocNo, seriesPattern } from '@erp/shared';
import { PrismaService } from '../prisma.service';

@Injectable()
export class NumberingService {
  constructor(private prisma: PrismaService) {}

  /**
   * Next document number of a series: gap-free and race-safe. Pass the document's transaction so the number is
   * issued in the same transaction as the document (02 rule 8); without one, the call runs in its own.
   * The pattern is the company's own for the configurable series (Settings), otherwise the default; the series row
   * records the pattern last used. Series are per company, document type and financial year (branch_id stays null
   * until per-branch series arrive with the branch work).
   */
  next(tenantId: string, docType: string, fyCode: string, tx?: Prisma.TransactionClient): Promise<string> {
    const run = async (db: Prisma.TransactionClient) => {
      const tenant = await db.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { code: true, settings: true } });
      const pattern = seriesPattern(docType, tenant.settings as { numberPatterns?: Record<string, string> } | null);
      if (!pattern) throw new BadRequestException(`Unknown document type ${docType}`);
      // One INSERT ... ON CONFLICT DO UPDATE: the row is locked while next_no moves, so two callers never get the same number.
      const series = await db.numberSeries.upsert({
        where: { tenantId_docType_fyCode: { tenantId, docType, fyCode } },
        create: { tenantId, docType, fyCode, pattern, nextNo: 2 },
        update: { nextNo: { increment: 1 }, pattern },
      });
      return formatDocNo(pattern, { tenant: tenant.code, fy: fyCode, no: series.nextNo - 1 });
    };
    return tx ? run(tx) : this.prisma.$transaction(run);
  }
}
