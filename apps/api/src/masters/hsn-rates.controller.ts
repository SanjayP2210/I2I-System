import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsDateString } from 'class-validator';
import { AuthUser, CurrentUser, RequirePerm } from '../common/auth';
import { PrismaService } from '../prisma.service';
import { hsnRateOn } from './gst-rates';

class RateOnQuery { @IsDateString() on: string; }

/** GET /masters/hsn/:id/rate?on=YYYY-MM-DD: the GST rate of a code on a date (01_DECISIONS #37). */
@ApiTags('masters')
@Controller('masters/hsn')
export class HsnRatesController {
  constructor(private prisma: PrismaService) {}

  @Get(':id/rate') @RequirePerm('mst.hsn.view')
  rateOn(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Query() q: RateOnQuery) {
    return hsnRateOn(this.prisma, u.tenantId, id, q.on);
  }
}
