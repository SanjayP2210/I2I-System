import './env';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { openApiDocument } from './openapi';

async function bootstrap() {
  const app = configureApp(await NestFactory.create(AppModule));
  const doc = openApiDocument(app);
  SwaggerModule.setup('docs', app, doc);
  await app.listen(process.env.PORT || 3000);
}
bootstrap();
