import { Body, Controller, Get, Injectable, Module, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional, IsString, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { DEFAULT_SETTINGS, TenantSettings } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, CurrentUser, RequirePerm } from '../common/auth';
import { versionBump } from '../common/versioning';

class GspDto {
  @IsString() provider: string;
  @IsString() username: string;
  @IsBoolean() enabled: boolean;
}
class SettingsDto {
  @IsOptional() @IsBoolean() challanRequiredBeforeInvoice?: boolean;
  @IsOptional() @IsIn(['FIFO', 'WEIGHTED_AVG']) stockValuation?: 'FIFO' | 'WEIGHTED_AVG';
  @IsOptional() @ValidateNested() @Type(() => GspDto) gsp?: GspDto;
}

@Injectable()
export class SettingsService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  async get(tenantId: string): Promise<TenantSettings> {
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } });
    return { ...DEFAULT_SETTINGS, ...(t.settings as object) } as TenantSettings;
  }

  async update(u: AuthUser, dto: SettingsDto) {
    const before = await this.get(u.tenantId);
    const after = { ...before, ...dto };
    await this.prisma.tenant.update({ where: { id: u.tenantId }, data: { settings: after as any, ...versionBump(u) } });
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: 'settings', before, after });
    return after;
  }
}

@ApiTags('settings')
@Controller('settings')
export class SettingsController {
  constructor(private svc: SettingsService) {}
  @Get() @RequirePerm('sys.settings.view') get(@CurrentUser() u: AuthUser) { return this.svc.get(u.tenantId); }
  @Put() @RequirePerm('sys.settings.edit') update(@CurrentUser() u: AuthUser, @Body() d: SettingsDto) { return this.svc.update(u, d); }
}

@Module({ providers: [SettingsService, AuditService], controllers: [SettingsController], exports: [SettingsService] })
export class SettingsModule {}
