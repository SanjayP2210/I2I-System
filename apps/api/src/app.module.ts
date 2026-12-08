import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { PrismaModule } from './prisma.service';
import { AuthGuard } from './common/auth';
import { AuthModule } from './auth/auth.module';
import { RolesModule } from './roles/roles.module';
import { UsersModule } from './users/users.module';
import { SettingsModule } from './settings/settings.module';
import { MastersModule } from './masters/masters.module';
import { ImportModule } from './import/import.module';
import { AuditModule } from './audit/audit.module';
import { WorkflowModule } from './workflow/approval.service';
import { NumberingService } from './numbering/numbering.service';

@Module({
  imports: [
    PrismaModule,
    JwtModule.register({ global: true, secret: process.env.JWT_SECRET }),
    AuthModule, RolesModule, UsersModule, SettingsModule, MastersModule, ImportModule, AuditModule, WorkflowModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: AuthGuard }, NumberingService],
  exports: [NumberingService],
})
export class AppModule {}
