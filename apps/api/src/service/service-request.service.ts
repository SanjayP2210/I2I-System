import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  SERVICE_NATURES, SERVICE_REQUEST_DOC, SERVICE_REQUEST_STATUS_LABEL, SERVICE_TYPES, ServiceNature, ServiceRequestAction, serviceRequestActionRefusal, ServiceRequestStatus,
  serviceCharges, serviceChargesRefusal, serviceBillRefusal, serviceCloseRefusal, ServiceType, visitRefusal, WARRANTY_STATUSES, warrantyStatus, WarrantyStatus,
} from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { PENDING_STATUSES, yearScope } from '../common/year-scope';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, paging } from '../common/list';
import { ExportColumn } from '../common/list-tools';
import { NumberingService } from '../numbering/numbering.service';
import { ApprovalService } from '../workflow/approval.service';
import { refuseAudited } from '../common/refusal';
import { MasterApprovalService } from '../masters/master-approval';
import { fail } from '../stores/gate-pass.service';
import { AfterSalesSource } from './aftersales-source.service';
import type { ServiceBillDto } from './aftersales.dto';
import type { ServiceActDto, ServiceCloseDto, ServiceRequestDto, ServiceRequestListQuery, ServiceVisitDto, ServiceVisitsDto, UpdateServiceRequestDto } from './service.dto';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
const DOC = SERVICE_REQUEST_DOC.docType;
const day = (d: string) => new Date(d.slice(0, 10));
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const today = () => new Date().toISOString().slice(0, 10);
const num = (v: unknown) => Number(v ?? 0);

export interface ServiceRequestRow {
  id: string; docNo: string; docDate: Date; partyName: string; serviceTypeLabel: string; serviceNatureLabel: string; product: string; serialNo: string | null;
  invoiceNo: string | null; warrantyLabel: string; complaint: string; complaintBy: string | null; serviceByName: string | null; requestByName: string | null;
  estimatedCharges: number; closedOn: Date | null; statusLabel: string;
}

const INCLUDE = {
  party: { select: { id: true, code: true, name: true, phone: true } },
  item: { select: { id: true, code: true, name: true } },
  serial: { select: { id: true, serialNo: true, warrantyStart: true, warrantyEnd: true } },
  invoice: { select: { id: true, docNo: true, docDate: true } },
  order: { select: { id: true, docNo: true, status: true } },
} as const;

/**
 * Service Request (5a, /service/requests; 07 H; 08; 12 Sales 5.2): a customer's call about a machine. The serial number
 * finds the machine in the dispatch serial register, with its product, invoice and the warranty on the request date
 * (kept on the request as it was). Service type, type of service, complaint, the engineer (Service By) and team,
 * charges (per day, lump sum, travel, boarding) and the visits grid. Numbered from the SR series of the branch on
 * saving; submit, approve through the Approval Rules (ser.service_request, on the estimated charges; the approver is
 * not the entry user) to Assigned; reject and cancel with a reason; the engineer's visits are recorded while assigned;
 * closed with closing remarks and date when every visit is done. Branch and year scope, rowVersion, audit in the same
 * transaction, approved masters only. No stock or accounts entries.
 */
@Injectable()
export class ServiceRequestService {
  constructor(
    private prisma: PrismaService, readonly audit: AuditService, private numbering: NumberingService, private approvals: ApprovalService, private masters: MasterApprovalService,
    private source: AfterSalesSource,
  ) {}

  private where(u: AuthUser, ctx: WorkContext, extra: Prisma.ServiceRequestWhereInput = {}): Prisma.ServiceRequestWhereInput {
    return { tenantId: u.tenantId, branchId: ctx.branchId, ...yearScope(ctx, PENDING_STATUSES.service), ...extra };
  }

  private async names(db: Db, tenantId: string, ids: (string | null | undefined)[]) {
    const list = [...new Set(ids.filter(Boolean))] as string[];
    const users = list.length ? await db.user.findMany({ where: { tenantId, id: { in: list } }, select: { id: true, fullName: true } }) : [];
    return (id: string | null | undefined) => users.find((x) => x.id === id)?.fullName ?? null;
  }

  private listWhere(u: AuthUser, ctx: WorkContext, q: ServiceRequestListQuery) {
    const text = q.q?.trim();
    return this.where(u, ctx, {
      ...(q.status ? { status: q.status } : {}), ...(q.serviceType ? { serviceType: q.serviceType } : {}), ...(q.serviceNature ? { serviceNature: q.serviceNature } : {}),
      ...(q.warranty ? { warrantyStatus: q.warranty } : {}), ...(q.partyId ? { partyId: q.partyId } : {}), ...(q.itemId ? { itemId: q.itemId } : {}),
      ...(q.serviceById ? { serviceById: q.serviceById } : {}),
      ...(q.from || q.to ? { docDate: { ...(q.from ? { gte: day(q.from) } : {}), ...(q.to ? { lte: day(q.to) } : {}) } } : {}),
      ...(text ? { OR: [
        { docNo: { contains: text, mode: 'insensitive' } }, { complaint: { contains: text, mode: 'insensitive' } }, { complaintBy: { contains: text, mode: 'insensitive' } },
        { complaintMobile: { contains: text, mode: 'insensitive' } }, { party: { name: { contains: text, mode: 'insensitive' } } },
        { item: { name: { contains: text, mode: 'insensitive' } } }, { item: { code: { contains: text, mode: 'insensitive' } } },
        { serial: { serialNo: { contains: text, mode: 'insensitive' } } }, { invoice: { docNo: { contains: text, mode: 'insensitive' } } },
      ] } : {}),
    });
  }

  private async decorate<T extends { serviceById: string; requestById: string; enteredBy: string | null; authBy: string | null; closedBy?: string | null; cancelledBy?: string | null }>(db: Db, tenantId: string, rows: T[]) {
    const name = await this.names(db, tenantId, rows.flatMap((r) => [r.serviceById, r.requestById, r.enteredBy, r.authBy, r.closedBy, r.cancelledBy]));
    return rows.map((r) => ({
      ...r, serviceByName: name(r.serviceById), requestByName: name(r.requestById), enteredByName: name(r.enteredBy), authByName: name(r.authBy),
      closedByName: name(r.closedBy), cancelledByName: name(r.cancelledBy),
    }));
  }

  async list(u: AuthUser, ctx: WorkContext, q: ServiceRequestListQuery) {
    const p = paging(q);
    const where = this.listWhere(u, ctx, q);
    const [items, total] = await Promise.all([
      this.prisma.serviceRequest.findMany({ where, orderBy: q.status === 'SB' ? [{ submittedAt: 'asc' }] : [{ docDate: 'desc' }, { docNo: 'desc' }], take: p.take, skip: p.skip, include: INCLUDE }),
      this.prisma.serviceRequest.count({ where }),
    ]);
    return listPage(await this.decorate(this.prisma, u.tenantId, items), total, p);
  }

  async exportRows(u: AuthUser, ctx: WorkContext, q: ServiceRequestListQuery, take: number): Promise<ServiceRequestRow[]> {
    const rows = await this.prisma.serviceRequest.findMany({ where: this.listWhere(u, ctx, q), orderBy: [{ docDate: 'desc' }, { docNo: 'desc' }], take, include: INCLUDE });
    return (await this.decorate(this.prisma, u.tenantId, rows)).map((r) => ({
      id: r.id, docNo: r.docNo, docDate: r.docDate, partyName: r.party.name, serviceTypeLabel: SERVICE_TYPES[r.serviceType as ServiceType] ?? r.serviceType,
      serviceNatureLabel: SERVICE_NATURES[r.serviceNature as ServiceNature] ?? r.serviceNature, product: `${r.item.code} ${r.item.name}`, serialNo: r.serial?.serialNo ?? null,
      invoiceNo: r.invoice?.docNo ?? null, warrantyLabel: WARRANTY_STATUSES[r.warrantyStatus as WarrantyStatus] ?? r.warrantyStatus, complaint: r.complaint,
      complaintBy: r.complaintBy, serviceByName: r.serviceByName, requestByName: r.requestByName, estimatedCharges: num(r.estimatedCharges), closedOn: r.closedOn,
      statusLabel: SERVICE_REQUEST_STATUS_LABEL[r.status as ServiceRequestStatus] ?? r.status,
    }));
  }

  columns(): ExportColumn<ServiceRequestRow>[] {
    return [
      { header: 'Request no', field: 'docNo' }, { header: 'Date', field: 'docDate' }, { header: 'Customer', field: 'partyName' }, { header: 'Service type', field: 'serviceTypeLabel' },
      { header: 'Type of service', field: 'serviceNatureLabel' }, { header: 'Product', field: 'product' }, { header: 'Serial no', field: 'serialNo' }, { header: 'Invoice no', field: 'invoiceNo' },
      { header: 'Warranty', field: 'warrantyLabel' }, { header: 'Complaint', field: 'complaint' }, { header: 'Complaint by', field: 'complaintBy' },
      { header: 'Service by', field: 'serviceByName' }, { header: 'Request by', field: 'requestByName' }, { header: 'Estimated charges', field: 'estimatedCharges' },
      { header: 'Close date', field: 'closedOn' }, { header: 'Status', field: 'statusLabel' },
    ];
  }

  async load(db: Db, u: AuthUser, ctx: WorkContext, id: string) {
    const row = await db.serviceRequest.findFirst({ where: { id, ...this.where(u, ctx) }, include: { visits: { orderBy: { seq: 'asc' } } } });
    if (!row) throw new NotFoundException('Service request not found');
    return row;
  }

  async get(u: AuthUser, ctx: WorkContext, id: string, db: Db = this.prisma) {
    await this.load(db, u, ctx, id);
    const row = await db.serviceRequest.findFirstOrThrow({
      where: { id, ...this.where(u, ctx) }, include: { ...INCLUDE, branch: { select: { code: true, name: true } }, visits: { orderBy: { seq: 'asc' } }, team: { select: { userId: true } } },
    });
    const waitingFor = row.status === 'SB' ? (await this.approvals.chain(u.tenantId, DOC, num(row.estimatedCharges), db)).find((s) => s.step === row.approvalStep)?.roleName ?? null : null;
    const teamName = await this.names(db, u.tenantId, row.team.map((t) => t.userId));
    const actualCharges = serviceCharges(
      { perDayCharges: num(row.perDayCharges), lumpSum: num(row.lumpSum), travelCharges: num(row.travelCharges), boardingCharges: num(row.boardingCharges) },
      row.visits.map((v) => ({ fromDate: ymd(v.fromDate), toDate: ymd(v.toDate) })),
    );
    return {
      ...(await this.decorate(db, u.tenantId, [row]))[0], waitingFor, actualCharges,
      team: row.team.map((t) => ({ userId: t.userId, fullName: teamName(t.userId) })),
    };
  }

  /** Active users working in the branch: the engineers and team a request may name. */
  async engineers(u: AuthUser, ctx: WorkContext) {
    const users = await this.prisma.user.findMany({
      where: { tenantId: u.tenantId, isActive: true, branches: { some: { branchId: ctx.branchId } } }, orderBy: { fullName: 'asc' }, select: { id: true, fullName: true },
    });
    return { items: users, total: users.length };
  }

  private async assertBranchUsers(tx: Tx, u: AuthUser, ctx: WorkContext, ids: string[], field: string, what: string) {
    const list = [...new Set(ids)];
    if (!list.length) return;
    const ok = await tx.user.count({ where: { tenantId: u.tenantId, id: { in: list }, isActive: true, branches: { some: { branchId: ctx.branchId } } } });
    if (ok !== list.length) throw fail('USER_INVALID', `${what} must be an active user working in this branch`, field);
  }

  private visitRows(u: AuthUser, visits: ServiceVisitDto[], requestDate: string) {
    return visits.map((v, i) => {
      const why = visitRefusal(v, requestDate);
      if (why) throw fail('VISIT_INVALID', `Visit ${i + 1}: ${why}`, 'visits');
      return {
        tenantId: u.tenantId, seq: i + 1, fromDate: day(v.fromDate), toDate: day(v.toDate), remarks: v.remarks?.trim() || null, status: v.status ?? 'ASSIGNED',
        createdBy: u.userId, updatedBy: u.userId,
      };
    });
  }

  /**
   * Checks a request: the date in the year; an approved customer; the serial (sold to that customer on an issued
   * invoice) brings its product, invoice and warranty on the request date, else an approved product and, if named, an
   * issued invoice of the customer; charges (none on a non-chargeable request); visits; the engineer, the requester and
   * the team active users of the branch.
   */
  private async prepare(tx: Tx, u: AuthUser, ctx: WorkContext, dto: ServiceRequestDto) {
    const { tenantId } = u;
    const fy = await tx.financialYear.findFirst({ where: { tenantId, code: ctx.fyCode } });
    const docDate = day(dto.docDate);
    if (fy && (docDate < fy.startDate || docDate > fy.endDate)) throw fail('DATE_OUTSIDE_YEAR', `The date must be in the financial year ${fy.code}`, 'docDate');
    await this.masters.assertUsable(tx, 'party', tenantId, dto.partyId);

    let itemId = dto.itemId ?? null;
    let invoiceId = dto.invoiceId ?? null;
    let serialId: string | null = null;
    let warrantyEnd: Date | null = null;
    let warranty: WarrantyStatus = 'UNKNOWN';
    if (dto.serialId) {
      const s = await tx.dispatchSerial.findFirst({
        where: { id: dto.serialId, tenantId, status: 'LIVE', invoiceLine: { doc: { status: 'AU' } } }, include: { invoiceLine: { select: { docId: true } } },
      });
      if (!s) throw new NotFoundException('Serial number not found on an issued invoice');
      if (s.partyId !== dto.partyId) throw fail('SERIAL_OTHER_PARTY', `Serial ${s.serialNo} was sold to another customer`, 'serialId');
      if (itemId && itemId !== s.itemId) throw fail('SERIAL_OTHER_ITEM', `Serial ${s.serialNo} is of another product`, 'itemId');
      if (invoiceId && invoiceId !== s.invoiceLine?.docId) throw fail('SERIAL_OTHER_INVOICE', `Serial ${s.serialNo} was sold on another invoice`, 'invoiceId');
      serialId = s.id;
      itemId = s.itemId;
      invoiceId = s.invoiceLine?.docId ?? null;
      warrantyEnd = s.warrantyEnd;
      warranty = warrantyStatus(s.warrantyEnd, dto.docDate);
    } else {
      if (!itemId) throw fail('PRODUCT_REQUIRED', 'Choose the product, or find the machine by its serial number', 'itemId');
      await this.masters.assertUsable(tx, 'item', tenantId, itemId);
      if (invoiceId) {
        const inv = await tx.invoice.findFirst({ where: { id: invoiceId, tenantId, status: 'AU' } });
        if (!inv) throw new NotFoundException('Invoice not found');
        if (inv.partyId !== dto.partyId) throw fail('INVOICE_OTHER_PARTY', `Invoice ${inv.docNo} is of another customer`, 'invoiceId');
      }
    }

    const serviceType = dto.serviceType as ServiceType;
    const charges = { perDayCharges: dto.perDayCharges ?? 0, lumpSum: dto.lumpSum ?? 0, travelCharges: dto.travelCharges ?? 0, boardingCharges: dto.boardingCharges ?? 0 };
    const badCharges = serviceChargesRefusal(serviceType, charges);
    if (badCharges) throw fail('CHARGES_INVALID', badCharges, 'perDayCharges');
    const visits = this.visitRows(u, dto.visits ?? [], dto.docDate);

    const requestById = dto.requestById ?? u.userId;
    await this.assertBranchUsers(tx, u, ctx, [dto.serviceById], 'serviceById', 'Service by');
    await this.assertBranchUsers(tx, u, ctx, [requestById], 'requestById', 'Request by');
    const teamIds = [...new Set(dto.teamIds ?? [])].filter((id) => id !== dto.serviceById);
    await this.assertBranchUsers(tx, u, ctx, teamIds, 'teamIds', 'Each team member');

    const header = {
      docDate, partyId: dto.partyId, itemId, serialId, invoiceId, warrantyStatus: warranty, warrantyEnd, serviceType, serviceNature: dto.serviceNature,
      complaint: dto.complaint.trim(), complaintBy: dto.complaintBy?.trim() || null, complaintMobile: dto.complaintMobile?.trim() || null,
      serviceById: dto.serviceById, requestById, ...charges,
      estimatedCharges: serviceCharges(charges, (dto.visits ?? []).map((v) => ({ fromDate: v.fromDate, toDate: v.toDate }))), remarks: dto.remarks?.trim() || null,
    };
    if (!header.complaint) throw fail('COMPLAINT_REQUIRED', 'Describe the complaint', 'complaint');
    return { header, visits, teamIds };
  }

  private async writeChildren(tx: Tx, u: AuthUser, docId: string, visits: ReturnType<ServiceRequestService['visitRows']>, teamIds?: string[]) {
    await tx.serviceRequestVisit.deleteMany({ where: { docId } });
    if (visits.length) await tx.serviceRequestVisit.createMany({ data: visits.map((v) => ({ ...v, docId })) });
    if (teamIds) {
      await tx.serviceRequestTeam.deleteMany({ where: { docId } });
      if (teamIds.length) await tx.serviceRequestTeam.createMany({ data: teamIds.map((userId) => ({ tenantId: u.tenantId, docId, userId, createdBy: u.userId, updatedBy: u.userId })) });
    }
  }

  /** Creates a draft request, numbered from the SR series of the branch in the same transaction (no gaps). */
  create(u: AuthUser, ctx: WorkContext, dto: ServiceRequestDto) { return this.prisma.$transaction((tx) => this.createIn(tx, u, ctx, dto)); }

  /** Creates a draft request in the caller's transaction (5f: the service asked for on an inquiry or visit). */
  async createIn(tx: Tx, u: AuthUser, ctx: WorkContext, dto: ServiceRequestDto) {
    const { header, visits, teamIds } = await this.prepare(tx, u, ctx, dto);
    const docNo = await this.numbering.next({ tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode }, SERVICE_REQUEST_DOC.series, tx);
    const row = await tx.serviceRequest.create({ data: { ...header, tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, docNo, status: 'DR', enteredBy: u.userId, createdBy: u.userId, updatedBy: u.userId } });
    await this.writeChildren(tx, u, row.id, visits, teamIds);
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: DOC, entityId: row.id, after: { docNo, ...header, visits, teamIds } }, tx);
    return this.get(u, ctx, row.id, tx);
  }

  private async refuse(u: AuthUser, row: { id: string; status: string }, action: ServiceRequestAction) {
    const why = serviceRequestActionRefusal(row.status as ServiceRequestStatus, action);
    if (!why) return;
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'STATUS_REFUSED', entity: DOC, entityId: row.id, before: { status: row.status }, after: { action }, reason: why });
    throw fail('INVALID_STATUS', why);
  }

  /** Changes a draft or rejected request (back to draft). */
  update(u: AuthUser, ctx: WorkContext, id: string, { rowVersion, ...dto }: UpdateServiceRequestDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, 'edit');
      const { header, visits, teamIds } = await this.prepare(tx, u, ctx, dto);
      const res = await tx.serviceRequest.updateMany({ where: { id, tenantId: u.tenantId, rowVersion, status: before.status }, data: { ...header, status: 'DR', approvalStep: null, approverIds: [], ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.writeChildren(tx, u, id, visits, teamIds);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: DOC, entityId: id, before, after: { ...header, status: 'DR', visits, teamIds } }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /** The engineer's visits while the request is assigned: dates, remarks and Assigned or Done. */
  visits(u: AuthUser, ctx: WorkContext, id: string, dto: ServiceVisitsDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, 'visits');
      const visits = this.visitRows(u, dto.visits, ymd(before.docDate));
      const res = await tx.serviceRequest.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: 'AS' }, data: versionBump(u) });
      assertVersionMatched(res.count);
      await this.writeChildren(tx, u, id, visits);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'VISITS', entity: DOC, entityId: id, before: { visits: before.visits }, after: { visits } }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /** Closes an assigned request: closing remarks, a closing date from the request date to today, every visit done. */
  close(u: AuthUser, ctx: WorkContext, id: string, dto: ServiceCloseDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, 'close');
      const why = serviceCloseRefusal({ closingRemarks: dto.closingRemarks, closedOn: dto.closedOn, requestDate: ymd(before.docDate), today: today(), visits: before.visits });
      if (why) throw fail('CLOSE_REFUSED', why, why.startsWith('Give') ? 'closingRemarks' : why.includes('visit') ? 'visits' : 'closedOn');
      const data = { status: 'CL', closingRemarks: dto.closingRemarks.trim(), closedOn: day(dto.closedOn), closedBy: u.userId };
      const res = await tx.serviceRequest.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: 'AS' }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CLOSE', entity: DOC, entityId: id, before: { status: before.status }, after: data }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /**
   * Bills a closed, chargeable request (5c): the order takes the charges of the visits made, on one line under a
   * service item. The order then passes approval and both clearances and is invoiced on the service series.
   */
  bill(u: AuthUser, ctx: WorkContext, id: string, dto: ServiceBillDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      const order = before.orderId ? await tx.order.findUnique({ where: { tenantId: u.tenantId, id: before.orderId }, select: { docNo: true, status: true } }) : null;
      const charges = serviceCharges(
        { perDayCharges: num(before.perDayCharges), lumpSum: num(before.lumpSum), travelCharges: num(before.travelCharges), boardingCharges: num(before.boardingCharges) },
        before.visits.map((v) => ({ fromDate: ymd(v.fromDate), toDate: ymd(v.toDate) })),
      );
      const why = serviceBillRefusal({ status: before.status, serviceType: before.serviceType, charges, order });
      if (why) {
        await refuseAudited(this.audit, { tenantId: u.tenantId, userId: u.userId, action: 'STATUS_REFUSED', entity: DOC, entityId: id, before: { status: before.status }, after: { action: 'bill' }, reason: why }, fail('NOT_BILLABLE', why));
      }
      await this.source.serviceItem(tx, u.tenantId, dto.itemId);
      const made = await this.source.chargeOrder(tx, u, ctx, { docNo: before.docNo, docDate: before.docDate, partyId: before.partyId, enteredBy: u.userId, label: 'Service request' },
        [{ itemId: dto.itemId, qty: 1, rate: charges, description: `Service charges, request ${before.docNo}` }]);
      const res = await tx.serviceRequest.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: before.status }, data: { orderId: made.id, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'BILL', entity: DOC, entityId: id, after: { orderNo: made.docNo, charges } }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /**
   * Submit; approve (Approval Rules on ser.service_request with the estimated charges; the approver is not the entry
   * user) to Assigned; reject and cancel with a reason.
   */
  act(u: AuthUser, ctx: WorkContext, id: string, action: 'submit' | 'approve' | 'reject' | 'cancel', dto: ServiceActDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, action);
      const reason = dto.reason?.trim() || null;
      if ((action === 'reject' || action === 'cancel') && !reason) {
        throw new BadRequestException({ code: 'REASON_REQUIRED', message: `Give a reason to ${action} the service request`, fieldErrors: [{ field: 'reason', message: 'Required' }] });
      }
      const amount = num(before.estimatedCharges);
      const now = new Date();
      let data: Prisma.ServiceRequestUncheckedUpdateManyInput;
      let auditAction = action.toUpperCase();
      switch (action) {
        case 'submit':
          data = { status: 'SB', submittedAt: now, approvalStep: (await this.approvals.nextApprover(u.tenantId, DOC, amount))?.step ?? null, approverIds: [], reason: null };
          break;
        case 'approve': {
          if (before.enteredBy === u.userId) {
            await refuseAudited(this.audit, { tenantId: u.tenantId, userId: u.userId, action: 'APPROVE_REFUSED', entity: DOC, entityId: id, reason: 'the entry user cannot approve own service request' }, new ForbiddenException({ code: 'MAKER_CHECKER', message: 'You entered this service request, so another user must approve it' }));
          }
          const d = await this.approvals.approve(u, { docType: DOC, docId: id, amount, entryUserId: before.enteredBy ?? before.requestById, atStep: before.approvalStep, approvedBy: before.approverIds }, tx);
          const approverIds = [...before.approverIds, u.userId];
          if (d.outcome !== 'APPROVED') { data = { approvalStep: d.nextStep, approverIds }; auditAction = 'NEXT_STEP'; break; }
          data = { status: 'AS', authBy: u.userId, authAt: now, approverIds, reason: null };
          break;
        }
        case 'reject':
          if (before.enteredBy === u.userId) {
            await refuseAudited(this.audit, { tenantId: u.tenantId, userId: u.userId, action: 'REJECT_REFUSED', entity: DOC, entityId: id, reason: 'the entry user cannot reject own service request' }, new ForbiddenException({ code: 'MAKER_CHECKER', message: 'You entered this service request, so another user must reject it' }));
          }
          data = { status: 'RJ', reason };
          break;
        case 'cancel':
          data = { status: 'CN', reason, cancelledBy: u.userId, cancelledAt: now };
          break;
      }
      const res = await tx.serviceRequest.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: before.status }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({
        tenantId: u.tenantId, userId: u.userId, action: auditAction, entity: DOC, entityId: id,
        before: { status: before.status }, after: { status: data.status ?? before.status, ...(data.approvalStep ? { approvalStep: data.approvalStep } : {}) }, reason: reason ?? undefined,
      }, tx);
      return this.get(u, ctx, id, tx);
    });
  }
}
