import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { round, wipQty } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { listPage, paging } from '../common/list';
import { ExportColumn } from '../common/list-tools';
import { orderScope } from '../production/order-bom.service';
import { hidesCost } from './opening-stock.service';
import type { WipQuery } from './issue.dto';

type Db = Prisma.TransactionClient | PrismaService;
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

export interface WipRow {
  source: 'JOB_CARD' | 'PROD_ORDER'; jobCardId: string | null; jobCardNo: string | null; prodOrderId: string | null; prodOrderNo: string | null;
  orderId: string | null; orderNo: string | null; partyName: string | null; itemId: string; itemCode: string; itemName: string; uom: string | null;
  issued: number; returned: number; scrapped: number; consumed: number; wip: number; rate?: number; value?: number;
}

interface Bucket { key: string; jobCardId: string | null; prodOrderId: string | null; itemId: string; issued: number; issuedValue: number; returned: number; returnedValue: number; scrapped: number }

/**
 * Stock in WIP (3f-1, /stores/wip; 12 Stores report "Stock in WIP"): material out on the shop floor of the branch, by
 * job card (or production order, when issued to one without a job card) and item: posted issues less posted issue
 * returns less what the quantity produced consumed by the BOM (required per unit x produced, with scrap). Value at the
 * cost the issues went out at; rate and value hidden from roles that hide the purchase rate (also in the export).
 * Read from the posted documents, any year: WIP carries over.
 */
@Injectable()
export class WipService {
  constructor(private prisma: PrismaService, readonly audit: AuditService) {}

  async rows(u: AuthUser, ctx: WorkContext, q: WipQuery, db: Db = this.prisma): Promise<WipRow[]> {
    const { tenantId } = u;
    const { tenantId: _t, branchId: _b, fyCode: _f, ...scope } = await orderScope(db, u, ctx);
    const text = q.q?.trim();
    const issueWhere = {
      tenantId, branchId: ctx.branchId, status: 'AU', OR: [{ jobCardId: { not: null } }, { prodOrderId: { not: null } }],
      ...(q.jobCardId ? { jobCardId: q.jobCardId } : {}), ...(q.prodOrderId ? { prodOrderId: q.prodOrderId } : {}), ...(q.orderId ? { orderId: q.orderId } : {}),
      ...(Object.keys(scope).length ? { order: scope } : {}),
    };
    const lines = await db.issueLine.findMany({
      where: {
        tenantId, doc: issueWhere, qty: { gt: 0 }, ...(q.itemId ? { itemId: q.itemId } : {}),
        ...(text ? { OR: [{ item: { code: { contains: text, mode: 'insensitive' } } }, { item: { name: { contains: text, mode: 'insensitive' } } }, { doc: { jobCard: { docNo: { contains: text, mode: 'insensitive' } } } }, { doc: { prodOrder: { docNo: { contains: text, mode: 'insensitive' } } } }] } : {}),
      },
      select: {
        id: true, itemId: true, qty: true, value: true, doc: { select: { jobCardId: true, prodOrderId: true } },
        returnLines: { where: { doc: { status: 'AU' } }, select: { qty: true, value: true } },
      },
    });
    const buckets = new Map<string, Bucket>();
    for (const l of lines) {
      const key = `${l.doc.jobCardId ?? `po:${l.doc.prodOrderId}`}|${l.itemId}`;
      const b = buckets.get(key) ?? { key, jobCardId: l.doc.jobCardId, prodOrderId: l.doc.jobCardId ? null : l.doc.prodOrderId, itemId: l.itemId, issued: 0, issuedValue: 0, returned: 0, returnedValue: 0, scrapped: 0 };
      b.issued += num(l.qty);
      b.issuedValue += num(l.value);
      for (const r of l.returnLines) { b.returned += num(r.qty); b.returnedValue += num(r.value); }
      buckets.set(key, b);
    }
    if (!buckets.size) return [];
    // 3f-2: scrap on posted production returns that names the material it came from takes that material out of WIP.
    const scrap = await db.issueReturnLine.findMany({
      where: { tenantId, purpose: 'SCRAP', scrapOfItemId: { not: null }, doc: { tenantId, branchId: ctx.branchId, status: 'AU' } },
      select: { scrapOfItemId: true, scrapOfQty: true, doc: { select: { jobCardId: true, prodOrderId: true } } },
    });
    for (const s of scrap) {
      const b = buckets.get(`${s.doc.jobCardId ?? `po:${s.doc.prodOrderId}`}|${s.scrapOfItemId}`);
      if (b) b.scrapped += num(s.scrapOfQty);
    }
    const list = [...buckets.values()];
    const jcIds = [...new Set(list.map((b) => b.jobCardId).filter(Boolean))] as string[];
    const poIds = [...new Set(list.map((b) => b.prodOrderId).filter(Boolean))] as string[];
    const [cards, pos, items] = await Promise.all([
      db.jobCard.findMany({
        where: { tenantId, id: { in: jcIds } },
        select: { id: true, docNo: true, completedQty: true, prodOrderId: true, prodOrder: { select: { docNo: true } }, orderId: true, order: { select: { docNo: true, party: { select: { name: true } } } }, materials: { select: { itemId: true, qtyPer: true, scrapPct: true } } },
      }),
      db.prodOrder.findMany({
        where: { tenantId, id: { in: poIds } },
        select: { id: true, docNo: true, completedQty: true, itemId: true, orderId: true, order: { select: { docNo: true, party: { select: { name: true } } } }, jobCards: { where: { status: { not: 'CN' }, jcType: 'IN_HOUSE' }, select: { completedQty: true } } },
      }),
      db.item.findMany({ where: { tenantId, id: { in: [...new Set(list.map((b) => b.itemId))] } }, select: { id: true, code: true, name: true, uom: { select: { code: true } } } }),
    ]);
    const bom = poIds.length
      ? await db.orderBomLine.findMany({ where: { tenantId, orderBom: { orderId: { in: pos.map((p) => p.orderId) } } }, select: { itemId: true, productItemId: true, qty: true, scrapPct: true, orderBom: { select: { orderId: true } } } })
      : [];
    const showCost = !hidesCost(u);
    const out: WipRow[] = [];
    for (const b of list) {
      const item = items.find((i) => i.id === b.itemId)!;
      let perUnit = 0; let scrapPct = 0; let produced = 0;
      let head: Pick<WipRow, 'source' | 'jobCardId' | 'jobCardNo' | 'prodOrderId' | 'prodOrderNo' | 'orderId' | 'orderNo' | 'partyName'>;
      if (b.jobCardId) {
        const jc = cards.find((c) => c.id === b.jobCardId)!;
        const m = jc.materials.find((x) => x.itemId === b.itemId);
        perUnit = num(m?.qtyPer); scrapPct = num(m?.scrapPct); produced = num(jc.completedQty);
        head = { source: 'JOB_CARD', jobCardId: jc.id, jobCardNo: jc.docNo, prodOrderId: jc.prodOrderId, prodOrderNo: jc.prodOrder.docNo, orderId: jc.orderId, orderNo: jc.order.docNo, partyName: jc.order.party.name };
      } else {
        const po = pos.find((p) => p.id === b.prodOrderId)!;
        const m = bom.find((x) => x.orderBom.orderId === po.orderId && x.productItemId === po.itemId && x.itemId === b.itemId);
        // What job cards of the order produced is consumed on their own cards, not here.
        perUnit = num(m?.qty); scrapPct = num(m?.scrapPct); produced = Math.max(0, num(po.completedQty) - po.jobCards.reduce((s, c) => s + num(c.completedQty), 0));
        head = { source: 'PROD_ORDER', jobCardId: null, jobCardNo: null, prodOrderId: po.id, prodOrderNo: po.docNo, orderId: po.orderId, orderNo: po.order.docNo, partyName: po.order.party.name };
      }
      const w = wipQty({ issued: b.issued, returned: b.returned, perUnit, scrapPct, produced, scrapped: b.scrapped });
      if (q.all !== 'true' && w.wip <= 0) continue;
      const rate = w.net > 0 ? round((b.issuedValue - b.returnedValue) / w.net, 4) : 0;
      out.push({
        ...head, itemId: b.itemId, itemCode: item.code, itemName: item.name, uom: item.uom?.code ?? null,
        issued: round(b.issued, 4), returned: round(b.returned, 4), scrapped: round(b.scrapped, 4), consumed: w.consumed, wip: w.wip, ...(showCost ? { rate, value: round(w.wip * rate, 2) } : {}),
      });
    }
    return out.sort((a, b) => (a.jobCardNo ?? a.prodOrderNo ?? '').localeCompare(b.jobCardNo ?? b.prodOrderNo ?? '') || a.itemCode.localeCompare(b.itemCode));
  }

  async list(u: AuthUser, ctx: WorkContext, q: WipQuery) {
    const p = paging(q);
    const all = await this.rows(u, ctx, q);
    const summary = { wipQty: round(all.reduce((s, r) => s + r.wip, 0), 4), ...(hidesCost(u) ? {} : { wipValue: round(all.reduce((s, r) => s + (r.value ?? 0), 0), 2) }) };
    return { ...listPage(all.slice(p.skip, p.skip + p.take), all.length, p), summary };
  }

  columns(u: AuthUser): ExportColumn<WipRow>[] {
    const cols: ExportColumn<WipRow>[] = [
      { header: 'Job card', field: 'jobCardNo' }, { header: 'Production order', field: 'prodOrderNo' }, { header: 'Order', field: 'orderNo' }, { header: 'Party', field: 'partyName' },
      { header: 'Item code', field: 'itemCode' }, { header: 'Item', field: 'itemName' }, { header: 'UOM', field: 'uom' },
      { header: 'Issued', field: 'issued' }, { header: 'Returned', field: 'returned' }, { header: 'Scrapped', field: 'scrapped' }, { header: 'Consumed', field: 'consumed' }, { header: 'In WIP', field: 'wip' },
    ];
    return hidesCost(u) ? cols : [...cols, { header: 'Rate', field: 'rate' }, { header: 'Value', field: 'value' }];
  }
}
