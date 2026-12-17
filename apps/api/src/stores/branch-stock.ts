import { Prisma } from '@prisma/client';
import { closingStock, StockMove, StockValuation } from '@erp/shared';

export interface BranchStockRow { branchId: string; itemId: string; godownId: string; locationId: string | null; stockType: string; qty: number; rate: number; value: number }
export interface BranchLayerRow { branchId: string; itemId: string; seq: number; qty: number; rate: number }

/**
 * A branch's stock as on a date, at the company's valuation method: by item, godown, location and type, with each item's
 * FIFO layers. The parts of an item add up to its value on the Stock Valuation report, so the closing-stock journal, the
 * year's frozen stock and the report hold one figure.
 */
export async function branchStockAt(db: Prisma.TransactionClient, tenantId: string, branchId: string, asOf: Date): Promise<{ stock: BranchStockRow[]; layers: BranchLayerRow[]; value: number; method: StockValuation }> {
  const settings = (await db.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } })).settings as { stockValuation?: StockValuation } | null;
  const method = settings?.stockValuation ?? 'WEIGHTED_AVG';
  const rows = await db.stockLedger.findMany({
    where: { tenantId, branchId, txnDate: { lte: asOf } }, orderBy: [{ txnDate: 'asc' }, { seq: 'asc' }],
    select: { id: true, itemId: true, godownId: true, locationId: true, stockType: true, qtyIn: true, qtyOut: true, rate: true, reversesId: true },
  });
  const byItem = new Map<string, (StockMove & { godownId: string; locationId: string | null; stockType: string })[]>();
  for (const r of rows) {
    const list = byItem.get(r.itemId) ?? byItem.set(r.itemId, []).get(r.itemId)!;
    list.push({ id: r.id, qtyIn: Number(r.qtyIn), qtyOut: Number(r.qtyOut), rate: Number(r.rate), reversesId: r.reversesId, godownId: r.godownId, locationId: r.locationId, stockType: r.stockType });
  }
  const stock: BranchStockRow[] = [];
  const layers: BranchLayerRow[] = [];
  for (const [itemId, moves] of byItem) {
    const c = closingStock(method, moves);
    for (const b of c.buckets) stock.push({ branchId, itemId, ...b });
    c.layers.forEach((l, i) => layers.push({ branchId, itemId, seq: i + 1, ...l }));
  }
  return { stock, layers, value: Math.round(stock.reduce((s, x) => s + x.value, 0) * 100) / 100, method };
}
