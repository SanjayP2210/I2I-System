import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  ACTIVITY_KINDS, ACTIVITY_STATUS_LABEL, ActivityAction, activityActionRefusal, activityCloseRefusal, ActivityKind, ActivityStatus, handoffRefusal, INQUIRY_SOURCES, InquirySource, linesToQuote, linesToService, nextActionRefusal, VISIT_TYPES, VisitType,
} from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { refuseAudited } from '../common/refusal';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, paging } from '../common/list';
import { ExportColumn } from '../common/list-tools';
import { partyScope, scopeUserIds } from '../common/sales-scope';
import { NumberingService } from '../numbering/numbering.service';
import { MasterApprovalService } from '../masters/master-approval';
import { ServiceRequestService } from '../service/service-request.service';
import { assertInYear, dateRange, day, Db, fail, handOffDate, num, today, Tx, userNames, ymd } from '../service/ser-docs';
import { SalesDocsService } from './sales-docs.service';
import type { ActivityCloseDto, ActivityDto, ActivityListQuery, ActivityServiceDto, UpdateActivityDto } from './activity.dto';
import type { SalesActDto } from './sales.dto';

const INCLUDE = {
  party: { select: { id: true, code: true, name: true } }, owner: { select: { id: true, fullName: true } }, inquiry: { select: { id: true, docNo: true } },
  lines: {
    orderBy: { seq: 'asc' as const },
    include: { item: { select: { id: true, code: true, name: true } }, uom: { select: { code: true } }, quotation: { select: { id: true, docNo: true, status: true } }, serviceRequest: { select: { id: true, docNo: true, status: true } } },
  },
} as const;

export interface ActivityRow {
  id: string; docNo: string; docDate: Date; typeLabel: string; partyName: string; contactPerson: string | null; products: string; ownerName: string; nextAction: string | null; nextActionOn: Date | null; conclusion: string | null; statusLabel: string;
}

/**
 * Sales Activity (5f; 08 "Inquiry Entry", "Visit Entry"; 12 Sales 2.1, 2.2): inquiries (/sales/inquiries) and visit
 * reports (/sales/visits) of a customer or a prospect, with the products talked about, the outcome and the next action.
 * A line that asks for a quotation or for service hands off to a draft quotation or service request and keeps its
 * number. Numbered on saving (INQ, VR); no approval step (06); closed with remarks once nothing waits. Branch, year
 * and Sales scope (a prospect follows its owner); rowVersion; audited in the same transaction; approved masters only.
 */
@Injectable()
export class SalesActivityService {
  constructor(
    private prisma: PrismaService, readonly audit: AuditService, private numbering: NumberingService, private masters: MasterApprovalService,
    private docs: SalesDocsService, private requests: ServiceRequestService,
  ) {}

  private async where(db: Db, u: AuthUser, ctx: WorkContext, kind: ActivityKind, extra: Prisma.SalesActivityWhereInput = {}): Promise<Prisma.SalesActivityWhereInput> {
    const scope = await scopeUserIds(db, u);
    return { tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, kind, AND: [scope ? { OR: [{ party: partyScope(scope) }, { ownerId: { in: scope } }] } : {}, extra] };
  }

  private listWhere(u: AuthUser, ctx: WorkContext, kind: ActivityKind, q: ActivityListQuery) {
    const text = q.q?.trim();
    const has = { contains: text, mode: 'insensitive' as const };
    return this.where(this.prisma, u, ctx, kind, {
      ...(q.status ? { status: q.status } : {}), ...(q.source ? { source: q.source } : {}), ...(q.visitType ? { visitType: q.visitType } : {}), ...(q.partyId ? { partyId: q.partyId } : {}), ...(q.ownerId ? { ownerId: q.ownerId } : {}),
      ...(q.due === 'true' ? { status: 'OP', nextActionOn: { lte: day(today()) } } : {}), ...dateRange(q.from, q.to),
      ...(text ? { OR: [
        { docNo: has }, { party: { name: has } }, { prospectName: has }, { contactPerson: has }, { exhibition: has }, { conclusion: has }, { owner: { fullName: has } },
        { lines: { some: { OR: [{ item: { code: has } }, { item: { name: has } }, { quotation: { docNo: has } }, { serviceRequest: { docNo: has } }] } } },
      ] } : {}),
    });
  }

  async list(u: AuthUser, ctx: WorkContext, kind: ActivityKind, q: ActivityListQuery) {
    const p = paging(q);
    const where = await this.listWhere(u, ctx, kind, q);
    const [items, total] = await Promise.all([
      this.prisma.salesActivity.findMany({ where, orderBy: q.due === 'true' ? [{ nextActionOn: 'asc' }] : [{ docDate: 'desc' }, { docNo: 'desc' }], take: p.take, skip: p.skip, include: INCLUDE }),
      this.prisma.salesActivity.count({ where }),
    ]);
    return listPage(items, total, p);
  }

  async exportRows(u: AuthUser, ctx: WorkContext, kind: ActivityKind, q: ActivityListQuery, take: number): Promise<ActivityRow[]> {
    const rows = await this.prisma.salesActivity.findMany({ where: await this.listWhere(u, ctx, kind, q), orderBy: [{ docDate: 'desc' }, { docNo: 'desc' }], take, include: INCLUDE });
    return rows.map((r) => ({
      id: r.id, docNo: r.docNo, docDate: r.docDate, typeLabel: kind === 'INQUIRY' ? INQUIRY_SOURCES[r.source as InquirySource] : VISIT_TYPES[r.visitType as VisitType], partyName: r.party?.name ?? r.prospectName ?? '',
      contactPerson: r.contactPerson, products: r.lines.map((l) => l.item.code).join(', '), ownerName: r.owner.fullName, nextAction: r.nextAction, nextActionOn: r.nextActionOn, conclusion: r.conclusion, statusLabel: ACTIVITY_STATUS_LABEL[r.status as ActivityStatus],
    }));
  }

  columns(kind: ActivityKind): ExportColumn<ActivityRow>[] {
    return [
      { header: kind === 'INQUIRY' ? 'Inquiry no' : 'Report no', field: 'docNo' }, { header: 'Date', field: 'docDate' }, { header: kind === 'INQUIRY' ? 'Source' : 'Visit type', field: 'typeLabel' }, { header: 'Party', field: 'partyName' },
      { header: 'Contact person', field: 'contactPerson' }, { header: 'Products', field: 'products' }, { header: kind === 'INQUIRY' ? 'Owner' : 'Visit by', field: 'ownerName' }, { header: 'Next action', field: 'nextAction' },
      { header: 'Next action on', field: 'nextActionOn' }, { header: 'Conclusion', field: 'conclusion' }, { header: 'Status', field: 'statusLabel' },
    ];
  }

  /** Active users working in the branch: the owner (Visit By) and the team. */
  async people(u: AuthUser, ctx: WorkContext) {
    const items = await this.prisma.user.findMany({ where: { tenantId: u.tenantId, isActive: true, branches: { some: { branchId: ctx.branchId } } }, orderBy: { fullName: 'asc' }, select: { id: true, fullName: true } });
    return { items, total: items.length };
  }

  private async load(db: Db, u: AuthUser, ctx: WorkContext, kind: ActivityKind, id: string) {
    const row = await db.salesActivity.findFirst({ where: await this.where(db, u, ctx, kind, { id }), include: { lines: { orderBy: { seq: 'asc' } } } });
    if (!row) throw new NotFoundException(`${ACTIVITY_KINDS[kind].label} not found`);
    return row;
  }

  async get(u: AuthUser, ctx: WorkContext, kind: ActivityKind, id: string, db: Db = this.prisma) {
    await this.load(db, u, ctx, kind, id);
    const row = await db.salesActivity.findUniqueOrThrow({ where: { tenantId: u.tenantId, id }, include: { ...INCLUDE, branch: { select: { code: true, name: true } }, visits: { where: { status: { not: 'CN' } }, select: { id: true, docNo: true, docDate: true, status: true }, orderBy: { docDate: 'asc' } } } });
    const name = await userNames(db, u.tenantId, [row.enteredBy, row.closedBy, ...row.teamIds]);
    return { ...row, enteredByName: name(row.enteredBy), closedByName: name(row.closedBy), team: row.teamIds.map((x) => ({ userId: x, fullName: name(x) })), toQuote: linesToQuote(row.lines).length, toService: linesToService(row.lines).length };
  }

  /**
   * Checks an activity: the date in the year; an approved customer in the user's scope, or a prospect's name that is
   * not a party's already; the source (inquiry) or visit type (visit); owner and team active users of the branch; the
   * next action with its date; approved products.
   */
  private async prepare(tx: Tx, u: AuthUser, ctx: WorkContext, kind: ActivityKind, dto: ActivityDto) {
    const { tenantId } = u;
    const docDate = await assertInYear(tx, tenantId, ctx.fyCode, dto.docDate);
    const opt = (v?: string) => v?.trim() || null;
    const prospectName = dto.partyId ? null : opt(dto.prospectName);
    if (!dto.partyId && !prospectName) throw fail('PARTY_REQUIRED', 'Choose the customer, or give the name of the prospect', 'partyId');
    if (dto.partyId) {
      await this.masters.assertUsable(tx, 'party', tenantId, dto.partyId);
      const scope = await scopeUserIds(tx, u);
      if (scope && !(await tx.party.count({ where: { id: dto.partyId, tenantId, ...partyScope(scope) } }))) throw new NotFoundException('party not found');
    } else {
      // 08 Inquiry Entry: checks for a duplicate party.
      const same = await tx.party.findFirst({ where: { tenantId, name: { equals: prospectName!, mode: 'insensitive' } }, select: { code: true, name: true } });
      if (same) throw fail('PARTY_EXISTS', `${same.name} is in Party Master (${same.code}): choose it instead`, 'prospectName');
    }
    if (kind === 'INQUIRY' && !dto.source) throw fail('SOURCE_REQUIRED', 'Choose how the inquiry came', 'source');
    if (kind === 'VISIT' && !dto.visitType) throw fail('VISIT_TYPE_REQUIRED', 'Choose the visit type', 'visitType');
    if (kind === 'VISIT' && dto.inquiryId) {
      const inq = await tx.salesActivity.findFirst({ where: { id: dto.inquiryId, tenantId, branchId: ctx.branchId, kind: 'INQUIRY', status: { not: 'CN' } } });
      if (!inq) throw new NotFoundException('Inquiry not found');
      if (inq.partyId && dto.partyId && inq.partyId !== dto.partyId) throw fail('INQUIRY_OTHER_PARTY', `Inquiry ${inq.docNo} is of another customer`, 'inquiryId');
    }
    const ownerId = dto.ownerId ?? u.userId;
    const teamIds = [...new Set(dto.teamIds ?? [])].filter((x) => x !== ownerId);
    const people = [ownerId, ...teamIds];
    const ok = await tx.user.count({ where: { tenantId, id: { in: people }, isActive: true, branches: { some: { branchId: ctx.branchId } } } });
    if (ok !== people.length) throw fail('USER_INVALID', 'The owner and each team member must be active users working in this branch', 'ownerId');
    const nextWhy = nextActionRefusal(dto.docDate, dto.nextAction, dto.nextActionOn);
    if (nextWhy) throw fail('NEXT_ACTION_INVALID', nextWhy, 'nextActionOn');

    const lines = [];
    for (const l of dto.lines ?? []) {
      await this.masters.assertUsable(tx, 'item', tenantId, l.itemId);
      const item = await tx.item.findFirstOrThrow({ where: { id: l.itemId, tenantId }, select: { uomId: true } });
      lines.push({ id: l.id, itemId: l.itemId, uomId: item.uomId, qty: l.qty ?? 1, remarks: opt(l.remarks), quotationRequired: !!l.quotationRequired, serviceRequired: !!l.serviceRequired });
    }
    const header = {
      kind, docDate, partyId: dto.partyId ?? null, prospectName, contactPerson: opt(dto.contactPerson), contactPhone: opt(dto.contactPhone), contactEmail: opt(dto.contactEmail), address: opt(dto.address),
      source: kind === 'INQUIRY' ? dto.source! : null, exhibition: kind === 'INQUIRY' ? opt(dto.exhibition) : null, visitType: kind === 'VISIT' ? dto.visitType! : null, inquiryId: kind === 'VISIT' ? dto.inquiryId ?? null : null,
      ownerId, teamIds, introRemarks: opt(dto.introRemarks), conclusion: opt(dto.conclusion), remarks: opt(dto.remarks), nextAction: opt(dto.nextAction), nextActionOn: dto.nextActionOn ? day(dto.nextActionOn) : null,
    };
    return { header, lines };
  }

  /** Saved as active, numbered from its series (INQ or VR) of the branch in the same transaction. */
  create(u: AuthUser, ctx: WorkContext, kind: ActivityKind, dto: ActivityDto) {
    return this.prisma.$transaction(async (tx) => {
      const { header, lines } = await this.prepare(tx, u, ctx, kind, dto);
      const docNo = await this.numbering.next({ tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode }, ACTIVITY_KINDS[kind].series, tx);
      const row = await tx.salesActivity.create({ data: { ...header, tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, docNo, enteredBy: u.userId, createdBy: u.userId, updatedBy: u.userId } });
      await tx.salesActivityLine.createMany({ data: lines.map(({ id: _id, ...l }, i) => ({ ...l, tenantId: u.tenantId, docId: row.id, seq: i + 1, createdBy: u.userId, updatedBy: u.userId })) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: ACTIVITY_KINDS[kind].docType, entityId: row.id, after: { docNo, ...header, lines } }, tx);
      return this.get(u, ctx, kind, row.id, tx);
    });
  }

  private async refuse(u: AuthUser, kind: ActivityKind, row: { id: string; status: string }, action: ActivityAction, why = activityActionRefusal(ACTIVITY_KINDS[kind].label, row.status, action), code = 'INVALID_STATUS') {
    if (!why) return;
    await refuseAudited(this.audit, { tenantId: u.tenantId, userId: u.userId, action: 'STATUS_REFUSED', entity: ACTIVITY_KINDS[kind].docType, entityId: row.id, before: { status: row.status }, after: { action }, reason: why }, fail(code, why));
  }

  /** Changes an active one. A line that made a quotation or service request keeps it, with its item; it cannot be removed. */
  update(u: AuthUser, ctx: WorkContext, kind: ActivityKind, id: string, { rowVersion, ...dto }: UpdateActivityDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, kind, id);
      await this.refuse(u, kind, before, 'edit');
      const { header, lines } = await this.prepare(tx, u, ctx, kind, dto);
      const made = before.lines.filter((l) => l.quotationId || l.serviceRequestId);
      for (const m of made) {
        const kept = lines.find((l) => l.id === m.id);
        if (!kept || kept.itemId !== m.itemId) throw fail('LINE_HANDED_OFF', `Line ${m.seq} made a quotation or service request: it stays with its product`, 'lines');
      }
      if (made.length && header.partyId !== before.partyId) throw fail('PARTY_FIXED', 'A quotation or service request was made for this customer', 'partyId');
      const res = await tx.salesActivity.updateMany({ where: { id, tenantId: u.tenantId, rowVersion, status: before.status }, data: { ...header, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await tx.salesActivityLine.deleteMany({ where: { docId: id } });
      await tx.salesActivityLine.createMany({
        data: lines.map(({ id: lineId, ...l }, i) => {
          const m = made.find((x) => x.id === lineId);
          return { ...l, tenantId: u.tenantId, docId: id, seq: i + 1, quotationId: m?.quotationId ?? null, serviceRequestId: m?.serviceRequestId ?? null, createdBy: u.userId, updatedBy: u.userId };
        }),
      });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: ACTIVITY_KINDS[kind].docType, entityId: id, before, after: { ...header, lines } }, tx);
      return this.get(u, ctx, kind, id, tx);
    });
  }

  private async claim(tx: Tx, u: AuthUser, id: string, rowVersion: number, data: Prisma.SalesActivityUncheckedUpdateManyInput = {}) {
    const res = await tx.salesActivity.updateMany({ where: { id, tenantId: u.tenantId, rowVersion, status: 'OP' }, data: { ...data, ...versionBump(u) } });
    assertVersionMatched(res.count);
  }

  /** One draft quotation with every line that asks for one and has none yet, at the items' sales rates; the user's own. */
  makeQuotation(u: AuthUser, ctx: WorkContext, kind: ActivityKind, id: string, dto: SalesActDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, kind, id);
      const lines = linesToQuote(before.lines);
      const why = handoffRefusal({ status: before.status, partyId: before.partyId, waiting: lines.length, what: 'quotation', label: ACTIVITY_KINDS[kind].label });
      await this.refuse(u, kind, before, 'handoff', why, 'HANDOFF_REFUSED');
      await this.claim(tx, u, id, dto.rowVersion);
      const q = await this.docs.createIn(tx, u, ctx, 'quotation', {
        docDate: await handOffDate(tx, u.tenantId, ctx.fyCode, before.docDate), partyId: before.partyId!, contactName: before.contactPerson ?? undefined, contactPhone: before.contactPhone ?? undefined, contactEmail: before.contactEmail ?? undefined,
        notes: `${ACTIVITY_KINDS[kind].label} ${before.docNo}`, lines: lines.map((l) => ({ itemId: l.itemId, qty: num(l.qty), description: l.remarks ?? undefined })),
      });
      await tx.salesActivityLine.updateMany({ where: { tenantId: u.tenantId, id: { in: lines.map((l) => l.id) } }, data: { quotationId: q.id, updatedBy: u.userId } });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'HANDOFF', entity: ACTIVITY_KINDS[kind].docType, entityId: id, after: { quotation: q.docNo, lines: lines.map((l) => l.seq) } }, tx);
      return this.get(u, ctx, kind, id, tx);
    });
  }

  /** A draft service request for one line that asks for service, with the contact as Complaint By. */
  makeServiceRequest(u: AuthUser, ctx: WorkContext, kind: ActivityKind, id: string, dto: ActivityServiceDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, kind, id);
      const line = linesToService(before.lines).find((l) => l.id === dto.lineId);
      const why = handoffRefusal({ status: before.status, partyId: before.partyId, waiting: line ? 1 : 0, what: 'service request', label: ACTIVITY_KINDS[kind].label });
      await this.refuse(u, kind, before, 'handoff', why, 'HANDOFF_REFUSED');
      await this.claim(tx, u, id, dto.rowVersion);
      const r = await this.requests.createIn(tx, u, ctx, {
        docDate: await handOffDate(tx, u.tenantId, ctx.fyCode, before.docDate), partyId: before.partyId!, itemId: line!.itemId, serviceType: dto.serviceType, serviceNature: dto.serviceNature, complaint: dto.complaint, serviceById: dto.serviceById,
        complaintBy: before.contactPerson ?? undefined, complaintMobile: before.contactPhone?.slice(0, 20), remarks: `${ACTIVITY_KINDS[kind].label} ${before.docNo}`,
      });
      await tx.salesActivityLine.update({ where: { tenantId: u.tenantId, id: line!.id }, data: { serviceRequestId: r.id, updatedBy: u.userId } });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'HANDOFF', entity: ACTIVITY_KINDS[kind].docType, entityId: id, after: { serviceRequest: r.docNo, line: line!.seq } }, tx);
      return this.get(u, ctx, kind, id, tx);
    });
  }

  /** Closed with remarks, once no line waits for a quotation or service request. */
  close(u: AuthUser, ctx: WorkContext, kind: ActivityKind, id: string, dto: ActivityCloseDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, kind, id);
      await this.refuse(u, kind, before, 'close');
      await this.refuse(u, kind, before, 'close', activityCloseRefusal({ closeRemarks: dto.closeRemarks, lines: before.lines }), 'CLOSE_REFUSED');
      const on = today();
      const data = { status: 'CL', closeRemarks: dto.closeRemarks.trim(), closedOn: day(on < ymd(before.docDate) ? ymd(before.docDate) : on), closedBy: u.userId };
      await this.claim(tx, u, id, dto.rowVersion, data);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CLOSE', entity: ACTIVITY_KINDS[kind].docType, entityId: id, before: { status: before.status }, after: data }, tx);
      return this.get(u, ctx, kind, id, tx);
    });
  }

  cancel(u: AuthUser, ctx: WorkContext, kind: ActivityKind, id: string, dto: SalesActDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, kind, id);
      await this.refuse(u, kind, before, 'cancel');
      const reason = dto.reason?.trim();
      if (!reason) throw new BadRequestException({ code: 'REASON_REQUIRED', message: `Give a reason to cancel the ${ACTIVITY_KINDS[kind].label.toLowerCase()}`, fieldErrors: [{ field: 'reason', message: 'Required' }] });
      await this.claim(tx, u, id, dto.rowVersion, { status: 'CN', reason });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CANCEL', entity: ACTIVITY_KINDS[kind].docType, entityId: id, before: { status: before.status }, after: { status: 'CN' }, reason }, tx);
      return this.get(u, ctx, kind, id, tx);
    });
  }
}
