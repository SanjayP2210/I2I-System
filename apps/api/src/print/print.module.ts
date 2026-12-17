import { Module } from '@nestjs/common';
import { PrintController, PrintProfileController } from './print.controller';
import { PrintService } from './print.service';

/** PrintModule (6b): PDF layouts of documents and reports, and the company's print profile. Reads through each document's own service. */
@Module({ providers: [PrintService], controllers: [PrintProfileController, PrintController], exports: [PrintService] })
export class PrintModule {}
