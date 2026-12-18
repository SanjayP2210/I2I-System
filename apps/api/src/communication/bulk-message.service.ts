import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { addressFor, BULK_MESSAGE_DOC, BULK_STATUS_LABEL, BulkAudience, bulkRefusal, BulkStatus, Channel, CHANNELS, fillTemplate, MessagePurpose, recipientSkip } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, paging } from '../common/list';
import { ExportColumn } from '../common/list-tools';
import { partyScope, scopeUserIds } from '../common/sales-scope';
import { NumberingService } from '../numbering/numbering.service';
import { ApprovalService } from '../workflow/approval.service';
import { FlowAction, refuseStatus, runFlow } from '../accounts/doc-flow';
import { assertInYear, dateRange, Db, fail, Tx, userNames, waitingFor } from '../service/ser-docs';
import { MessageService, QueuedMessage } from './message.service';
import type { BulkActDto, BulkListQuery, BulkMessageDto, UpdateBulkMessageDto } from './communication.dto';

const { docType: DOC, label: LABEL } = BULK_MESSAGE_DOC;
const INCLUDE = { template: { select: { id: true, code: true, name: true } } } as const;
export interface BulkRow { id: string; docNo: string; docDate: Date; channelLabel: string; templateName: string; subject: string | null; recipientCount: number; enteredByName: string | null; statusLabel: string }

/**
 * Bulk Messages (5g, /communication/bulk; legacy Email Bulk Entry, SMS Bulk Entry): a template to many parties. Saving
 * fixes the text and the list of recipients (active parties with a usable address; none that asked for no promotional
 * messages), so the approver sees exactly what goes out. Approved by another user (Approval Rules, amount 0); the last
 * approval writes one message per recipient to the log and queues them. Cancelling one already approved stops what is
 * still in the queue. BM numbers on saving; branch, year and Sales scope; rowVersion; audited in the transaction.
 */
@Injectable()
export class BulkMessageService {
  constructor(private prisma: PrismaService, readonly audit: AuditService, private numbering: NumberingService, private approvals: ApprovalService, private messages: MessageService) {}

  private listWhere(u: AuthUser, ctx: WorkContext, q: BulkListQuery): Prisma.BulkMessageWhereInput {
    const text = q.q?.trim();
    const has = { contains: text, mode: 'insensitive' as const };
    return {
      tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, ...(q.status ? { status: q.status } : {}), ...(q.channel ? { channel: q.channel } : {}), ...dateRange(q.from, q.to),
      ...(text ? { OR: [{ docNo: has }, { subject: has }, { template: { name: has } }, { remarks: has }] } : {}),
    };
  }
  async list(u: AuthUser, ctx: WorkContext, q: BulkListQuery) {
    const p = paging(q);
    const where = this.listWhere(u, ctx, q);
    const [items, total] = await Promise.all([this.prisma.bulkMessage.findMany({ where, orderBy: [{ docDate: 'desc' }, { docNo: 'desc' }], take: p.take, skip: p.skip, include: INCLUDE }), this.prisma.bulkMessage.count({ where })]);
    const name = await userNames(this.prisma, u.tenantId, items.map((r) => r.enteredBy));
    return listPage(items.map((r) => ({ ...r, enteredByName: name(r.enteredBy) })), total, p);
  }
  async exportRows(u: AuthUser, ctx: WorkContext, q: BulkListQuery, take: number): Promise<BulkRow[]> {
    const rows = await this.prisma.bulkMessage.findMany({ where: this.listWhere(u, ctx, q), orderBy: [{ docDate: 'desc' }, { docNo: 'desc' }], take, include: INCLUDE });
    const name = await userNames(this.prisma, u.tenantId, rows.map((r) => r.enteredBy));
    return rows.map((r) => ({ id: r.id, docNo: r.docNo, docDate: r.docDate, channelLabel: CHANNELS[r.channel as Channel], templateName: r.template.name, subject: r.subject, recipientCount: r.recipientCount, enteredByName: name(r.enteredBy), statusLabel: BULK_STATUS_LABEL[r.status as BulkStatus] }));
  }
  columns(): ExportColumn<BulkRow>[] {
    return [
      { header: 'Number', field: 'docNo' }, { header: 'Date', field: 'docDate' }, { header: 'Channel', field: 'channelLabel' }, { header: 'Template', field: 'templateName' }, { header: 'Subject', field: 'subject' }, { header: 'Recipients', field: 'recipientCount' },
      { header: 'Created by', field: 'enteredByName' }, { header: 'Status', field: 'statusLabel' },
    ];
  }

  private async load(db: Db, u: AuthUser, ctx: WorkContext, id: string) {
    const row = await db.bulkMessage.findFirst({ where: { id, tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode } });
    if (!row) throw new NotFoundException('Bulk message not found');
    return row;
  }

  async get(u: AuthUser, ctx: WorkContext, id: string, db: Db = this.prisma) {
    await this.load(db, u, ctx, id);
    const row = await db.bulkMessage.findUniqueOrThrow({ where: { tenantId: u.tenantId, id }, include: { ...INCLUDE, branch: { select: { code: true, name: true } }, recipients: { take: 200, orderBy: { party: { name: 'asc' } }, select: { id: true, address: true, party: { select: { id: true, code: true, name: true } } } } } });
    const counts = await db.message.groupBy({ by: ['status'], where: { tenantId: u.tenantId, bulkId: id }, _count: { _all: true } });
    const name = await userNames(db, u.tenantId, [row.enteredBy, row.authBy]);
    return {
      ...row, enteredByName: name(row.enteredBy), authByName: name(row.authBy), waitingFor: await waitingFor(this.approvals, db, u.tenantId, DOC, row, 0),
      progress: Object.fromEntries(counts.map((c) => [c.status, c._count._all])) as Record<string, number>,
    };
  }

  /** The active, approved parties an audience names, in the user's Sales scope, split into who can receive the message and how many cannot. */
  private async audience(db: Db, u: AuthUser, a: BulkAudience, channel: Channel, purpose: MessagePurpose) {
    const scope = await scopeUserIds(db, u);
    const parties = await db.party.findMany({
      where: {
        tenantId: u.tenantId, isActive: true, approvalStatus: 'APPROVED', ...partyScope(scope), ...(a.partyType === 'ALL' ? {} : { type: { in: [a.partyType, 'BOTH'] } }), ...(a.stateId ? { stateId: a.stateId } : {}), ...(a.partyIds?.length ? { id: { in: a.partyIds } } : {}),
      },
      orderBy: { name: 'asc' }, take: 20_000, select: { id: true, code: true, name: true, email: true, phone: true, noPromotions: true, isActive: true },
    });
    const seen = new Set<string>();
    const recipients: { partyId: string; address: string; party: { code: string; name: string } }[] = [];
    const skipped: { name: string; reason: string }[] = [];
    for (const p of parties) {
      const address = addressFor(channel, p);
      const why = recipientSkip(channel, purpose, p) ?? (seen.has(address!) ? 'Same address as another party' : null);
      if (why) { skipped.push({ name: p.name, reason: why }); continue; }
      seen.add(address!);
      recipients.push({ partyId: p.id, address: address!, party: { code: p.code, name: p.name } });
    }
    return { recipients, skipped };
  }

  /** Who would get it and what it says to the first of them: the preview on the form. */
  async preview(u: AuthUser, ctx: WorkContext, dto: BulkMessageDto) {
    const t = await this.messages.usableTemplate(u, dto.templateId, this.prisma);
    const { recipients, skipped } = await this.audience(this.prisma, u, dto.audience, t.channel as Channel, t.purpose as MessagePurpose);
    const values = await this.messages.values(this.prisma, u.tenantId, ctx.branchId);
    const first = recipients[0]?.party;
    return {
      recipients: recipients.length, skipped: skipped.length, skippedSample: skipped.slice(0, 20), sample: recipients.slice(0, 20).map((r) => ({ name: r.party.name, address: r.address })),
      subject: first && t.subject ? fillTemplate(t.subject, values(first)) : t.subject, body: first ? fillTemplate(t.body, values(first)) : t.body,
    };
  }

  private async prepare(tx: Tx, u: AuthUser, ctx: WorkContext, dto: BulkMessageDto) {
    const docDate = await assertInYear(tx, u.tenantId, ctx.fyCode, dto.docDate);
    const t = await this.messages.usableTemplate(u, dto.templateId, tx);
    const { settings } = await this.messages.provider(tx, u.tenantId, t.channel as Channel);
    const { recipients, skipped } = await this.audience(tx, u, dto.audience, t.channel as Channel, t.purpose as MessagePurpose);
    const why = bulkRefusal({ recipients: recipients.length, max: settings.bulkMaxRecipients });
    if (why) throw fail('AUDIENCE_REFUSED', why, 'audience');
    return {
      header: { docDate, templateId: t.id, channel: t.channel, purpose: t.purpose, subject: t.subject, body: t.body, audience: { ...dto.audience } as Prisma.InputJsonObject, remarks: dto.remarks?.trim() || null, recipientCount: recipients.length, skippedCount: skipped.length },
      recipients: recipients.map((r) => ({ tenantId: u.tenantId, partyId: r.partyId, address: r.address, createdBy: u.userId, updatedBy: u.userId })),
    };
  }

  create(u: AuthUser, ctx: WorkContext, dto: BulkMessageDto) {
    return this.prisma.$transaction(async (tx) => {
      const { header, recipients } = await this.prepare(tx, u, ctx, dto);
      const docNo = await this.numbering.next({ tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode }, BULK_MESSAGE_DOC.series, tx);
      const row = await tx.bulkMessage.create({ data: { ...header, tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, docNo, enteredBy: u.userId, createdBy: u.userId, updatedBy: u.userId } });
      await tx.bulkRecipient.createMany({ data: recipients.map((r) => ({ ...r, docId: row.id })) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: DOC, entityId: row.id, after: { docNo, ...header } }, tx);
      return this.get(u, ctx, row.id, tx);
    }, { timeout: 30_000 });
  }

  /** Changes a draft or rejected one: the text and the recipients are taken afresh from the template and the parties. */
  update(u: AuthUser, ctx: WorkContext, id: string, { rowVersion, ...dto }: UpdateBulkMessageDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await refuseStatus(this.audit, u, DOC, LABEL, before, 'edit');
      const { header, recipients } = await this.prepare(tx, u, ctx, dto);
      const res = await tx.bulkMessage.updateMany({ where: { id, tenantId: u.tenantId, rowVersion, status: before.status }, data: { ...header, status: 'DR', approvalStep: null, approverIds: [], ...versionBump(u) } });
      assertVersionMatched(res.count);
      await tx.bulkRecipient.deleteMany({ where: { docId: id } });
      await tx.bulkRecipient.createMany({ data: recipients.map((r) => ({ ...r, docId: id })) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: DOC, entityId: id, before, after: header }, tx);
      return this.get(u, ctx, id, tx);
    }, { timeout: 30_000 });
  }

  /** Submit, approve (the last approval queues the messages), reject and cancel with a reason. */
  async act(u: AuthUser, ctx: WorkContext, id: string, action: FlowAction, dto: BulkActDto) {
    const queued: QueuedMessage[] = [];
    await this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await runFlow(tx, this.audit, this.approvals, u, before, action, dto, {
        docType: DOC, label: LABEL, amount: () => '0', update: (t, where, data) => t.bulkMessage.updateMany({ where, data }),
        check: async (t, r) => { await this.messages.provider(t, u.tenantId, r.channel as Channel); },
        post: async (t, r) => {
          const { name: provider, settings } = await this.messages.provider(t, u.tenantId, r.channel as Channel);
          const values = await this.messages.values(t, u.tenantId, r.branchId);
          // A party may have been deactivated or asked for no promotions since the save: it is left out now.
          const rows = (await t.bulkRecipient.findMany({ where: { docId: r.id }, include: { party: { select: { code: true, name: true, noPromotions: true, isActive: true } } } }))
            .filter((x) => !recipientSkip(r.channel as Channel, r.purpose as MessagePurpose, { ...x.party, email: x.address, phone: x.address }));
          await t.message.createMany({
            data: rows.map((x) => ({
              tenantId: u.tenantId, branchId: r.branchId, channel: r.channel, purpose: r.purpose, templateId: r.templateId, bulkId: r.id, partyId: x.partyId, address: x.address, subject: r.subject ? fillTemplate(r.subject, values(x.party)) : null,
              body: fillTemplate(r.body, values(x.party)), provider, maxAttempts: settings.maxAttempts, queuedBy: u.userId, createdBy: u.userId, updatedBy: u.userId,
            })),
          });
          queued.push(...(await t.message.findMany({ where: { bulkId: r.id }, select: { id: true, tenantId: true, maxAttempts: true } })));
          return {};
        },
        cancelPosted: async (t, r) => { await this.messages.cancelQueued(t, u, r.id); },
      });
    }, { timeout: 60_000 });
    await this.messages.dispatch(queued);
    return this.get(u, ctx, id);
  }
}
