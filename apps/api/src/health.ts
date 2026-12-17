import { Controller, Get, Module } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public } from './common/auth';
import { PrismaService } from './prisma.service';
import { isStaging } from './common/runtime';

/** GET /api/v1/health: for the container health check (docs/STAGING.md). Public; says nothing about any company. */
@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(private prisma: PrismaService) {}
  @Public() @Get() async health() {
    await this.prisma.$queryRaw`SELECT 1`;
    return { status: 'ok', staging: isStaging() };
  }
}

@Module({ controllers: [HealthController] })
export class HealthModule {}
