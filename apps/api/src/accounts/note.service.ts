import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  ACC_DOC_STATUS_LABEL, ACC_VOUCHER, AccDocStatus, allocateOldestFirst, creditNoteQcRefusal, creditRejectedQty, lineTax, lineTaxTotals, NOTE_DOC, NOTE_KINDS, NoteKind, noteAdjustment, noteApplyRefusal, noteApplySide, noteRefusal,
  noteVoucherLines, SALES_POSTING, VENDOR_BILL_DOC,
} from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, paging } from '../common/list';
import { ExportColumn } from '../common/list-tools';
import { NumberingService } from '../numbering/numbering.service';
import { ApprovalService } from '../workflow/approval.service';
import { day, fail, num, PostingService, ymd } from './posting.service';
import { OpenItemService } from './open-items.service';
import { FlowAction, refuseStatus, runFlow } from './doc-flow';
import { EinvoiceService, QueuedJob } from '../integrations/einvoice.service';
import type { AllocateDto } from './accounts.dto';
import type { NoteDto, NoteListQuery, NoteSourcesQuery } from './payables.dto';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
const DOC = NOTE_DOC.docType;
const r2 = (n: number) => Math.round(n * 100) / 100;
const r4 = (n: number) => Math.round(n * 10000) / 10000;

/** A source line as a note sees it: what it was, and what earlier notes took. */
interface SourceLine { id: string; itemId: string; uomId: string; hsnId: string | null; qty: number; rate: number; gstRate: number; taxCategory: string; grnLineId: string | null }
interface Source { id: string; docNo: string | null; partyId: string; total: number; intraState: boolean; lines: SourceLine[] }
/** The sales return behind a credit note, and per invoice line what QC accepted and rejected of the goods that came back. */
interface ReturnQc { id: string; docNo: string; byLine: Map<string, { accepted: number; rejected: number }> }

/**
 * Debit and Credit Notes (12 Accounts 6; 08 G "debit note comes from a rejection, credit note from a sales return").
 * A debit note is against a posted vendor bill of the branch (rejected goods, short supply, rate difference): its lines
 * name bill lines (and may carry the QC rejection memos of those GRN lines); it posts Dr vendor, Cr purchase and the
 * input GST, and settles the bill's open item up to what it still owes. A credit note is against an issued sales
 * invoice: Dr sales and output GST, Cr customer, and settles the invoice's open item. A note never passes the
 * source's value less earlier notes; quantities never pass the source line's less earlier notes. Tax through the
 * shared line-tax rule at the source line's rate and category. Draft, submit, approve (Approval Rules,
 * maker-checker; the last approval numbers it from DN or CRN and posts it), cancel reverses it and gives the bill
 * back what the note settled. Branch and year scope; rowVersion; audited in the transaction.
 */
@Injectable()
export class NoteService {
  constructor(
    private prisma: PrismaService, private audit: AuditService, private numbering: NumberingService, private approvals: ApprovalService,
    private posting: PostingService, private openItems: OpenItemService, private einvoice: EinvoiceService,
  ) {}

  private where(u: AuthUser, ctx: WorkContext, extra: Prisma.NoteWhereInput = {}): Prisma.NoteWhereInput {
    return { tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, ...extra };
  }

  private readonly listInclude = { party: { select: { id: true, code: true, name: true } } } as const;

  private listWhere(u: AuthUser, ctx: WorkContext, q: NoteListQuery) {
    const text = q.q?.trim();
    return this.where(u, ctx, {
      ...(q.kind ? { kind: q.kind } : {}), ...(q.status ? { status: q.status } : {}), ...(q.partyId ? { partyId: q.partyId } : {}),
      ...(text ? { OR: [{ docNo: { contains: text, mode: 'insensitive' } }, { sourceNo: { contains: text, mode: 'insensitive' } }, { party: { name: { contains: text, mode: 'insensitive' } } }] } : {}),
    });
  }

  async list(u: AuthUser, ctx: WorkContext, q: NoteListQuery) {
    const p = paging(q);
    const where = this.listWhere(u, ctx, q);
    const [items, total, sum] = await Promise.all([
      this.prisma.note.findMany({ where, include: this.listInclude, orderBy: [{ docDate: 'desc' }, { createdAt: 'desc' }], take: p.take, skip: p.skip }),
      this.prisma.note.count({ where }),
      this.prisma.note.aggregate({ where, _sum: { total: true, adjustedAmount: true } }),
    ]);
    return { ...listPage(items, total, p), summary: { total: num(sum._sum.total).toFixed(2), adjusted: num(sum._sum.adjustedAmount).toFixed(2) } };
  }

  readonly exportColumns: ExportColumn<Record<string, any>>[] = [
    { header: 'Number', field: 'docNo' }, { header: 'Date', field: 'docDate' }, { header: 'Kind', field: 'kind', value: (r) => NOTE_KINDS[r.kind as NoteKind] ?? r.kind },
    { header: 'Status', field: 'status', value: (r) => ACC_DOC_STATUS_LABEL[r.status as AccDocStatus] ?? r.status }, { header: 'Party', field: 'party', value: (r) => r.party?.name },
    { header: 'Against', field: 'sourceNo' }, { header: 'Reason', field: 'noteReason' }, { header: 'Basic', field: 'basic' }, { header: 'Tax', field: 'taxTotal' }, { header: 'Total', field: 'total' }, { header: 'Adjusted', field: 'adjustedAmount' },
  ];
  async exportRows(u: AuthUser, ctx: WorkContext, q: NoteListQuery, take: number) {
    return this.prisma.note.findMany({ where: this.listWhere(u, ctx, q), include: this.listInclude, orderBy: [{ docDate: 'desc' }, { createdAt: 'desc' }], take });
  }

  async load(db: Db, u: AuthUser, ctx: WorkContext, id: string) {
    const row = await db.note.findFirst({ where: { id, ...this.where(u, ctx) } });
    if (!row) throw new NotFoundException('Note not found');
    return row;
  }

  async get(u: AuthUser, ctx: WorkContext, id: string, db: Db = this.prisma) {
    await this.load(db, u, ctx, id);
    const row = await db.note.findFirstOrThrow({
      where: { id, ...this.where(u, ctx) },
      include: {
        ...this.listInclude, lines: { orderBy: { seq: 'asc' }, include: { item: { select: { code: true, name: true } }, uom: { select: { code: true } }, hsn: { select: { code: true } }, rejectionMemo: { select: { id: true, docNo: true, qty: true } } } },
        allocations: { include: { openItem: { select: { id: true, docNo: true, amount: true, settledAmount: true, status: true } } } },
      },
    });
    const postings = row.voucherId ? await db.ledgerEntry.findMany({ where: { tenantId: u.tenantId, voucherId: row.voucherId }, orderBy: { seq: 'asc' }, include: { ledger: { select: { code: true, name: true } } } }) : [];
    const ids = [row.enteredBy, row.authBy].filter(Boolean) as string[];
    const users = ids.length ? await db.user.findMany({ where: { tenantId: u.tenantId, id: { in: ids } }, select: { id: true, fullName: true } }) : [];
    const name = (uid: string | null) => users.find((x) => x.id === uid)?.fullName ?? null;
    // A credit note of a sales return shows, beside each credit quantity, what QC accepted and rejected of those goods.
    const qc = row.kind === 'CREDIT' ? await this.returnQc(db, u.tenantId, id) : null;
    return {
      ...row, unadjusted: r2(num(row.total) - num(row.adjustedAmount)).toFixed(2), enteredByName: name(row.enteredBy), authByName: name(row.authBy),
      salesReturn: qc ? { id: qc.id, docNo: qc.docNo, lines: [...qc.byLine].map(([sourceLineId, v]) => ({ sourceLineId, accepted: v.accepted, rejected: v.rejected })) } : null,
      lines: row.lines.map((l) => (qc ? { ...l, qcAccepted: qc.byLine.get(l.sourceLineId)?.accepted ?? 0, qcRejected: qc.byLine.get(l.sourceLineId)?.rejected ?? 0 } : l)),
      postings: postings.map((e) => ({ id: e.id, txnDate: e.txnDate, ledgerCode: e.ledger.code, ledgerName: e.ledger.name, debit: e.debit, credit: e.credit, reversal: !!e.reversesId })),
    };
  }

  /**
   * The sales return a credit note settles (5d) and, per invoice line, what QC accepted and rejected of the goods that
   * came back on it (the lines of its authorised GRNs); null when the note is not a sales return's.
   */
  private async returnQc(db: Db, tenantId: string, noteId: string): Promise<ReturnQc | null> {
    const ret = await db.salesReturn.findFirst({
      where: { tenantId, creditNoteId: noteId },
      select: { id: true, docNo: true, lines: { select: { invoiceLineId: true, grnLines: { where: { doc: { status: 'AU' } }, select: { qcAcceptedQty: true, qcRejectedQty: true } } } } },
    });
    if (!ret) return null;
    const byLine = new Map<string, { accepted: number; rejected: number }>();
    for (const l of ret.lines) {
      const x = byLine.get(l.invoiceLineId) ?? { accepted: 0, rejected: 0 };
      for (const g of l.grnLines) { x.accepted = r4(x.accepted + num(g.qcAcceptedQty)); x.rejected = r4(x.rejected + num(g.qcRejectedQty)); }
      byLine.set(l.invoiceLineId, x);
    }
    return { id: ret.id, docNo: ret.docNo, byLine };
  }

  // ---------------------------------------------------------------- sources

  /** The posted bill (debit note) or issued invoice (credit note) of the branch, with its lines. */
  private async source(db: Db, u: AuthUser, ctx: WorkContext, kind: NoteKind, id: string): Promise<Source> {
    if (kind === 'DEBIT') {
      // The GRN lines of a goods bill (4c-1: an expense line has no item, so it is not a debit note's source line).
      const b = await db.vendorBill.findFirst({ where: { id, tenantId: u.tenantId, branchId: ctx.branchId, status: 'AU' }, include: { lines: { where: { grnLineId: { not: null } }, include: { grnLine: { select: { id: true } } } } } });
      if (!b || !b.lines.length) throw fail('NOTE_SOURCE', 'A debit note is made against a posted goods bill (GRN lines) of this branch', 'sourceId');
      return {
        id: b.id, docNo: b.docNo, partyId: b.vendorId, total: num(b.billTotal), intraState: b.intraState,
        lines: b.lines.map((l) => ({ id: l.id, itemId: l.itemId!, uomId: l.uomId!, hsnId: l.hsnId, qty: num(l.qty), rate: num(l.netRate), gstRate: num(l.gstRate), taxCategory: l.taxCategory, grnLineId: l.grnLineId })),
      };
    }
    const i = await db.invoice.findFirst({ where: { id, tenantId: u.tenantId, branchId: ctx.branchId, status: 'AU' }, include: { lines: true } });
    if (!i) throw fail('NOTE_SOURCE', 'A credit note is made against an issued sales invoice of this branch', 'sourceId');
    return {
      id: i.id, docNo: i.docNo, partyId: i.partyId, total: num(i.invoiceTotal), intraState: i.intraState,
      lines: i.lines.map((l) => ({ id: l.id, itemId: l.itemId, uomId: l.uomId, hsnId: l.hsnId, qty: num(l.qty), rate: num(l.rate), gstRate: num(l.gstRate), taxCategory: l.taxCategory, grnLineId: null })),
    };
  }

  /** Bills or invoices of the branch a note may be made against, with what earlier notes took. */
  async sources(u: AuthUser, ctx: WorkContext, q: NoteSourcesQuery) {
    const text = q.q?.trim();
    const rows = q.kind === 'DEBIT'
      ? (await this.prisma.vendorBill.findMany({
        where: { tenantId: u.tenantId, branchId: ctx.branchId, status: 'AU', kind: 'GOODS', ...(q.partyId ? { vendorId: q.partyId } : {}), ...(text ? { OR: [{ docNo: { contains: text, mode: 'insensitive' } }, { billNo: { contains: text, mode: 'insensitive' } }] } : {}) },
        include: { vendor: { select: { name: true } } }, orderBy: { docDate: 'desc' }, take: 50,
      })).map((b) => ({ id: b.id, docNo: b.docNo, ref: b.billNo, docDate: b.docDate, partyId: b.vendorId, partyName: b.vendor.name, total: num(b.billTotal) }))
      : (await this.prisma.invoice.findMany({
        where: { tenantId: u.tenantId, branchId: ctx.branchId, status: 'AU', ...(q.partyId ? { partyId: q.partyId } : {}), ...(text ? { docNo: { contains: text, mode: 'insensitive' } } : {}) },
        include: { party: { select: { name: true } } }, orderBy: { docDate: 'desc' }, take: 50,
      })).map((i) => ({ id: i.id, docNo: i.docNo, ref: null as string | null, docDate: i.docDate, partyId: i.partyId, partyName: i.party.name, total: num(i.invoiceTotal) }));
    const noted = await this.prisma.note.groupBy({ by: ['sourceId'], where: { tenantId: u.tenantId, sourceId: { in: rows.map((r) => r.id) }, status: { not: 'CN' } }, _sum: { total: true } });
    return { items: rows.map((r) => ({ ...r, noted: num(noted.find((n) => n.sourceId === r.id)?._sum.total), room: r2(r.total - num(noted.find((n) => n.sourceId === r.id)?._sum.total)) })) };
  }

  /** One source with its lines, what earlier notes took per line, and (debit) the QC rejection memos of its GRN lines. */
  async sourceDetail(u: AuthUser, ctx: WorkContext, kind: NoteKind, id: string, exceptNoteId?: string) {
    const s = await this.source(this.prisma, u, ctx, kind, id);
    const taken = await this.takenByLine(this.prisma, s, exceptNoteId);
    const memos = kind === 'DEBIT'
      ? await this.prisma.rejectionMemo.findMany({ where: { tenantId: u.tenantId, grnLineId: { in: s.lines.map((l) => l.grnLineId!).filter(Boolean) }, status: { not: 'CN' } }, select: { id: true, docNo: true, grnLineId: true, qty: true, debitNoteId: true } })
      : [];
    return { ...s, lines: s.lines.map((l) => ({ ...l, noted: taken.get(l.id) ?? 0, room: r4(l.qty - (taken.get(l.id) ?? 0)), rejectionMemos: memos.filter((m) => m.grnLineId === l.grnLineId && (!m.debitNoteId || m.debitNoteId === exceptNoteId)) })) };
  }

  private async takenByLine(db: Db, s: Source, exceptNoteId?: string) {
    const rows = await db.noteLine.groupBy({ by: ['sourceLineId'], where: { sourceLineId: { in: s.lines.map((l) => l.id) }, note: { status: { not: 'CN' }, ...(exceptNoteId ? { id: { not: exceptNoteId } } : {}) } }, _sum: { qty: true } });
    return new Map(rows.map((r) => [r.sourceLineId, num(r._sum.qty)]));
  }

  // ---------------------------------------------------------------- save

  private async prepare(tx: Tx, u: AuthUser, ctx: WorkContext, dto: NoteDto, noteId?: string, qc: ReturnQc | null = null) {
    const kind = dto.kind as NoteKind;
    const docDate = day(dto.docDate);
    await this.posting.assertOpenPeriod(tx, u.tenantId, ctx.fyCode, docDate);
    const s = await this.source(tx, u, ctx, kind, dto.sourceId);
    const taken = await this.takenByLine(tx, s, noteId);
    const seen = new Set<string>();
    const lines = [];
    for (const [i, l] of dto.lines.entries()) {
      const src = s.lines.find((x) => x.id === l.sourceLineId);
      if (!src) throw fail('NOTE_LINE_NOT_OF_SOURCE', `Line ${i + 1}: not a line of the ${kind === 'DEBIT' ? 'bill' : 'invoice'}`, `lines.${i}.sourceLineId`);
      if (seen.has(src.id)) throw fail('DUPLICATE_LINE', `Line ${i + 1}: the same line is noted twice`, `lines.${i}.sourceLineId`);
      seen.add(src.id);
      const room = r4(src.qty - (taken.get(src.id) ?? 0));
      if (r4(l.qty) > room) throw fail('NOTE_QTY_ABOVE_SOURCE', `Line ${i + 1}: ${l.qty} is more than the ${room} left on the line after earlier notes`, `lines.${i}.qty`);
      if (l.rejectionMemoId) {
        if (kind !== 'DEBIT') throw fail('NOTE_REJECTION_MEMO', `Line ${i + 1}: a rejection memo goes on a debit note`, `lines.${i}.rejectionMemoId`);
        const memo = await tx.rejectionMemo.findFirst({ where: { id: l.rejectionMemoId, tenantId: u.tenantId, grnLineId: src.grnLineId ?? undefined, status: { not: 'CN' } } });
        if (!memo) throw fail('NOTE_REJECTION_MEMO', `Line ${i + 1}: the rejection memo is not of the bill line's GRN line`, `lines.${i}.rejectionMemoId`);
        if (memo.debitNoteId && memo.debitNoteId !== noteId) throw fail('NOTE_REJECTION_MEMO', `Line ${i + 1}: rejection memo ${memo.docNo} is already on another debit note`, `lines.${i}.rejectionMemoId`);
        if (r4(l.qty) > r4(num(memo.qty))) throw fail('NOTE_QTY_ABOVE_SOURCE', `Line ${i + 1}: ${l.qty} is more than the ${num(memo.qty)} rejected on memo ${memo.docNo}`, `lines.${i}.qty`);
      }
      const rate = l.rate ?? src.rate;
      const t = lineTax({ qty: l.qty, listRate: rate, gstRate: src.gstRate, taxCategory: src.taxCategory }, s.intraState);
      lines.push({
        tenantId: u.tenantId, seq: i + 1, sourceLineId: src.id, itemId: src.itemId, uomId: src.uomId, hsnId: src.hsnId, rejectionMemoId: l.rejectionMemoId ?? null, qty: l.qty, rate,
        amount: t.amount, taxCategory: t.taxCategory, gstRate: t.gstRate, cgstAmount: t.cgstAmount, sgstAmount: t.sgstAmount, igstAmount: t.igstAmount, remarks: l.remarks?.trim() || null,
        createdBy: u.userId, updatedBy: u.userId,
      });
    }
    // A credit note of a sales return: no line above what came back through QC; goods QC rejected only with a reason.
    const rejectedIncluded: { seq: number; sourceLineId: string; qty: number }[] = [];
    if (qc) {
      const found = lines.map((l) => ({ seq: l.seq, sourceLineId: l.sourceLineId, qty: l.qty, ...(qc.byLine.get(l.sourceLineId) ?? { accepted: 0, rejected: 0 }) }));
      const bad = creditNoteQcRefusal(found, dto.qcRejectedReason);
      if (bad) throw fail(bad.code, bad.message, bad.field);
      for (const f of found) if (creditRejectedQty(f) > 0) rejectedIncluded.push({ seq: f.seq, sourceLineId: f.sourceLineId, qty: creditRejectedQty(f) });
    }
    const t = lineTaxTotals(lines.map((l) => ({ qty: l.qty, listRate: l.rate, gstRate: l.gstRate, taxCategory: l.taxCategory })), s.intraState);
    const notedBefore = num((await tx.note.aggregate({ where: { tenantId: u.tenantId, sourceId: s.id, status: { not: 'CN' }, ...(noteId ? { id: { not: noteId } } : {}) }, _sum: { total: true } }))._sum.total);
    const why = noteRefusal({ kind, sourceType: kind === 'DEBIT' ? VENDOR_BILL_DOC.docType : SALES_POSTING.docType, total: t.grandTotal, sourceTotal: s.total, notedBefore });
    if (why) throw fail(why.code, why.message, why.field);
    const reason = dto.noteReason ?? (lines.some((l) => l.rejectionMemoId) ? 'REJECTION' : kind === 'CREDIT' ? 'SALES_RETURN' : 'OTHER');
    return {
      data: {
        kind, docDate, partyId: s.partyId, sourceType: kind === 'DEBIT' ? VENDOR_BILL_DOC.docType : SALES_POSTING.docType, sourceId: s.id, sourceNo: s.docNo, noteReason: reason, intraState: s.intraState,
        basic: r2(t.taxableTotal + t.nonTaxableTotal), cgstTotal: t.cgstTotal, sgstTotal: t.sgstTotal, igstTotal: t.igstTotal, taxTotal: t.taxTotal, total: t.grandTotal,
        refNo: dto.refNo?.trim() || null, refDate: dto.refDate ? day(dto.refDate) : null, remarks: dto.remarks?.trim() || null,
        qcRejectedReason: rejectedIncluded.length ? dto.qcRejectedReason!.trim() : null,
      },
      lines,
      rejectedIncluded,
    };
  }

  create(u: AuthUser, ctx: WorkContext, dto: NoteDto) { return this.prisma.$transaction((tx) => this.createIn(tx, u, ctx, dto)); }

  /** Creates a draft note in the caller's transaction (5d: the credit note of a sales return). */
  async createIn(tx: Tx, u: AuthUser, ctx: WorkContext, dto: NoteDto) {
    const vt = await this.posting.voucherType(tx, u.tenantId, dto.kind === 'DEBIT' ? ACC_VOUCHER.DEBIT_NOTE : ACC_VOUCHER.CREDIT_NOTE);
    const { data, lines } = await this.prepare(tx, u, ctx, dto);
    const row = await tx.note.create({ data: { ...data, tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, voucherTypeId: vt.id, status: 'DR', enteredBy: u.userId, createdBy: u.userId, updatedBy: u.userId } });
    await tx.noteLine.createMany({ data: lines.map((l) => ({ ...l, noteId: row.id })) });
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: DOC, entityId: row.id, after: { ...data, lines: lines.length } }, tx);
    return this.get(u, ctx, row.id, tx);
  }

  /**
   * A draft debit note for the rejected goods of a QC rejection memo, against the posted bill that charged for that GRN
   * line (08 G: drafts are made from the source document). NO_BILL_FOR_REJECTION when no posted bill has the line.
   */
  async fromRejection(u: AuthUser, ctx: WorkContext, memoId: string) {
    const memo = await this.prisma.rejectionMemo.findFirst({ where: { id: memoId, tenantId: u.tenantId, branchId: ctx.branchId, status: { not: 'CN' } } });
    if (!memo) throw new NotFoundException('Rejection memo not found');
    if (memo.debitNoteId) throw fail('NOTE_REJECTION_MEMO', `Rejection memo ${memo.docNo} is already on a debit note`);
    const line = await this.prisma.vendorBillLine.findFirst({ where: { grnLineId: memo.grnLineId, bill: { tenantId: u.tenantId, branchId: ctx.branchId, status: 'AU' } }, include: { bill: { select: { id: true } } }, orderBy: { createdAt: 'desc' } });
    if (!line) throw fail('NO_BILL_FOR_REJECTION', `No posted vendor bill charges for the GRN line of rejection memo ${memo.docNo}: nothing to debit`);
    return this.create(u, ctx, {
      kind: 'DEBIT', docDate: ymd(new Date()), sourceId: line.bill.id, noteReason: 'REJECTION', remarks: `Rejection memo ${memo.docNo}`,
      lines: [{ sourceLineId: line.id, qty: Math.min(num(memo.qty), num(line.qty)), rejectionMemoId: memo.id }],
    });
  }

  async update(u: AuthUser, ctx: WorkContext, id: string, { rowVersion, ...dto }: NoteDto & { rowVersion: number }) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await refuseStatus(this.audit, u, DOC, 'Note', before, 'edit');
      if (dto.kind !== before.kind) throw fail('NOTE_KIND', 'A note keeps its kind: cancel it and make the other kind', 'kind');
      const { data, lines, rejectedIncluded } = await this.prepare(tx, u, ctx, dto, id, before.kind === 'CREDIT' ? await this.returnQc(tx, u.tenantId, id) : null);
      const res = await tx.note.updateMany({ where: { id, tenantId: u.tenantId, rowVersion, status: before.status }, data: { ...data, status: 'DR', approvalStep: null, approverIds: [], ...versionBump(u) } });
      assertVersionMatched(res.count);
      await tx.noteLine.deleteMany({ where: { noteId: id } });
      await tx.noteLine.createMany({ data: lines.map((l) => ({ ...l, noteId: id })) });
      // The reason for crediting goods QC rejected is part of the audit entry (reason) with the quantities it covers.
      await this.audit.log({
        tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: DOC, entityId: id, before,
        after: { ...data, status: 'DR', lines: lines.length, ...(rejectedIncluded.length ? { qcRejectedIncluded: rejectedIncluded } : {}) }, ...(data.qcRejectedReason ? { reason: data.qcRejectedReason } : {}),
      }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  async act(u: AuthUser, ctx: WorkContext, id: string, action: FlowAction, dto: { rowVersion: number; reason?: string }) {
    // A credit note's IRN job is queued in the transaction and handed to the queue after the commit (4c-1).
    let job: QueuedJob | null = null;
    const out = await this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await runFlow(tx, this.audit, this.approvals, u, before, action, dto, {
        docType: DOC, label: 'Note',
        update: (t, where, data) => t.note.updateMany({ where, data }),
        amount: (n) => n.total.toString(),
        post: async (t, n, now) => {
          await this.posting.assertOpenPeriod(t, u.tenantId, n.fyCode, n.docDate);
          const kind = n.kind as NoteKind;
          const code = kind === 'DEBIT' ? ACC_VOUCHER.DEBIT_NOTE : ACC_VOUCHER.CREDIT_NOTE;
          const vt = await this.posting.voucherType(t, u.tenantId, code);
          const docNo = await this.numbering.next({ tenantId: u.tenantId, branchId: n.branchId, fyCode: n.fyCode }, vt.seriesCode ?? code, t);
          const party = await this.posting.partyLedger(t, u.tenantId, u.userId, n.partyId);
          const m = await this.posting.mapping(t, u.tenantId);
          const led = kind === 'DEBIT'
            ? { party, value: m.purchaseLedgerId, cgst: m.cgstInLedgerId, sgst: m.sgstInLedgerId, igst: m.igstInLedgerId }
            : { party, value: m.salesLedgerId, cgst: m.cgstLedgerId, sgst: m.sgstLedgerId, igst: m.igstLedgerId };
          const { lines, missing } = noteVoucherLines(kind, { basic: num(n.basic), cgstTotal: num(n.cgstTotal), sgstTotal: num(n.sgstTotal), igstTotal: num(n.igstTotal), total: num(n.total) }, led);
          if (missing.length) throw fail('LEDGER_MAPPING_MISSING', `Set the ${missing.join(', ')} ledger on the Ledger Mapping page`);
          const v = await this.posting.post(t, u, {
            voucherCode: code, branchId: n.branchId, fyCode: n.fyCode, docDate: n.docDate, docNo, sourceType: DOC, sourceId: n.id, partyId: n.partyId,
            narration: `${NOTE_KINDS[kind]} ${docNo} against ${n.sourceNo ?? ''}`.trim(), refNo: n.refNo, lines, enteredBy: n.enteredBy, authBy: u.userId,
          });
          // The note settles what the source's open item still owes; the rest stays unadjusted on the note.
          const item = await t.openItem.findFirst({ where: { tenantId: u.tenantId, docType: n.sourceType, docId: n.sourceId, status: 'OPEN' } });
          const adj = noteAdjustment(num(n.total), item ? r2(num(item.amount) - num(item.settledAmount)) : 0);
          if (item && adj.adjusted > 0) await this.openItems.apply(t, u, { noteId: n.id }, [{ openItemId: item.id, amount: adj.adjusted }], now);
          await t.rejectionMemo.updateMany({ where: { tenantId: u.tenantId, noteLines: { some: { noteId: n.id } } }, data: { debitNoteId: n.id } });
          job = await this.einvoice.onNotePosted(t, u, n.id);
          return { docNo, voucherId: v.id, adjustedAmount: adj.adjusted };
        },
        cancelPosted: async (t, n, reason) => {
          if (n.voucherId) {
            await this.posting.reverse(t, u, n.voucherId, `Note ${n.docNo} cancelled: ${reason}`);
            await t.accVoucher.update({ where: { tenantId: u.tenantId, id: n.voucherId }, data: { status: 'CN', reason: reason.slice(0, 500), updatedBy: u.userId, rowVersion: { increment: 1 } } });
          }
          await this.openItems.release(t, u, { noteId: n.id }, `Note ${n.docNo} cancelled: ${reason}`);
          await t.rejectionMemo.updateMany({ where: { tenantId: u.tenantId, debitNoteId: n.id }, data: { debitNoteId: null } });
          job = await this.einvoice.onNoteCancel(t, u, n);
        },
      });
      return this.get(u, ctx, id, tx);
    });
    await this.einvoice.dispatch(job);
    return out;
  }

  // ---------------------------------------------------------------- leftover applied to other bills (4c-1)

  /** The party's open items a note's leftover may settle: its vendor's bills (debit note) or its customer's invoices (credit note), in the branch. */
  async applicable(u: AuthUser, ctx: WorkContext, id: string) {
    const n = await this.load(this.prisma, u, ctx, id);
    const items = await this.openItems.outstanding(this.prisma, u.tenantId, n.branchId, n.partyId, noteApplySide(n.kind as NoteKind));
    const left = r2(num(n.total) - num(n.adjustedAmount));
    const plan = allocateOldestFirst(left, items.map((i) => ({ id: i.id, docNo: i.docNo, docDate: ymd(i.docDate), dueDate: ymd(i.dueDate), outstanding: i.outstanding })));
    return { unadjusted: left.toFixed(2), items, suggested: plan.allocations };
  }

  /**
   * Applies a posted note's unadjusted amount to other open bills (debit note) or invoices (credit note) of the same
   * party in the branch (4c-1): allocation rows from the note (ACTIVE at once: the note is already posted, so no new
   * voucher: the party ledger already carries the note), never above what a bill owes or what is left on the note.
   * Left out: oldest bill first. rowVersion (409 when stale); audited ALLOCATE in the transaction. Cancelling the note
   * releases these allocations with the rest.
   */
  async apply(u: AuthUser, ctx: WorkContext, id: string, dto: AllocateDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      const items = await this.openItems.outstanding(tx, u.tenantId, before.branchId, before.partyId, noteApplySide(before.kind as NoteKind));
      const left = r2(num(before.total) - num(before.adjustedAmount));
      const allocations = dto.allocations ?? allocateOldestFirst(left, items.map((i) => ({ id: i.id, docNo: i.docNo, docDate: ymd(i.docDate), dueDate: ymd(i.dueDate), outstanding: i.outstanding }))).allocations;
      const why = noteApplyRefusal({ status: before.status, total: num(before.total), adjusted: num(before.adjustedAmount) }, allocations, Object.fromEntries(items.map((i) => [i.id, i.outstanding])));
      if (why) {
        if (why.code === 'INVALID_STATUS') await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'STATUS_REFUSED', entity: DOC, entityId: id, before: { status: before.status }, after: { action: 'allocate' }, reason: why.message });
        throw fail(why.code, why.message, why.field);
      }
      const total = r2(allocations.reduce((s, a) => s + a.amount, 0));
      const res = await tx.note.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: 'AU' }, data: { adjustedAmount: { increment: total }, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await this.openItems.apply(tx, u, { noteId: id }, allocations);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'ALLOCATE', entity: DOC, entityId: id, before: { adjustedAmount: before.adjustedAmount }, after: { allocations, total } }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /** The note's e-invoice jobs, newest first (in the branch and year of the note). */
  async einvoiceJobs(u: AuthUser, ctx: WorkContext, id: string) {
    await this.load(this.prisma, u, ctx, id);
    return this.einvoice.noteJobs(u.tenantId, id);
  }

  /** Retries a credit note's failed e-invoice job (acc.note_einvoice.create). */
  async einvoiceRetry(u: AuthUser, ctx: WorkContext, id: string, rowVersion: number) {
    await this.load(this.prisma, u, ctx, id);
    await this.einvoice.retryNote(u, id, rowVersion);
    return this.get(u, ctx, id);
  }
}
