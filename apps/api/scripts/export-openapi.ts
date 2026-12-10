/**
 * Writes the OpenAPI (Swagger) description of the API to docs/openapi.json: `npm run docs:openapi`.
 * Builds the app's modules without starting it or touching the database. The e2e suite checks the file is current.
 */
import { randomBytes } from 'crypto';
import { writeFileSync } from 'fs';
import { join } from 'path';

process.env.JWT_SECRET ||= randomBytes(32).toString('hex'); // only to build the modules; nothing is signed
process.env.DATABASE_URL ||= 'postgresql://unused:unused@localhost:5432/unused'; // never connected

async function main() {
  const { NestFactory } = await import('@nestjs/core');
  const { AppModule } = await import('../src/app.module');
  const { configureApp } = await import('../src/app.setup');
  const { openApiDocument } = await import('../src/openapi');
  const app = configureApp(await NestFactory.create(AppModule, { logger: false }));
  const doc = openApiDocument(app);
  const out = join(__dirname, '..', '..', '..', 'docs', 'openapi.json');
  writeFileSync(out, JSON.stringify(doc, null, 2) + '\n');
  console.log(`Wrote ${out}: ${Object.keys(doc.paths).length} paths`);
  await app.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
