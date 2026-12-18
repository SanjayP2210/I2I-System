import { Injectable, Logger } from '@nestjs/common';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { Prisma } from '@prisma/client';
import { ACC_VOUCHER, allocateOldestFirst, OpenItemSide, dueDateFor, INVOICE_ISSUED, RECEIPT_ALLOCATED, RECEIPT_DOC, SALES_POSTING, salesVoucherLines } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import type { InvoiceIssuedEvent } from '../dispatch/invoice-events';
import { day, fail, num, Poster, PostingService, ymd } from './posting.service';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Who an allocation belongs to: a receipt (customer), a payment (vendor) or a note (either). */
export interface AllocationSource { receiptId?: string; paymentId?: string; noteId?: string }

/** Raised after the commit whenever allocations change (04 Events): OrdersModule refreshes what receipts cover. */
export interface ReceiptAllocatedEvent {
  tenantId: string; branchId: string; partyId: string; userId: string;
  /** POSTED (a receipt approved), ALLOCATED (an advance allocated later), CANCELLED (a receipt cancelled),
   *  INVOICE_ISSUED (an order's advance applied to its new bill), INVOICE_CANCELLED (a bill's allocations released),
   *  RETURNED (its cheque came back), RETURN_CANCELLED (that return was cancelled). */
  reason: 'POSTED' | 'ALLOCATED' | 'CANCELLED' | 'INVOICE_ISSUED' | 'INVOICE_CANCELLED' | 'RETURNED' | 'RETURN_CANCELLED';
  receiptIds: string[];
  /** The orders whose cover may have changed. */
  orderIds: string[];
  allocations: { receiptId: string; openItemId: string; docNo: string; amount: string }[];
}

/**
 * Open items (11 "Payment matching"): what a party owes on each issued invoice, and how receipts settle it. Handles
 * invoice.issued (posts the sales voucher and makes the open item; an order's advances are applied to it), reverses a
 * cancelled invoice (its allocations go back to the receipts as advances), applies and releases allocations under a
 * row check (never above what an open item owes), and works out what receipts cover for an order (Invoice Clearance).
 */
@Injectable()
export class OpenItemService {
  private readonly log = new Logger('OpenItemService');
  constructor(private prisma: PrismaService, private audit: AuditService, private posting: PostingService, private events: EventEmitter2) {}

  /**
   * What posted receipts cover for an order: amounts allocated to its bills (any receipt), plus the unallocated part
   * of receipts held for it. Moving an order's advance onto its bill leaves the cover unchanged.
   */
  async coverage(db: Db, tenantId: string, orderId: string): Promise<number> {
    const [allocated, held] = await Promise.all([
      // Receipts only: a credit note settling a bill is not money received.
      db.allocation.aggregate({ where: { tenantId, status: 'ACTIVE', receiptId: { not: null }, openItem: { orderId } }, _sum: { amount: true } }),
      db.receipt.findMany({ where: { tenantId, orderId, status: 'AU' }, select: { amount: true, allocatedAmount: true } }),
    ]);
    return r2(num(allocated._sum.amount) + held.reduce((s, r) => s + num(r.amount) - num(r.allocatedAmount), 0));
  }

  /** What each open item of a party still owes, for allocation (open items of the branch, any year): receivable (R) or payable (P). */
  async outstanding(db: Db, tenantId: string, branchId: string, partyId: string, side: OpenItemSide = 'R') {
    const items = await db.openItem.findMany({ where: { tenantId, branchId, partyId, side, status: 'OPEN' }, orderBy: [{ dueDate: 'asc' }, { docDate: 'asc' }, { docNo: 'asc' }] });
    return items.map((i) => ({ ...i, outstanding: r2(num(i.amount) - num(i.settledAmount)) }));
  }

  /**
   * Settles open items from a receipt (ACTIVE allocations). Each update is refused when it would take the open item
   * beyond what it owes or the item is no longer open (ABOVE_OUTSTANDING), so two receipts can never over-settle a bill.
   */
  async apply(tx: Tx, u: Poster, source: string | AllocationSource, allocations: { openItemId: string; amount: number; id?: string }[], now = new Date()) {
    const src: AllocationSource = typeof source === 'string' ? { receiptId: source } : source;
    for (const a of allocations) {
      const n = await tx.$executeRaw`
        UPDATE "acc_open_item" SET "settled_amount" = "settled_amount" + ${a.amount}::numeric,
          "status" = CASE WHEN "settled_amount" + ${a.amount}::numeric >= "amount" THEN 'SETTLED' ELSE 'OPEN' END,
          "updated_at" = now(), "updated_by" = ${u.userId}::uuid, "row_version" = "row_version" + 1
        WHERE "id" = ${a.openItemId}::uuid AND "tenant_id" = ${u.tenantId}::uuid AND "status" = 'OPEN' AND "settled_amount" + ${a.amount}::numeric <= "amount"`;
      if (n !== 1) {
        const it = await tx.openItem.findFirst({ where: { id: a.openItemId, tenantId: u.tenantId }, select: { docNo: true, amount: true, settledAmount: true, status: true } });
        throw fail('ABOVE_OUTSTANDING', it ? `Bill ${it.docNo} owes only ${r2(num(it.amount) - num(it.settledAmount)).toFixed(2)}${it.status !== 'OPEN' ? ` and is ${it.status.toLowerCase()}` : ''}: allocate ${a.amount.toFixed(2)} elsewhere` : 'The bill is not an open item of this party');
      }
      if (a.id) await tx.allocation.update({ where: { tenantId: u.tenantId, id: a.id }, data: { status: 'ACTIVE', allocatedAt: now, allocatedBy: u.userId, updatedBy: u.userId, rowVersion: { increment: 1 } } });
      else await tx.allocation.create({ data: { tenantId: u.tenantId, ...src, openItemId: a.openItemId, amount: a.amount, status: 'ACTIVE', allocatedAt: now, allocatedBy: u.userId, createdBy: u.userId, updatedBy: u.userId } });
    }
  }

  /**
   * Undoes ACTIVE allocations: the open items owe again (a cancelled one stays cancelled); receipts and payments hold
   * the money as advance again, a note's adjustment goes back to unadjusted.
   */
  async release(tx: Tx, u: Poster, where: Prisma.AllocationWhereInput, reason: string, now = new Date()) {
    const rows = await tx.allocation.findMany({ where: { ...where, tenantId: u.tenantId, status: 'ACTIVE' }, include: { openItem: { select: { docNo: true, orderId: true } } } });
    for (const a of rows) {
      await tx.$executeRaw`
        UPDATE "acc_open_item" SET "settled_amount" = "settled_amount" - ${a.amount}::numeric,
          "status" = CASE WHEN "status" = 'CANCELLED' THEN 'CANCELLED' ELSE 'OPEN' END,
          "updated_at" = now(), "updated_by" = ${u.userId}::uuid, "row_version" = "row_version" + 1
        WHERE "id" = ${a.openItemId}::uuid AND "tenant_id" = ${u.tenantId}::uuid`;
      await tx.allocation.update({ where: { tenantId: u.tenantId, id: a.id }, data: { status: 'RELEASED', releasedAt: now, releasedBy: u.userId, releaseReason: reason.slice(0, 500), updatedBy: u.userId, rowVersion: { increment: 1 } } });
      const back = { updatedBy: u.userId, rowVersion: { increment: 1 } };
      if (a.receiptId) await tx.receipt.update({ where: { tenantId: u.tenantId, id: a.receiptId }, data: { allocatedAmount: { decrement: a.amount }, ...back } });
      else if (a.paymentId) await tx.payment.update({ where: { tenantId: u.tenantId, id: a.paymentId }, data: { allocatedAmount: { decrement: a.amount }, ...back } });
      else if (a.noteId) await tx.note.update({ where: { tenantId: u.tenantId, id: a.noteId }, data: { adjustedAmount: { decrement: a.amount }, ...back } });
    }
    return rows;
  }

  // ---------------------------------------------------------------- sales posting

  /** The due date of an invoice: the order's payment term days, else its credit days, else the party's term (0: on the invoice date). */
  private dueDays(inv: { order: { creditDays: number; paymentTerm: { days: number } | null }; party: { paymentTerm: { days: number } | null } }) {
    return inv.order.paymentTerm?.days ?? (inv.order.creditDays > 0 ? inv.order.creditDays : inv.party.paymentTerm?.days ?? 0);
  }

  /**
   * Posts an issued invoice once: the sales voucher (party Dr; sales, GST and round-off Cr) and its open item, due by
   * the payment terms. An invoice of no value (free replacement) posts nothing. Receipts held as advances for the same
   * order are applied to the new bill, oldest first. Returns the receipt.allocated event to raise after the commit.
   */
  async postInvoice(tx: Tx, u: Poster, invoiceId: string): Promise<ReceiptAllocatedEvent | null> {
    const inv = await tx.invoice.findFirst({
      where: { id: invoiceId, tenantId: u.tenantId },
      include: { order: { select: { id: true, creditDays: true, paymentTerm: { select: { days: true } } } }, party: { select: { paymentTerm: { select: { days: true } } } } },
    });
    if (!inv || inv.status !== 'AU' || !inv.docNo) return null;
    if (await tx.accVoucher.findFirst({ where: { tenantId: u.tenantId, sourceType: SALES_POSTING.docType, sourceId: inv.id }, select: { id: true } })) return null;
    const total = num(inv.invoiceTotal);
    if (total <= 0) return null;
    const partyLedger = await this.posting.partyLedger(tx, u.tenantId, u.userId, inv.partyId);
    const m = await this.posting.mapping(tx, u.tenantId);
    const { lines, missing } = salesVoucherLines(
      { invoiceTotal: total, cgst: num(inv.cgstTotal), sgst: num(inv.sgstTotal), igst: num(inv.igstTotal), roundOff: num(inv.roundOff) },
      { party: partyLedger, sales: m.salesLedgerId, cgst: m.cgstLedgerId, sgst: m.sgstLedgerId, igst: m.igstLedgerId, roundOff: m.roundOffLedgerId },
    );
    if (missing.length) throw fail('LEDGER_MAPPING_MISSING', `Set the ${missing.join(', ')} ledger on the Ledger Mapping page, then post pending invoices`);
    const v = await this.posting.post(tx, u, {
      voucherCode: ACC_VOUCHER.SALES, branchId: inv.branchId, fyCode: inv.fyCode, docDate: inv.docDate, docNo: inv.docNo, sourceType: SALES_POSTING.docType, sourceId: inv.id,
      partyId: inv.partyId, narration: `Sales invoice ${inv.docNo}`, lines, enteredBy: inv.enteredBy, authBy: inv.authBy,
    });
    const dueDate = day(dueDateFor(ymd(inv.docDate), this.dueDays(inv)));
    const item = await tx.openItem.create({
      data: {
        tenantId: u.tenantId, branchId: inv.branchId, fyCode: inv.fyCode, partyId: inv.partyId, ledgerId: partyLedger, docType: SALES_POSTING.docType, docId: inv.id, docNo: inv.docNo,
        docDate: inv.docDate, dueDate, orderId: inv.orderId, voucherId: v.id, amount: total, createdBy: u.userId, updatedBy: u.userId,
      },
    });
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: 'acc.open_item', entityId: item.id, after: { docType: item.docType, docNo: item.docNo, amount: total, dueDate: ymd(dueDate), partyId: inv.partyId } }, tx);

    // Advances held for this order settle the new bill, oldest receipt first.
    const held = await tx.receipt.findMany({ where: { tenantId: u.tenantId, orderId: inv.orderId, partyId: inv.partyId, branchId: inv.branchId, status: 'AU' }, orderBy: [{ docDate: 'asc' }, { docNo: 'asc' }] });
    let left = total;
    const allocations: ReceiptAllocatedEvent['allocations'] = [];
    for (const r of held) {
      const take = r2(Math.min(left, num(r.amount) - num(r.allocatedAmount)));
      if (take <= 0) continue;
      await this.apply(tx, u, r.id, [{ openItemId: item.id, amount: take }]);
      await tx.receipt.update({ where: { tenantId: u.tenantId, id: r.id }, data: { allocatedAmount: { increment: take }, updatedBy: u.userId, rowVersion: { increment: 1 } } });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'ALLOCATE', entity: RECEIPT_DOC.docType, entityId: r.id, after: { openItemId: item.id, docNo: inv.docNo, amount: take }, reason: `Advance for the order applied to invoice ${inv.docNo}` }, tx);
      allocations.push({ receiptId: r.id, openItemId: item.id, docNo: inv.docNo, amount: take.toFixed(2) });
      left = r2(left - take);
      if (left <= 0) break;
    }
    return allocations.length
      ? { tenantId: u.tenantId, branchId: inv.branchId, partyId: inv.partyId, userId: u.userId, reason: 'INVOICE_ISSUED', receiptIds: allocations.map((a) => a.receiptId), orderIds: [inv.orderId], allocations }
      : null;
  }

  /**
   * A cancelled invoice (DispatchModule, in its cancel transaction): the sales voucher's rows are reversed, the
   * allocations against its open item are released (the receipts hold the money as advances again) and the open item
   * is cancelled. Returns the receipt.allocated event the caller raises after its commit.
   */
  async reverseInvoice(tx: Tx, u: Poster, invoiceId: string, reason: string): Promise<ReceiptAllocatedEvent | null> {
    const v = await tx.accVoucher.findFirst({ where: { tenantId: u.tenantId, sourceType: SALES_POSTING.docType, sourceId: invoiceId } });
    if (v) {
      await this.posting.reverse(tx, u, v.id, reason);
      await tx.accVoucher.update({ where: { tenantId: u.tenantId, id: v.id }, data: { status: 'CN', reason: reason.slice(0, 500), updatedBy: u.userId, rowVersion: { increment: 1 } } });
    }
    const item = await tx.openItem.findFirst({ where: { tenantId: u.tenantId, docType: SALES_POSTING.docType, docId: invoiceId } });
    if (!item || item.status === 'CANCELLED') return null;
    const released = await this.release(tx, u, { openItemId: item.id }, `Invoice ${item.docNo} cancelled: ${reason}`);
    await tx.openItem.update({ where: { tenantId: u.tenantId, id: item.id }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: reason.slice(0, 500), updatedBy: u.userId, rowVersion: { increment: 1 } } });
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CANCEL', entity: 'acc.open_item', entityId: item.id, before: { status: item.status, settledAmount: item.settledAmount }, after: { status: 'CANCELLED', released: released.length }, reason }, tx);
    const fromReceipts = released.filter((a): a is typeof a & { receiptId: string } => !!a.receiptId);
    if (!fromReceipts.length) return null;
    return {
      tenantId: u.tenantId, branchId: item.branchId, partyId: item.partyId, userId: u.userId, reason: 'INVOICE_CANCELLED', receiptIds: [...new Set(fromReceipts.map((a) => a.receiptId))],
      orderIds: item.orderId ? [item.orderId] : [], allocations: fromReceipts.map((a) => ({ receiptId: a.receiptId, openItemId: a.openItemId, docNo: item.docNo, amount: num(a.amount).toFixed(2) })),
    };
  }

  /** invoice.issued (04 Events): posts the invoice. A failure is logged and audited POSTING_FAILED, never thrown back to the issue. */
  @OnEvent(INVOICE_ISSUED)
  async onInvoiceIssued(e: InvoiceIssuedEvent) {
    try {
      const ev = await this.prisma.$transaction((tx) => this.postInvoice(tx, { tenantId: e.tenantId, userId: e.issuedBy }, e.invoiceId));
      if (ev) await this.events.emitAsync(RECEIPT_ALLOCATED, ev);
    } catch (err) {
      const message = (err as { response?: { message?: string } }).response?.message ?? (err as Error).message;
      this.log.warn(`Invoice ${e.docNo} not posted: ${message}`);
      await this.audit.log({ tenantId: e.tenantId, userId: e.issuedBy, action: 'POSTING_FAILED', entity: SALES_POSTING.docType, entityId: e.invoiceId, reason: `Invoice ${e.docNo}: ${message}`.slice(0, 500) }).catch(() => undefined);
    }
  }

  /** Issued invoices of the company with no sales voucher yet (a posting failed): posted again, one by one. */
  async postPending(u: Poster) {
    const posted = await this.prisma.accVoucher.findMany({ where: { tenantId: u.tenantId, sourceType: SALES_POSTING.docType }, select: { sourceId: true } });
    const done = new Set(posted.map((p) => p.sourceId));
    const pending = (await this.prisma.invoice.findMany({ where: { tenantId: u.tenantId, status: 'AU', invoiceTotal: { gt: 0 } }, select: { id: true, docNo: true }, orderBy: { docDate: 'asc' } })).filter((i) => !done.has(i.id));
    const out = { posted: 0, failed: [] as { docNo: string | null; reason: string }[] };
    for (const i of pending) {
      try {
        const ev = await this.prisma.$transaction((tx) => this.postInvoice(tx, u, i.id));
        out.posted++;
        if (ev) await this.events.emitAsync(RECEIPT_ALLOCATED, ev);
      } catch (err) {
        out.failed.push({ docNo: i.docNo, reason: (err as { response?: { message?: string } }).response?.message ?? (err as Error).message });
      }
    }
    return out;
  }

  /** The default allocation of an amount over a party's open items (oldest first), for the receipt form. */
  async suggest(db: Db, tenantId: string, branchId: string, partyId: string, amount: number) {
    const items = await this.outstanding(db, tenantId, branchId, partyId);
    const plan = allocateOldestFirst(amount, items.map((i) => ({ id: i.id, docNo: i.docNo, docDate: ymd(i.docDate), dueDate: ymd(i.dueDate), outstanding: i.outstanding })));
    return { items, ...plan };
  }
}
