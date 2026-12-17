import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { round, STOCK_TYPES, StockType, withRunningBalance } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { listPage, paging } from '../common/list';
import { ExportColumn } from '../common/list-tools';
import { hidesCost } from './opening-stock.service';
import type { ItemLedgerQuery } from './stores.dto';

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const ymd = (d: Date) => d.toISOString().slice(0, 10);

export interface ItemLedgerRow {
  id: string; txnDate: string; docType: string; docId: string; docNo: string | null; voucherCode: string; voucherName: string;
  qtyIn: number; qtyOut: number; balance: number; stockType: StockType; stockTypeLabel: string;
  godownId: string; godownCode: string; locationId: string | null; locationCode: string | null; reversal: boolean; remarks: string | null;
  rate?: number; value?: number;
}

/**
 * Item Ledger (3a-2): the drill-down from the Stock Statement. One item's stock ledger rows in the working branch,
 * dated within the working year unless `from` and `to` say otherwise, in posting order, each with the balance after
 * it (starting from the balance before `from`, under the same filters). A role that hides the purchase rate sees no
 * rate or value (also in the export).
 */
@Injectable()
export class ItemLedgerService {
  constructor(private prisma: PrismaService, readonly audit: AuditService) {}

  async report(u: AuthUser, ctx: WorkContext, q: ItemLedgerQuery) {
    const { tenantId } = u;
    const item = await this.prisma.item.findFirst({ where: { id: q.itemId, tenantId }, select: { id: true, code: true, name: true, uom: { select: { code: true } } } });
    if (!item) throw new NotFoundException('Item not found');
    const fy = await this.prisma.financialYear.findFirst({ where: { tenantId, code: ctx.fyCode } });
    const from = q.from ? q.from.slice(0, 10) : fy ? ymd(fy.startDate) : undefined;
    const to = q.to ? q.to.slice(0, 10) : fy ? ymd(fy.endDate) : undefined;
    const base: Prisma.StockLedgerWhereInput = {
      tenantId, branchId: ctx.branchId, itemId: item.id,
      ...(q.godownId ? { godownId: q.godownId } : {}), ...(q.locationId ? { locationId: q.locationId } : {}),
      ...(q.stockType ? { stockType: q.stockType } : {}), ...(q.voucherTypeId ? { voucherTypeId: q.voucherTypeId } : {}),
    };
    const [before, rows] = await Promise.all([
      from ? this.prisma.stockLedger.aggregate({ where: { ...base, txnDate: { lt: new Date(from) } }, _sum: { qtyIn: true, qtyOut: true } }) : null,
      this.prisma.stockLedger.findMany({
        where: { ...base, ...(from || to ? { txnDate: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to) } : {}) } } : {}) },
        orderBy: [{ txnDate: 'asc' }, { seq: 'asc' }],
        include: { voucherType: { select: { code: true, name: true } }, godown: { select: { code: true } }, location: { select: { code: true } } },
      }),
    ]);
    const opening = before ? round(num(before._sum.qtyIn) - num(before._sum.qtyOut), 4) : 0;
    const showCost = !hidesCost(u);
    const out = withRunningBalance(rows.map((r) => ({
      id: r.id, txnDate: ymd(r.txnDate), docType: r.docType, docId: r.docId, docNo: r.docNo, voucherCode: r.voucherType.code, voucherName: r.voucherType.name,
      qtyIn: num(r.qtyIn), qtyOut: num(r.qtyOut), stockType: r.stockType as StockType, stockTypeLabel: STOCK_TYPES[r.stockType as StockType] ?? r.stockType,
      godownId: r.godownId, godownCode: r.godown.code, locationId: r.locationId, locationCode: r.location?.code ?? null, reversal: !!r.reversesId, remarks: r.remarks,
      ...(showCost ? { rate: num(r.rate), value: num(r.value) } : {}),
    })), opening) as ItemLedgerRow[];
    const totalIn = round(out.reduce((s, r) => s + r.qtyIn, 0), 4);
    const totalOut = round(out.reduce((s, r) => s + r.qtyOut, 0), 4);
    return { item: { id: item.id, code: item.code, name: item.name, uom: item.uom?.code ?? null }, from: from ?? null, to: to ?? null, opening, totalIn, totalOut, closing: round(opening + totalIn - totalOut, 4), rows: out };
  }

  async list(u: AuthUser, ctx: WorkContext, q: ItemLedgerQuery) {
    const p = paging(q, 50);
    const { rows, ...summary } = await this.report(u, ctx, q);
    return { ...listPage(rows.slice(p.skip, p.skip + p.take), rows.length, p), summary };
  }

  columns(u: AuthUser): ExportColumn<ItemLedgerRow>[] {
    const cols: ExportColumn<ItemLedgerRow>[] = [
      { header: 'Date', field: 'txnDate' }, { header: 'Voucher', field: 'voucherCode' }, { header: 'Document', field: 'docNo' },
      { header: 'In', field: 'qtyIn' }, { header: 'Out', field: 'qtyOut' }, { header: 'Balance', field: 'balance', money: false },
      { header: 'Stock type', field: 'stockTypeLabel' }, { header: 'Godown', field: 'godownCode' }, { header: 'Location', field: 'locationCode' },
      { header: 'Remarks', field: 'remarks' },
    ];
    return hidesCost(u) ? cols : [...cols, { header: 'Rate', field: 'rate' }, { header: 'Value', field: 'value' }];
  }
}
