import { Injectable, NotFoundException } from '@nestjs/common';
import { DEFAULT_SETTINGS, FREE_ORDER_DISC_PCT, isServiceHsn, TenantSettings, warrantyEnd, warrantyMonthsFor, warrantyStatus } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuthUser, WorkContext } from '../common/auth';
import { listPage, paging } from '../common/list';
import { partyScope, scopeUserIds } from '../common/sales-scope';
import { OrdersService } from '../orders/orders.service';
import { Db, day, fail, handOffDate, Tx, ymd } from './ser-docs';
import type { InvoicePickQuery } from './aftersales.dto';

export interface HandOffSource { docNo: string; docDate: Date; partyId: string; enteredBy: string | null; deliveryAddress?: string | null; label: string }
export interface FreeOrderLine { itemId: string; qty: number; rate: number; description?: string | null }

/**
 * What the After-sales documents (5b to 5d) read from the sale and hand back to Orders: the issued invoice with its
 * items and serial numbers, the warranty of a line on a date, and the order an approved document makes. The order goes
 * through Order Entry's own rules, Order Clearance, Invoice Clearance and Invoice Entry like any other.
 */
@Injectable()
export class AfterSalesSource {
  constructor(private prisma: PrismaService, private orders: OrdersService) {}

  /** An issued invoice of the company (any branch: a branch may serve a machine another one sold), in the user's Sales scope. */
  async invoice(db: Db, u: AuthUser, id: string) {
    const scope = await scopeUserIds(db, u);
    const inv = await db.invoice.findFirst({
      where: { id, tenantId: u.tenantId, status: 'AU', ...(scope ? { party: partyScope(scope) } : {}) },
      include: { lines: { orderBy: { seq: 'asc' }, include: { item: { select: { id: true, code: true, name: true, uomId: true, warrantyMonths: true, salesRate: true } } } } },
    });
    if (!inv) throw new NotFoundException('Issued invoice not found');
    return inv;
  }

  /** The pick list of issued invoices: newest first, searched by number or customer. */
  async invoices(u: AuthUser, q: InvoicePickQuery, branchId?: string) {
    const p = paging(q);
    const scope = await scopeUserIds(this.prisma, u);
    const text = q.q?.trim();
    const has = { contains: text, mode: 'insensitive' as const };
    const where = {
      tenantId: u.tenantId, status: 'AU', ...(branchId ? { branchId } : {}), ...(q.partyId ? { partyId: q.partyId } : {}), ...(scope ? { party: partyScope(scope) } : {}),
      ...(text ? { OR: [{ docNo: has }, { party: { name: has } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.invoice.findMany({ where, orderBy: [{ docDate: 'desc' }, { docNo: 'desc' }], take: p.take, skip: p.skip, select: { id: true, docNo: true, docDate: true, party: { select: { id: true, code: true, name: true } } } }),
      this.prisma.invoice.count({ where }),
    ]);
    return listPage(rows, total, p);
  }

  async defaultWarrantyMonths(db: Db, tenantId: string): Promise<number> {
    const t = await db.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } });
    return ({ ...DEFAULT_SETTINGS, ...(t.settings as object) } as TenantSettings).defaultWarrantyMonths;
  }

  /** The invoice's items and serial numbers with the warranty on a date, for the forms (pick the invoice, get its goods). */
  async invoiceGoods(u: AuthUser, id: string, on: string) {
    const inv = await this.invoice(this.prisma, u, id);
    const months = await this.defaultWarrantyMonths(this.prisma, u.tenantId);
    const serials = await this.prisma.dispatchSerial.findMany({
      where: { tenantId: u.tenantId, status: 'LIVE', invoiceLine: { docId: id } }, orderBy: { serialNo: 'asc' }, select: { id: true, serialNo: true, invoiceLineId: true, warrantyEnd: true },
    });
    const party = await this.prisma.party.findUniqueOrThrow({ where: { tenantId: u.tenantId, id: inv.partyId }, select: { id: true, code: true, name: true } });
    return {
      id: inv.id, docNo: inv.docNo, docDate: inv.docDate, party, shipToAddress: inv.shipToAddress,
      lines: inv.lines.map((l) => {
        const w = this.warrantyOf(inv, l.item.warrantyMonths, months, on);
        return {
          id: l.id, seq: l.seq, itemId: l.itemId, item: { id: l.item.id, code: l.item.code, name: l.item.name }, qty: l.qty, rate: l.rate, salesRate: l.item.salesRate,
          warrantyEnd: w.warrantyEnd, warranty: w.warrantyStatus,
          serials: serials.filter((s) => s.invoiceLineId === l.id).map((s) => ({ id: s.id, serialNo: s.serialNo, warrantyEnd: s.warrantyEnd, warranty: warrantyStatus(s.warrantyEnd, on) })),
        };
      }),
    };
  }

  /** The warranty of invoiced goods without a serial: from the invoice date for the item's months. */
  warrantyOf(inv: { docDate: Date }, itemMonths: number | null, defaultMonths: number, on: string) {
    const end = warrantyEnd(inv.docDate, warrantyMonthsFor(itemMonths, defaultMonths));
    return { warrantyEnd: end ? day(end) : null, warrantyStatus: warrantyStatus(end, on) };
  }

  /**
   * The free-replacement order (PR_FR) of an approved document, booked in the approval's transaction: every line at
   * its rate less 100%, so the order and its FOC invoice are worth nothing to the customer and take no payment step.
   * The source document stands in for the customer's PO; its entry user is the order's maker, so another user approves.
   */
  async freeOrder(tx: Tx, u: AuthUser, ctx: WorkContext, src: HandOffSource, lines: FreeOrderLine[]) {
    const docDate = await handOffDate(tx, u.tenantId, ctx.fyCode, src.docDate);
    const order = await this.orders.createIn(tx, u, ctx, {
      docDate, deliveryDate: docDate, partyId: src.partyId, poNo: src.docNo, poDate: ymd(src.docDate), orderType: 'PR_FR', advancePct: 0, creditDays: 0,
      deliveryAddress: src.deliveryAddress ?? undefined, dispatchRemarks: `${src.label} ${src.docNo}`.slice(0, 500),
      lines: lines.map((l) => ({ itemId: l.itemId, qty: l.qty, listRate: l.rate, discPct: FREE_ORDER_DISC_PCT, description: l.description ?? undefined })),
    }, {}, { enteredBy: src.enteredBy });
    return { id: order.id, docNo: order.docNo };
  }

  /**
   * The order that bills after-sales work (5c): Business Support (BUS_SUP), invoiced on the service series. It carries
   * the customer's payment terms, so Order and Invoice Clearance hold it like any sale. Its maker is the user asking.
   */
  async chargeOrder(tx: Tx, u: AuthUser, ctx: WorkContext, src: HandOffSource, lines: FreeOrderLine[]) {
    const docDate = await handOffDate(tx, u.tenantId, ctx.fyCode, src.docDate);
    const party = await tx.party.findFirstOrThrow({ where: { id: src.partyId, tenantId: u.tenantId }, select: { paymentTermId: true } });
    const order = await this.orders.createIn(tx, u, ctx, {
      docDate, deliveryDate: docDate, partyId: src.partyId, poNo: src.docNo, poDate: ymd(src.docDate), orderType: 'BUS_SUP', paymentTermId: party.paymentTermId ?? undefined,
      dispatchRemarks: `${src.label} ${src.docNo}`.slice(0, 500),
      lines: lines.map((l) => ({ itemId: l.itemId, qty: l.qty, listRate: l.rate, discPct: 0, description: l.description ?? undefined })),
    });
    return { id: order.id, docNo: order.docNo };
  }

  /** A service item (SAC code) that charges are billed under; refused for goods. */
  async serviceItem(db: Db, tenantId: string, itemId: string) {
    const item = await db.item.findFirst({ where: { id: itemId, tenantId }, select: { id: true, code: true, hsn: { select: { code: true } } } });
    if (!item) throw new NotFoundException('Item not found');
    if (!isServiceHsn(item.hsn?.code ?? '')) throw fail('SERVICE_ITEM_REQUIRED', `${item.code} has no SAC code (99...): charges are billed under a service item`, 'itemId');
    return item;
  }

  /** Serial numbers sent out on an order's issued invoices: the goods that replaced the old ones. */
  sentSerials(db: Db, tenantId: string, orderId: string) {
    return db.dispatchSerial.findMany({
      where: { tenantId, status: 'LIVE', invoiceLine: { doc: { orderId, status: 'AU' } } }, orderBy: { serialNo: 'asc' },
      select: { id: true, serialNo: true, itemId: true, warrantyEnd: true, invoiceLine: { select: { doc: { select: { id: true, docNo: true } } } } },
    });
  }
}
