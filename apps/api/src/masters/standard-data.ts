import { Prisma, PrismaClient } from '@prisma/client';
import {
  HOME_CURRENCY, splitGst, STANDARD_COUNTRY, STANDARD_CURRENCIES, STANDARD_GST_RATES, STANDARD_INDUSTRIES, STANDARD_LOCATION_TYPES, STANDARD_REGIONS, STANDARD_REJECTION_REASONS, STANDARD_STATES, STANDARD_UOMS, STANDARD_VOUCHER_TYPES, STANDARD_LEDGER_MAPPING, STANDARD_LEDGERS,
} from '@erp/shared';

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * Gives a company the standard data (packages/shared standard-data.ts): India and its states with GST state codes,
 * common currencies (no exchange rates), GST units and the GST rate slabs. Safe to run again: rows that exist by
 * code are left alone. Used by the seed and the tests; companies that existed before got it from migration
 * phase1_masters.
 */
export async function provisionStandardData(db: Db, tenantId: string): Promise<void> {
  const country = await db.country.upsert({
    where: { tenantId_code: { tenantId, code: STANDARD_COUNTRY.code } },
    update: {},
    create: { tenantId, code: STANDARD_COUNTRY.code, name: STANDARD_COUNTRY.name },
  });
  await db.state.createMany({
    data: STANDARD_STATES.map((s) => ({ tenantId, countryId: country.id, code: s.code, name: s.name, gstStateCode: s.gstStateCode })),
    skipDuplicates: true,
  });
  // Regions and industries of the Party Master (companies that existed before got them from region_industry_masters).
  await db.region.createMany({ data: STANDARD_REGIONS.map((name) => ({ tenantId, name })), skipDuplicates: true });
  await db.industry.createMany({ data: STANDARD_INDUSTRIES.map((name) => ({ tenantId, name })), skipDuplicates: true });
  await db.currency.createMany({
    data: STANDARD_CURRENCIES.map((c) => ({ tenantId, ...c, rateToInr: c.code === HOME_CURRENCY ? 1 : null })),
    skipDuplicates: true,
  });
  await db.uom.createMany({ data: STANDARD_UOMS.map((u) => ({ tenantId, ...u })), skipDuplicates: true });
  await db.tax.createMany({
    data: STANDARD_GST_RATES.map((t) => {
      const g = splitGst(t.rate);
      return {
        tenantId, code: t.code, name: t.name, rate: t.rate, cgstRate: g.cgst, sgstRate: g.sgst, igstRate: g.igst, isActive: t.isActive, isStandard: true,
        effectiveFrom: t.effectiveFrom ? new Date(t.effectiveFrom) : null, effectiveTo: t.effectiveTo ? new Date(t.effectiveTo) : null,
      };
    }),
    skipDuplicates: true,
  });
  // Stock voucher types and location types (Phase 3a; companies that existed before got them from phase3a_stock_foundation).
  await db.voucherType.createMany({ data: STANDARD_VOUCHER_TYPES.map((v) => ({ tenantId, ...v, isStandard: true })), skipDuplicates: true });
  await db.locationType.createMany({ data: STANDARD_LOCATION_TYPES.map((t) => ({ tenantId, ...t })), skipDuplicates: true });
  // QC rejection reasons (3e; companies that existed before got them from phase3e_qc_rejection).
  await db.rejectionReason.createMany({ data: STANDARD_REJECTION_REASONS.map((r) => ({ tenantId, ...r })), skipDuplicates: true });
  // Posting ledgers and the ledger mapping (Phase 4a; companies that existed before got them from phase4a_receipts_openitems).
  await db.ledger.createMany({ data: STANDARD_LEDGERS.map((l) => ({ tenantId, ...l, approvalStatus: 'APPROVED' })), skipDuplicates: true });
  const ids = Object.fromEntries((await db.ledger.findMany({ where: { tenantId, code: { in: STANDARD_LEDGERS.map((l) => l.code) } }, select: { id: true, code: true } })).map((l) => [l.code, l.id]));
  const m = STANDARD_LEDGER_MAPPING;
  await db.ledgerMapping.upsert({
    where: { tenantId },
    update: {},
    create: {
      tenantId, salesLedgerId: ids[m.sales], cgstLedgerId: ids[m.cgst], sgstLedgerId: ids[m.sgst], igstLedgerId: ids[m.igst], roundOffLedgerId: ids[m.roundOff],
      receivableLedgerId: ids[m.receivable], bankLedgerIds: ids[m.bank] ? [ids[m.bank]] : [], cashLedgerIds: ids[m.cash] ? [ids[m.cash]] : [],
      // 4b: purchases, input GST, the payable control, TDS payable and the opening suspense.
      purchaseLedgerId: ids[m.purchase], cgstInLedgerId: ids[m.cgstIn], sgstInLedgerId: ids[m.sgstIn], igstInLedgerId: ids[m.igstIn],
      payableLedgerId: ids[m.payable], tdsPayableLedgerId: ids[m.tdsPayable], openingSuspenseLedgerId: ids[m.openingSuspense], reservesLedgerId: ids[m.reserves],
      closingStockLedgerId: ids[m.closingStock], stockChangeLedgerId: ids[m.stockChange],
    },
  });
}
