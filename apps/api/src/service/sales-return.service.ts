import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  frQtyRefusal, RETURN_DECISIONS, RETURN_REASONS, RETURN_STATUS_LABEL, returnCancelRefusal, ReturnDecision, ReturnReason, returnSettleRefusal, ReturnStatus, returnVoucher, SALES_RETURN_DOC, settledQty,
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
import { ApprovalService } from '../workflow/approval.service';
import { MasterApprovalService } from '../masters/master-approval';
import { GrnService } from '../stores/grn.service';
import { NoteService } from '../accounts/note.service';
import { FlowAction, refuseStatus, runFlow } from '../accounts/doc-flow';
import { AfterSalesSource } from './aftersales-source.service';
import { RepairJobcardService } from './repair-jobcard.service';
import { assertInYear, dateRange, Db, fail, handOffDate, num, r2, Tx, userNames, waitingFor, ymd } from './ser-docs';
import type { ReturnReceiveDto, ReturnSettleDto, SalesReturnDto, SalesReturnListQuery, UpdateSalesReturnDto } from './aftersales.dto';
import type { ServiceActDto } from './service.dto';

const { docType: DOC, label: LABEL } = SALES_RETURN_DOC;
const LIVE_GRN = { not: 'CN' };
const INCLUDE = {
  party: { select: { id: true, code: true, name: true } },
  invoice: { select: { id: true, docNo: true, docDate: true } },
  order: { select: { id: true, docNo: true, status: true } },
  creditNote: { select: { id: true, docNo: true, status: true, total: true } },
  serviceRequest: { select: { id: true, docNo: true } },
} as const;

export interface SalesReturnRow {
  id: string; docNo: string; docDate: Date; partyName: string; invoiceNo: string | null; reasonLabel: string; decisionLabel: string; items: string; totalValue: number; outcome: string | null; statusLabel: string;
}

/**
 * Sales Return (5d, /service/returns; 06; 10 "Sales Return"): goods a customer sends back against an issued invoice of
 * the branch, within the quantity invoiced, with the serial numbers sold on it. Approved through the Approval Rules on
 * the value returned (maker-checker). Stores receives the goods on a return GRN (voucher SRN, or REP when they are to
 * be repaired and stay the customer's), on QC hold at the cost they left at; QC accepts or rejects them. Settling makes
 * the outcome for what came in: a free-replacement order, a repair job card per line, or a draft credit note (the
 * Phase 4 note with its e-invoice). Returned machines leave the serial register, so they can be sold again. SRT
 * numbers on saving; branch, year and Sales scope; rowVersion; audited in the same transaction.
 */
@Injectable()
export class SalesReturnService {
  constructor(
    private prisma: PrismaService, readonly audit: AuditService, private numbering: NumberingService, private approvals: ApprovalService, private masters: MasterApprovalService,
    private source: AfterSalesSource, private grns: GrnService, private notes: NoteService, private repairs: RepairJobcardService,
  ) {}

  private async where(db: Db, u: AuthUser, ctx: WorkContext, extra: Prisma.SalesReturnWhereInput = {}): Promise<Prisma.SalesReturnWhereInput> {
    const scope = await scopeUserIds(db, u);
    return { tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, ...(scope ? { party: partyScope(scope) } : {}), ...extra };
  }

  private listWhere(u: AuthUser, ctx: WorkContext, q: SalesReturnListQuery) {
    const text = q.q?.trim();
    const has = { contains: text, mode: 'insensitive' as const };
    return this.where(this.prisma, u, ctx, {
      ...(q.status ? { status: q.status } : {}), ...(q.returnReason ? { returnReason: q.returnReason } : {}), ...(q.decision ? { decision: q.decision } : {}), ...(q.partyId ? { partyId: q.partyId } : {}),
      ...dateRange(q.from, q.to),
      ...(text ? { OR: [
        { docNo: has }, { party: { name: has } }, { invoice: { docNo: has } }, { order: { docNo: has } }, { creditNote: { docNo: has } }, { customerRef: has },
        { lines: { some: { OR: [{ item: { code: has } }, { item: { name: has } }, { serial: { serialNo: has } }] } } },
      ] } : {}),
    });
  }

  async list(u: AuthUser, ctx: WorkContext, q: SalesReturnListQuery) {
    const p = paging(q);
    const where = await this.listWhere(u, ctx, q);
    const [items, total] = await Promise.all([
      this.prisma.salesReturn.findMany({ where, orderBy: [{ docDate: 'desc' }, { docNo: 'desc' }], take: p.take, skip: p.skip, include: INCLUDE }),
      this.prisma.salesReturn.count({ where }),
    ]);
    return listPage(items, total, p);
  }

  async exportRows(u: AuthUser, ctx: WorkContext, q: SalesReturnListQuery, take: number): Promise<SalesReturnRow[]> {
    const rows = await this.prisma.salesReturn.findMany({
      where: await this.listWhere(u, ctx, q), orderBy: [{ docDate: 'desc' }, { docNo: 'desc' }], take, include: { ...INCLUDE, lines: { include: { item: { select: { code: true } }, serial: { select: { serialNo: true } } } } },
    });
    return rows.map((r) => ({
      id: r.id, docNo: r.docNo, docDate: r.docDate, partyName: r.party.name, invoiceNo: r.invoice.docNo, reasonLabel: RETURN_REASONS[r.returnReason as ReturnReason], decisionLabel: RETURN_DECISIONS[r.decision as ReturnDecision],
      items: r.lines.map((l) => `${l.item.code}${l.serial ? ` (${l.serial.serialNo})` : ` x ${num(l.qty)}`}`).join(', '), totalValue: num(r.totalValue),
      outcome: r.order?.docNo ?? r.creditNote?.docNo ?? null, statusLabel: RETURN_STATUS_LABEL[r.status as ReturnStatus],
    }));
  }

  columns(): ExportColumn<SalesReturnRow>[] {
    return [
      { header: 'Return no', field: 'docNo' }, { header: 'Date', field: 'docDate' }, { header: 'Customer', field: 'partyName' }, { header: 'Invoice no', field: 'invoiceNo' }, { header: 'Reason', field: 'reasonLabel' },
      { header: 'Decision', field: 'decisionLabel' }, { header: 'Items', field: 'items' }, { header: 'Value', field: 'totalValue' }, { header: 'Outcome', field: 'outcome' }, { header: 'Status', field: 'statusLabel' },
    ];
  }

  private async load(db: Db, u: AuthUser, ctx: WorkContext, id: string) {
    const row = await db.salesReturn.findFirst({
      where: await this.where(db, u, ctx, { id }),
      include: {
        ...INCLUDE, repairJobcards: { where: { status: { not: 'CN' } }, select: { id: true, docNo: true, status: true } },
        lines: {
          orderBy: { seq: 'asc' },
          include: {
            item: { select: { id: true, code: true, name: true } }, uom: { select: { code: true } }, serial: { select: { id: true, serialNo: true } }, invoiceLine: { select: { listRate: true } },
            grnLines: { where: { doc: { status: LIVE_GRN } }, select: { id: true, qty: true, qcAcceptedQty: true, qcRejectedQty: true, doc: { select: { id: true, docNo: true, status: true } } } },
          },
        },
      },
    });
    if (!row) throw new NotFoundException('Sales return not found');
    return row;
  }

  /** What each line had authorised, received on authorised GRNs, and through QC. */
  private states(row: Awaited<ReturnType<SalesReturnService['load']>>) {
    return row.lines.map((l) => {
      const inward = l.grnLines.filter((g) => g.doc.status === 'AU');
      const sum = (k: 'qty' | 'qcAcceptedQty' | 'qcRejectedQty') => inward.reduce((s, g) => s + num(g[k]), 0);
      return { id: l.id, authorised: num(l.qty), received: sum('qty'), accepted: sum('qcAcceptedQty'), rejected: sum('qcRejectedQty') };
    });
  }

  /** The live document that settles the return, or null. */
  private outcome(row: Awaited<ReturnType<SalesReturnService['load']>>): string | null {
    if (row.order && row.order.status !== 'X') return `Order ${row.order.docNo}`;
    if (row.creditNote && row.creditNote.status !== 'CN') return `Credit note ${row.creditNote.docNo ?? '(draft)'}`;
    return row.repairJobcards.length ? `Repair job card ${row.repairJobcards[0].docNo}` : null;
  }

  async get(u: AuthUser, ctx: WorkContext, id: string, db: Db = this.prisma) {
    const row = await this.load(db, u, ctx, id);
    const branch = await db.branch.findUniqueOrThrow({ where: { tenantId: u.tenantId, id: row.branchId }, select: { code: true, name: true } });
    const name = await userNames(db, u.tenantId, [row.enteredBy, row.authBy, row.settledBy]);
    const states = this.states(row);
    const grns = [...new Map(row.lines.flatMap((l) => l.grnLines.map((g) => [g.doc.id, g.doc] as const))).values()];
    return {
      ...row, branch, grns, enteredByName: name(row.enteredBy), authByName: name(row.authBy), settledByName: name(row.settledBy),
      waitingFor: await waitingFor(this.approvals, db, u.tenantId, DOC, row, num(row.totalValue)),
      settleRefusal: returnSettleRefusal({ status: row.status, decision: row.decision, lines: states, openGrn: grns.some((g) => g.status !== 'AU'), outcome: this.outcome(row) }),
      lines: row.lines.map(({ grnLines: _g, invoiceLine: _i, ...l }) => { const s = states.find((x) => x.id === l.id)!; return { ...l, received: s.received, accepted: s.accepted, rejected: s.rejected }; }),
    };
  }

  /**
   * Checks a return: an issued invoice of this branch; each line a line of it, within what is left after other live
   * returns; the serial sold on that line and not already replaced free; something to credit when it is to be credited.
   */
  private async prepare(tx: Tx, u: AuthUser, ctx: WorkContext, dto: SalesReturnDto, exceptId?: string) {
    const { tenantId } = u;
    const docDate = await assertInYear(tx, tenantId, ctx.fyCode, dto.docDate);
    const inv = await this.source.invoice(tx, u, dto.invoiceId);
    if (inv.branchId !== ctx.branchId) throw fail('INVOICE_OTHER_BRANCH', `Invoice ${inv.docNo} was issued by another branch: the goods come back there`, 'invoiceId');
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`aftersales:${inv.id}`}))`;
    if (docDate < inv.docDate) throw fail('DATE_BEFORE_INVOICE', `The date cannot be before invoice ${inv.docNo} of ${ymd(inv.docDate)}`, 'docDate');
    if (dto.decision === 'CREDIT' && num(inv.invoiceTotal) <= 0) throw fail('NOTHING_TO_CREDIT', `Invoice ${inv.docNo} has no value, so there is nothing to credit: replace or repair the goods`, 'decision');
    await this.masters.assertUsable(tx, 'party', tenantId, inv.partyId);
    if (dto.serviceRequestId) {
      const sr = await tx.serviceRequest.findFirst({ where: { id: dto.serviceRequestId, tenantId, branchId: ctx.branchId } });
      if (!sr) throw new NotFoundException('Service request not found');
      if (sr.partyId !== inv.partyId) throw fail('REQUEST_OTHER_PARTY', `Service request ${sr.docNo} is of another customer`, 'serviceRequestId');
    }
    // A repaired machine goes back to the customer, so it does not use up the quantity that may still be returned.
    const held = await tx.salesReturnLine.findMany({
      where: { tenantId, doc: { invoiceId: inv.id, status: { in: ['DR', 'SB', 'AU', 'CL'] }, NOT: { status: 'CL', decision: 'REPAIR' }, ...(exceptId ? { id: { not: exceptId } } : {}) } },
      select: { invoiceLineId: true, serialId: true, qty: true, doc: { select: { docNo: true } } },
    });
    const inThis = new Map<string, number>();
    const seen = new Set<string>();
    const lines: Omit<Prisma.SalesReturnLineCreateManyInput, 'docId'>[] = [];
    for (const [i, l] of dto.lines.entries()) {
      const at = `Line ${i + 1}`;
      const il = inv.lines.find((x) => x.id === l.invoiceLineId);
      if (!il) throw fail('LINE_NOT_ON_INVOICE', `${at}: not a line of invoice ${inv.docNo}`, 'lines');
      await this.masters.assertUsable(tx, 'item', tenantId, il.itemId);
      const sold = await tx.dispatchSerial.count({ where: { tenantId, invoiceLineId: il.id, status: 'LIVE' } });
      if (l.serialId) {
        const s = await tx.dispatchSerial.findFirst({ where: { id: l.serialId, tenantId, status: 'LIVE', invoiceLineId: il.id } });
        if (!s) throw fail('SERIAL_NOT_ON_INVOICE', `${at}: the serial number was not sold on this invoice line`, 'lines');
        if (l.qty !== 1) throw fail('SERIAL_QTY', `${at}: a serial number is one unit`, 'lines');
        if (seen.has(s.id)) throw fail('LINE_TWICE', `${at}: serial ${s.serialNo} is on the return twice`, 'lines');
        seen.add(s.id);
        const other = held.find((h) => h.serialId === s.id);
        if (other) throw fail('SERIAL_ALREADY_RETURNED', `${at}: serial ${s.serialNo} is on sales return ${other.doc.docNo}`, 'lines');
        const fr = await tx.freeReplacementLine.findFirst({ where: { tenantId, serialId: s.id, doc: { frType: 'WARRANTY', status: { in: ['SB', 'AU'] } } }, select: { doc: { select: { docNo: true } } } });
        if (fr && dto.decision !== 'REPAIR') throw fail('SERIAL_ALREADY_REPLACED', `${at}: serial ${s.serialNo} was replaced free on ${fr.doc.docNo}`, 'lines');
      } else if (sold >= num(il.qty)) {
        throw fail('SERIAL_REQUIRED', `${at}: ${il.item.code} was sold with serial numbers: name the one that comes back`, 'lines');
      }
      const taken = held.filter((h) => h.invoiceLineId === il.id).reduce((s, h) => s + num(h.qty), 0) + (inThis.get(il.id) ?? 0);
      const why = frQtyRefusal(l.qty, num(il.qty), taken, il.item.code);
      if (why) throw fail('QTY_ABOVE_INVOICED', `${at}: ${why}`, 'lines');
      inThis.set(il.id, (inThis.get(il.id) ?? 0) + l.qty);
      const rate = num(il.rate);
      lines.push({ tenantId, seq: i + 1, invoiceLineId: il.id, itemId: il.itemId, uomId: il.uomId, serialId: l.serialId ?? null, qty: l.qty, rate, amount: r2(l.qty * rate), remarks: l.remarks?.trim() || null, createdBy: u.userId, updatedBy: u.userId });
    }
    const header = {
      docDate, partyId: inv.partyId, invoiceId: inv.id, serviceRequestId: dto.serviceRequestId ?? null, returnReason: dto.returnReason, decision: dto.decision, customerRef: dto.customerRef?.trim() || null, remarks: dto.remarks?.trim() || null,
      totalValue: r2(lines.reduce((s, l) => s + num(l.amount), 0)), totalQty: lines.reduce((s, l) => s + num(l.qty), 0),
    };
    return { header, lines };
  }

  /** Saves a draft, numbered from the SRT series of the branch in the same transaction (no gaps). */
  create(u: AuthUser, ctx: WorkContext, dto: SalesReturnDto) {
    return this.prisma.$transaction(async (tx) => {
      const { header, lines } = await this.prepare(tx, u, ctx, dto);
      const docNo = await this.numbering.next({ tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode }, SALES_RETURN_DOC.series, tx);
      const row = await tx.salesReturn.create({ data: { ...header, tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, docNo, enteredBy: u.userId, createdBy: u.userId, updatedBy: u.userId } });
      await tx.salesReturnLine.createMany({ data: lines.map((l) => ({ ...l, docId: row.id })) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: DOC, entityId: row.id, after: { docNo, ...header, lines } }, tx);
      return this.get(u, ctx, row.id, tx);
    });
  }

  /** Changes a draft or rejected return (back to draft). */
  update(u: AuthUser, ctx: WorkContext, id: string, { rowVersion, ...dto }: UpdateSalesReturnDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await refuseStatus(this.audit, u, DOC, LABEL, before, 'edit');
      const { header, lines } = await this.prepare(tx, u, ctx, dto, id);
      const res = await tx.salesReturn.updateMany({ where: { id, tenantId: u.tenantId, rowVersion, status: before.status }, data: { ...header, status: 'DR', approvalStep: null, approverIds: [], ...versionBump(u) } });
      assertVersionMatched(res.count);
      await tx.salesReturnLine.deleteMany({ where: { docId: id } });
      await tx.salesReturnLine.createMany({ data: lines.map((l) => ({ ...l, docId: id })) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: DOC, entityId: id, before, after: { ...header, lines } }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  private refused(u: AuthUser, row: { id: string; status: string }, action: string, code: string, why: string) {
    return refuseAudited(this.audit, { tenantId: u.tenantId, userId: u.userId, action: 'STATUS_REFUSED', entity: DOC, entityId: row.id, before: { status: row.status }, after: { action }, reason: why }, fail(code, why));
  }

  /** Submit, approve (Approval Rules on the value; the goods may then come in), reject and cancel with a reason. */
  act(u: AuthUser, ctx: WorkContext, id: string, action: FlowAction, dto: ServiceActDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      const why = action === 'cancel' ? returnCancelRefusal(before.status, before.lines.some((l) => l.grnLines.length > 0)) : null;
      if (why) await this.refused(u, before, action, 'GOODS_RECEIVED', why);
      await runFlow(tx, this.audit, this.approvals, u, before, action, dto, {
        docType: DOC, label: LABEL, amount: (r) => r.totalValue.toFixed(2),
        update: (t, where, data) => t.salesReturn.updateMany({ where, data }),
        check: async (t, r) => {
          await this.prepare(t, u, ctx, {
            docDate: ymd(r.docDate), invoiceId: r.invoiceId, returnReason: r.returnReason, decision: r.decision, serviceRequestId: r.serviceRequestId,
            lines: r.lines.map((l) => ({ invoiceLineId: l.invoiceLineId, serialId: l.serialId, qty: num(l.qty) })),
          }, r.id);
        },
        post: async () => ({}),
        cancelPosted: async () => undefined,
      });
      return this.get(u, ctx, id, tx);
    });
  }

  /** Stores makes the return GRN: a draft with what is still to come in, which another user authorises onto QC hold. */
  receive(u: AuthUser, ctx: WorkContext, id: string, dto: ReturnReceiveDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      if (before.status !== 'AU') await this.refused(u, before, 'receive', 'INVALID_STATUS', `Sales return is ${RETURN_STATUS_LABEL[before.status as ReturnStatus]}: only an authorised one receives goods`);
      const lines = before.lines.map((l) => ({ l, left: Math.round((num(l.qty) - l.grnLines.reduce((s, g) => s + num(g.qty), 0)) * 10_000) / 10_000 })).filter((x) => x.left > 0);
      if (!lines.length) await this.refused(u, before, 'receive', 'ALREADY_RECEIVED', 'All the goods of this return are on a GRN already');
      const res = await tx.salesReturn.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: 'AU' }, data: versionBump(u) });
      assertVersionMatched(res.count);
      const grn = await this.grns.createIn(tx, u, ctx, {
        docDate: await handOffDate(tx, u.tenantId, ctx.fyCode, before.docDate), voucher: returnVoucher(before.decision), vendorId: before.partyId, godownId: dto.godownId, refNo: before.docNo, refDate: ymd(before.docDate),
        remarks: `${LABEL} ${before.docNo}`, lines: lines.map(({ l, left }) => ({ itemId: l.itemId, receivedQty: left, locationId: dto.locationId ?? undefined, salesReturnLineId: l.id, remarks: l.serial?.serialNo })),
      });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'RECEIVE', entity: DOC, entityId: id, after: { grnId: grn.id, lines: lines.map(({ l, left }) => ({ seq: l.seq, qty: left })) } }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /**
   * Settles the goods that came in. Replace: the free-replacement order (PR_FR), its maker the user settling. Repair: a
   * repair job card per line, under warranty when the goods are in it. Credit: a draft credit note against the invoice
   * lines for the quantity QC accepted (the rejected goods are left out; Accounts may add them on the note, with a
   * reason, see NoteService), which Accounts approves and posts (with its e-invoice). Machines replaced or credited
   * leave the serial register. An outcome that was cancelled may be made again.
   */
  settle(u: AuthUser, ctx: WorkContext, id: string, dto: ReturnSettleDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      const states = this.states(before);
      const openGrn = before.lines.some((l) => l.grnLines.some((g) => g.doc.status !== 'AU'));
      const why = returnSettleRefusal({ status: before.status, decision: before.decision, newDecision: dto.decision, lines: states, openGrn, outcome: this.outcome(before) });
      if (why) await this.refused(u, before, 'settle', 'SETTLE_REFUSED', why);
      const decision = (dto.decision ?? before.decision) as ReturnDecision;
      const lines = before.lines.map((l) => ({ l, qty: settledQty(decision, states.find((s) => s.id === l.id)!) })).filter((x) => x.qty > 0);
      const on = await handOffDate(tx, u.tenantId, ctx.fyCode, before.docDate);
      // Claim the row first (rowVersion), so the goods are settled once.
      const claim = await tx.salesReturn.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: before.status }, data: versionBump(u) });
      assertVersionMatched(claim.count);

      const made: { orderId?: string; creditNoteId?: string; repairJobcards?: string[] } = {};
      if (decision === 'REPLACE') {
        made.orderId = (await this.source.freeOrder(tx, u, ctx, { docNo: before.docNo, docDate: before.docDate, partyId: before.partyId, enteredBy: u.userId, label: LABEL },
          lines.map(({ l, qty }) => ({ itemId: l.itemId, qty, rate: num(l.invoiceLine.listRate), description: `Replaces goods returned on ${before.docNo}` })))).id;
      } else if (decision === 'CREDIT') {
        const byInvoiceLine = new Map<string, number>();
        for (const { l, qty } of lines) byInvoiceLine.set(l.invoiceLineId, (byInvoiceLine.get(l.invoiceLineId) ?? 0) + qty);
        const note = await this.notes.createIn(tx, u, ctx, {
          kind: 'CREDIT', docDate: on, sourceId: before.invoiceId, noteReason: 'SALES_RETURN', refNo: before.docNo, refDate: ymd(before.docDate), remarks: `${LABEL} ${before.docNo}`,
          lines: [...byInvoiceLine].map(([sourceLineId, qty]) => ({ sourceLineId, qty })),
        });
        made.creditNoteId = note.id;
      } else {
        const months = await this.source.defaultWarrantyMonths(tx, u.tenantId);
        const inv = await this.source.invoice(tx, u, before.invoiceId);
        made.repairJobcards = [];
        for (const { l } of lines) {
          const serial = l.serialId ? await tx.dispatchSerial.findUnique({ where: { tenantId: u.tenantId, id: l.serialId }, select: { warrantyEnd: true } }) : null;
          const inWarranty = serial ? !!serial.warrantyEnd && ymd(serial.warrantyEnd) >= on : this.source.warrantyOf(inv, inv.lines.find((x) => x.id === l.invoiceLineId)!.item.warrantyMonths, months, on).warrantyStatus === 'IN_WARRANTY';
          for (const g of l.grnLines) {
            const jc = await this.repairs.createIn(tx, u, ctx, {
              docDate: on, grnLineId: g.id, serialId: l.serialId, invoiceId: before.invoiceId, serviceRequestId: before.serviceRequestId, repairType: inWarranty ? 'WARRANTY' : 'CHARGEABLE',
              fault: l.remarks ?? before.remarks ?? `Returned: ${RETURN_REASONS[before.returnReason as ReturnReason].toLowerCase()}`,
            }, { salesReturnId: id });
            made.repairJobcards.push(jc.docNo);
          }
        }
      }
      if (decision !== 'REPAIR') {
        const serialIds = lines.map(({ l }) => l.serialId).filter(Boolean) as string[];
        await tx.dispatchSerial.updateMany({ where: { tenantId: u.tenantId, id: { in: serialIds }, status: 'LIVE' }, data: { status: 'RELEASED', releasedReason: `Returned on ${before.docNo}`, updatedBy: u.userId } });
      }
      const data = { status: 'CL', decision, settledOn: new Date(on), settledBy: u.userId, ...(made.orderId ? { orderId: made.orderId } : {}), ...(made.creditNoteId ? { creditNoteId: made.creditNoteId } : {}) };
      await tx.salesReturn.update({ where: { tenantId: u.tenantId, id }, data });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'SETTLE', entity: DOC, entityId: id, before: { status: before.status, decision: before.decision }, after: { ...data, ...made, lines: lines.map(({ l, qty }) => ({ seq: l.seq, qty })), qc: before.lines.map((l) => { const s = states.find((x) => x.id === l.id)!; return { seq: l.seq, accepted: s.accepted, rejected: s.rejected }; }) } }, tx);
      return this.get(u, ctx, id, tx);
    });
  }
}
