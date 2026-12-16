import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { Prisma } from '@prisma/client';
import { INVOICE_ISSUED, parseSerials, WARRANTY_STATUSES, warrantyStatus, WarrantyStatus } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { listPage, paging } from '../common/list';
import { ExportColumn } from '../common/list-tools';
import { SerialService } from '../dispatch/serial.service';
import type { InvoiceIssuedEvent } from '../dispatch/invoice-events';
import type { WarrantyListQuery } from './service.dto';

const today = () => new Date().toISOString().slice(0, 10);
const day = (d: string) => new Date(d.slice(0, 10));

export interface WarrantyRow {
  id: string; serialNo: string; itemCode: string; itemName: string; partyName: string; invoiceNo: string | null; invoiceDate: Date | null;
  warrantyStart: Date | null; warrantyEnd: Date | null; warranty: WarrantyStatus; warrantyLabel: string;
}

const INCLUDE = {
  item: { select: { id: true, code: true, name: true } },
  party: { select: { id: true, code: true, name: true } },
  invoiceLine: { select: { doc: { select: { id: true, docNo: true, docDate: true } } } },
} as const;

/**
 * Warranty (5a, ServiceModule): a machine's warranty runs from the date of the issued invoice it was sold on, for its
 * item's warranty months or the company's default. Stamped on the dispatch serial register on invoice.issued (and by
 * DispatchModule when serials are added to an issued invoice). The Warranty Register lists the machines dispatched
 * from the branch on issued invoices, any year; the lookup finds one machine by its exact serial number across the
 * company, so a branch can service a machine another branch sold.
 */
@Injectable()
export class WarrantyService {
  private readonly log = new Logger('WarrantyService');
  constructor(private prisma: PrismaService, readonly audit: AuditService, private serials: SerialService) {}

  /** invoice.issued (04 Events): starts the warranty of the invoice's serials. A failure is audited, never thrown back to the issue. */
  @OnEvent(INVOICE_ISSUED)
  async onInvoiceIssued(e: InvoiceIssuedEvent) {
    try {
      const n = await this.prisma.$transaction(async (tx) => {
        const count = await this.serials.stampWarranty(tx, e.tenantId, e.invoiceId);
        if (count) await this.audit.log({ tenantId: e.tenantId, userId: e.issuedBy, action: 'WARRANTY_STARTED', entity: 'dis.invoice', entityId: e.invoiceId, after: { serials: count } }, tx);
        return count;
      });
      return n;
    } catch (err) {
      const message = (err as Error).message;
      this.log.warn(`Warranty of invoice ${e.docNo} not started: ${message}`);
      await this.audit.log({ tenantId: e.tenantId, userId: e.issuedBy, action: 'WARRANTY_FAILED', entity: 'dis.invoice', entityId: e.invoiceId, reason: `Invoice ${e.docNo}: ${message}`.slice(0, 500) }).catch(() => undefined);
      return 0;
    }
  }

  /** Serials on issued invoices: LIVE and on an authorised invoice. */
  private sold(tenantId: string): Prisma.DispatchSerialWhereInput {
    return { tenantId, status: 'LIVE', invoiceLine: { doc: { status: 'AU' } } };
  }

  private where(u: AuthUser, ctx: WorkContext, q: WarrantyListQuery): Prisma.DispatchSerialWhereInput {
    const on = day(q.on ?? today());
    const text = q.q?.trim();
    const and: Prisma.DispatchSerialWhereInput[] = [this.sold(u.tenantId), { branchId: ctx.branchId }];
    if (q.partyId) and.push({ partyId: q.partyId });
    if (q.itemId) and.push({ itemId: q.itemId });
    if (q.warranty === 'IN_WARRANTY') and.push({ warrantyEnd: { gte: on } });
    if (q.warranty === 'OUT_OF_WARRANTY') and.push({ warrantyEnd: { lt: on } });
    if (q.warranty === 'UNKNOWN') and.push({ warrantyEnd: null });
    if (q.endFrom || q.endTo) and.push({ warrantyEnd: { ...(q.endFrom ? { gte: day(q.endFrom) } : {}), ...(q.endTo ? { lte: day(q.endTo) } : {}) } });
    if (text) {
      and.push({ OR: [
        { serialNo: { contains: text, mode: 'insensitive' } }, { item: { code: { contains: text, mode: 'insensitive' } } }, { item: { name: { contains: text, mode: 'insensitive' } } },
        { party: { name: { contains: text, mode: 'insensitive' } } }, { invoiceLine: { doc: { docNo: { contains: text, mode: 'insensitive' } } } },
      ] });
    }
    return { AND: and };
  }

  private shape(r: Prisma.DispatchSerialGetPayload<{ include: typeof INCLUDE }>, on: string) {
    const warranty = warrantyStatus(r.warrantyEnd, on);
    return {
      id: r.id, serialNo: r.serialNo, item: r.item, party: r.party, invoice: r.invoiceLine?.doc ?? null, branchId: r.branchId,
      warrantyStart: r.warrantyStart, warrantyEnd: r.warrantyEnd, warranty, warrantyLabel: WARRANTY_STATUSES[warranty],
    };
  }

  /** Warranty Register: ?warranty=&on=&partyId=&itemId=&endFrom=&endTo=&q= */
  async list(u: AuthUser, ctx: WorkContext, q: WarrantyListQuery) {
    const p = paging(q);
    const where = this.where(u, ctx, q);
    const [rows, total] = await Promise.all([
      this.prisma.dispatchSerial.findMany({ where, include: INCLUDE, orderBy: [{ warrantyEnd: { sort: 'asc', nulls: 'last' } }, { serialNo: 'asc' }], take: p.take, skip: p.skip }),
      this.prisma.dispatchSerial.count({ where }),
    ]);
    const on = q.on ?? today();
    return listPage(rows.map((r) => this.shape(r, on)), total, p);
  }

  async exportRows(u: AuthUser, ctx: WorkContext, q: WarrantyListQuery, take: number): Promise<WarrantyRow[]> {
    const on = q.on ?? today();
    const rows = await this.prisma.dispatchSerial.findMany({ where: this.where(u, ctx, q), include: INCLUDE, orderBy: [{ warrantyEnd: { sort: 'asc', nulls: 'last' } }, { serialNo: 'asc' }], take });
    return rows.map((r) => {
      const s = this.shape(r, on);
      return {
        id: s.id, serialNo: s.serialNo, itemCode: s.item.code, itemName: s.item.name, partyName: s.party.name, invoiceNo: s.invoice?.docNo ?? null, invoiceDate: s.invoice?.docDate ?? null,
        warrantyStart: s.warrantyStart, warrantyEnd: s.warrantyEnd, warranty: s.warranty, warrantyLabel: s.warrantyLabel,
      };
    });
  }

  columns(): ExportColumn<WarrantyRow>[] {
    return [
      { header: 'Serial no', field: 'serialNo' }, { header: 'Part code', field: 'itemCode' }, { header: 'Item', field: 'itemName' }, { header: 'Customer', field: 'partyName' },
      { header: 'Invoice no', field: 'invoiceNo' }, { header: 'Invoice date', field: 'invoiceDate' }, { header: 'Warranty from', field: 'warrantyStart' },
      { header: 'Warranty to', field: 'warrantyEnd' }, { header: 'Warranty', field: 'warrantyLabel' },
    ];
  }

  /**
   * One machine by its exact serial number, across the company (a branch may service a machine another branch sold):
   * every item sold with that serial, with the customer, invoice, warranty on the date and its service history.
   */
  async lookup(u: AuthUser, serialNo: string, on = today()) {
    const [serial] = parseSerials(serialNo).serials;
    if (!serial) return { items: [] };
    const rows = await this.prisma.dispatchSerial.findMany({ where: { ...this.sold(u.tenantId), serialNo: serial }, include: INCLUDE, orderBy: { createdAt: 'desc' } });
    const history = rows.length
      ? await this.prisma.serviceRequest.findMany({
        where: { tenantId: u.tenantId, serialId: { in: rows.map((r) => r.id) } }, orderBy: { docDate: 'desc' }, take: 20,
        select: { id: true, serialId: true, docNo: true, docDate: true, status: true, serviceType: true, complaint: true },
      })
      : [];
    return { items: rows.map((r) => ({ ...this.shape(r, on), history: history.filter((h) => h.serialId === r.id) })) };
  }
}
