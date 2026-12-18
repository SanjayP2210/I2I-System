import { Prisma } from '@prisma/client';
import { copyMasterBoms, MasterBomForCopy } from '@erp/shared';
import { AuditService } from '../common/audit.service';

type Tx = Prisma.TransactionClient;
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

/**
 * Copies the authorised master BOMs of an order's products into its order BOM (06 Hybrid BOM model), inside the
 * caller's transaction: when the order is authorised (approve, or approve again after an edit), for a split child,
 * and when Design asks for it once a master BOM is approved later. The order BOM is made if it does not exist yet,
 * even empty (a fully custom machine starts from an empty order BOM). Products already in the order BOM keep
 * Design's changes. Reads the masters only; an order never changes them. Audited.
 */
export async function copyOrderBom(tx: Tx, audit: AuditService, tenantId: string, userId: string, orderId: string, only?: string[]) {
  const lines = await tx.orderLine.findMany({ where: { docId: orderId }, orderBy: { seq: 'asc' }, select: { itemId: true } });
  const products = lines.map((l) => l.itemId).filter((i) => !only || only.includes(i));
  let bom = await tx.orderBom.findUnique({ where: { orderId }, include: { lines: { select: { productItemId: true, seq: true } } } });
  const created = !bom;
  if (!bom) {
    bom = { ...(await tx.orderBom.create({ data: { tenantId, orderId, createdBy: userId, updatedBy: userId } })), lines: [] };
  }
  const masters = await tx.bom.findMany({
    where: { tenantId, status: 'AU', isActive: true, itemId: { in: products } },
    include: { lines: { orderBy: { seq: 'asc' } } },
  });
  const map = new Map<string, MasterBomForCopy>(masters.map((m) => [m.itemId, {
    bomId: m.id, revision: m.revision,
    lines: m.lines.map((l) => ({ itemId: l.itemId, qty: num(l.qty), uomId: l.uomId, scrapPct: num(l.scrapPct), remarks: l.remarks })),
  }]));
  const copy = copyMasterBoms(products, map, new Set(bom.lines.map((l) => l.productItemId)));
  const start = Math.max(0, ...bom.lines.map((l) => l.seq));
  if (copy.length) {
    await tx.orderBomLine.createMany({ data: copy.map((l, i) => ({ ...l, tenantId, orderBomId: bom!.id, seq: start + i + 1, createdBy: userId, updatedBy: userId })) });
    if (!created) await tx.orderBom.update({ where: { tenantId: tenantId, id: bom.id }, data: { rowVersion: { increment: 1 }, updatedBy: userId } });
  }
  if (created || copy.length) {
    const from = [...new Set(copy.map((l) => `${l.masterBomId}@R${l.masterRevision}`))];
    await audit.log({ tenantId, userId, action: created ? 'CREATE' : 'COPY_MASTER', entity: 'prd.order_bom', entityId: bom.id, after: { orderId, copiedLines: copy.length, fromMasters: from } }, tx);
  }
  return { orderBomId: bom.id, copied: copy.length };
}
