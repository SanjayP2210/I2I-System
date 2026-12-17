import './env';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { openApiDocument } from './openapi';
import { PrismaService } from './prisma.service';
import { processRole, startupChecks } from './common/runtime';

async function bootstrap() {
  if (processRole() === 'worker') throw new Error('PROCESS_ROLE=worker: start dist/worker.js, not dist/main.js');
  const app = configureApp(await NestFactory.create(AppModule));
  // Fonts present; in staging, no real provider configured. Fails here, before the port opens.
  await startupChecks(app.get(PrismaService));
  app.enableShutdownHooks();
  const doc = openApiDocument(app);
  SwaggerModule.setup('docs', app, doc);
  await app.listen(process.env.PORT || 3000);
}
bootstrap().catch((e: unknown) => {
  console.error(`API did not start: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
