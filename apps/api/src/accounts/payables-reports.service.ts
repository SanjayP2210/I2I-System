import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AgeingBucket, OPEN_ITEM_STATUSES, OpenItemStatus } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { listPage, paging } from '../common/list';
import { ExportColumn } from '../common/list-tools';
import { day, num, ymd } from './posting.service';
import { AccountsReportService, ReceivableRow } from './reports.service';
import type { LedgerViewQuery, ReceivablesQuery } from './accounts.dto';
import type { PayablesQuery, SettlementQuery, TdsReportQuery, VendorLedgerQuery } from './payables.dto';

const r2 = (n: number) => Math.round(n * 100) / 100;

export interface SettlementRow {
  openItemId: string; partyCode: string; partyName: string; docType: string; docId: string; docNo: string; billNo: string | null; docDate: string; dueDate: string;
  amount: number; paid: number; noted: number; outstanding: number; status: string; settledBy: string; lastSettledOn: string | null;
}
export interface TdsRow {
  docType: 'BILL' | 'PAYMENT'; docId: string; docNo: string | null; docDate: string; partyCode: string; partyName: string; pan: string | null;
  sectionCode: string; ratePct: number; base: number; tds: number;
}

/**
 * Payables reports (4b), in the working branch: Vendor Outstanding and Payables Ageing (payable open items by vendor,
 * as on a date, with buckets; advances are unallocated payments and unadjusted debit notes), Vendor Ledger (the
 * vendor's ledger rows with running balance, the Ledger View's rules), Bill-wise Settlement (each bill with the
 * payments and notes that settled it) and the TDS report (TDS deducted on posted bills and payments, by section).
 * Each with filters, totals and an export (acc.payable.view, .export).
 */
@Injectable()
export class PayablesReportService {
  constructor(private prisma: PrismaService, readonly audit: AuditService, private reports: AccountsReportService) {}

  // ---------------------------------------------------------------- outstanding and ageing

  payables(u: AuthUser, ctx: WorkContext, q: PayablesQuery) { return this.reports.receivables(u, ctx, q as ReceivablesQuery, 'P'); }
  payablesList(u: AuthUser, ctx: WorkContext, q: PayablesQuery) { return this.reports.receivablesList(u, ctx, q as ReceivablesQuery, 'P'); }
  payableItems(u: AuthUser, ctx: WorkContext, q: PayablesQuery) { return this.reports.receivableItems(u, ctx, q as ReceivablesQuery, 'P'); }

  readonly outstandingColumns: ExportColumn<ReceivableRow>[] = [
    { header: 'Vendor code', field: 'partyCode' }, { header: 'Vendor', field: 'partyName' }, { header: 'Bills', field: 'bills' }, { header: 'Oldest due', field: 'oldestDue' },
    { header: 'Outstanding', field: 'outstanding' }, { header: 'Overdue', field: 'overdue' }, { header: 'Advance', field: 'advance' }, { header: 'Net payable', field: 'net' },
  ];
  ageingColumns(buckets: AgeingBucket[]): ExportColumn<ReceivableRow>[] {
    return [
      { header: 'Vendor code', field: 'partyCode' }, { header: 'Vendor', field: 'partyName' }, { header: 'Outstanding', field: 'outstanding' },
      ...buckets.map((b): ExportColumn<ReceivableRow> => ({ header: b.label, field: `buckets.${b.key}`, value: (r) => r.buckets[b.key] ?? 0, money: true })),
    ];
  }

  // ---------------------------------------------------------------- vendor ledger

  private async ledgerQuery(u: AuthUser, q: VendorLedgerQuery): Promise<LedgerViewQuery> {
    const l = await this.prisma.ledger.findFirst({ where: { tenantId: u.tenantId, partyId: q.partyId }, select: { id: true } });
    if (!l) throw new NotFoundException('The party has no ledger yet: it gets one when approved');
    return { ...q, ledgerId: l.id } as LedgerViewQuery;
  }
  async vendorLedgerList(u: AuthUser, ctx: WorkContext, q: VendorLedgerQuery) { return this.reports.ledgerViewList(u, ctx, await this.ledgerQuery(u, q)); }
  async vendorLedger(u: AuthUser, ctx: WorkContext, q: VendorLedgerQuery) { return this.reports.ledgerView(u, ctx, await this.ledgerQuery(u, q)); }
  ledgerColumns() { return this.reports.ledgerColumns; }

  // ---------------------------------------------------------------- bill-wise settlement

  async settlements(u: AuthUser, ctx: WorkContext, q: SettlementQuery): Promise<SettlementRow[]> {
    const text = q.q?.trim();
    const items = await this.prisma.openItem.findMany({
      where: {
        tenantId: u.tenantId, branchId: ctx.branchId, side: 'P', status: q.status ? q.status : { in: ['OPEN', 'SETTLED'] },
        ...(q.partyId ? { partyId: q.partyId } : {}),
        ...(q.from || q.to ? { docDate: { ...(q.from ? { gte: day(q.from) } : {}), ...(q.to ? { lte: day(q.to) } : {}) } } : {}),
        ...(text ? { OR: [{ docNo: { contains: text, mode: 'insensitive' } }, { party: { name: { contains: text, mode: 'insensitive' } } }] } : {}),
      },
      include: {
        party: { select: { code: true, name: true } },
        allocations: { where: { status: 'ACTIVE' }, include: { payment: { select: { docNo: true, docDate: true } }, note: { select: { docNo: true, docDate: true } }, receipt: { select: { docNo: true, docDate: true } } } },
      },
      orderBy: [{ docDate: 'asc' }, { docNo: 'asc' }],
    });
    const bills = await this.prisma.vendorBill.findMany({ where: { id: { in: items.map((i) => i.docId) } }, select: { id: true, billNo: true } });
    return items.map((i) => {
      const paid = r2(i.allocations.filter((a) => a.paymentId).reduce((s, a) => s + num(a.amount), 0));
      const noted = r2(i.allocations.filter((a) => a.noteId).reduce((s, a) => s + num(a.amount), 0));
      const docs = i.allocations.map((a) => a.payment ?? a.note ?? a.receipt).filter((d): d is { docNo: string | null; docDate: Date } => !!d);
      const last = docs.map((d) => ymd(d.docDate)).sort().pop() ?? null;
      return {
        openItemId: i.id, partyCode: i.party.code, partyName: i.party.name, docType: i.docType, docId: i.docId, docNo: i.docNo, billNo: bills.find((b) => b.id === i.docId)?.billNo ?? null,
        docDate: ymd(i.docDate), dueDate: ymd(i.dueDate), amount: num(i.amount), paid, noted, outstanding: r2(num(i.amount) - num(i.settledAmount)),
        status: OPEN_ITEM_STATUSES[i.status as OpenItemStatus] ?? i.status, lastSettledOn: last,
        settledBy: i.allocations.map((a) => `${(a.payment ?? a.note ?? a.receipt)?.docNo ?? ''} ${num(a.amount).toFixed(2)}`).join('; '),
      };
    });
  }

  async settlementsList(u: AuthUser, ctx: WorkContext, q: SettlementQuery) {
    const p = paging(q);
    const rows = await this.settlements(u, ctx, q);
    const sum = (f: 'amount' | 'paid' | 'noted' | 'outstanding') => r2(rows.reduce((s, r) => s + r[f], 0));
    return { ...listPage(rows.slice(p.skip, p.skip + p.take), rows.length, p), summary: { amount: sum('amount'), paid: sum('paid'), noted: sum('noted'), outstanding: sum('outstanding') } };
  }

  readonly settlementColumns: ExportColumn<SettlementRow>[] = [
    { header: 'Vendor', field: 'partyName' }, { header: 'Number', field: 'docNo' }, { header: 'Vendor bill no', field: 'billNo' }, { header: 'Date', field: 'docDate' }, { header: 'Due', field: 'dueDate' },
    { header: 'Amount', field: 'amount' }, { header: 'Paid', field: 'paid' }, { header: 'Debit notes', field: 'noted' }, { header: 'Outstanding', field: 'outstanding' },
    { header: 'Status', field: 'status' }, { header: 'Settled by', field: 'settledBy' }, { header: 'Last settled', field: 'lastSettledOn' },
  ];

  // ---------------------------------------------------------------- TDS

  /** TDS deducted on posted bills and payments of the branch (default: the working year), by section. */
  async tds(u: AuthUser, ctx: WorkContext, q: TdsReportQuery): Promise<{ rows: TdsRow[]; bySection: { sectionCode: string; base: number; tds: number; count: number }[] }> {
    const range = q.from || q.to ? { ...(q.from ? { gte: day(q.from) } : {}), ...(q.to ? { lte: day(q.to) } : {}) } : undefined;
    const common = { tenantId: u.tenantId, branchId: ctx.branchId, status: 'AU', tdsAmount: { gt: 0 }, ...(range ? {} : { fyCode: ctx.fyCode }), ...(q.sectionCode ? { tdsSection: { code: q.sectionCode.toUpperCase() } } : {}) };
    const party = { select: { code: true, name: true, pan: true } } as const;
    const section = { select: { code: true } } as const;
    const [bills, payments] = await Promise.all([
      this.prisma.vendorBill.findMany({ where: { ...common, ...(range ? { docDate: range } : {}), ...(q.partyId ? { vendorId: q.partyId } : {}) } as Prisma.VendorBillWhereInput, include: { vendor: party, tdsSection: section } }),
      this.prisma.payment.findMany({ where: { ...common, ...(range ? { docDate: range } : {}), ...(q.partyId ? { partyId: q.partyId } : {}) } as Prisma.PaymentWhereInput, include: { party, tdsSection: section } }),
    ]);
    const rows: TdsRow[] = [
      ...bills.map((b): TdsRow => ({ docType: 'BILL', docId: b.id, docNo: b.docNo, docDate: ymd(b.docDate), partyCode: b.vendor.code, partyName: b.vendor.name, pan: b.vendor.pan, sectionCode: b.tdsSection?.code ?? '', ratePct: num(b.tdsRatePct), base: num(b.tdsBase), tds: num(b.tdsAmount) })),
      ...payments.map((p): TdsRow => ({ docType: 'PAYMENT', docId: p.id, docNo: p.docNo, docDate: ymd(p.docDate), partyCode: p.party.code, partyName: p.party.name, pan: p.party.pan, sectionCode: p.tdsSection?.code ?? '', ratePct: num(p.tdsRatePct), base: num(p.amount), tds: num(p.tdsAmount) })),
    ].sort((a, b) => a.docDate.localeCompare(b.docDate) || (a.docNo ?? '').localeCompare(b.docNo ?? ''));
    const sections = new Map<string, { sectionCode: string; base: number; tds: number; count: number }>();
    for (const r of rows) {
      const s = sections.get(r.sectionCode) ?? { sectionCode: r.sectionCode, base: 0, tds: 0, count: 0 };
      s.base = r2(s.base + r.base); s.tds = r2(s.tds + r.tds); s.count++;
      sections.set(r.sectionCode, s);
    }
    return { rows, bySection: [...sections.values()].sort((a, b) => a.sectionCode.localeCompare(b.sectionCode)) };
  }

  async tdsList(u: AuthUser, ctx: WorkContext, q: TdsReportQuery) {
    const p = paging(q);
    const { rows, bySection } = await this.tds(u, ctx, q);
    return { ...listPage(rows.slice(p.skip, p.skip + p.take), rows.length, p), summary: { base: r2(rows.reduce((s, r) => s + r.base, 0)), tds: r2(rows.reduce((s, r) => s + r.tds, 0)), bySection } };
  }

  readonly tdsColumns: ExportColumn<TdsRow>[] = [
    { header: 'Date', field: 'docDate' }, { header: 'Document', field: 'docType', value: (r) => (r.docType === 'BILL' ? 'Vendor bill' : 'Payment') }, { header: 'Number', field: 'docNo' },
    { header: 'Vendor code', field: 'partyCode' }, { header: 'Vendor', field: 'partyName' }, { header: 'PAN', field: 'pan' }, { header: 'Section', field: 'sectionCode' },
    { header: 'Rate %', field: 'ratePct' }, { header: 'Base', field: 'base' }, { header: 'TDS', field: 'tds' },
  ];
}
