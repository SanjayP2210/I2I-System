import { ConflictException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  addressFor, Channel, CHANNELS, fillTemplate, MESSAGE_STATUSES, MessagePurpose, MESSAGE_PURPOSES, MessageStatus, messagingSettingsOf, MessagingSettings, providerRefusal, recipientSkip, templateRefusal,
} from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, paging } from '../common/list';
import { ExportColumn } from '../common/list-tools';
import { partyScope, scopeUserIds } from '../common/sales-scope';
import { JobOutcome, JobQueue } from '../integrations/job-queue';
import { day, Db, fail, Tx, userNames } from '../service/ser-docs';
import { SecretBoxError } from '../integrations/secret-box';
import { EmailCredentialService } from './email-settings';
import { messageAdapterFor, MessageError } from './message.adapter';
import { isProductionEnv, isStaging, realProviders, STAGING_PROVIDER_REFUSAL } from '../common/runtime';
import type { MessageListQuery, RetryDto, SendMessageDto, TemplateDto, TemplateListQuery, UpdateTemplateDto } from './communication.dto';

/** The queue of the messages: its own instance, beside the e-invoice one. */
@Injectable()
export class MessageQueue extends JobQueue {}

export interface QueuedMessage { id: string; tenantId: string; maxAttempts: number }
export interface MessageRow { id: string; createdAt: Date; channelLabel: string; purposeLabel: string; partyName: string | null; address: string; subject: string | null; templateName: string | null; bulkNo: string | null; statusLabel: string; attempts: number; sentAt: Date | null; error: string | null }

const TEMPLATE = 'sys.message_template';
const MESSAGE = 'sys.message';
const INCLUDE = { party: { select: { id: true, code: true, name: true } }, template: { select: { id: true, code: true, name: true } }, bulk: { select: { id: true, docNo: true } } } as const;

/**
 * Templates and the message log (5g, /communication/templates and /messages). A message is written to the log (QUEUED)
 * in the request's transaction and sent by a background job after the commit (BullMQ with Redis, else in-process),
 * through the company's provider for the channel. A failure that may pass is retried with back-off; the last one marks
 * it FAILED, and a user may retry it. Test providers send nothing and are refused in production, when a message is
 * queued and again when it is sent. Never to an inactive party, or a promotional one to a party that asked for none.
 */
@Injectable()
export class MessageService implements OnModuleInit {
  private readonly log = new Logger('Messages');
  constructor(private prisma: PrismaService, readonly audit: AuditService, private queue: MessageQueue, private creds: EmailCredentialService) {}

  onModuleInit() { this.queue.start('messages', (id, attempt) => this.process(id, attempt)); }

  async settings(db: Db, tenantId: string): Promise<MessagingSettings> {
    const t = await db.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } });
    return messagingSettingsOf((t.settings as { messaging?: Partial<MessagingSettings> } | null)?.messaging);
  }

  /** The company's provider for a channel; refused when none is chosen, or a test one is in production. */
  async provider(db: Db, tenantId: string, channel: Channel) {
    const s = await this.settings(db, tenantId);
    const name = channel === 'EMAIL' ? s.emailProvider : s.smsProvider;
    // Staging (APP_ENV=staging) refuses a real provider here too, so nothing is even queued for it.
    const why = providerRefusal(channel, s, isProductionEnv()) ?? (isStaging() && realProviders({ messaging: { emailProvider: name } }).length ? STAGING_PROVIDER_REFUSAL : null);
    if (why) throw fail('PROVIDER_NOT_SET', why);
    return { name, settings: s };
  }

  // ---------------------------------------------------------------- templates

  async templates(u: AuthUser, q: TemplateListQuery) {
    const p = paging(q);
    const text = q.q?.trim();
    const has = { contains: text, mode: 'insensitive' as const };
    const where: Prisma.MessageTemplateWhereInput = {
      tenantId: u.tenantId, ...(q.channel ? { channel: q.channel } : {}), ...(q.purpose ? { purpose: q.purpose } : {}), ...(q.isActive ? { isActive: q.isActive === 'true' } : {}), ...(text ? { OR: [{ code: has }, { name: has }, { subject: has }] } : {}),
    };
    const [items, total] = await Promise.all([this.prisma.messageTemplate.findMany({ where, orderBy: { name: 'asc' }, take: p.take, skip: p.skip }), this.prisma.messageTemplate.count({ where })]);
    return listPage(items, total, p);
  }
  async template(u: AuthUser, id: string, db: Db = this.prisma) {
    const row = await db.messageTemplate.findFirst({ where: { id, tenantId: u.tenantId } });
    if (!row) throw new NotFoundException('Template not found');
    return row;
  }
  /** An active template, to send from. */
  async usableTemplate(u: AuthUser, id: string, db: Db) {
    const t = await this.template(u, id, db);
    if (!t.isActive) throw fail('TEMPLATE_INACTIVE', `Template ${t.name} is inactive`, 'templateId');
    return t;
  }

  private templateData(dto: TemplateDto) {
    const subject = dto.subject?.trim() || null;
    const why = templateRefusal({ channel: dto.channel as Channel, subject, body: dto.body });
    if (why) throw fail('TEMPLATE_INVALID', why, /subject/.test(why) ? 'subject' : 'body');
    return { code: dto.code.trim().toUpperCase(), name: dto.name.trim(), channel: dto.channel, purpose: dto.purpose, subject, body: dto.body.trim(), dltTemplateId: dto.dltTemplateId?.trim() || null, ...(dto.isActive === undefined ? {} : { isActive: dto.isActive }) };
  }
  private async uniqueCode<T>(run: () => Promise<T>): Promise<T> {
    try { return await run(); } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException({ code: 'CODE_EXISTS', message: 'A template with this code exists', fieldErrors: [{ field: 'code', message: 'Exists' }] });
      throw e;
    }
  }
  createTemplate(u: AuthUser, dto: TemplateDto) {
    const data = this.templateData(dto);
    return this.uniqueCode(() => this.prisma.$transaction(async (tx) => {
      const row = await tx.messageTemplate.create({ data: { ...data, tenantId: u.tenantId, createdBy: u.userId, updatedBy: u.userId } });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: TEMPLATE, entityId: row.id, after: data }, tx);
      return row;
    }));
  }
  /** Changes a template; messages and bulk messages already made keep their text. The channel is fixed. */
  updateTemplate(u: AuthUser, id: string, { rowVersion, ...dto }: UpdateTemplateDto) {
    const data = this.templateData(dto);
    return this.uniqueCode(() => this.prisma.$transaction(async (tx) => {
      const before = await this.template(u, id, tx);
      if (before.channel !== data.channel) throw fail('CHANNEL_FIXED', 'A template keeps its channel: make a new one', 'channel');
      const res = await tx.messageTemplate.updateMany({ where: { id, tenantId: u.tenantId, rowVersion }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: TEMPLATE, entityId: id, before, after: data }, tx);
      return this.template(u, id, tx);
    }));
  }

  // ---------------------------------------------------------------- sending

  /** What the {{fields}} of a template stand for, for one party in this branch. */
  async values(db: Db, tenantId: string, branchId: string) {
    const [t, b] = await Promise.all([db.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { name: true } }), db.branch.findFirstOrThrow({ where: { id: branchId, tenantId }, select: { name: true } })]);
    const [y, m, d] = new Date().toISOString().slice(0, 10).split('-');
    return (party: { name: string; code: string }) => ({ party_name: party.name, party_code: party.code, company: t.name, branch: b.name, date: `${d}-${m}-${y}` });
  }

  /** Hands queued messages to the background queue after the commit; one the queue cannot take is marked failed. */
  async dispatch(messages: readonly QueuedMessage[]) {
    for (const m of messages) {
      try { await this.queue.add(m.id, m.maxAttempts); } catch (e) {
        this.log.error(`Message ${m.id} not queued: ${(e as Error).message}`);
        await this.prisma.message.updateMany({ where: { id: m.id, tenantId: m.tenantId, status: 'QUEUED' }, data: { status: 'FAILED', error: 'The message queue did not take it: retry it' } });
      }
    }
  }

  /** One message to a party from a template, now. */
  async send(u: AuthUser, ctx: WorkContext, dto: SendMessageDto) {
    const row = await this.prisma.$transaction(async (tx) => {
      const t = await this.usableTemplate(u, dto.templateId, tx);
      const channel = t.channel as Channel;
      const { name: provider, settings } = await this.provider(tx, u.tenantId, channel);
      const scope = await scopeUserIds(tx, u);
      const party = await tx.party.findFirst({ where: { id: dto.partyId, tenantId: u.tenantId, ...partyScope(scope) }, select: { id: true, code: true, name: true, email: true, phone: true, noPromotions: true, isActive: true } });
      if (!party) throw new NotFoundException('Party not found');
      const skip = recipientSkip(channel, t.purpose as MessagePurpose, party);
      if (skip) throw fail('RECIPIENT_REFUSED', `${party.name}: ${skip.toLowerCase()}`, 'partyId');
      const values = (await this.values(tx, u.tenantId, ctx.branchId))(party);
      const m = await tx.message.create({
        data: {
          tenantId: u.tenantId, branchId: ctx.branchId, channel, purpose: t.purpose, templateId: t.id, partyId: party.id, address: addressFor(channel, party)!, subject: t.subject ? fillTemplate(t.subject, values) : null, body: fillTemplate(t.body, values),
          provider, maxAttempts: settings.maxAttempts, queuedBy: u.userId, createdBy: u.userId, updatedBy: u.userId,
        },
      });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'QUEUE', entity: MESSAGE, entityId: m.id, after: { channel, template: t.code, partyId: party.id, provider } }, tx);
      return m;
    });
    await this.dispatch([row]);
    return this.get(u, ctx, row.id);
  }

  /** A user sends a failed message again; a message stuck in the queue for ten minutes too. */
  async retry(u: AuthUser, ctx: WorkContext, id: string, dto: RetryDto) {
    const m = await this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      const stuck = before.status === 'QUEUED' && Date.now() - before.updatedAt.getTime() > 600_000;
      if (before.status !== 'FAILED' && !stuck) throw fail('INVALID_STATUS', `Message is ${MESSAGE_STATUSES[before.status as MessageStatus]}: only a failed one is sent again`);
      const { name: provider, settings } = await this.provider(tx, u.tenantId, before.channel as Channel);
      if (before.partyId) {
        const party = await tx.party.findFirstOrThrow({ where: { id: before.partyId, tenantId: u.tenantId }, select: { email: true, phone: true, noPromotions: true, isActive: true } });
        const skip = recipientSkip(before.channel as Channel, before.purpose as MessagePurpose, { ...party, email: before.address, phone: before.address });
        if (skip) throw fail('RECIPIENT_REFUSED', skip);
      }
      const res = await tx.message.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: before.status }, data: { status: 'QUEUED', attempts: 0, error: null, provider, maxAttempts: settings.maxAttempts, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'RETRY', entity: MESSAGE, entityId: id, before: { status: before.status, error: before.error } }, tx);
      return { id, tenantId: u.tenantId, maxAttempts: settings.maxAttempts };
    });
    await this.dispatch([m]);
    return this.get(u, ctx, id);
  }

  /** The job: sends one queued message and writes what happened. A message that is no longer queued is left alone. */
  async process(id: string, attempt: number): Promise<JobOutcome> {
    // tenant-scan: ok queue job: the id comes from the queue, not from a user; every write below uses the row's own tenantId
    const m = await this.prisma.message.findUnique({ where: { id }, include: { template: { select: { dltTemplateId: true } } } });
    if (!m || m.status !== 'QUEUED') return 'DONE';
    const s = await this.settings(this.prisma, m.tenantId);
    const channel = m.channel as Channel;
    try {
      const password = m.provider === 'SMTP' ? await this.creds.load(m.tenantId) : '';
      const { ref } = await messageAdapterFor(m.provider, { settings: s, password }).send({
        id, channel, to: m.address, subject: m.subject, body: m.body, from: channel === 'EMAIL' ? s.emailFrom : s.smsSenderId, fromName: s.emailFromName, dltTemplateId: m.template?.dltTemplateId ?? null,
      });
      await this.prisma.$transaction(async (tx) => {
        await tx.message.update({ where: { id, tenantId: m.tenantId }, data: { status: 'SENT', attempts: attempt, providerRef: ref, sentAt: new Date(), error: null, rowVersion: { increment: 1 } } });
        await this.audit.log({ tenantId: m.tenantId, userId: m.queuedBy ?? undefined, action: 'SENT', entity: MESSAGE, entityId: id, after: { provider: m.provider, attempt, ref } }, tx);
      });
      return 'DONE';
    } catch (e) {
      const error = (e instanceof Error ? e.message : String(e)).slice(0, 500);
      const again = (e instanceof MessageError ? e.retryable : !(e instanceof SecretBoxError)) && attempt < m.maxAttempts;
      await this.prisma.$transaction(async (tx) => {
        await tx.message.update({ where: { id, tenantId: m.tenantId }, data: { attempts: attempt, error, ...(again ? {} : { status: 'FAILED', rowVersion: { increment: 1 } }) } });
        if (!again) await this.audit.log({ tenantId: m.tenantId, userId: m.queuedBy ?? undefined, action: 'SEND_FAILED', entity: MESSAGE, entityId: id, after: { provider: m.provider, attempt }, reason: error }, tx);
      });
      if (!again) await this.queue.deadLetter(id, error).catch((x: unknown) => this.log.error(`Dead letter of ${id}: ${(x as Error).message}`));
      return again ? 'RETRY' : 'DONE';
    }
  }

  // ---------------------------------------------------------------- the log

  /** Messages of the branch, any year; a Sales user with own parties sees those of their parties. */
  private async where(db: Db, u: AuthUser, ctx: WorkContext, extra: Prisma.MessageWhereInput = {}): Promise<Prisma.MessageWhereInput> {
    const scope = await scopeUserIds(db, u);
    return { tenantId: u.tenantId, branchId: ctx.branchId, ...(scope ? { party: partyScope(scope) } : {}), AND: [extra] };
  }
  private async load(db: Db, u: AuthUser, ctx: WorkContext, id: string) {
    const row = await db.message.findFirst({ where: await this.where(db, u, ctx, { id }) });
    if (!row) throw new NotFoundException('Message not found');
    return row;
  }
  async get(u: AuthUser, ctx: WorkContext, id: string) {
    await this.load(this.prisma, u, ctx, id);
    const row = await this.prisma.message.findUniqueOrThrow({ where: { tenantId: u.tenantId, id }, include: INCLUDE });
    return { ...row, queuedByName: (await userNames(this.prisma, u.tenantId, [row.queuedBy]))(row.queuedBy) };
  }

  private listWhere(u: AuthUser, ctx: WorkContext, q: MessageListQuery) {
    const text = q.q?.trim();
    const has = { contains: text, mode: 'insensitive' as const };
    return this.where(this.prisma, u, ctx, {
      ...(q.status ? { status: q.status } : {}), ...(q.channel ? { channel: q.channel } : {}), ...(q.partyId ? { partyId: q.partyId } : {}), ...(q.bulkId ? { bulkId: q.bulkId } : {}),
      ...(q.from || q.to ? { createdAt: { ...(q.from ? { gte: day(q.from) } : {}), ...(q.to ? { lt: new Date(day(q.to).getTime() + 86_400_000) } : {}) } } : {}),
      ...(text ? { OR: [{ address: has }, { subject: has }, { party: { name: has } }, { template: { name: has } }, { bulk: { docNo: has } }] } : {}),
    });
  }
  async list(u: AuthUser, ctx: WorkContext, q: MessageListQuery) {
    const p = paging(q);
    const where = await this.listWhere(u, ctx, q);
    const [items, total] = await Promise.all([this.prisma.message.findMany({ where, orderBy: { createdAt: 'desc' }, take: p.take, skip: p.skip, include: INCLUDE }), this.prisma.message.count({ where })]);
    return listPage(items, total, p);
  }
  async exportRows(u: AuthUser, ctx: WorkContext, q: MessageListQuery, take: number): Promise<MessageRow[]> {
    const rows = await this.prisma.message.findMany({ where: await this.listWhere(u, ctx, q), orderBy: { createdAt: 'desc' }, take, include: INCLUDE });
    return rows.map((r) => ({
      id: r.id, createdAt: r.createdAt, channelLabel: CHANNELS[r.channel as Channel], purposeLabel: MESSAGE_PURPOSES[r.purpose as MessagePurpose], partyName: r.party?.name ?? null, address: r.address, subject: r.subject, templateName: r.template?.name ?? null,
      bulkNo: r.bulk?.docNo ?? null, statusLabel: MESSAGE_STATUSES[r.status as MessageStatus], attempts: r.attempts, sentAt: r.sentAt, error: r.error,
    }));
  }
  columns(): ExportColumn<MessageRow>[] {
    return [
      { header: 'Queued at', field: 'createdAt' }, { header: 'Channel', field: 'channelLabel' }, { header: 'Purpose', field: 'purposeLabel' }, { header: 'Party', field: 'partyName' }, { header: 'To', field: 'address' }, { header: 'Subject', field: 'subject' },
      { header: 'Template', field: 'templateName' }, { header: 'Bulk message', field: 'bulkNo' }, { header: 'Status', field: 'statusLabel' }, { header: 'Attempts', field: 'attempts' }, { header: 'Sent at', field: 'sentAt' }, { header: 'Error', field: 'error' },
    ];
  }

  /** Cancels what a bulk message still has in the queue (in its cancel transaction). */
  async cancelQueued(tx: Tx, u: AuthUser, bulkId: string) {
    return (await tx.message.updateMany({ where: { tenantId: u.tenantId, bulkId, status: 'QUEUED' }, data: { status: 'CANCELLED', error: 'The bulk message was cancelled', ...versionBump(u) } })).count;
  }
}
