import './env';
import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { PrismaService } from './prisma.service';
import { startupChecks } from './common/runtime';
import { AppLogger } from './common/logging';

/**
 * The background worker (docs/STAGING.md): the same modules as the API but no HTTP port. It takes the BullMQ jobs
 * (e-invoice, messages, scheduled jobs) off the Redis queue; the API, started with PROCESS_ROLE=api, only adds them.
 */
async function bootstrap() {
  if (!process.env.REDIS_URL) throw new Error('REDIS_URL must be set for the worker: without Redis the API runs the jobs itself');
  process.env.PROCESS_ROLE = 'worker';
  const app = await NestFactory.createApplicationContext(AppModule, { logger: new AppLogger() });
  await startupChecks(app.get(PrismaService));
  app.enableShutdownHooks();
  new Logger('Worker').log('Worker started: taking background jobs from Redis');
}
bootstrap().catch((e: unknown) => {
  console.error(`Worker did not start: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
