import { Body, Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AuthUser, Context, CurrentUser, RequirePerm, WorkContext } from '../common/auth';
import { exportList } from '../common/list-tools';
import { BulkMessageService, BulkRow } from './bulk-message.service';
import { MessageQueue, MessageRow, MessageService } from './message.service';
import { ConnectionsController, ConnectionService, EmailCredentialsController, EmailCredentialService } from './email-settings';
import { IntegrationsModule } from '../integrations/integrations.module';
import { BulkActDto, BulkListQuery, BulkMessageDto, MessageListQuery, RetryDto, SendMessageDto, TemplateDto, TemplateListQuery, UpdateBulkMessageDto, UpdateTemplateDto } from './communication.dto';

/** Email and SMS templates of the company. */
@ApiTags('communication')
@Controller('communication/templates')
export class MessageTemplatesController {
  constructor(private svc: MessageService) {}
  @Get() @RequirePerm('sys.message_template.view') list(@CurrentUser() u: AuthUser, @Query() q: TemplateListQuery) { return this.svc.templates(u, q); }
  @Get(':id') @RequirePerm('sys.message_template.view') get(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.template(u, id); }
  @Post() @RequirePerm('sys.message_template.create') create(@CurrentUser() u: AuthUser, @Body() d: TemplateDto) { return this.svc.createTemplate(u, d); }
  @Put(':id') @RequirePerm('sys.message_template.edit') update(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateTemplateDto) { return this.svc.updateTemplate(u, id, d); }
}

/** The message log, one message to a party, and the retry of a failed one. */
@ApiTags('communication')
@Controller('communication/messages')
export class MessagesController {
  constructor(private svc: MessageService) {}
  /** ?status=&channel=&partyId=&bulkId=&from=&to=&q= */
  @Get() @RequirePerm('sys.message.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: MessageListQuery) { return this.svc.list(u, ctx, q); }
  @Get('export') @RequirePerm('sys.message.export')
  export(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: MessageListQuery) { return exportList<MessageRow>(this.svc.audit, u, 'messages', this.svc.columns(), async (take) => this.svc.exportRows(u, ctx, q, take), q); }
  @Get(':id') @RequirePerm('sys.message.view') get(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, ctx, id); }
  /** Queues one message to a party from a template; sent in the background. */
  @Post() @RequirePerm('sys.message.create') send(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: SendMessageDto) { return this.svc.send(u, ctx, d); }
  @Post(':id/retry') @HttpCode(200) @RequirePerm('sys.message.create') retry(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: RetryDto) { return this.svc.retry(u, ctx, id, d); }
}

/** Bulk messages (sys.bulk_message.*). */
@ApiTags('communication')
@Controller('communication/bulk')
export class BulkMessagesController {
  constructor(private svc: BulkMessageService) {}
  @Get() @RequirePerm('sys.bulk_message.view') list(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: BulkListQuery) { return this.svc.list(u, ctx, q); }
  @Get('export') @RequirePerm('sys.bulk_message.export')
  export(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: BulkListQuery) { return exportList<BulkRow>(this.svc.audit, u, 'bulk-messages', this.svc.columns(), async (take) => this.svc.exportRows(u, ctx, q, take), q); }
  /** Who the audience reaches, who it leaves out and why, and the text for the first of them. Saves nothing. */
  @Post('preview') @HttpCode(200) @RequirePerm('sys.bulk_message.view') preview(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: BulkMessageDto) { return this.svc.preview(u, ctx, d); }
  @Get(':id') @RequirePerm('sys.bulk_message.view') get(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(u, ctx, id); }
  @Post() @RequirePerm('sys.bulk_message.create') create(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Body() d: BulkMessageDto) { return this.svc.create(u, ctx, d); }
  @Put(':id') @RequirePerm('sys.bulk_message.edit') update(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateBulkMessageDto) { return this.svc.update(u, ctx, id, d); }
  @Post(':id/submit') @HttpCode(200) @RequirePerm('sys.bulk_message.edit') submit(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: BulkActDto) { return this.svc.act(u, ctx, id, 'submit', d); }
  /** Another user approves; the last approval queues one message per recipient. */
  @Post(':id/approve') @HttpCode(200) @RequirePerm('sys.bulk_message.approve') approve(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: BulkActDto) { return this.svc.act(u, ctx, id, 'approve', d); }
  @Post(':id/reject') @HttpCode(200) @RequirePerm('sys.bulk_message.approve') reject(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: BulkActDto) { return this.svc.act(u, ctx, id, 'reject', d); }
  /** Stops an approved one: what is still in the queue is not sent. */
  @Post(':id/cancel') @HttpCode(200) @RequirePerm('sys.bulk_message.cancel') cancel(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Param('id', ParseUUIDPipe) id: string, @Body() d: BulkActDto) { return this.svc.act(u, ctx, id, 'cancel', d); }
}

/** CommunicationModule (04, I; com_; Phase 5g): templates, the message log and bulk messages, sent in the background through a provider adapter. */
@Module({
  imports: [IntegrationsModule],
  providers: [MessageQueue, EmailCredentialService, ConnectionService, MessageService, BulkMessageService],
  controllers: [EmailCredentialsController, ConnectionsController, MessageTemplatesController, MessagesController, BulkMessagesController],
  exports: [MessageService],
})
export class CommunicationModule {}
