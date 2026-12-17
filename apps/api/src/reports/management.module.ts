import { BadRequestException, Controller, ForbiddenException, Get, Injectable, Module, Query } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { IsDateString, IsIn, IsOptional } from 'class-validator';
import { addBuckets, ageInDays, ApprovalFigure, Drill, DUE_SOON_DAYS, ManagementView, managementRows, monthFigures } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, Context, CurrentUser, RequirePerm, WorkContext } from '../common/auth';
import { exportList } from '../common/list-tools';
import { AccountsReportService } from '../accounts/reports.service';
import { ShortageService } from '../purchase/shortage.service';
import { hidesCost } from '../stores/opening-stock.service';
import { StockReportsService } from '../stores/stock-reports.module';
import { WipService } from '../stores/wip.service';

export class ManagementQuery {
  /** Every branch the user works in; left out: the working branch. */
  @IsOptional() @IsIn(['true', 'false']) allBranches?: string;
  /** The period of sales, collections and claims, inside the working year (default: the year up to today). */
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
  @IsOptional() @IsIn(['xlsx', 'pdf']) format?: string;
}

const num = (v: unknown) => Number(v ?? 0);
const r2 = (n: number) => Math.round(n * 100) / 100;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const DAY = 86_400_000;
const fail = (code: string, message: string, field: string) => new BadRequestException({ code, message, fieldErrors: [{ field, message }] });

/** Documents waiting for approval, by the list that shows them. Booked orders wait for their first authorisation. */
const APPROVALS: readonly { model: string; docType: string; label: string; path: string; where?: object; anyYear?: boolean }[] = [
  { model: 'quotation', docType: 'sal.quotation', label: 'Quotations', path: '/sales/quotations' }, { model: 'proforma', docType: 'sal.proforma', label: 'Proforma invoices', path: '/sales/proformas' },
  { model: 'order', docType: 'ord.order', label: 'Orders', path: '/orders', where: { status: 'B', draft: false, authBy: null } }, { model: 'prodOrder', docType: 'prd.order', label: 'Production orders', path: '/production/orders' },
  { model: 'indent', docType: 'pur.indent', label: 'Indents', path: '/purchase/indents' }, { model: 'purchaseOrder', docType: 'pur.po', label: 'Purchase orders', path: '/purchase/orders' },
  { model: 'grn', docType: 'sto.grn', label: 'Goods receipt notes', path: '/stores/grn' }, { model: 'qcInward', docType: 'qc.inward', label: 'QC inward', path: '/quality/inward' },
  { model: 'challan', docType: 'dis.challan', label: 'Dispatch challans', path: '/dispatch/challans' }, { model: 'invoice', docType: 'dis.invoice', label: 'Invoices', path: '/dispatch/invoices' },
  { model: 'receipt', docType: 'acc.receipt', label: 'Receipts', path: '/accounts/receipts' }, { model: 'chequeReturn', docType: 'acc.cheque_return', label: 'Cheque returns', path: '/accounts/cheque-returns' }, { model: 'payment', docType: 'acc.payment', label: 'Vendor payments', path: '/accounts/vendor-payments' },
  { model: 'vendorBill', docType: 'acc.vendor_bill', label: 'Vendor bills', path: '/accounts/vendor-bills' }, { model: 'note', docType: 'acc.note', label: 'Debit and credit notes', path: '/accounts/notes' },
  { model: 'accVoucher', docType: 'acc.journal', label: 'Journals', path: '/accounts/journals', where: { status: 'SB', sourceType: null } },
  { model: 'serviceRequest', docType: 'ser.service_request', label: 'Service requests', path: '/service/requests' }, { model: 'freeReplacement', docType: 'ser.free_replacement', label: 'Free replacements', path: '/service/free-replacements' },
  { model: 'salesReturn', docType: 'ser.sales_return', label: 'Sales returns', path: '/service/returns' },
];

/**
 * Management View (6e, /dashboard/management): the Owner's figures on one screen. Sales, collections and claims are of the
 * period; receivables, payables, stock, production and approvals are as they stand now. Figures come from the same
 * services and rules as the reports they open, so a tile and its report agree. Company or branch wide: a role that sees
 * only its own parties is refused. Stock and WIP values are left out for a role that hides the purchase rate.
 */
@Injectable()
export class ManagementService {
  constructor(private prisma: PrismaService, readonly audit: AuditService, private modules: ModuleRef) {}
  private svc<T>(type: new (...args: any[]) => T): T { return this.modules.get(type, { strict: false }); }

  async view(u: AuthUser, ctx: WorkContext, q: ManagementQuery): Promise<ManagementView> {
    if (u.ownPartiesOnly) throw new ForbiddenException({ code: 'OWN_PARTIES_ONLY', message: 'The Management View shows every customer; your role sees its own parties only' });
    const { tenantId } = u;
    const fy = await this.prisma.financialYear.findFirstOrThrow({ where: { tenantId, code: ctx.fyCode } });
    const [start, end, today] = [ymd(fy.startDate), ymd(fy.endDate), ymd(new Date())];
    const from = (q.from ?? start).slice(0, 10);
    const to = (q.to ?? (today < start || today > end ? end : today)).slice(0, 10);
    if (from < start || from > end) throw fail('DATE_OUTSIDE_YEAR', `The from date must be in the financial year ${fy.code}`, 'from');
    if (to < start || to > end) throw fail('DATE_OUTSIDE_YEAR', `The to date must be in the financial year ${fy.code}`, 'to');
    if (from > to) throw fail('INVALID_DATES', 'The from date is after the to date', 'from');
    const all = q.allBranches === 'true';
    const branches = all ? u.branches : u.branches.filter((b) => b.id === ctx.branchId);
    const ids = branches.map((b) => b.id);
    const drill = (path: string, permission: string, params: Record<string, string> = {}): Drill => ({ path: `${path}${Object.keys(params).length ? `?${new URLSearchParams(params)}` : ''}`, permission });
    const where = { tenantId, branchId: { in: ids } };
    const period = { ...where, fyCode: ctx.fyCode, docDate: { gte: new Date(from), lte: new Date(to) } };
    const posted = { ...period, status: 'AU' };

    const [invoices, credits, receipts, months, received] = await Promise.all([
      this.prisma.invoice.aggregate({ where: posted, _count: { _all: true }, _sum: { taxableTotal: true, nonTaxableTotal: true, taxTotal: true, invoiceTotal: true } }),
      this.prisma.note.aggregate({ where: { ...posted, kind: 'CREDIT' }, _sum: { basic: true, taxTotal: true, total: true } }),
      this.prisma.receipt.aggregate({ where: posted, _count: { _all: true }, _sum: { amount: true } }),
      this.prisma.$queryRaw<{ month: string; amount: unknown }[]>(Prisma.sql`
        SELECT to_char("doc_date", 'YYYY-MM') AS month, SUM("taxable_total" + "non_taxable_total") AS amount FROM "dis_invoice"
        WHERE "tenant_id" = ${tenantId}::uuid AND "branch_id" = ANY(${ids}::uuid[]) AND "fy_code" = ${ctx.fyCode} AND "status" = 'AU' AND "doc_date" BETWEEN ${from}::date AND ${to}::date GROUP BY 1
        UNION ALL
        SELECT to_char("doc_date", 'YYYY-MM'), -SUM("basic") FROM "acc_note"
        WHERE "tenant_id" = ${tenantId}::uuid AND "branch_id" = ANY(${ids}::uuid[]) AND "fy_code" = ${ctx.fyCode} AND "status" = 'AU' AND "kind" = 'CREDIT' AND "doc_date" BETWEEN ${from}::date AND ${to}::date GROUP BY 1`),
      this.prisma.$queryRaw<{ month: string; amount: unknown }[]>(Prisma.sql`
        SELECT to_char("doc_date", 'YYYY-MM') AS month, SUM("amount") AS amount FROM "acc_receipt"
        WHERE "tenant_id" = ${tenantId}::uuid AND "branch_id" = ANY(${ids}::uuid[]) AND "fy_code" = ${ctx.fyCode} AND "status" = 'AU' AND "doc_date" BETWEEN ${from}::date AND ${to}::date GROUP BY 1`),
    ]);

    // As it stands now, branch by branch, through the reports' own services.
    const soon = ymd(new Date(Date.parse(today) + DUE_SOON_DAYS * DAY));
    const owed: { outstanding: number; overdue: number; advance: number; buckets: Record<string, number> }[] = [];
    let buckets: { key: string; label: string }[] = [];
    const payables = { outstanding: 0, overdue: 0 };
    const stock = { value: 0, items: 0, short: 0, below: 0, wip: 0, wipLines: 0 };
    for (const b of branches) {
      const at: WorkContext = { ...ctx, branchId: b.id, branchCode: b.code };
      const [r, p, valuation, short, levels, wip] = await Promise.all([
        this.svc(AccountsReportService).receivables(u, at, {}), this.svc(AccountsReportService).receivables(u, at, {}, 'P'), this.svc(StockReportsService).valuationRows(u, at, {}),
        this.svc(ShortageService).rows(u, at, { source: 'SHORTAGE' }), this.svc(StockReportsService).minMaxRows(u, at, { status: 'BELOW_MIN' }), this.svc(WipService).rows(u, at, {}),
      ]);
      buckets = r.buckets;
      owed.push(...r.rows);
      for (const x of p.rows) { payables.outstanding += x.outstanding; payables.overdue += x.overdue; }
      stock.value += valuation.reduce((s, x) => s + (x.value ?? 0), 0);
      stock.items += valuation.length;
      stock.short += short.filter((x) => x.shortage > 0).length;
      stock.below += levels.length;
      stock.wip += wip.reduce((s, x) => s + (x.value ?? 0), 0);
      stock.wipLines += wip.length;
    }
    const dueSoon = await this.prisma.openItem.aggregate({ where: { ...where, side: 'P', status: 'OPEN', dueDate: { gte: new Date(today), lte: new Date(soon) } }, _sum: { amount: true, settledAmount: true } });

    const [making, jobCards, open, claims, replacements] = await Promise.all([
      this.prisma.prodOrder.aggregate({ where: { ...where, status: 'AU' }, _count: { _all: true }, _sum: { qty: true, completedQty: true } }),
      this.prisma.jobCard.count({ where: { ...where, status: 'AU' } }),
      this.prisma.serviceRequest.count({ where: { ...where, status: { in: ['SB', 'AS'] } } }),
      this.prisma.serviceRequest.count({ where: { ...period, warrantyStatus: 'IN_WARRANTY', status: { notIn: ['DR', 'RJ', 'CN'] } } }),
      this.prisma.freeReplacement.count({ where: { ...period, status: 'AU' } }),
    ]);
    const types = await this.approvals(where, drill);
    const sum = (f: 'outstanding' | 'overdue' | 'advance') => r2(owed.reduce((s, r) => s + r[f], 0));
    const cost = !hidesCost(u);
    const dates = { from, to };
    return {
      scope: { fyCode: fy.code, from, to, asOf: today, allBranches: all, branches: branches.map((b) => b.code) },
      sales: {
        net: r2(num(invoices._sum.taxableTotal) + num(invoices._sum.nonTaxableTotal) - num(credits._sum.basic)), tax: r2(num(invoices._sum.taxTotal) - num(credits._sum.taxTotal)), total: r2(num(invoices._sum.invoiceTotal) - num(credits._sum.total)),
        creditNotes: r2(num(credits._sum.basic)), invoices: invoices._count._all, drill: drill('/dispatch/invoices', 'dis.invoice.view', { status: 'AU', ...dates }),
      },
      collections: { amount: r2(num(receipts._sum.amount)), receipts: receipts._count._all, drill: drill('/accounts/receipts', 'acc.receipt.view', { status: 'AU', ...dates }) },
      months: monthFigures(from, to, months.map((m) => ({ month: m.month, amount: num(m.amount) })), received.map((m) => ({ month: m.month, amount: num(m.amount) }))),
      receivables: { outstanding: sum('outstanding'), overdue: sum('overdue'), advance: sum('advance'), buckets: addBuckets(buckets, owed), drill: drill('/accounts/receivables', 'acc.open_item.view') },
      payables: { outstanding: r2(payables.outstanding), overdue: r2(payables.overdue), dueSoon: r2(num(dueSoon._sum.amount) - num(dueSoon._sum.settledAmount)), drill: drill('/accounts/payables-ageing', 'acc.payable.view') },
      stock: { ...(cost ? { value: r2(stock.value) } : {}), items: stock.items, drill: drill('/stores/stock/valuation', 'sto.stock_report.view') },
      shortage: { items: stock.short, belowMinimum: stock.below, drill: drill('/purchase/shortage', 'pur.shortage.view') },
      production: { orders: making._count._all, pendingQty: Math.round((num(making._sum.qty) - num(making._sum.completedQty)) * 1e4) / 1e4, jobCards, drill: drill('/production/orders', 'prd.order.view', { status: 'AU' }) },
      wip: { ...(cost ? { value: r2(stock.wip) } : {}), lines: stock.wipLines, drill: drill('/stores/wip', 'sto.stock.view') },
      approvals: { total: types.reduce((s, t) => s + t.count, 0), types },
      service: { open, drill: drill('/service/requests', 'ser.service_request.view') },
      warranty: { claims, freeReplacements: replacements, drill: drill('/service/requests', 'ser.service_request.view', { warranty: 'IN_WARRANTY', ...dates }) },
    };
  }

  /** Every submitted document of the branches, any year, by type with the age of the oldest; types with none are left out. */
  private async approvals(where: object, drill: (path: string, permission: string, params?: Record<string, string>) => Drill): Promise<ApprovalFigure[]> {
    const models = this.prisma as unknown as Record<string, { aggregate(a: object): Promise<{ _count: { _all: number }; _min: { submittedAt: Date | null; createdAt: Date | null } }> }>;
    const now = new Date();
    const out = await Promise.all(APPROVALS.map(async (a): Promise<ApprovalFigure> => {
      const r = await models[a.model].aggregate({ where: { ...where, ...(a.where ?? { status: 'SB' }) }, _count: { _all: true }, _min: { submittedAt: true, createdAt: true } });
      const since = r._min.submittedAt ?? r._min.createdAt;
      return { docType: a.docType, label: a.label, count: r._count._all, oldestDays: since ? ageInDays(since, now) : 0, drill: drill(a.path, `${a.docType}.view`, { status: a.model === 'order' ? 'B' : 'SB' }) };
    }));
    return out.filter((t) => t.count > 0).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  }
}

@ApiTags('reports')
@Controller('reports/management')
export class ManagementController {
  constructor(private svc: ManagementService) {}
  /** ?allBranches=true&from=&to= (the working branch and year by default). */
  @Get() @RequirePerm('rpt.management.view') view(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: ManagementQuery) { return this.svc.view(u, ctx, q); }
  /** The same figures as a list, .xlsx or ?format=pdf. Audited EXPORT. */
  @Get('export') @RequirePerm('rpt.management.export')
  export(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: ManagementQuery) {
    return exportList(this.svc.audit, u, 'management-view', [{ header: 'Section', field: 'section' }, { header: 'Figure', field: 'figure' }, { header: 'Value', field: 'value', money: (r: { money?: boolean }) => !!r.money }], async () => managementRows(await this.svc.view(u, ctx, q)), q);
  }
}

/** ReportingModule (04, rpt_): the Management View. It reads through the modules that own the data and stores nothing. */
@Module({ providers: [ManagementService], controllers: [ManagementController] })
export class ReportingModule {}
