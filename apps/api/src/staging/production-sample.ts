import { PrismaClient } from '@prisma/client';

/**
 * Pre-go-live: an authorised production order with its whole quantity still to make, and the material it needs in
 * stock, so issue to job card can be tried at once: on staging (seed-staging.ts) and in the browser path
 * (e2e/start-api.cjs, from the built file). Sample data only.
 *
 * Made directly in the database, as the e2e suites do (the sales and production flows that would make them have their
 * own tests): an authorised order for `qty` of the product, its order BOM (one line per material, per unit), the
 * authorised production order, and a posted opening stock of each material in the godown, with its stock ledger rows.
 * Entered by one user and authorised by another (maker-checker). The numbers come from `docNo` (the staging seed
 * passes the numbering service; the browser path a fixed sample number that no series reaches).
 */
export interface ProductionSampleInput {
  tenantId: string;
  branchCode: string;
  fyCode: string;
  /** The day of the documents and of the opening stock (YYYY-MM-DD), inside the year. */
  date: string;
  godownCode: string;
  customerCode: string;
  productCode: string;
  qty: number;
  materials: { code: string; qtyPer: number; stock: number; rate: number }[];
  enteredBy: string;
  authBy: string;
  docNo: (series: 'OP' | 'PROD' | 'OS', branchId: string) => Promise<string>;
}

export interface ProductionSampleResult { orderNo: string; prodOrderNo: string; prodOrderId: string; openingStockNo: string }

export async function seedProductionSample(prisma: PrismaClient, i: ProductionSampleInput): Promise<ProductionSampleResult> {
  const t = i.tenantId;
  const at = new Date(i.date);
  const branch = await prisma.branch.findFirstOrThrow({ where: { tenantId: t, code: i.branchCode }, select: { id: true } });
  const godown = await prisma.godown.findFirstOrThrow({ where: { tenantId: t, code: i.godownCode, branchId: branch.id }, select: { id: true } });
  const party = await prisma.party.findFirstOrThrow({ where: { tenantId: t, code: i.customerCode }, select: { id: true } });
  const product = await prisma.item.findFirstOrThrow({ where: { tenantId: t, code: i.productCode }, select: { id: true, uomId: true, hsnId: true, salesRate: true } });
  if (!product.hsnId) throw new Error(`Item ${i.productCode} needs an HSN code to be ordered`);
  const materials = await Promise.all(i.materials.map(async (m) => ({ ...m, item: await prisma.item.findFirstOrThrow({ where: { tenantId: t, code: m.code }, select: { id: true, uomId: true } }) })));
  const vt = await prisma.voucherType.findFirstOrThrow({ where: { tenantId: t, code: 'OS' }, select: { id: true } });
  const stamp = { tenantId: t, createdBy: i.enteredBy, updatedBy: i.enteredBy };
  const approved = { enteredBy: i.enteredBy, authBy: i.authBy, authAt: new Date(), approverIds: [i.authBy] };
  const rate = Number(product.salesRate ?? 0);

  return prisma.$transaction(async (tx) => {
    const order = await tx.order.create({
      data: {
        ...stamp, ...approved, branchId: branch.id, fyCode: i.fyCode, docNo: await i.docNo('OP', branch.id), docDate: at, deliveryDate: at, partyId: party.id, status: 'A',
        poNo: 'SAMPLE-PO-1', poDate: at, totalQty: i.qty, subTotal: rate * i.qty, taxableTotal: rate * i.qty, grandTotal: rate * i.qty,
        notes: 'Sample order for issue to job card (seeded)',
        lines: { create: [{ ...stamp, seq: 1, itemId: product.id, uomId: product.uomId, hsnId: product.hsnId!, gstRate: 18, qty: i.qty, listRate: rate, rate, amount: rate * i.qty }] },
        orderBom: { create: { ...stamp, lines: { create: materials.map((m, n) => ({ ...stamp, seq: n + 1, productItemId: product.id, itemId: m.item.id, qty: m.qtyPer, uomId: m.item.uomId })) } } },
      },
    });
    const prod = await tx.prodOrder.create({
      data: { ...stamp, ...approved, branchId: branch.id, fyCode: i.fyCode, docNo: await i.docNo('PROD', branch.id), docDate: at, orderId: order.id, itemId: product.id, uomId: product.uomId, qty: i.qty, status: 'AU', remarks: 'Sample production order (seeded): nothing made yet' },
    });
    const osNo = await i.docNo('OS', branch.id);
    const totalQty = materials.reduce((s, m) => s + m.stock, 0);
    const totalValue = materials.reduce((s, m) => s + m.stock * m.rate, 0);
    const os = await tx.openingStock.create({
      data: { ...stamp, ...approved, branchId: branch.id, fyCode: i.fyCode, voucherTypeId: vt.id, docNo: osNo, docDate: at, status: 'AU', totalQty, totalValue, remarks: 'Sample opening stock for issue to job card (seeded)' },
    });
    for (const [n, m] of materials.entries()) {
      const line = await tx.openingStockLine.create({ data: { ...stamp, docId: os.id, seq: n + 1, itemId: m.item.id, godownId: godown.id, stockType: 'FRESH', qty: m.stock, rate: m.rate, value: m.stock * m.rate } });
      await tx.stockLedger.create({
        data: {
          ...stamp, branchId: branch.id, fyCode: i.fyCode, txnDate: at, voucherTypeId: vt.id, docType: 'sto.opening_stock', docId: os.id, docLineId: line.id, docNo: osNo,
          itemId: m.item.id, godownId: godown.id, stockType: 'FRESH', qtyIn: m.stock, rate: m.rate, value: m.stock * m.rate,
        },
      });
    }
    await tx.auditLog.create({ data: { tenantId: t, userId: i.enteredBy, action: 'SEED', entity: 'prd.order', entityId: prod.id, after: { orderNo: order.docNo, prodOrderNo: prod.docNo, openingStockNo: osNo, sample: true } } });
    return { orderNo: order.docNo, prodOrderNo: prod.docNo, prodOrderId: prod.id, openingStockNo: osNo };
  });
}
