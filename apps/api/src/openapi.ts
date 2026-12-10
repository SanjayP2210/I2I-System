import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';

/** The API description served at /docs and exported to docs/openapi.json at the end of each phase (14_BUILD_PLAN). */
export function openApiDocument(app: INestApplication): OpenAPIObject {
  return SwaggerModule.createDocument(
    app,
    new DocumentBuilder().setTitle('I2I ERP System API').setVersion('0.1').addBearerAuth().build(),
  );
}
