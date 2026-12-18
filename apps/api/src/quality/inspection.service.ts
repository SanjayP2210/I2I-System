import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  INSPECTION_DOC, INSPECTION_RESULTS, INSPECTION_SHIFTS, INSPECTION_STATUS_LABEL, INSPECTION_SUBJECTS, InspectionAction, inspectionActionRefusal, inspectionLineRefusal, inspectionResult,
  InspectionShift, InspectionStatus, InspectionSubject, inspectionSubjectRefusal, round,
} from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, paging } from '../common/list';
import { ExportColumn } from '../common/list-tools';
import { NumberingService } from '../numbering/numbering.service';
import { ApprovalService } from '../workflow/approval.service';
import { refuseAudited } from '../common/refusal';
import { MasterApprovalService } from '../masters/master-approval';
import { fail } from '../stores/gate-pass.service';
import type { InspectionDto, InspectionListQuery, QcActDto, UpdateInspectionDto } from './quality.dto';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
const DOC = INSPECTION_DOC.docType;
const day = (d: string) => new Date(d.slice(0, 10));
type LineData = Omit<Prisma.QcInspectionLineCreateManyInput, 'docId'>;

export interface InspectionRow {
  id: string; docNo: string; docDate: Date; shift: string; shiftLabel: string; subject: string; subjectLabel: string; what: string;
  jobCardNo: string | null; prodOrderNo: string | null; inspectorName: string | null; qty: number; result: string; resultLabel: string; failedCount: number;
  failedParameters: string; remarks: string | null; status: string; statusLabel: string; authByName: string | null;
}

const INCLUDE = {
  item: { select: { id: true, code: true, name: true } }, machine: { select: { id: true, model: true, name: true } },
  jobCard: { select: { id: true, docNo: true } }, prodOrder: { select: { id: true, docNo: true } },
} as const;

/**
 * Daily Inspection (3f-2, /quality/daily-inspection; 07 D; 08; 12 Stores "DAILY INSPECTION"): a day's inspection of an
 * item, a process or a machine on a shift by an inspector, with parameter results (pass or fail with the value
 * measured), remarks, and the job card or production order it was made for. The inspection fails when any parameter
 * fails; failed inspections show on the job card. Numbered from the DI series of the branch on saving; approval through
 * the Approval Rules (qc.inspection), by a user other than the inspector and the entry user. Branch and year scope,
 * rowVersion, audit in the same transaction. No stock moves.
 */
@Injectable()
export class InspectionService {
  constructor(
    private prisma: PrismaService, readonly audit: AuditService, private numbering: NumberingService, private approvals: ApprovalService, private masters: MasterApprovalService,
  ) {}

  private where(u: AuthUser, ctx: WorkContext, extra: Prisma.QcInspectionWhereInput = {}): Prisma.QcInspectionWhereInput {
    return { tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, ...extra };
  }

  private async names(db: Db, tenantId: string, ids: (string | null)[]) {
    const list = [...new Set(ids.filter(Boolean))] as string[];
    const users = list.length ? await db.user.findMany({ where: { tenantId, id: { in: list } }, select: { id: true, fullName: true } }) : [];
    return (id: string | null) => users.find((x) => x.id === id)?.fullName ?? null;
  }

  private listWhere(u: AuthUser, ctx: WorkContext, q: InspectionListQuery) {
    const text = q.q?.trim();
    return this.where(u, ctx, {
      ...(q.status ? { status: q.status } : {}), ...(q.result ? { result: q.result } : {}), ...(q.subject ? { subject: q.subject } : {}), ...(q.shift ? { shift: q.shift } : {}),
      ...(q.itemId ? { itemId: q.itemId } : {}), ...(q.machineId ? { machineId: q.machineId } : {}), ...(q.jobCardId ? { jobCardId: q.jobCardId } : {}),
      ...(q.prodOrderId ? { prodOrderId: q.prodOrderId } : {}), ...(q.inspectorId ? { inspectorId: q.inspectorId } : {}),
      ...(q.from || q.to ? { docDate: { ...(q.from ? { gte: day(q.from) } : {}), ...(q.to ? { lte: day(q.to) } : {}) } } : {}),
      ...(text ? { OR: [
        { docNo: { contains: text, mode: 'insensitive' } }, { process: { contains: text, mode: 'insensitive' } }, { remarks: { contains: text, mode: 'insensitive' } },
        { item: { code: { contains: text, mode: 'insensitive' } } }, { item: { name: { contains: text, mode: 'insensitive' } } },
        { machine: { name: { contains: text, mode: 'insensitive' } } }, { jobCard: { docNo: { contains: text, mode: 'insensitive' } } }, { prodOrder: { docNo: { contains: text, mode: 'insensitive' } } },
      ] } : {}),
    });
  }

  private async decorate<T extends { inspectorId: string; enteredBy: string | null; authBy: string | null; cancelledBy?: string | null }>(db: Db, tenantId: string, rows: T[]) {
    const name = await this.names(db, tenantId, rows.flatMap((r) => [r.inspectorId, r.enteredBy, r.authBy, r.cancelledBy ?? null]));
    return rows.map((r) => ({ ...r, inspectorName: name(r.inspectorId), enteredByName: name(r.enteredBy), authByName: name(r.authBy), cancelledByName: name(r.cancelledBy ?? null) }));
  }

  async list(u: AuthUser, ctx: WorkContext, q: InspectionListQuery) {
    const p = paging(q);
    const where = this.listWhere(u, ctx, q);
    const [items, total] = await Promise.all([
      this.prisma.qcInspection.findMany({ where, orderBy: q.status === 'SB' ? [{ submittedAt: 'asc' }] : [{ docDate: 'desc' }, { docNo: 'desc' }], take: p.take, skip: p.skip, include: INCLUDE }),
      this.prisma.qcInspection.count({ where }),
    ]);
    return listPage(await this.decorate(this.prisma, u.tenantId, items), total, p);
  }

  async exportRows(u: AuthUser, ctx: WorkContext, q: InspectionListQuery, take: number): Promise<InspectionRow[]> {
    const rows = await this.prisma.qcInspection.findMany({
      where: this.listWhere(u, ctx, q), orderBy: [{ docDate: 'desc' }, { docNo: 'desc' }], take,
      include: { ...INCLUDE, lines: { where: { result: 'FAIL' }, orderBy: { seq: 'asc' }, select: { parameter: true, value: true } } },
    });
    return (await this.decorate(this.prisma, u.tenantId, rows)).map((r) => ({
      id: r.id, docNo: r.docNo, docDate: r.docDate, shift: r.shift, shiftLabel: INSPECTION_SHIFTS[r.shift as InspectionShift] ?? r.shift,
      subject: r.subject, subjectLabel: INSPECTION_SUBJECTS[r.subject as InspectionSubject] ?? r.subject,
      what: r.item ? `${r.item.code} ${r.item.name}` : r.machine ? `${r.machine.model} ${r.machine.name}` : r.process ?? '',
      jobCardNo: r.jobCard?.docNo ?? null, prodOrderNo: r.prodOrder?.docNo ?? null, inspectorName: r.inspectorName, qty: Number(r.qty), result: r.result,
      resultLabel: INSPECTION_RESULTS[r.result as 'PASS' | 'FAIL'] ?? r.result, failedCount: r.failedCount,
      failedParameters: r.lines.map((l) => `${l.parameter}: ${l.value ?? ''}`).join('; '), remarks: r.remarks,
      status: r.status, statusLabel: INSPECTION_STATUS_LABEL[r.status as InspectionStatus] ?? r.status, authByName: r.authByName,
    }));
  }

  columns(): ExportColumn<InspectionRow>[] {
    return [
      { header: 'Inspection no', field: 'docNo' }, { header: 'Date', field: 'docDate' }, { header: 'Shift', field: 'shiftLabel' }, { header: 'Inspected', field: 'subjectLabel' },
      { header: 'Item, process or machine', field: 'what' }, { header: 'Job card', field: 'jobCardNo' }, { header: 'Production order', field: 'prodOrderNo' },
      { header: 'Inspector', field: 'inspectorName' }, { header: 'Quantity', field: 'qty' }, { header: 'Result', field: 'resultLabel' }, { header: 'Failed', field: 'failedCount' },
      { header: 'Failed parameters', field: 'failedParameters' }, { header: 'Remarks', field: 'remarks' }, { header: 'Status', field: 'statusLabel' }, { header: 'Auth by', field: 'authByName' },
    ];
  }

  async load(db: Db, u: AuthUser, ctx: WorkContext, id: string) {
    const row = await db.qcInspection.findFirst({ where: { id, ...this.where(u, ctx) } });
    if (!row) throw new NotFoundException('Inspection not found');
    return row;
  }

  async get(u: AuthUser, ctx: WorkContext, id: string, db: Db = this.prisma) {
    await this.load(db, u, ctx, id);
    const row = await db.qcInspection.findFirstOrThrow({ where: { id, ...this.where(u, ctx) }, include: { ...INCLUDE, branch: { select: { code: true, name: true } }, lines: { orderBy: { seq: 'asc' } } } });
    const waitingFor = row.status === 'SB' ? (await this.approvals.chain(u.tenantId, DOC, 0, db)).find((s) => s.step === row.approvalStep)?.roleName ?? null : null;
    return { ...(await this.decorate(db, u.tenantId, [row]))[0], waitingFor };
  }

  /**
   * Checks an inspection: the date in the year; the subject (an approved item, an active machine, or a process name);
   * the job card or production order of the branch (a job card brings its production order); the inspector an active
   * user of the company; each parameter named and marked, a failure with its value.
   */
  private async prepare(tx: Tx, u: AuthUser, ctx: WorkContext, dto: InspectionDto) {
    const { tenantId } = u;
    const fy = await tx.financialYear.findFirst({ where: { tenantId, code: ctx.fyCode } });
    const docDate = day(dto.docDate);
    if (fy && (docDate < fy.startDate || docDate > fy.endDate)) throw fail('DATE_OUTSIDE_YEAR', `The date must be in the financial year ${fy.code}`, 'docDate');
    const subject = dto.subject as InspectionSubject;
    const why = inspectionSubjectRefusal({ subject, itemId: dto.itemId, process: dto.process, machineId: dto.machineId });
    if (why) throw fail('SUBJECT_REQUIRED', why, subject === 'ITEM' ? 'itemId' : subject === 'PROCESS' ? 'process' : 'machineId');
    const itemId = subject === 'ITEM' ? dto.itemId! : dto.itemId ?? null;
    if (itemId) await this.masters.assertUsable(tx, 'item', tenantId, itemId);
    const machineId = subject === 'MACHINE' ? dto.machineId! : dto.machineId ?? null;
    if (machineId) {
      const m = await tx.machine.findFirst({ where: { id: machineId, tenantId } });
      if (!m) throw new NotFoundException('Machine not found');
      if (!m.isActive) throw fail('MACHINE_INACTIVE', `Machine ${m.name} is inactive`, 'machineId');
    }
    let jobCardId = dto.jobCardId ?? null;
    let prodOrderId = dto.prodOrderId ?? null;
    if (jobCardId) {
      const jc = await tx.jobCard.findFirst({ where: { id: jobCardId, tenantId, branchId: ctx.branchId } });
      if (!jc) throw new NotFoundException('Job card not found');
      if (prodOrderId && prodOrderId !== jc.prodOrderId) throw fail('PROD_ORDER_MISMATCH', `Job card ${jc.docNo} is for another production order`, 'prodOrderId');
      prodOrderId = jc.prodOrderId;
    } else if (prodOrderId) {
      const po = await tx.prodOrder.findFirst({ where: { id: prodOrderId, tenantId, branchId: ctx.branchId } });
      if (!po) throw new NotFoundException('Production order not found');
    }
    const inspectorId = dto.inspectorId ?? u.userId;
    const inspector = await tx.user.findFirst({ where: { id: inspectorId, tenantId } });
    if (!inspector || !inspector.isActive) throw fail('INSPECTOR_INVALID', 'The inspector must be an active user of the company', 'inspectorId');
    const lines: LineData[] = dto.lines.map((l, i) => {
      const value = l.value?.trim() || null;
      const bad = inspectionLineRefusal({ parameter: l.parameter, result: l.result, value });
      if (bad) throw fail('PARAMETER_INVALID', `Line ${i + 1}: ${bad}`, 'lines');
      return { tenantId, seq: i + 1, parameter: l.parameter.trim(), specification: l.specification?.trim() || null, value, result: l.result, remarks: l.remarks?.trim() || null, createdBy: u.userId, updatedBy: u.userId };
    });
    const result = inspectionResult(lines);
    const header = {
      docDate, shift: dto.shift, subject, itemId, process: dto.process?.trim() || null, machineId, jobCardId, prodOrderId, inspectorId,
      qty: round(dto.qty ?? 0, 4), result, failedCount: lines.filter((l) => l.result === 'FAIL').length, remarks: dto.remarks?.trim() || null,
    };
    return { header, lines };
  }

  /** Creates a draft inspection, numbered from the DI series of the branch. */
  create(u: AuthUser, ctx: WorkContext, dto: InspectionDto) {
    return this.prisma.$transaction(async (tx) => {
      const { header, lines } = await this.prepare(tx, u, ctx, dto);
      const docNo = await this.numbering.next({ tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode }, INSPECTION_DOC.series, tx);
      const row = await tx.qcInspection.create({ data: { ...header, tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, docNo, status: 'DR', enteredBy: u.userId, createdBy: u.userId, updatedBy: u.userId } });
      await tx.qcInspectionLine.createMany({ data: lines.map((l) => ({ ...l, docId: row.id })) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: DOC, entityId: row.id, after: { docNo, ...header, lines } }, tx);
      return this.get(u, ctx, row.id, tx);
    });
  }

  private async refuse(u: AuthUser, row: { id: string; status: string }, action: InspectionAction) {
    const why = inspectionActionRefusal(row.status as InspectionStatus, action);
    if (!why) return;
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'STATUS_REFUSED', entity: DOC, entityId: row.id, before: { status: row.status }, after: { action }, reason: why });
    throw fail('INVALID_STATUS', why);
  }

  /** Changes a draft or rejected inspection (back to draft). */
  update(u: AuthUser, ctx: WorkContext, id: string, { rowVersion, ...dto }: UpdateInspectionDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, 'edit');
      const { header, lines } = await this.prepare(tx, u, ctx, dto);
      const res = await tx.qcInspection.updateMany({ where: { id, tenantId: u.tenantId, rowVersion, status: before.status }, data: { ...header, status: 'DR', approvalStep: null, approverIds: [], ...versionBump(u) } });
      assertVersionMatched(res.count);
      await tx.qcInspectionLine.deleteMany({ where: { docId: id } });
      await tx.qcInspectionLine.createMany({ data: lines.map((l) => ({ ...l, docId: id })) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: DOC, entityId: id, before, after: { ...header, status: 'DR', lines } }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /**
   * Submit; approve (Approval Rules on qc.inspection; the approver differs from the inspector and the entry user);
   * reject and cancel with a reason.
   */
  async act(u: AuthUser, ctx: WorkContext, id: string, action: Exclude<InspectionAction, 'edit'>, dto: QcActDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, action);
      const reason = dto.reason?.trim() || null;
      if ((action === 'reject' || action === 'cancel') && !reason) {
        throw new BadRequestException({ code: 'REASON_REQUIRED', message: `Give a reason to ${action} the inspection`, fieldErrors: [{ field: 'reason', message: 'Required' }] });
      }
      const makers = [before.inspectorId, before.enteredBy].filter(Boolean);
      const now = new Date();
      let data: Prisma.QcInspectionUncheckedUpdateManyInput;
      let auditAction = action.toUpperCase();
      switch (action) {
        case 'submit':
          data = { status: 'SB', submittedAt: now, approvalStep: (await this.approvals.nextApprover(u.tenantId, DOC, 0))?.step ?? null, approverIds: [], reason: null };
          break;
        case 'approve': {
          if (makers.includes(u.userId)) {
            await refuseAudited(this.audit, { tenantId: u.tenantId, userId: u.userId, action: 'APPROVE_REFUSED', entity: DOC, entityId: id, reason: 'the inspector or entry user cannot approve own inspection' }, new ForbiddenException({ code: 'MAKER_CHECKER', message: 'You inspected or entered this inspection, so another user must approve it' }));
          }
          const d = await this.approvals.approve(u, { docType: DOC, docId: id, amount: 0, entryUserId: before.enteredBy ?? before.inspectorId, atStep: before.approvalStep, approvedBy: before.approverIds }, tx);
          const approverIds = [...before.approverIds, u.userId];
          if (d.outcome !== 'APPROVED') { data = { approvalStep: d.nextStep, approverIds }; auditAction = 'NEXT_STEP'; break; }
          data = { status: 'AU', authBy: u.userId, authAt: now, approverIds, reason: null };
          break;
        }
        case 'reject':
          if (makers.includes(u.userId)) {
            await refuseAudited(this.audit, { tenantId: u.tenantId, userId: u.userId, action: 'REJECT_REFUSED', entity: DOC, entityId: id, reason: 'the inspector or entry user cannot reject own inspection' }, new ForbiddenException({ code: 'MAKER_CHECKER', message: 'You inspected or entered this inspection, so another user must reject it' }));
          }
          data = { status: 'RJ', reason };
          break;
        case 'cancel':
          data = { status: 'CN', reason, cancelledBy: u.userId, cancelledAt: now };
          break;
      }
      const res = await tx.qcInspection.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: before.status }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({
        tenantId: u.tenantId, userId: u.userId, action: auditAction, entity: DOC, entityId: id,
        before: { status: before.status }, after: { status: data.status ?? before.status, ...(data.approvalStep ? { approvalStep: data.approvalStep } : {}) }, reason: reason ?? undefined,
      }, tx);
      return this.get(u, ctx, id, tx);
    });
  }
}
