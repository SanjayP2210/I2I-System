import { Module } from '@nestjs/common';
import { EinvoiceService } from './einvoice.service';
import { GspCredentialsController, GspCredentialService } from './gsp-credentials';
import { JobQueue } from './job-queue';

/** IntegrationsModule (04, int_): the GSP adapter for e-invoice and e-way bill, its credentials and background jobs. */
@Module({
  providers: [JobQueue, GspCredentialService, EinvoiceService],
  controllers: [GspCredentialsController],
  exports: [EinvoiceService, GspCredentialService],
})
export class IntegrationsModule {}
