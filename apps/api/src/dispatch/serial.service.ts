import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DEFAULT_SETTINGS, parseSerials, serialCountRefusal, TenantSettings, warrantyEnd, warrantyMonthsFor } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { listPage, paging } from '../common/list';
import { partyScope, scopeUserIds } from '../common/sales-scope';
import { dispatchFail } from './order-gate';
import type { SerialListQuery } from './dispatch.dto';

type Tx = Prisma.TransactionClient;
type Kind = 'challan' | 'invoice';
const num = (v: unknown) => Number(v ?? 0);

/** A document line as the serial register needs it. */
interface DocLine { id: string; seq: number; itemId: string; qty: Prisma.Decimal; challanLineId?: string | null }
/** The document whose lines take serials: its branch, year, party and lines. */
export interface SerialDoc { kind: Kind; id: string; docLabel: string; branchId: string; fyCode: string; partyId: string; lines: DocLine[] }

/**
 * Dispatch serial numbers (08 Dispatch Sr. No.): one dis_dispatch_serial row per serial number sent out on a challan
 * line or an invoice line. A serial of an item is LIVE on one dispatch at a time across the company (partial unique
 * index; checked first for a clear message, and the index catches a race). A challan's serials follow it to the
 * invoice made from it. Cancelling the document releases its serials, so they may be dispatched again.
 */
@Injectable()
export class SerialService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  /**
   * Replaces the serials of the given lines of a document (in the caller's transaction, which also bumps the
   * document's rowVersion). Each line takes at most one serial per unit; serials on an invoice line made from a
   * challan line are recorded on the challan.
   */
  async record(tx: Tx, u: AuthUser, doc: SerialDoc, entries: { lineId: string; serials: string | string[] }[]) {
    const changes: Record<string, { added: string[]; removed: string[] }> = {};
    for (const e of entries) {
      const line = doc.lines.find((l) => l.id === e.lineId);
      if (!line) throw dispatchFail('LINE_NOT_ON_DOCUMENT', `Line ${e.lineId} is not a line of ${doc.docLabel}`);
      if (line.challanLineId) throw dispatchFail('SERIALS_ON_CHALLAN', `Line ${line.seq} comes from a challan: record its serial numbers on the challan`);
      const { serials, problems } = parseSerials(e.serials);
      if (problems.length) throw dispatchFail('INVALID_SERIALS', `Line ${line.seq}: ${problems.join('; ')}`);
      const tooMany = serialCountRefusal(serials.length, num(line.qty));
      if (tooMany) throw dispatchFail('SERIALS_ABOVE_QTY', `Line ${line.seq}: ${tooMany}`);
      const linkField = doc.kind === 'challan' ? 'challanLineId' : 'invoiceLineId';
      const current = await tx.dispatchSerial.findMany({ where: { tenantId: u.tenantId, [linkField]: line.id, status: 'LIVE' } });
      const removed = current.filter((s) => !serials.includes(s.serialNo));
      const added = serials.filter((s) => !current.some((c) => c.serialNo === s));
      if (removed.length) await tx.dispatchSerial.deleteMany({ where: { tenantId: u.tenantId, id: { in: removed.map((s) => s.id) } } });
      if (added.length) {
        const taken = await tx.dispatchSerial.findMany({
          where: { tenantId: u.tenantId, itemId: line.itemId, serialNo: { in: added }, status: 'LIVE' },
          include: { challanLine: { select: { doc: { select: { docNo: true } } } }, invoiceLine: { select: { doc: { select: { docNo: true } } } } },
        });
        if (taken.length) {
          const where = (s: (typeof taken)[number]) => s.invoiceLine?.doc.docNo ?? s.challanLine?.doc.docNo ?? 'a draft';
          throw new ConflictException({ code: 'SERIAL_ALREADY_DISPATCHED', message: `Line ${line.seq}: ${taken.map((s) => `${s.serialNo} is already dispatched on ${where(s)}`).join('; ')}` });
        }
        try {
          await tx.dispatchSerial.createMany({
            data: added.map((serialNo) => ({
              tenantId: u.tenantId, branchId: doc.branchId, fyCode: doc.fyCode, itemId: line.itemId, serialNo, partyId: doc.partyId,
              [linkField]: line.id, createdBy: u.userId, updatedBy: u.userId,
            })),
          });
        } catch (err) {
          if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
            throw new ConflictException({ code: 'SERIAL_ALREADY_DISPATCHED', message: `Line ${line.seq}: a serial number was dispatched by another user just now` });
          }
          throw err;
        }
      }
      changes[line.seq] = { added, removed: removed.map((s) => s.serialNo) };
    }
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'SERIALS', entity: `dis.${doc.kind}`, entityId: doc.id, after: changes }, tx);
  }

  /** The LIVE serials of these lines, per line id. */
  async ofLines(db: Tx | PrismaService, kind: Kind, lineIds: string[]) {
    const field = kind === 'challan' ? 'challanLineId' : 'invoiceLineId';
    const rows = await db.dispatchSerial.findMany({ where: { [field]: { in: lineIds }, status: 'LIVE' }, orderBy: { serialNo: 'asc' }, select: { serialNo: true, challanLineId: true, invoiceLineId: true } });
    const out = new Map<string, string[]>();
    for (const r of rows) {
      const k = (kind === 'challan' ? r.challanLineId : r.invoiceLineId) as string;
      out.set(k, [...(out.get(k) ?? []), r.serialNo]);
    }
    return out;
  }

  /**
   * Before a draft's lines are replaced (edit): takes the serials off each line, keyed by the line's order line (else
   * its item), and gives back `reattach`, which records them again on the new line with the same key. Serials whose
   * line went away are dropped (a draft never dispatched them); the audit row of the edit holds the lines.
   */
  async holdForReplace(tx: Tx, u: AuthUser, doc: Omit<SerialDoc, 'lines' | 'docLabel'>, key: (l: { orderLineId: string | null; itemId: string }) => string) {
    const field = doc.kind === 'challan' ? 'challanLineId' : 'invoiceLineId';
    const rows = await tx.dispatchSerial.findMany({
      where: doc.kind === 'challan' ? { challanLine: { docId: doc.id }, status: 'LIVE' } : { invoiceLine: { docId: doc.id }, challanLineId: null, status: 'LIVE' },
      include: { challanLine: { select: { orderLineId: true, itemId: true } }, invoiceLine: { select: { orderLineId: true, itemId: true } } },
    });
    const held = new Map<string, string[]>();
    for (const r of rows) {
      const k = key((doc.kind === 'challan' ? r.challanLine : r.invoiceLine)!);
      held.set(k, [...(held.get(k) ?? []), r.serialNo]);
    }
    if (rows.length) await tx.dispatchSerial.deleteMany({ where: { tenantId: u.tenantId, id: { in: rows.map((r) => r.id) } } });
    return async (newLines: { id: string; orderLineId: string | null; itemId: string; qty: Prisma.Decimal; seq: number }[]) => {
      for (const l of newLines) {
        const serials = held.get(key(l));
        if (!serials) continue;
        const tooMany = serialCountRefusal(serials.length, num(l.qty));
        if (tooMany) throw dispatchFail('SERIALS_ABOVE_QTY', `Line ${l.seq}: ${tooMany}; remove serial numbers first`);
        await tx.dispatchSerial.createMany({
          data: serials.map((serialNo) => ({ tenantId: u.tenantId, branchId: doc.branchId, fyCode: doc.fyCode, itemId: l.itemId, serialNo, partyId: doc.partyId, [field]: l.id, createdBy: u.userId, updatedBy: u.userId })),
        });
      }
    };
  }

  /** A challan's serials follow it to the invoice made from it: each invoice line from a challan line takes them. */
  async linkChallanSerials(tx: Tx, invoiceId: string) {
    const lines = await tx.invoiceLine.findMany({ where: { docId: invoiceId, challanLineId: { not: null } }, select: { id: true, challanLineId: true } });
    for (const l of lines) await tx.dispatchSerial.updateMany({ where: { challanLineId: l.challanLineId, status: 'LIVE' }, data: { invoiceLineId: l.id } });
  }

  /** On cancelling a challan or an invoice: its serials are released (an invoice made from a challan gives them back to the challan). */
  async release(tx: Tx, u: AuthUser, kind: Kind, docId: string, reason: string) {
    if (kind === 'challan') {
      await tx.dispatchSerial.updateMany({ where: { challanLine: { docId }, status: 'LIVE' }, data: { status: 'RELEASED', releasedReason: reason, updatedBy: u.userId } });
      return;
    }
    // 5a: the warranty ran from the cancelled invoice, so it goes with it.
    const noWarranty = { warrantyStart: null, warrantyEnd: null };
    await tx.dispatchSerial.updateMany({ where: { invoiceLine: { docId }, challanLineId: { not: null }, status: 'LIVE' }, data: { invoiceLineId: null, ...noWarranty, updatedBy: u.userId } });
    await tx.dispatchSerial.updateMany({ where: { invoiceLine: { docId }, challanLineId: null, status: 'LIVE' }, data: { status: 'RELEASED', releasedReason: reason, ...noWarranty, updatedBy: u.userId } });
  }

  /**
   * Warranty (5a): every LIVE serial of an issued invoice without a warranty yet runs from the invoice date for its
   * item's warrantyMonths, else the company's defaultWarrantyMonths (warrantyEnd in packages/shared). Called by
   * ServiceModule on invoice.issued and when serials are added to an issued invoice. Returns how many were stamped.
   */
  async stampWarranty(tx: Tx, tenantId: string, invoiceId: string): Promise<number> {
    const inv = await tx.invoice.findFirst({ where: { id: invoiceId, tenantId, status: 'AU' }, select: { docDate: true } });
    if (!inv) return 0;
    const rows = await tx.dispatchSerial.findMany({
      where: { tenantId, invoiceLine: { docId: invoiceId }, status: 'LIVE', warrantyStart: null }, select: { id: true, item: { select: { warrantyMonths: true } } },
    });
    if (!rows.length) return 0;
    const t = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } });
    const defaultMonths = ({ ...DEFAULT_SETTINGS, ...(t.settings as object) } as TenantSettings).defaultWarrantyMonths;
    for (const r of rows) {
      const end = warrantyEnd(inv.docDate, warrantyMonthsFor(r.item.warrantyMonths, defaultMonths));
      await tx.dispatchSerial.update({ where: { tenantId: tenantId, id: r.id }, data: { warrantyStart: inv.docDate, warrantyEnd: end ? new Date(end) : null } });
    }
    return rows.length;
  }

  /** The register (/dispatch/serials): serials of the branch and year, searchable by serial, item, party or document number. */
  async list(u: AuthUser, ctx: WorkContext, q: SerialListQuery) {
    const p = paging(q);
    const ids = await scopeUserIds(this.prisma, u);
    const s = q.q?.trim();
    const where: Prisma.DispatchSerialWhereInput = {
      tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, ...(ids ? { party: partyScope(ids) } : {}),
      ...(q.status ? { status: q.status } : {}), ...(q.itemId ? { itemId: q.itemId } : {}),
      ...(s ? { OR: [
        { serialNo: { contains: s, mode: 'insensitive' } }, { item: { code: { contains: s, mode: 'insensitive' } } }, { item: { name: { contains: s, mode: 'insensitive' } } },
        { party: { name: { contains: s, mode: 'insensitive' } } }, { challanLine: { doc: { docNo: { contains: s, mode: 'insensitive' } } } }, { invoiceLine: { doc: { docNo: { contains: s, mode: 'insensitive' } } } },
      ] } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.dispatchSerial.findMany({
        where, orderBy: [{ createdAt: 'desc' }, { serialNo: 'asc' }], take: p.take, skip: p.skip,
        select: {
          id: true, serialNo: true, status: true, releasedReason: true, createdAt: true,
          item: { select: { id: true, code: true, name: true } }, party: { select: { id: true, name: true } },
          challanLine: { select: { doc: { select: { id: true, docNo: true, docDate: true } } } },
          invoiceLine: { select: { doc: { select: { id: true, docNo: true, docDate: true } } } },
        },
      }),
      this.prisma.dispatchSerial.count({ where }),
    ]);
    return listPage(items.map(({ challanLine, invoiceLine, ...r }) => ({ ...r, challan: challanLine?.doc ?? null, invoice: invoiceLine?.doc ?? null })), total, p);
  }

}
