import './env';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { openApiDocument } from './openapi';
import { PrismaService } from './prisma.service';
import { isProductionEnv, processRole, startupChecks } from './common/runtime';
import { AppLogger } from './common/logging';

async function bootstrap() {
  if (processRole() === 'worker') throw new Error('PROCESS_ROLE=worker: start dist/worker.js, not dist/main.js');
  // bodyParser off: configureApp adds its own parsers, whose errors use the standard error body.
  const app = configureApp(await NestFactory.create(AppModule, { logger: new AppLogger(), bodyParser: false }));
  // Behind a proxy (Caddy) the client address is in X-Forwarded-For: the rate limits count the real client.
  if (process.env.TRUST_PROXY) (app as unknown as { set: (k: string, v: unknown) => void }).set('trust proxy', Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);
  // Fonts present; in staging, no real provider configured. Fails here, before the port opens.
  await startupChecks(app.get(PrismaService));
  app.enableShutdownHooks();
  // The API description (/docs) is off in production unless API_DOCS=on: it maps every route for an attacker.
  if (!isProductionEnv() || process.env.API_DOCS === 'on') SwaggerModule.setup('docs', app, openApiDocument(app));
  await app.listen(process.env.PORT || 3000);
}
bootstrap().catch((e: unknown) => {
  console.error(`API did not start: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
