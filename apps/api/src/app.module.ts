import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { PrismaModule } from './prisma.service';
import { AuthGuard } from './common/auth';
import { AuditCoreModule } from './common/audit.service';
import { HiddenFieldsInterceptor } from './common/hidden-fields';
import { AuthModule } from './auth/auth.module';
import { RolesModule } from './roles/roles.module';
import { UsersModule } from './users/users.module';
import { SettingsModule } from './settings/settings.module';
import { MastersModule } from './masters/masters.module';
import { TenantModule } from './tenant/tenant.module';
import { ReferenceMastersModule } from './masters/reference-masters.module';
import { ImportModule } from './import/import.module';
import { AuditModule } from './audit/audit.module';
import { WorkflowModule } from './workflow/workflow.module';
import { NumberingModule } from './numbering/numbering.module';
import { DevicesModule } from './devices/devices.module';
import { SalesModule } from './sales/sales.module';
import { OrdersModule } from './orders/orders.module';
import { ProductionModule } from './production/production.module';
import { DispatchModule } from './dispatch/dispatch.module';
import { SearchModule } from './search/search.module';
import { StoresModule } from './stores/stores.module';
import { IssueModule } from './stores/issue.module';
import { StockReportsModule } from './stores/stock-reports.module';
import { PurchaseModule } from './purchase/purchase.module';
import { QualityModule } from './quality/quality.module';
import { AccountsModule } from './accounts/accounts.module';
import { CommunicationModule } from './communication/communication.module';
import { ExpenseModule } from './expenses/expense.module';
import { ServiceModule } from './service/service.module';
import { JobsModule } from './jobs/jobs.module';
import { ReportingModule } from './reports/management.module';
import { OrderInvoiceReportsModule } from './reports/order-invoice-reports.module';
import { PrintModule } from './print/print.module';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { HealthModule } from './health';

@Module({
  imports: [
    PrismaModule, AuditCoreModule, EventEmitterModule.forRoot(), HealthModule,
    JwtModule.register({ global: true, secret: process.env.JWT_SECRET }),
    AuthModule, RolesModule, UsersModule, SettingsModule, TenantModule, MastersModule, ReferenceMastersModule, ImportModule, AuditModule, WorkflowModule, NumberingModule, DevicesModule, SalesModule, OrdersModule, ProductionModule, DispatchModule, SearchModule, StoresModule, IssueModule, PurchaseModule, QualityModule, StockReportsModule, AccountsModule, ServiceModule, CommunicationModule, ExpenseModule, PrintModule, JobsModule, ReportingModule, OrderInvoiceReportsModule,
  ],
  // The guard runs first (it loads the user); the interceptor then removes that user's hidden fields both ways.
  providers: [{ provide: APP_GUARD, useClass: AuthGuard }, { provide: APP_INTERCEPTOR, useClass: HiddenFieldsInterceptor }],
})
export class AppModule {}
