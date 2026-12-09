import { Global, Injectable, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  async onModuleInit() {
    await this.$connect();
  }

  /**
   * Closing the app must close its connection pool. Without this every app.close() left its pool open: in an e2e run
   * (one Jest worker, one app per suite) connections piled up to about 56, and with a second run or the dev API on the
   * same Postgres (max_connections 100) a suite's setup could be refused a connection (2026-12-09, master-links).
   */
  async onModuleDestroy() {
    await this.$disconnect();
  }
}

@Global()
@Module({ providers: [PrismaService], exports: [PrismaService] })
export class PrismaModule {}
