import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  isStockEffect, OPENING_STOCK_DOC, OpeningStockAction, openingStockActionRefusal, OpeningStockStatus, round, STOCK_COST_FIELD, STOCK_TYPE_CODES, StockType,
} from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, paging } from '../common/list';
import { NumberingService } from '../numbering/numbering.service';
import { ApprovalService } from '../workflow/approval.service';
import { MasterApprovalService } from '../masters/master-approval';
import { readSheet } from '../import/import.module';
import { StockLedgerService } from './stock-ledger.service';
import type { OpeningStockActDto, OpeningStockDto, OpeningStockLineDto, OpeningStockListQuery } from './stores.dto';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
export type OpeningStockStatusAction = Exclude<OpeningStockAction, 'edit'>;

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const day = (d: string) => new Date(d.slice(0, 10));
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const fail = (code: string, message: string, field?: string) => new BadRequestException({ code, message, ...(field ? { fieldErrors: [{ field, message }] } : {}) });
const DOC = OPENING_STOCK_DOC.docType;
type LineData = Omit<Prisma.OpeningStockLineCreateManyInput, 'docId'>;

/** The purchase rate is a hideable field (05): a role that hides it sees no rate or value of stock. */
export const hidesCost = (u: AuthUser) => u.hiddenFields.includes(STOCK_COST_FIELD);

export interface OpeningImportReport { dryRun: boolean; total: number; valid: number; errors: { row: number; message: string }[]; created: number; docId: string | null }

/**
 * Opening Stock (Phase 3a, 12 Stores "Opening Stock"): year-start or go-live stock of a branch, entered by item,
 * godown, location, stock type, quantity and rate, or imported from Excel (dry run first). The last approval (Approval
 * Rules, maker-checker, limits on the total value) numbers it from its voucher type's series and posts it to the stock
 * ledger through the voucher type's stock effect. Cancelling a posted entry posts reversing rows, refused when the
 * stock is already used (unless negative stock is allowed). Branch and year scope; rowVersion; audited in the same
 * transaction.
 */
@Injectable()
export class OpeningStockService {
  constructor(
    private prisma: PrismaService, private audit: AuditService, private numbering: NumberingService, private approvals: ApprovalService,
    private masters: MasterApprovalService, private ledger: StockLedgerService,
  ) {}

  private where(u: AuthUser, ctx: WorkContext, extra: Prisma.OpeningStockWhereInput = {}): Prisma.OpeningStockWhereInput {
    return { tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, ...extra };
  }

  /** Strips rate and value for a role that hides the purchase rate. */
  private shape<T extends Record<string, unknown>>(u: AuthUser, row: T): T {
    if (!hidesCost(u)) return row;
    const { totalValue: _t, ...rest } = row as Record<string, unknown>;
    const lines = (rest.lines as Record<string, unknown>[] | undefined)?.map(({ rate: _r, value: _v, ...l }) => l);
    return { ...rest, ...(lines ? { lines } : {}) } as unknown as T;
  }

  async list(u: AuthUser, ctx: WorkContext, q: OpeningStockListQuery) {
    const p = paging(q);
    const where = this.where(u, ctx, {
      ...(q.status ? { status: q.status } : {}),
      ...(q.q ? { OR: [{ docNo: { contains: q.q, mode: 'insensitive' } }, { remarks: { contains: q.q, mode: 'insensitive' } }, { lines: { some: { item: { OR: [{ code: { contains: q.q, mode: 'insensitive' } }, { name: { contains: q.q, mode: 'insensitive' } }] } } } }] } : {}),
    });
    const [items, total] = await Promise.all([
      this.prisma.openingStock.findMany({ where, orderBy: [{ docDate: 'desc' }, { createdAt: 'desc' }], take: p.take, skip: p.skip, include: { _count: { select: { lines: true } } } }),
      this.prisma.openingStock.count({ where }),
    ]);
    return listPage(items.map((r) => this.shape(u, r)), total, p);
  }

  async load(db: Db, u: AuthUser, ctx: WorkContext, id: string) {
    const row = await db.openingStock.findFirst({ where: { id, ...this.where(u, ctx) } });
    if (!row) throw new NotFoundException('Opening stock not found');
    return row;
  }

  async get(u: AuthUser, ctx: WorkContext, id: string, db: Db = this.prisma) {
    await this.load(db, u, ctx, id);
    const row = await db.openingStock.findFirstOrThrow({
      where: { id, ...this.where(u, ctx) },
      include: {
        branch: { select: { id: true, code: true, name: true } }, voucherType: { select: { id: true, code: true, name: true } },
        lines: {
          orderBy: { seq: 'asc' },
          include: {
            item: { select: { id: true, code: true, name: true, uom: { select: { code: true } } } }, godown: { select: { id: true, code: true, name: true } },
            location: { select: { id: true, code: true, name: true, isRejected: true } },
          },
        },
      },
    });
    const ids = [row.enteredBy, row.authBy].filter(Boolean) as string[];
    const users = ids.length ? await db.user.findMany({ where: { tenantId: u.tenantId, id: { in: ids } }, select: { id: true, fullName: true } }) : [];
    const name = (uid: string | null) => users.find((x) => x.id === uid)?.fullName ?? null;
    return this.shape(u, { ...row, enteredByName: name(row.enteredBy), authByName: name(row.authBy) });
  }

  /** Checks an entry and works out its lines: the date in the year, godowns of the branch, locations of the godown, approved items. */
  private async prepare(tx: Tx, u: AuthUser, ctx: WorkContext, dto: OpeningStockDto) {
    const { tenantId } = u;
    const fy = await tx.financialYear.findFirst({ where: { tenantId, code: ctx.fyCode } });
    const docDate = dto.docDate.slice(0, 10);
    if (fy && (docDate < ymd(fy.startDate) || docDate > ymd(fy.endDate))) throw fail('DATE_OUTSIDE_YEAR', `The date must be in the financial year ${fy.code}`, 'docDate');
    // 6a: after a year was closed the next year's stock is the closing stock carried forward, never typed again.
    if (fy && ctx.carriedFy?.length && await tx.stockLedger.findFirst({ where: { tenantId, branchId: ctx.branchId, txnDate: { lt: fy.startDate } }, select: { id: true } })) {
      throw fail('OPENING_DERIVED', `The opening stock of ${fy.code} comes from the closing of the year before: correct it with a stock journal`);
    }
    const hide = hidesCost(u);
    const lines: LineData[] = [];
    for (const [i, l] of dto.lines.entries()) lines.push(await this.line(tx, u, ctx, l, i + 1, hide));
    return {
      data: { docDate: day(docDate), remarks: dto.remarks?.trim() || null, totalQty: round(lines.reduce((s, l) => s + num(l.qty), 0), 4), totalValue: round(lines.reduce((s, l) => s + num(l.value), 0), 2) },
      lines,
    };
  }

  private async line(tx: Tx, u: AuthUser, ctx: WorkContext, l: OpeningStockLineDto, seq: number, hide: boolean): Promise<LineData> {
    const { tenantId } = u;
    const at = `Line ${seq}`;
    const godown = await tx.godown.findFirst({ where: { id: l.godownId, tenantId } });
    if (!godown) throw new NotFoundException(`${at}: godown not found`);
    if (godown.branchId !== ctx.branchId) throw fail('GODOWN_NOT_IN_BRANCH', `${at}: godown ${godown.code} belongs to another branch`);
    if (!godown.isActive) throw fail('GODOWN_INACTIVE', `${at}: godown ${godown.code} is inactive`);
    if (l.locationId) {
      const loc = await tx.location.findFirst({ where: { id: l.locationId, tenantId } });
      if (!loc) throw new NotFoundException(`${at}: location not found`);
      if (loc.godownId !== godown.id) throw fail('LOCATION_NOT_IN_GODOWN', `${at}: location ${loc.code} is not in godown ${godown.code}`);
      if (!loc.isActive) throw fail('LOCATION_INACTIVE', `${at}: location ${loc.code} is inactive`);
    }
    await this.masters.assertUsable(tx, 'item', tenantId, l.itemId);
    const item = await tx.item.findFirstOrThrow({ where: { id: l.itemId, tenantId }, select: { purchaseRate: true } });
    const rate = hide || l.rate === undefined || l.rate === null ? num(item.purchaseRate) : l.rate;
    return {
      tenantId, seq, itemId: l.itemId, godownId: l.godownId, locationId: l.locationId ?? null, stockType: (l.stockType as StockType) ?? 'FRESH',
      qty: l.qty, rate, value: round(l.qty * rate, 2), createdBy: u.userId, updatedBy: u.userId,
    };
  }

  /** The opening stock voucher type: it must add stock (its effect is data, but an opening entry can only add). */
  private async voucher(tx: Tx, tenantId: string) {
    const vt = await this.ledger.voucher(tx, tenantId, OPENING_STOCK_DOC.voucher);
    if (!isStockEffect(vt.stockEffect) || vt.stockEffect !== '1') throw fail('VOUCHER_EFFECT', `Voucher type ${vt.code} must add stock (+1) to take opening stock: change it on the Voucher Types page`);
    return vt;
  }

  async create(u: AuthUser, ctx: WorkContext, dto: OpeningStockDto) {
    return this.prisma.$transaction(async (tx) => {
      const id = await this.insert(tx, u, ctx, dto);
      return this.get(u, ctx, id, tx);
    });
  }

  private async insert(tx: Tx, u: AuthUser, ctx: WorkContext, dto: OpeningStockDto) {
    const vt = await this.voucher(tx, u.tenantId);
    const { data, lines } = await this.prepare(tx, u, ctx, dto);
    const row = await tx.openingStock.create({ data: { ...data, tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, voucherTypeId: vt.id, status: 'DR', enteredBy: u.userId, createdBy: u.userId, updatedBy: u.userId } });
    await tx.openingStockLine.createMany({ data: lines.map((l) => ({ ...l, docId: row.id })) });
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: DOC, entityId: row.id, after: { ...data, lines } }, tx);
    return row.id;
  }

  private async refuse(u: AuthUser, row: { id: string; status: string }, action: OpeningStockAction) {
    const why = openingStockActionRefusal(row.status as OpeningStockStatus, action);
    if (!why) return;
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'STATUS_REFUSED', entity: DOC, entityId: row.id, before: { status: row.status }, after: { action }, reason: why });
    throw fail('INVALID_STATUS', why);
  }

  async update(u: AuthUser, ctx: WorkContext, id: string, { rowVersion, ...dto }: OpeningStockDto & { rowVersion: number }) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, 'edit');
      const { data, lines } = await this.prepare(tx, u, ctx, dto);
      const res = await tx.openingStock.updateMany({ where: { id, tenantId: u.tenantId, rowVersion, status: before.status }, data: { ...data, status: 'DR', approvalStep: null, approverIds: [], ...versionBump(u) } });
      assertVersionMatched(res.count);
      await tx.openingStockLine.deleteMany({ where: { docId: id } });
      await tx.openingStockLine.createMany({ data: lines.map((l) => ({ ...l, docId: id })) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: DOC, entityId: id, before, after: { ...data, status: 'DR', lines } }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /** Submit, approve (the last approval numbers and posts it), reject or cancel (both with a reason; cancel reverses a posted entry). */
  async act(u: AuthUser, ctx: WorkContext, id: string, action: OpeningStockStatusAction, dto: OpeningStockActDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, action);
      const reason = dto.reason?.trim() || null;
      if ((action === 'reject' || action === 'cancel') && !reason) {
        throw new BadRequestException({ code: 'REASON_REQUIRED', message: `Give a reason to ${action} the opening stock`, fieldErrors: [{ field: 'reason', message: 'Required' }] });
      }
      const now = new Date();
      let data: Prisma.OpeningStockUncheckedUpdateManyInput;
      let auditAction = action.toUpperCase();
      switch (action) {
        case 'submit': {
          const first = await this.approvals.nextApprover(u.tenantId, DOC, before.totalValue.toString());
          data = { status: 'SB', enteredBy: u.userId, submittedAt: now, approvalStep: first?.step ?? null, approverIds: [], reason: null };
          break;
        }
        case 'approve': {
          const d = await this.approvals.approve(u, { docType: DOC, docId: id, amount: before.totalValue.toString(), entryUserId: before.enteredBy, atStep: before.approvalStep, approvedBy: before.approverIds }, tx);
          const approverIds = [...before.approverIds, u.userId];
          if (d.outcome !== 'APPROVED') { data = { approvalStep: d.nextStep, approverIds }; auditAction = 'NEXT_STEP'; break; }
          const vt = await this.voucher(tx, u.tenantId);
          const docNo = await this.numbering.next({ tenantId: u.tenantId, branchId: before.branchId, fyCode: before.fyCode }, vt.seriesCode ?? OPENING_STOCK_DOC.voucher, tx);
          const lines = await tx.openingStockLine.findMany({ where: { docId: id }, orderBy: { seq: 'asc' } });
          await this.ledger.post(tx, u, {
            branchId: before.branchId, fyCode: before.fyCode, txnDate: before.docDate, voucherCode: vt.code, docType: DOC, docId: id, docNo,
            lines: lines.map((l) => ({ lineId: l.id, itemId: l.itemId, godownId: l.godownId, locationId: l.locationId, stockType: l.stockType as StockType, qty: num(l.qty), rate: num(l.rate) })),
          });
          data = { status: 'AU', docNo, authBy: u.userId, authAt: now, approverIds, reason: null };
          auditAction = 'POST';
          break;
        }
        case 'reject':
          await this.approvals.assertCanReject(u, { docType: DOC, docId: id, entryUserId: before.enteredBy });
          data = { status: 'RJ', reason }; break;
        case 'cancel':
          if (before.status === 'AU') await this.ledger.reverse(tx, u, DOC, id, `Opening stock ${before.docNo} cancelled: ${reason}`, { guard: true });
          data = { status: 'CN', reason };
          break;
      }
      const res = await tx.openingStock.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: before.status }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({
        tenantId: u.tenantId, userId: u.userId, action: auditAction, entity: DOC, entityId: id,
        before: { status: before.status }, after: { status: data.status ?? before.status, ...(data.docNo ? { docNo: data.docNo } : {}), ...(data.approvalStep ? { approvalStep: data.approvalStep } : {}) }, reason: reason ?? undefined,
      }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /**
   * Excel import (columns: item, godown, location, stocktype, qty, rate; codes as in the masters). A dry run reports
   * every row's problem; the import (all or nothing: any row error refuses the file) saves the rows as one draft entry dated `docDate` (default today), to be
   * submitted and approved like a typed one.
   */
  async import(u: AuthUser, ctx: WorkContext, buf: Buffer, dryRun: boolean, docDate?: string): Promise<OpeningImportReport> {
    const rows = await readSheet(buf);
    if (rows.length > 500) throw fail('IMPORT_TOO_LARGE', 'At most 500 rows per opening stock sheet: split the file');
    const { tenantId } = u;
    const codes = (k: string) => [...new Set(rows.map((r) => (r[k] ?? '').toUpperCase()).filter(Boolean))];
    const [items, godowns] = await Promise.all([
      this.prisma.item.findMany({ where: { tenantId, code: { in: codes('item') } }, select: { id: true, code: true } }),
      this.prisma.godown.findMany({ where: { tenantId, code: { in: codes('godown') } }, select: { id: true, code: true, branchId: true } }),
    ]);
    const locations = await this.prisma.location.findMany({ where: { tenantId, godownId: { in: godowns.map((g) => g.id) } }, select: { id: true, code: true, godownId: true } });
    const errors: { row: number; message: string }[] = [];
    const good: OpeningStockLineDto[] = [];
    for (const [i, r] of rows.entries()) {
      const row = i + 2;
      const bad = (message: string) => errors.push({ row, message });
      const item = items.find((x) => x.code.toUpperCase() === (r.item ?? '').toUpperCase());
      const godown = godowns.find((x) => x.code === (r.godown ?? '').toUpperCase());
      const loc = r.location ? locations.find((x) => x.godownId === godown?.id && x.code === r.location.toUpperCase()) : undefined;
      const stockType = (r.stocktype || 'FRESH').toUpperCase().replace(/\s+/g, '_');
      const qty = Number(r.qty);
      const rate = r.rate === undefined || r.rate === '' ? undefined : Number(r.rate);
      if (!item) { bad(`Item "${r.item ?? ''}" not found`); continue; }
      if (!godown) { bad(`Godown "${r.godown ?? ''}" not found`); continue; }
      if (godown.branchId !== ctx.branchId) { bad(`Godown ${godown.code} belongs to another branch`); continue; }
      if (r.location && !loc) { bad(`Location "${r.location}" not found in godown ${godown.code}`); continue; }
      if (!(STOCK_TYPE_CODES as readonly string[]).includes(stockType)) { bad(`Stock type "${r.stocktype}": use FRESH, QC_HOLD or REJECTED`); continue; }
      if (!(qty > 0)) { bad('qty must be a number above zero'); continue; }
      if (rate !== undefined && !(rate >= 0)) { bad('rate must be a number, zero or more'); continue; }
      const dto: OpeningStockLineDto = { itemId: item.id, godownId: godown.id, locationId: loc?.id ?? null, stockType, qty, ...(rate !== undefined ? { rate } : {}) };
      try {
        // The same checks as a typed line (approved item, active godown and location), without saving.
        await this.prisma.$transaction(async (tx) => { await this.line(tx, u, ctx, dto, row, hidesCost(u)); });
        good.push(dto);
      } catch (e) {
        bad(e instanceof BadRequestException || e instanceof NotFoundException ? String((e.getResponse() as { message?: string }).message ?? e.message).replace(/^Line \d+: /, '') : 'Not valid');
      }
    }
    // All or nothing (6g): one row with an error and no entry is saved.
    if (!dryRun && errors.length) {
      await this.audit.log({ tenantId, userId: u.userId, action: 'IMPORT_REFUSED', entity: DOC, after: { rows: rows.length, errors: errors.length } });
      throw new BadRequestException({ code: 'IMPORT_HAS_ERRORS', message: `Nothing was imported: ${errors.length} row(s) have a problem. Correct them and upload the file again`, rows: errors });
    }
    let docId: string | null = null;
    if (!dryRun && good.length) {
      const date = docDate?.slice(0, 10) || new Date().toISOString().slice(0, 10);
      docId = await this.prisma.$transaction((tx) => this.insert(tx, u, ctx, { docDate: date, remarks: `Imported from Excel (${good.length} rows)`, lines: good }));
      await this.audit.log({ tenantId, userId: u.userId, action: 'IMPORT', entity: DOC, entityId: docId, after: { rows: rows.length, imported: good.length, errors: errors.length } });
    }
    return { dryRun, total: rows.length, valid: good.length, errors, created: docId ? good.length : 0, docId };
  }
}
