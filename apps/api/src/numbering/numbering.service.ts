import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { DEFAULT_SERIES, formatDocNo } from './numbering';

@Injectable()
export class NumberingService {
  constructor(private prisma: PrismaService) {}

  /** Gap-free, race-safe next document number (row lock inside a transaction). */
  async next(tenantId: string, docType: string, fyCode: string): Promise<string> {
    return this.prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId } });
      const pattern = DEFAULT_SERIES[docType];
      let series = await tx.numberSeries.findUnique({
        where: { tenantId_docType_fyCode: { tenantId, docType, fyCode } },
      });
      if (!series) {
        if (!pattern) throw new BadRequestException(`Unknown document type ${docType}`);
        series = await tx.numberSeries.create({ data: { tenantId, docType, fyCode, pattern } });
      }
      const updated = await tx.numberSeries.update({
        where: { id: series.id },
        data: { nextNo: { increment: 1 } },
      });
      return formatDocNo(series.pattern, { tenant: tenant.code, fy: fyCode, no: updated.nextNo - 1 });
    });
  }
}
