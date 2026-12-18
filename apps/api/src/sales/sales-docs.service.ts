import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Prisma } from '@prisma/client';
import {
  lineTax, lineTaxTotals, proformaFromOrderRefusal, SALES_DOCS, SalesAction, salesActionRefusal, SalesDocKind, SalesDocStatus, withRevision,
} from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { PENDING_STATUSES, yearScope } from '../common/year-scope';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, paging } from '../common/list';
import { partyScope, scopeUserIds } from '../common/sales-scope';
import { NumberingService } from '../numbering/numbering.service';
import { ApprovalService } from '../workflow/approval.service';
import { MasterApprovalService } from '../masters/master-approval';
import { hsnRateOn, lineTaxCategory } from '../masters/gst-rates';
import type { SalesActDto, SalesDocDto, SalesListQuery } from './sales.dto';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
type Row = Record<string, any> & { id: string };

/** Raised when the customer accepts a quotation (04 Events); OrdersModule will create the order from it. */
export const QUOTATION_ACCEPTED = 'quotation.accepted';
export interface QuotationAcceptedEvent { tenantId: string; quotationId: string; docNo: string; partyId: string; grandTotal: string; acceptedBy: string }

const header = (db: Db, kind: SalesDocKind) => (kind === 'quotation' ? db.quotation : db.proforma) as unknown as Record<string, any>;
const lines = (db: Db, kind: SalesDocKind) => (kind === 'quotation' ? db.quotationLine : db.proformaLine) as unknown as Record<string, any>;
const fail = (code: string, message: string) => new BadRequestException({ code, message });
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const day = (d: string | Date) => new Date(String(d instanceof Date ? d.toISOString() : d).slice(0, 10));

const LINE_INCLUDE = {
  item: { select: { id: true, code: true, name: true } },
  uom: { select: { id: true, code: true } },
  hsn: { select: { id: true, code: true } },
} as const;

/**
 * Quotation and proforma invoice (Phase 2a). Both are branch documents: listed and opened in the request's branch and
 * year (X-Branch, X-FY), numbered from the Number Series in the save's transaction, approved through ApprovalService
 * (maker-checker, limits, Approval Rules), saved with rowVersion and audited in the same transaction. Sales' own-party
 * scope applies to every read and write. Status rules: packages/shared sales.ts.
 */
@Injectable()
export class SalesDocsService {
  constructor(
    private prisma: PrismaService, private audit: AuditService, private numbering: NumberingService,
    private approvals: ApprovalService, private masters: MasterApprovalService, private events: EventEmitter2,
  ) {}

  // ---------------------------------------------------------------- reads

  private async where(u: AuthUser, ctx: WorkContext, extra: object = {}) {
    const scope = await scopeUserIds(this.prisma, u);
    return { tenantId: u.tenantId, branchId: ctx.branchId, ...yearScope(ctx, PENDING_STATUSES.salesDoc), ...(scope ? { party: partyScope(scope) } : {}), ...extra };
  }

  async listWhere(u: AuthUser, ctx: WorkContext, q: SalesListQuery) {
    return this.where(u, ctx, {
      ...(q.status ? { status: q.status } : {}),
      ...(q.partyId ? { partyId: q.partyId } : {}),
      ...(q.isActive ? { isActive: q.isActive === 'true' } : {}),
      ...(q.accepted === 'true' ? { acceptedAt: { not: null } } : q.accepted === 'false' ? { acceptedAt: null } : {}),
      ...(q.q ? { OR: [{ docNo: { contains: q.q, mode: 'insensitive' } }, { party: { name: { contains: q.q, mode: 'insensitive' } } }] } : {}),
    });
  }

  private readonly listInclude = { party: { select: { id: true, code: true, name: true } } };

  async list(u: AuthUser, ctx: WorkContext, kind: SalesDocKind, q: SalesListQuery) {
    const p = paging(q);
    const where = await this.listWhere(u, ctx, q);
    const [items, total] = await Promise.all([
      header(this.prisma, kind).findMany({ where, orderBy: [{ docDate: 'desc' }, { docNo: 'desc' }], include: this.listInclude, take: p.take, skip: p.skip }),
      header(this.prisma, kind).count({ where }),
    ]);
    return listPage(items, total, p);
  }

  /** Rows for an export: the list's filters, no paging. */
  async rows(u: AuthUser, ctx: WorkContext, kind: SalesDocKind, q: SalesListQuery, take: number) {
    return header(this.prisma, kind).findMany({ where: await this.listWhere(u, ctx, q), orderBy: [{ docDate: 'desc' }, { docNo: 'desc' }], include: this.listInclude, take });
  }

  /** A document of the request's branch and year, inside the user's party scope; otherwise 404 as if it did not exist. */
  private async load(db: Db, u: AuthUser, ctx: WorkContext, kind: SalesDocKind, id: string): Promise<Row> {
    const row = await header(db, kind).findFirst({ where: { id, ...(await this.where(u, ctx)) } });
    if (!row) throw new NotFoundException(`${SALES_DOCS[kind].label} not found`);
    return row;
  }

  async get(u: AuthUser, ctx: WorkContext, kind: SalesDocKind, id: string, db: Db = this.prisma) {
    await this.load(db, u, ctx, kind, id);
    const row = await header(db, kind).findFirstOrThrow({
      where: { id },
      include: {
        party: { select: { id: true, code: true, name: true, gstin: true, state: { select: { name: true, gstStateCode: true } } } },
        paymentTerm: { select: { id: true, code: true, name: true } },
        branch: { select: { id: true, code: true, name: true } },
        lines: { include: LINE_INCLUDE, orderBy: { seq: 'asc' } },
        ...(kind === 'quotation'
          ? { quoteBy: { select: { id: true, fullName: true } }, proformas: { select: { id: true, docNo: true, status: true }, orderBy: { docNo: 'asc' } } }
          : { quotation: { select: { id: true, docNo: true, revision: true } }, order: { select: { id: true, docNo: true, status: true } } }),
      },
    });
    const ids = [row.enteredBy, row.authBy].filter(Boolean) as string[];
    const users = ids.length ? await db.user.findMany({ where: { tenantId: u.tenantId, id: { in: ids } }, select: { id: true, fullName: true } }) : [];
    const name = (id: string | null) => users.find((x) => x.id === id)?.fullName ?? null;
    return {
      ...row,
      displayNo: kind === 'quotation' ? withRevision(row.docNo, row.revision) : row.docNo,
      enteredByName: name(row.enteredBy), authByName: name(row.authBy),
      // margin is a hideable field like cost_price: HiddenFieldsInterceptor removes both for roles that hide them.
      lines: row.lines.map((l: Row) => ({ ...l, margin: lineTax({ qty: num(l.qty), listRate: num(l.listRate), discPct: num(l.discPct), gstRate: num(l.gstRate), costPrice: num(l.costPrice), taxCategory: l.taxCategory }, row.intraState).margin })),
    };
  }

  // ---------------------------------------------------------------- writes

  /**
   * Checks a document's party, terms and lines and works out its lines and totals. Party and items must be approved,
   * active masters of the company (MasterApprovalService.assertUsable) and the party inside the user's scope. Each line
   * takes its unit and HSN code from the item and the GST rate in force on the document date; list rate and cost price
   * default to the item's sales and purchase rates. CGST and SGST when the party is in the branch's state, else IGST.
   */
  private async prepare(tx: Tx, u: AuthUser, ctx: WorkContext, kind: SalesDocKind, dto: SalesDocDto) {
    const { tenantId } = u;
    await this.masters.assertUsable(tx, 'party', tenantId, dto.partyId);
    const scope = await scopeUserIds(tx, u);
    const party = await tx.party.findFirstOrThrow({ where: { tenantId: u.tenantId, id: dto.partyId }, select: { stateId: true, marketingUserId: true, type: true } });
    if (scope && (!party.marketingUserId || !scope.includes(party.marketingUserId))) throw new NotFoundException('party not found');
    if (party.type === 'VENDOR') throw fail('PARTY_NOT_CUSTOMER', 'The party is a vendor only: quotations and proformas go to customers');
    if (!party.stateId) throw fail('PARTY_STATE_REQUIRED', 'The party has no state (or GSTIN): it decides CGST and SGST or IGST. Add it in Party Master');
    const branch = await tx.branch.findFirstOrThrow({ where: { tenantId: u.tenantId, id: ctx.branchId }, select: { stateId: true, code: true } });
    if (!branch.stateId) throw fail('BRANCH_STATE_REQUIRED', `Branch ${branch.code} has no state: add it in Branches`);
    const intraState = branch.stateId === party.stateId;
    if (dto.paymentTermId && !(await tx.paymentTerm.count({ where: { id: dto.paymentTermId, tenantId, isActive: true } }))) throw new NotFoundException('Payment term not found');
    if (dto.quoteById && !(await tx.user.count({ where: { id: dto.quoteById, tenantId, isActive: true } }))) throw new NotFoundException('Quote by: user not found');
    const docDate = dto.docDate.slice(0, 10);
    if (dto.validUntil && dto.validUntil.slice(0, 10) < docDate) throw fail('VALIDITY_BEFORE_DATE', 'Valid until must be on or after the quotation date');

    const out: Record<string, unknown>[] = [];
    for (const [i, l] of dto.lines.entries()) {
      await this.masters.assertUsable(tx, 'item', tenantId, l.itemId);
      const item = await tx.item.findFirstOrThrow({ where: { tenantId: u.tenantId, id: l.itemId }, select: { code: true, uomId: true, hsnId: true, salesRate: true, purchaseRate: true, taxCategory: true } });
      if (!item.hsnId) throw fail('ITEM_HSN_REQUIRED', `Item ${item.code} has no HSN/SAC code, so its GST rate is unknown: add it in Item Master`);
      const { tax } = await hsnRateOn(tx, tenantId, item.hsnId, docDate);
      // 01 #41: the shared line tax: a line that is not Taxable carries 0% GST, as on the order and the invoice.
      const taxCategory = await lineTaxCategory(tx, tenantId, item.hsnId, item.taxCategory);
      const input = { qty: l.qty, listRate: l.listRate ?? num(item.salesRate), discPct: l.discPct ?? 0, gstRate: num(tax.rate), costPrice: l.costPrice ?? num(item.purchaseRate), taxCategory };
      const t = lineTax(input, intraState);
      out.push({
        tenantId, seq: i + 1, itemId: l.itemId, description: l.description ?? null, uomId: item.uomId, hsnId: item.hsnId,
        gstRate: t.gstRate, taxCategory, qty: input.qty, listRate: input.listRate, discPct: input.discPct, costPrice: input.costPrice,
        rate: t.rate, amount: t.amount, cgstAmount: t.cgstAmount, sgstAmount: t.sgstAmount, igstAmount: t.igstAmount,
        deliveryDays: l.deliveryDays ?? null, createdBy: u.userId, updatedBy: u.userId,
      });
    }
    const totals = lineTaxTotals(out.map((l) => ({ qty: l.qty as number, listRate: l.listRate as number, discPct: l.discPct as number, gstRate: l.gstRate as number, taxCategory: l.taxCategory as string })), intraState);
    const data: Record<string, unknown> = {
      docDate: day(docDate), partyId: dto.partyId, contactName: dto.contactName ?? null, contactPhone: dto.contactPhone ?? null, contactEmail: dto.contactEmail ?? null,
      paymentTermId: dto.paymentTermId ?? null, deliveryTerms: dto.deliveryTerms ?? null, terms: dto.terms ?? [], notes: dto.notes ?? null,
      intraState, ...totals,
      ...(kind === 'quotation'
        ? { validUntil: dto.validUntil ? day(dto.validUntil) : null, quoteById: dto.quoteById ?? u.userId }
        : { poNo: dto.poNo ?? null, poDate: dto.poDate ? day(dto.poDate) : null }),
    };
    return { data, lines: out };
  }

  create(u: AuthUser, ctx: WorkContext, kind: SalesDocKind, dto: SalesDocDto, extra: Record<string, unknown> = {}) {
    return this.prisma.$transaction((tx) => this.createIn(tx, u, ctx, kind, dto, extra));
  }

  /** Creates a draft in the caller's transaction (5f: the quotation of an inquiry or visit). */
  async createIn(tx: Tx, u: AuthUser, ctx: WorkContext, kind: SalesDocKind, dto: SalesDocDto, extra: Record<string, unknown> = {}) {
    const { data, lines: ls } = await this.prepare(tx, u, ctx, kind, dto);
    // Numbered on save, in this transaction: refused for a closed year, never reused (06 Numbering).
    const docNo = await this.numbering.next({ tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode }, SALES_DOCS[kind].series, tx);
    const row = await header(tx, kind).create({
      data: { ...data, ...extra, tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, docNo, status: 'DR', enteredBy: u.userId, createdBy: u.userId, updatedBy: u.userId },
    });
    await lines(tx, kind).createMany({ data: ls.map((l) => ({ ...l, docId: row.id })) });
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: SALES_DOCS[kind].docType, entityId: row.id, after: { docNo, ...data, ...extra, lines: ls } }, tx);
    return this.get(u, ctx, kind, row.id, tx);
  }

  /** Changes a draft or rejected document (a rejected one goes back to draft). The user saving it becomes its maker. */
  async update(u: AuthUser, ctx: WorkContext, kind: SalesDocKind, id: string, { rowVersion, ...dto }: SalesDocDto & { rowVersion: number }) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, kind, id);
      this.refuseUnless(kind, before, 'edit');
      if (kind === 'proforma' && dto.partyId !== before.partyId) throw fail('PARTY_FIXED', 'A proforma keeps the party of its quotation or order');
      const { data, lines: ls } = await this.prepare(tx, u, ctx, kind, dto);
      const res = await header(tx, kind).updateMany({
        where: { id, tenantId: u.tenantId, rowVersion, status: before.status },
        data: { ...data, status: 'DR', reason: null, enteredBy: u.userId, ...versionBump(u) },
      });
      assertVersionMatched(res.count);
      await lines(tx, kind).deleteMany({ where: { docId: id } });
      await lines(tx, kind).createMany({ data: ls.map((l) => ({ ...l, docId: id })) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: SALES_DOCS[kind].docType, entityId: id, before, after: { ...data, lines: ls } }, tx);
      return this.get(u, ctx, kind, id, tx);
    });
  }

  private refuseUnless(kind: SalesDocKind, row: Row, action: SalesAction) {
    const why = salesActionRefusal({ kind, status: row.status as SalesDocStatus, acceptedAt: row.acceptedAt }, action);
    if (why) throw fail('INVALID_STATUS', why);
  }

  /**
   * Submit, approve, reject, cancel, close, accept (quotation) or revise (quotation). Each checks the status rules,
   * the rowVersion the client loaded (409 when stale) and is audited with the status before and after. Reject and
   * cancel need a reason. Approve goes through ApprovalService: the maker cannot approve, a step's role approves it,
   * and above the approver's limit it moves to the next step. Reject also needs someone other than the maker.
   */
  async act(u: AuthUser, ctx: WorkContext, kind: SalesDocKind, id: string, action: SalesAction, dto: SalesActDto) {
    const { docType, label } = SALES_DOCS[kind];
    let accepted: QuotationAcceptedEvent | null = null;
    const result = await this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, kind, id);
      this.refuseUnless(kind, before, action);
      const reason = dto.reason?.trim() || null;
      if ((action === 'reject' || action === 'cancel') && !reason) throw new BadRequestException({ code: 'REASON_REQUIRED', message: `Give a reason to ${action} the ${label.toLowerCase()}`, fieldErrors: [{ field: 'reason', message: 'Required' }] });
      const now = new Date();
      let data: Record<string, unknown>;
      let auditAction = action.toUpperCase();
      switch (action) {
        case 'submit': {
          const first = await this.approvals.nextApprover(u.tenantId, docType, before.grandTotal.toString());
          data = { status: 'SB', submittedAt: now, approvalStep: first?.step ?? null, approverIds: [], reason: null, enteredBy: u.userId };
          break;
        }
        case 'approve': {
          const d = await this.approvals.approve(u, { docType, docId: id, amount: before.grandTotal.toString(), entryUserId: before.enteredBy, atStep: before.approvalStep, approvedBy: before.approverIds }, tx);
          const approverIds = [...before.approverIds, u.userId];
          data = d.outcome === 'APPROVED'
            ? { status: 'AU', authBy: u.userId, authAt: now, approverIds }
            : { approvalStep: d.nextStep, approverIds };
          // ApprovalService has audited the decision (APPROVE or APPROVE_STEP); this row records the status change.
          auditAction = d.outcome === 'APPROVED' ? 'AUTHORISE' : 'NEXT_STEP';
          break;
        }
        case 'reject':
          if (before.enteredBy === u.userId) {
            await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'REJECT_REFUSED', entity: docType, entityId: id, reason: 'maker cannot reject own document' });
            throw new ForbiddenException({ code: 'MAKER_CHECKER', message: 'You entered this document, so another user must reject it' });
          }
          data = { status: 'RJ', reason, authBy: u.userId, authAt: now };
          break;
        case 'cancel': data = { status: 'CN', reason }; break;
        case 'close': data = { status: 'CL', reason }; break;
        case 'accept': data = { acceptedAt: now }; break;
        case 'revise': {
          const full = await this.get(u, ctx, kind, id, tx);
          const snapshot = { revision: before.revision, at: now, by: u.userId, status: before.status, grandTotal: before.grandTotal, lines: full.lines.map((l: Row) => ({ itemId: l.itemId, qty: l.qty, listRate: l.listRate, discPct: l.discPct, gstRate: l.gstRate, amount: l.amount })) };
          data = { revision: before.revision + 1, revisions: [...(before.revisions as object[]), snapshot], status: 'DR', authBy: null, authAt: null, submittedAt: null, approvalStep: null, approverIds: [], reason: null };
          break;
        }
        default: throw fail('UNKNOWN_ACTION', `Unknown action ${action}`);
      }
      const res = await header(tx, kind).updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: before.status }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.audit.log({
        tenantId: u.tenantId, userId: u.userId, action: auditAction, entity: docType, entityId: id,
        before: { status: before.status, revision: before.revision }, after: { status: data.status ?? before.status, ...(data.revision ? { revision: data.revision } : {}), ...(data.approvalStep ? { approvalStep: data.approvalStep } : {}) },
        reason: reason ?? undefined,
      }, tx);
      if (action === 'accept') {
        accepted = { tenantId: u.tenantId, quotationId: id, docNo: before.docNo, partyId: before.partyId, grandTotal: before.grandTotal.toString(), acceptedBy: u.userId };
      }
      return this.get(u, ctx, kind, id, tx);
    });
    // Raised after the commit, so a handler never sees an acceptance that was rolled back.
    if (accepted) await this.events.emitAsync(QUOTATION_ACCEPTED, accepted);
    return result;
  }

  /**
   * A proforma from an accepted quotation (08: copies items, terms and prices): a draft in the request's branch and
   * year with its own number (PRO). Lines keep the quotation's quantities, rates and discounts; the GST rate is the one
   * in force on the proforma's date.
   */
  async proformaFromQuotation(u: AuthUser, ctx: WorkContext, quotationId: string, docDate?: string) {
    const q = await this.get(u, ctx, 'quotation', quotationId);
    if (q.status !== 'AU' || !q.acceptedAt) throw fail('QUOTATION_NOT_ACCEPTED', 'A proforma is raised from a quotation the customer has accepted');
    const dto: SalesDocDto = {
      docDate: docDate ?? new Date().toISOString().slice(0, 10), partyId: q.partyId,
      contactName: q.contactName ?? undefined, contactPhone: q.contactPhone ?? undefined, contactEmail: q.contactEmail ?? undefined,
      paymentTermId: q.paymentTermId ?? undefined, deliveryTerms: q.deliveryTerms ?? undefined, terms: q.terms as SalesDocDto['terms'], notes: q.notes ?? undefined,
      lines: q.lines.map((l: Row) => ({ itemId: l.itemId, qty: num(l.qty), listRate: num(l.listRate), discPct: num(l.discPct), description: l.description ?? undefined, deliveryDays: l.deliveryDays ?? undefined, costPrice: num(l.costPrice) })),
    };
    // The quotation's cost price stays on the server even for a role that may not see it.
    const costs = await this.prisma.quotationLine.findMany({ where: { docId: quotationId }, orderBy: { seq: 'asc' }, select: { costPrice: true } });
    dto.lines.forEach((l, i) => (l.costPrice = num(costs[i]?.costPrice)));
    return this.create(u, ctx, 'proforma', dto, { quotationId });
  }

  /**
   * A proforma from an order of an advance-payment customer (01 #39), so the customer can pay before invoicing: a
   * draft with the same PRO numbering and approval as one from a quotation. It copies the order's party, terms, PO and
   * lines (quantities, rates, discounts); the GST rate is the one in force on the proforma's date. The order must be
   * in the request's branch and the user's Sales scope.
   */
  async proformaFromOrder(u: AuthUser, ctx: WorkContext, orderId: string, docDate?: string) {
    const scope = await scopeUserIds(this.prisma, u);
    const o = await this.prisma.order.findFirst({
      where: { id: orderId, tenantId: u.tenantId, branchId: ctx.branchId, ...(scope ? { party: { marketingUserId: { in: scope } } } : {}) },
      include: { lines: { orderBy: { seq: 'asc' } } },
    });
    if (!o) throw new NotFoundException('Order not found');
    const why = proformaFromOrderRefusal({ status: o.status, creditDays: o.creditDays, advancePct: num(o.advancePct) });
    if (why) throw fail(why.code, why.message);
    const dto: SalesDocDto = {
      docDate: docDate ?? new Date().toISOString().slice(0, 10), partyId: o.partyId,
      paymentTermId: o.paymentTermId ?? undefined, terms: o.terms as unknown as SalesDocDto['terms'], notes: o.notes ?? undefined,
      poNo: o.poNo ?? undefined, poDate: o.poDate ? o.poDate.toISOString().slice(0, 10) : undefined,
      lines: o.lines.map((l) => ({ itemId: l.itemId, qty: num(l.qty), listRate: num(l.listRate), discPct: num(l.discPct), description: l.description ?? undefined, costPrice: num(l.costPrice) })),
    };
    return this.create(u, ctx, 'proforma', dto, { orderId });
  }
}
