import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { BOM_DOC, BomAction, bomActionRefusal, bomLinesRefusal, BomStatus, round } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser } from '../common/auth';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, paging } from '../common/list';
import { ApprovalService } from '../workflow/approval.service';
import { MasterApprovalService } from '../masters/master-approval';
import type { ActDto, BomDto, BomLineDto, BomListQuery, UpdateBomDto } from './production.dto';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
export const fail = (code: string, message: string, field?: string) => new BadRequestException({ code, message, ...(field ? { fieldErrors: [{ field, message }] } : {}) });

export const BOM_LINE_INCLUDE = {
  item: { select: { id: true, code: true, name: true, source: true, purchaseRate: true } },
  uom: { select: { id: true, code: true } },
} as const;

/** A line's cost and the product's cost roll-up, from the items' purchase rates. Both are the hideable cost_price. */
export function withCost<L extends { qty: unknown; scrapPct: unknown; item: { purchaseRate: unknown } }>(lines: L[]) {
  const out = lines.map(({ item: { purchaseRate, ...item }, ...l }) => ({ ...l, item, costPrice: round(num(purchaseRate) * num(l.qty) * (1 + num(l.scrapPct) / 100), 2) }));
  return { lines: out, costPrice: round(out.reduce((s, l) => s + l.costPrice, 0), 2) };
}

/**
 * Master BOM (06 Hybrid BOM model, 08 Bill of Material): one per product model, a company master (not a branch
 * document). Only Design creates or revises it (prd.bom keys). Draft, submitted, then authorised through
 * ApprovalService (document type prd.bom, maker-checker, Approval Rules) or rejected with a reason. An authorised BOM
 * is changed only by revising it: revision + 1, back to draft, the authorised version kept. Products and parts must be
 * approved, active items. Every change is audited; every change carries rowVersion.
 */
@Injectable()
export class BomService {
  constructor(private prisma: PrismaService, private audit: AuditService, private approvals: ApprovalService, private masters: MasterApprovalService) {}

  async list(u: AuthUser, q: BomListQuery) {
    const p = paging(q);
    const where: Prisma.BomWhereInput = {
      tenantId: u.tenantId, ...(q.status ? { status: q.status } : {}), ...(q.itemId ? { itemId: q.itemId } : {}),
      ...(q.q ? { OR: [{ name: { contains: q.q, mode: 'insensitive' } }, { item: { code: { contains: q.q, mode: 'insensitive' } } }, { item: { name: { contains: q.q, mode: 'insensitive' } } }] } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.bom.findMany({ where, orderBy: { updatedAt: 'desc' }, take: p.take, skip: p.skip, include: { item: { select: { id: true, code: true, name: true } }, _count: { select: { lines: true } } } }),
      this.prisma.bom.count({ where }),
    ]);
    return listPage(items.map(({ _count, ...b }) => ({ ...b, lineCount: _count.lines })), total, p);
  }

  private async load(db: Db, u: AuthUser, id: string) {
    const row = await db.bom.findFirst({ where: { id, tenantId: u.tenantId } });
    if (!row) throw new NotFoundException('BOM not found');
    return row;
  }

  async get(u: AuthUser, id: string, db: Db = this.prisma) {
    await this.load(db, u, id);
    const row = await db.bom.findFirstOrThrow({
      where: { tenantId: u.tenantId, id }, include: { item: { select: { id: true, code: true, name: true, uom: { select: { code: true } } } }, lines: { include: BOM_LINE_INCLUDE, orderBy: { seq: 'asc' } } },
    });
    const ids = [row.enteredBy, row.authBy].filter(Boolean) as string[];
    const users = ids.length ? await db.user.findMany({ where: { tenantId: u.tenantId, id: { in: ids } }, select: { id: true, fullName: true } }) : [];
    const name = (uid: string | null) => users.find((x) => x.id === uid)?.fullName ?? null;
    const orders = await db.orderBomLine.findMany({ where: { tenantId: u.tenantId, masterBomId: id }, distinct: ['orderBomId'], select: { masterRevision: true, orderBom: { select: { order: { select: { id: true, docNo: true } } } } }, take: 50 });
    return {
      ...row, ...withCost(row.lines), enteredByName: name(row.enteredBy), authByName: name(row.authBy),
      linkedOrders: orders.map((o) => ({ ...o.orderBom.order, revision: o.masterRevision })),
    };
  }

  /** Checks the product and lines (approved, active items of the company) and works out each line's unit. */
  private async prepare(tx: Tx, u: AuthUser, dto: BomDto) {
    await this.masters.assertUsable(tx, 'item', u.tenantId, dto.itemId);
    const why = bomLinesRefusal(dto.itemId, dto.lines);
    if (why) throw fail('INVALID_BOM', why);
    const lines: Prisma.BomLineCreateManyInput[] = [];
    for (const [i, l] of dto.lines.entries()) {
      await this.masters.assertUsable(tx, 'item', u.tenantId, l.itemId);
      const item = await tx.item.findFirstOrThrow({ where: { id: l.itemId, tenantId: u.tenantId }, select: { uomId: true } });
      lines.push(this.line(u, '', i, l, item.uomId));
    }
    const product = await tx.item.findFirstOrThrow({ where: { tenantId: u.tenantId, id: dto.itemId }, select: { name: true } });
    return { name: dto.name?.trim() || product.name, remarks: dto.remarks?.trim() || null, lines };
  }

  private line(u: AuthUser, bomId: string, i: number, l: BomLineDto, uomId: string): Prisma.BomLineCreateManyInput {
    return { tenantId: u.tenantId, bomId, seq: i + 1, itemId: l.itemId, qty: l.qty, uomId, scrapPct: l.scrapPct ?? 0, remarks: l.remarks?.trim() || null, createdBy: u.userId, updatedBy: u.userId };
  }

  async create(u: AuthUser, dto: BomDto) {
    return this.prisma.$transaction(async (tx) => {
      const { lines, ...data } = await this.prepare(tx, u, dto);
      const exists = await tx.bom.findFirst({ where: { tenantId: u.tenantId, itemId: dto.itemId }, select: { id: true } });
      if (exists) throw new ConflictException({ code: 'BOM_EXISTS', message: 'This product already has a master BOM: revise it instead', id: exists.id });
      const row = await tx.bom.create({ data: { ...data, tenantId: u.tenantId, itemId: dto.itemId, status: 'DR', createdBy: u.userId, updatedBy: u.userId } });
      await tx.bomLine.createMany({ data: lines.map((l) => ({ ...l, bomId: row.id })) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: BOM_DOC.docType, entityId: row.id, after: { itemId: dto.itemId, ...data, lines } }, tx);
      return this.get(u, row.id, tx);
    });
  }

  private async refuse(u: AuthUser, row: { id: string; status: string }, action: BomAction) {
    const why = bomActionRefusal(row.status as BomStatus, action);
    if (!why) return;
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'STATUS_REFUSED', entity: BOM_DOC.docType, entityId: row.id, before: { status: row.status }, after: { action }, reason: why });
    throw fail('INVALID_STATUS', why);
  }

  async update(u: AuthUser, id: string, { rowVersion, ...dto }: UpdateBomDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, id);
      await this.refuse(u, before, 'edit');
      if (dto.itemId !== before.itemId) throw fail('PRODUCT_FIXED', 'A BOM keeps its product: make a new BOM for another product', 'itemId');
      const { lines, ...data } = await this.prepare(tx, u, dto);
      const old = await tx.bomLine.findMany({ where: { bomId: id }, orderBy: { seq: 'asc' } });
      const res = await tx.bom.updateMany({ where: { id, tenantId: u.tenantId, rowVersion, status: before.status }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await tx.bomLine.deleteMany({ where: { bomId: id } });
      await tx.bomLine.createMany({ data: lines.map((l) => ({ ...l, bomId: id })) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: BOM_DOC.docType, entityId: id, before: { ...before, lines: old }, after: { ...data, lines } }, tx);
      return this.get(u, id, tx);
    });
  }

  /** Submit, approve, reject or revise; each checks the status, the rowVersion, and is audited. */
  async act(u: AuthUser, id: string, action: Exclude<BomAction, 'edit'>, dto: ActDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, id);
      await this.refuse(u, before, action);
      const reason = dto.reason?.trim() || null;
      if (action === 'reject' && !reason) throw new BadRequestException({ code: 'REASON_REQUIRED', message: 'Give a reason to reject the BOM', fieldErrors: [{ field: 'reason', message: 'Required' }] });
      const now = new Date();
      let data: Prisma.BomUncheckedUpdateManyInput;
      let auditAction = action.toUpperCase();
      switch (action) {
        case 'submit': {
          const first = await this.approvals.nextApprover(u.tenantId, BOM_DOC.docType, 0);
          data = { status: 'SB', enteredBy: u.userId, submittedAt: now, approvalStep: first?.step ?? null, approverIds: [], reason: null };
          break;
        }
        case 'approve': {
          const d = await this.approvals.approve(u, { docType: BOM_DOC.docType, docId: id, amount: 0, entryUserId: before.enteredBy, atStep: before.approvalStep, approvedBy: before.approverIds }, tx);
          const approverIds = [...before.approverIds, u.userId];
          data = d.outcome === 'APPROVED' ? { status: 'AU', authBy: u.userId, authAt: now, approverIds } : { approvalStep: d.nextStep, approverIds };
          auditAction = d.outcome === 'APPROVED' ? 'AUTHORISE' : 'NEXT_STEP';
          break;
        }
        case 'reject':
          if (before.enteredBy === u.userId) {
            await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'REJECT_REFUSED', entity: BOM_DOC.docType, entityId: id, reason: 'maker cannot reject own document' });
            throw new ForbiddenException({ code: 'MAKER_CHECKER', message: 'You submitted this BOM, so another user must reject it' });
          }
          data = { status: 'RJ', reason };
          break;
        case 'revise': {
          const lines = await tx.bomLine.findMany({ where: { bomId: id }, orderBy: { seq: 'asc' } });
          const snap = { revision: before.revision, at: now, by: u.userId, authBy: before.authBy, authAt: before.authAt, lines: lines.map((l) => ({ itemId: l.itemId, qty: l.qty, uomId: l.uomId, scrapPct: l.scrapPct, remarks: l.remarks })) };
          data = {
            status: 'DR', revision: before.revision + 1, revisions: [...(before.revisions as object[]), snap] as Prisma.InputJsonValue,
            authBy: null, authAt: null, enteredBy: null, submittedAt: null, approvalStep: null, approverIds: [], reason: null,
          };
          break;
        }
      }
      const res = await tx.bom.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: before.status }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({
        tenantId: u.tenantId, userId: u.userId, action: auditAction, entity: BOM_DOC.docType, entityId: id,
        before: { status: before.status, revision: before.revision }, after: { status: data.status ?? before.status, revision: data.revision ?? before.revision }, reason: reason ?? undefined,
      }, tx);
      return this.get(u, id, tx);
    });
  }
}
