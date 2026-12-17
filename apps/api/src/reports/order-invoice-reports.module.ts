import { BadRequestException, Controller, Get, Injectable, Module, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { IsDateString, IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';
import {
  daysLate, groupRows, industryOf, INVOICE_REPORT_VIEW_KEYS, INVOICE_REPORT_VIEWS, INVOICE_TYPES, InvoiceReportView, InvoiceType, ORDER_REPORT_VIEW_KEYS, ORDER_REPORT_VIEWS, ORDER_STATUSES, ORDER_TYPES, OrderReportView,
  OrderStatus, pendingLine, PO_STATUS_LABEL, PROD_STATUS_LABEL, regionOf, ReportColumn, reportTotals, round,
} from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, Context, CurrentUser, RequirePerm, WorkContext } from '../common/auth';
import { listPage, ListQuery, paging } from '../common/list';
import { ExportColumn, exportList } from '../common/list-tools';
import { partyScope, scopeUserIds } from '../common/sales-scope';
import { PENDING_STATUSES, yearScope } from '../common/year-scope';
import { StockLedgerService } from '../stores/stock-ledger.service';
import { StoresModule } from '../stores/stores.module';

class PeriodQuery extends ListQuery {
  /** One month (YYYY-MM), or from and to. */
  @IsOptional() @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'month: as 2026-08' }) month?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
  @IsOptional() @IsUUID() partyId?: string;
  @IsOptional() @IsString() @MaxLength(80) region?: string;
  /** Every branch the user works in, instead of the working branch. */
  @IsOptional() @IsIn(['true', 'false']) allBranches?: string;
  @IsOptional() @IsIn(['xlsx', 'pdf']) format?: string;
}
export class OrderReportQuery extends PeriodQuery {
  @IsOptional() @IsIn(ORDER_REPORT_VIEW_KEYS) view?: OrderReportView;
  @IsOptional() @IsIn(Object.keys(ORDER_STATUSES)) status?: string;
  /** The lines of one item (the list behind a figure of Stock against orders). */
  @IsOptional() @IsUUID() itemId?: string;
}
export class InvoiceReportQuery extends PeriodQuery {
  @IsOptional() @IsIn(INVOICE_REPORT_VIEW_KEYS) view?: InvoiceReportView;
  @IsOptional() @IsString() @MaxLength(80) industry?: string;
}

/** A row of a view: its columns, the document it opens (link) or the view and filters behind its figures (drill). */
interface Row { id: string; branch?: string; link?: { path: string; permission: string }; drill?: Record<string, string>; [field: string]: unknown }
type OrderFilter = Omit<OrderReportQuery, 'view'> & { industry?: string };

const num = (v: unknown) => Number(v ?? 0);
const ymd = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const r2 = (n: number) => round(n, 2);
const r4 = (n: number) => round(n, 4);
const PARTY = { select: { id: true, code: true, name: true, region: { select: { name: true } }, industry: { select: { name: true } }, city: { select: { name: true } }, state: { select: { name: true } } } } as const;
const orderType = (t: string) => (ORDER_TYPES as Record<string, { name: string }>)[t]?.name ?? t;
const labelled = (labels: object, docs: { docNo: string; status: string }[]) => docs.map((d) => `${d.docNo} (${(labels as Record<string, string>)[d.status] ?? d.status})`).join(', ');

/**
 * Order Report and Invoice Report (Phase 6, 08_PAGE_GUIDE; keys rpt.order and rpt.invoice): one page each, with views. They
 * read orders and invoices and store nothing. Rows are of the company, the working branch (or every branch of the user) and
 * the working year; a role that sees its own parties only sees those. Orders still to deliver also come from closed years
 * (yearScope), as on the Orders list. The views, their columns and their math are in @erp/shared.
 */
@Injectable()
export class OrderInvoiceReportService {
  constructor(private prisma: PrismaService, readonly audit: AuditService, private stock: StockLedgerService) {}

  private async scope(u: AuthUser, ctx: WorkContext, q: PeriodQuery) {
    let from = q.from?.slice(0, 10);
    let to = q.to?.slice(0, 10);
    if (from && to && from > to) throw new BadRequestException({ code: 'INVALID_DATES', message: 'The from date is after the to date', fieldErrors: [{ field: 'from', message: 'After the to date' }] });
    if (q.month) {
      const [y, m] = q.month.split('-').map(Number);
      from = `${q.month}-01`;
      to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    }
    const branches = q.allBranches === 'true' ? u.branches : u.branches.filter((b) => b.id === ctx.branchId);
    return {
      branchIds: branches.map((b) => b.id), branchCode: (id: string) => branches.find((b) => b.id === id)?.code ?? '',
      dates: from || to ? { docDate: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to) } : {}) } } : {},
      party: partyScope(await scopeUserIds(this.prisma, u)),
    };
  }

  /** The orders of a report, each with what its lines have on issued invoices and what is left. */
  private async orders(u: AuthUser, ctx: WorkContext, q: OrderFilter, pending: boolean) {
    const s = await this.scope(u, ctx, q);
    const text = q.q?.trim();
    const like = { contains: text, mode: 'insensitive' } as const;
    const where: Prisma.OrderWhereInput = {
      tenantId: u.tenantId, branchId: { in: s.branchIds }, isActive: true, draft: false, party: s.party, ...s.dates, ...(q.partyId ? { partyId: q.partyId } : {}), ...(q.itemId ? { lines: { some: { itemId: q.itemId } } } : {}),
      ...(pending ? yearScope(ctx, PENDING_STATUSES.order) : { fyCode: ctx.fyCode }),
      status: pending ? { in: PENDING_STATUSES.order.filter((x) => !q.status || x === q.status) } : q.status ?? { notIn: ['X', 'D'] },
      ...(text ? { OR: [{ docNo: like }, { poNo: like }, { party: { name: like } }, { party: { code: like } }, { lines: { some: { item: { OR: [{ code: like }, { name: like }] } } } }] } : {}),
    };
    const [orders, invoiced] = await Promise.all([
      this.prisma.order.findMany({
        where, orderBy: [{ docDate: 'desc' }, { docNo: 'desc' }],
        select: {
          id: true, branchId: true, docNo: true, docDate: true, deliveryDate: true, poNo: true, orderType: true, status: true, totalQty: true, taxableTotal: true, nonTaxableTotal: true, grandTotal: true, confirmedAmount: true,
          party: PARTY, orderBy: { select: { fullName: true } }, invoiceClearance: { select: { status: true } }, invoices: { where: { status: 'AU' }, select: { docNo: true }, orderBy: { docDate: 'asc' } },
          lines: { orderBy: { seq: 'asc' }, select: { id: true, itemId: true, qty: true, amount: true, item: { select: { code: true, name: true } }, uom: { select: { code: true } } } },
        },
      }),
      this.prisma.invoiceLine.groupBy({ by: ['orderLineId'], where: { tenantId: u.tenantId, doc: { status: 'AU', order: where } }, _sum: { qty: true, amount: true } }),
    ]);
    const done = new Map(invoiced.map((i) => [i.orderLineId, { qty: num(i._sum.qty), amount: num(i._sum.amount) }]));
    const today = ymd(new Date())!;
    const rows = orders.filter((o) => (!q.region || regionOf(o.party) === q.region) && (!q.industry || industryOf(o.party) === q.industry)).map((o) => {
      const lines = o.lines.filter((l) => !q.itemId || l.itemId === q.itemId).map((l) => {
        const of = { qty: num(l.qty), amount: num(l.amount), invoicedQty: done.get(l.id)?.qty ?? 0 };
        return { id: l.id, itemId: l.itemId, itemCode: l.item.code, item: l.item.name, uom: l.uom.code, ...of, ...pendingLine(of) };
      });
      const deliveryDate = ymd(o.deliveryDate);
      // An executed or cancelled order has nothing in hand, whatever its lines say.
      const open = (PENDING_STATUSES.order as readonly string[]).includes(o.status);
      return {
        lines, clearance: o.invoiceClearance?.status ?? null, partyId: o.party.id,
        head: {
          id: o.id, branch: s.branchCode(o.branchId), docNo: o.docNo, docDate: ymd(o.docDate)!, month: ymd(o.docDate)!.slice(0, 7), party: o.party.name, region: regionOf(o.party), industry: industryOf(o.party), poNo: o.poNo, orderType: orderType(o.orderType),
          statusLabel: ORDER_STATUSES[o.status as OrderStatus] ?? o.status, deliveryDate, marketing: o.orderBy?.fullName ?? '', link: { path: `/orders/${o.id}`, permission: 'ord.order.view' },
        },
        sums: {
          qty: num(o.totalQty), value: r2(num(o.taxableTotal) + num(o.nonTaxableTotal)), total: num(o.grandTotal), confirmed: num(o.confirmedAmount), invoiced: r2(o.lines.reduce((t, l) => t + (done.get(l.id)?.amount ?? 0), 0)),
          pendingQty: open ? r4(lines.reduce((t, l) => t + l.pendingQty, 0)) : 0, pendingValue: open ? r2(lines.reduce((t, l) => t + l.pendingValue, 0)) : 0,
        },
        daysLate: daysLate(deliveryDate, today), invoiceNos: o.invoices.map((i) => i.docNo).join(', '),
      };
    });
    return { branchIds: s.branchIds, orders: pending ? rows.filter((o) => o.sums.pendingQty > 0) : rows };
  }

  // ---------------------------------------------------------------- order report

  async orderRows(u: AuthUser, ctx: WorkContext, q: OrderReportQuery): Promise<Row[]> {
    const view = q.view ?? 'booking';
    const { orders, branchIds } = await this.orders(u, ctx, q, ORDER_REPORT_VIEWS[view].pending);
    const flat = orders.map((o) => ({ ...o.head, ...o.sums, daysLate: o.daysLate, invoiceNos: o.invoiceNos }));
    const open = orders.flatMap((o) => o.lines.filter((l) => l.pendingQty > 0).map((l) => ({ o, l })));
    const SUMS = ['qty', 'value', 'total', 'confirmed', 'invoiced', 'pendingValue'];
    switch (view) {
      case 'booking': case 'in-hand': return flat;
      case 'month': return groupRows(flat, (r) => r.month, 'orders', SUMS).map((g) => ({ ...g, id: g.key, month: g.key, drill: { view: 'booking', month: g.key } }));
      case 'region': return groupRows(flat, (r) => r.region, 'orders', SUMS).map((g) => ({ ...g, id: g.key, region: g.key, drill: { view: 'booking', region: g.key } }));
      case 'summary': {
        const parties = [...new Set(orders.map((o) => o.partyId))];
        return parties.map((id) => {
          const of = orders.filter((o) => o.partyId === id);
          const lines = open.filter((x) => x.o.partyId === id);
          const due = of.map((o) => o.head.deliveryDate).filter((d): d is string => !!d).sort();
          return {
            id, party: of[0].head.party, region: of[0].head.region, orders: of.length, lines: lines.length, late: lines.filter((x) => x.o.daysLate > 0).length, pendingQty: r4(of.reduce((t, o) => t + o.sums.pendingQty, 0)),
            pendingValue: r2(of.reduce((t, o) => t + o.sums.pendingValue, 0)), deliveryDate: due[0] ?? null, drill: { view: 'in-hand', partyId: id },
          };
        }).sort((a, b) => b.pendingValue - a.pendingValue || a.party.localeCompare(b.party));
      }
      case 'lines': return open.map(({ o, l }) => ({ ...o.head, ...l }));
      case 'stock': return this.stockRows(u, branchIds, open.map((x) => ({ orderId: x.o.head.id, ...x.l })));
      case 'bom-po': return this.bomRows(u, open.map(({ o, l }) => ({ ...o.head, ...l, orderId: o.head.id })));
    }
  }

  /** Each item still to deliver: what the orders need, the usable stock of the branches, what is blocked and what is short. */
  private async stockRows(u: AuthUser, branchIds: string[], lines: { orderId: string; itemId: string; itemCode: string; item: string; uom: string; pendingQty: number }[]): Promise<Row[]> {
    const have = new Map<string, number>();
    for (const b of branchIds) for (const x of await this.stock.balances(u.tenantId, b)) if (x.usable) have.set(x.itemId, r4((have.get(x.itemId) ?? 0) + num(x.qty)));
    const blocks = await this.prisma.stockBlock.groupBy({ by: ['itemId'], where: { tenantId: u.tenantId, status: 'ACTIVE', order: { branchId: { in: branchIds } } }, _sum: { qty: true } });
    return [...new Set(lines.map((l) => l.itemId))].map((id) => {
      const of = lines.filter((l) => l.itemId === id);
      const pendingQty = r4(of.reduce((t, l) => t + l.pendingQty, 0));
      const stockQty = have.get(id) ?? 0;
      return {
        id, itemCode: of[0].itemCode, item: of[0].item, uom: of[0].uom, orders: new Set(of.map((l) => l.orderId)).size, pendingQty, stockQty, blockedQty: num(blocks.find((b) => b.itemId === id)?._sum.qty),
        shortQty: Math.max(0, r4(pendingQty - stockQty)), drill: { view: 'lines', itemId: id },
      };
    }).sort((a, b) => b.shortQty - a.shortQty || a.itemCode.localeCompare(b.itemCode));
  }

  /** Each pending line with its BOM, its production orders and the purchase orders made for the order. */
  private async bomRows(u: AuthUser, lines: (Row & { orderId: string; itemId: string })[]): Promise<Row[]> {
    const of = { tenantId: u.tenantId, orderId: { in: [...new Set(lines.map((l) => l.orderId))] } };
    const [boms, masters, made, pos] = await Promise.all([
      this.prisma.orderBom.findMany({ where: of, select: { orderId: true, lines: { select: { productItemId: true } } } }),
      this.prisma.bom.findMany({ where: { tenantId: u.tenantId, status: 'AU', itemId: { in: [...new Set(lines.map((l) => l.itemId))] } }, select: { itemId: true } }),
      this.prisma.prodOrder.findMany({ where: { ...of, status: { not: 'CN' } }, select: { orderId: true, itemId: true, docNo: true, status: true, plannedEnd: true }, orderBy: { docNo: 'asc' } }),
      this.prisma.purchaseOrder.findMany({ where: { ...of, status: { not: 'CN' } }, select: { orderId: true, docNo: true, status: true }, orderBy: { docNo: 'asc' } }),
    ]);
    return lines.map((l) => {
      const parts = boms.find((b) => b.orderId === l.orderId)?.lines.filter((x) => x.productItemId === l.itemId).length ?? 0;
      const prod = made.filter((p) => p.orderId === l.orderId && p.itemId === l.itemId);
      return {
        ...l, bom: parts ? `Order BOM, ${parts} part(s)` : masters.some((m) => m.itemId === l.itemId) ? 'Master BOM only' : 'No BOM', prodOrders: labelled(PROD_STATUS_LABEL, prod),
        purchaseOrders: labelled(PO_STATUS_LABEL, pos.filter((p) => p.orderId === l.orderId)), plannedEnd: prod.map((p) => ymd(p.plannedEnd)).filter(Boolean).sort().at(-1) ?? null,
      };
    });
  }

  // ---------------------------------------------------------------- invoice report

  async invoiceRows(u: AuthUser, ctx: WorkContext, q: InvoiceReportQuery): Promise<Row[]> {
    const view = q.view ?? 'list';
    if (view === 'pending') {
      const { orders } = await this.orders(u, ctx, q as OrderFilter, true);
      return orders.map((o) => ({ ...o.head, pendingQty: o.sums.pendingQty, pendingValue: o.sums.pendingValue, clearance: o.clearance === 'RELEASED' ? 'Released' : o.clearance ? 'Waiting for release' : 'Not asked yet' }));
    }
    const s = await this.scope(u, ctx, q);
    const text = q.q?.trim();
    const like = { contains: text, mode: 'insensitive' } as const;
    const found = await this.prisma.invoice.findMany({
      where: {
        tenantId: u.tenantId, branchId: { in: s.branchIds }, fyCode: ctx.fyCode, status: 'AU', party: s.party, ...s.dates, ...(q.partyId ? { partyId: q.partyId } : {}),
        ...(text ? { OR: [{ docNo: like }, { order: { docNo: like } }, { party: { name: like } }, { party: { code: like } }, { lines: { some: { item: { OR: [{ code: like }, { name: like }] } } } }] } : {}),
      },
      orderBy: [{ docDate: 'desc' }, { docNo: 'desc' }],
      select: {
        id: true, branchId: true, docNo: true, docDate: true, invoiceType: true, totalQty: true, taxableTotal: true, nonTaxableTotal: true, taxTotal: true, invoiceTotal: true, transporterName: true, vehicleNo: true, lrNo: true, lrDate: true, ewayNo: true, ewayValidUntil: true,
        shipToAddress: true, party: PARTY, shipTo: { select: { name: true } }, challan: { select: { docNo: true } }, order: { select: { id: true, docNo: true, orderType: true, orderBy: { select: { fullName: true } } } },
      },
    });
    const list = found.filter((i) => (!q.region || regionOf(i.party) === q.region) && (!q.industry || industryOf(i.party) === q.industry)).map((i) => ({
      id: i.id, branch: s.branchCode(i.branchId), docNo: i.docNo, docDate: ymd(i.docDate), party: i.party.name, city: i.party.city?.name ?? '', region: regionOf(i.party), industry: industryOf(i.party), typeLabel: INVOICE_TYPES[i.invoiceType as InvoiceType]?.name ?? i.invoiceType,
      orderId: i.order.id, orderNo: i.order.docNo, orderType: orderType(i.order.orderType), marketing: i.order.orderBy?.fullName ?? '', qty: num(i.totalQty), value: r2(num(i.taxableTotal) + num(i.nonTaxableTotal)), tax: num(i.taxTotal), total: num(i.invoiceTotal),
      shipTo: i.shipTo?.name ?? i.shipToAddress ?? i.party.name, challanNo: i.challan?.docNo ?? '', transporter: i.transporterName, vehicleNo: i.vehicleNo, lrNo: i.lrNo, lrDate: ymd(i.lrDate), ewayNo: i.ewayNo, ewayValid: ymd(i.ewayValidUntil),
      link: { path: `/dispatch/invoices/${i.id}`, permission: 'dis.invoice.view' },
    }));
    const SUMS = ['qty', 'value', 'tax', 'total'];
    switch (view) {
      case 'industry': return groupRows(list, (r) => r.industry, 'invoices', SUMS).map((g) => ({ ...g, id: g.key, industry: g.key, drill: { view: 'list', industry: g.key } }));
      case 'region': return groupRows(list, (r) => r.region, 'invoices', SUMS).map((g) => ({ ...g, id: g.key, region: g.key, drill: { view: 'list', region: g.key } }));
      case 'production': {
        const tenantId = u.tenantId;
        const [lines, made] = await Promise.all([
          this.prisma.invoiceLine.findMany({ where: { tenantId, docId: { in: list.map((i) => i.id) } }, orderBy: { seq: 'asc' }, select: { id: true, docId: true, itemId: true, qty: true, item: { select: { code: true, name: true } } } }),
          this.prisma.prodOrder.findMany({ where: { tenantId, orderId: { in: [...new Set(list.map((i) => i.orderId))] }, status: { not: 'CN' } }, select: { orderId: true, itemId: true, docNo: true, completedQty: true }, orderBy: { docNo: 'asc' } }),
        ]);
        return list.flatMap((i) => lines.filter((l) => l.docId === i.id).map((l) => {
          const of = made.filter((p) => p.orderId === i.orderId && p.itemId === l.itemId);
          return { ...i, id: l.id, itemCode: l.item.code, item: l.item.name, qty: num(l.qty), prodOrders: of.map((p) => p.docNo).join(', '), madeQty: r4(of.reduce((t, p) => t + num(p.completedQty), 0)) };
        }));
      }
      default: return list;
    }
  }

  // ---------------------------------------------------------------- what the page and the export get

  /** A page of rows, the totals of all of them, and the regions and industries of the customers to filter by. */
  async page(u: AuthUser, q: PeriodQuery, view: string, columns: readonly ReportColumn[], rows: Row[]) {
    const p = paging(q, 50);
    const parties = await this.prisma.party.findMany({
      where: { tenantId: u.tenantId, isActive: true, type: { in: ['CUSTOMER', 'BOTH'] }, ...partyScope(await scopeUserIds(this.prisma, u)) }, distinct: ['regionId', 'industryId', 'stateId'],
      select: { region: { select: { name: true } }, industry: { select: { name: true } }, state: { select: { name: true } } },
    });
    const names = (of: string[]) => [...new Set(of)].sort((a, b) => a.localeCompare(b));
    return { ...listPage(rows.slice(p.skip, p.skip + p.take), rows.length, p), summary: { view, totals: reportTotals(columns, rows), regions: names(parties.map(regionOf)), industries: names(parties.map(industryOf)) } };
  }

  export(u: AuthUser, q: PeriodQuery, name: string, columns: readonly ReportColumn[], rows: Row[]) {
    const cols: ExportColumn<Row>[] = [...(q.allBranches === 'true' && rows.some((r) => r.branch) ? [{ header: 'Branch', field: 'branch' }] : []), ...columns.map((x) => ({ header: x.header, field: x.field, money: x.kind === 'money' }))];
    const total: Row = { id: 'total', ...reportTotals(columns, rows), [cols[0].field]: 'Total' };
    return exportList<Row>(this.audit, u, name, cols, async () => (rows.length ? [...rows, total] : rows), q);
  }
}

@ApiTags('reports')
@Controller('reports/orders')
export class OrderReportController {
  constructor(private svc: OrderInvoiceReportService) {}
  /** The Order Report: ?view= booking, month, region, in-hand, summary, lines, stock or bom-po; filters month, from, to, region, partyId, status, itemId, allBranches and q. */
  @Get() @RequirePerm('rpt.order.view')
  async view(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: OrderReportQuery) {
    const v = q.view ?? 'booking';
    return this.svc.page(u, q, v, ORDER_REPORT_VIEWS[v].columns, await this.svc.orderRows(u, ctx, q));
  }
  /** The same view with a Total row, .xlsx or ?format=pdf. Audited EXPORT. */
  @Get('export') @RequirePerm('rpt.order.export')
  async export(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: OrderReportQuery) {
    const v = q.view ?? 'booking';
    return this.svc.export(u, q, `order-report-${v}`, ORDER_REPORT_VIEWS[v].columns, await this.svc.orderRows(u, ctx, q));
  }
}

@ApiTags('reports')
@Controller('reports/invoices')
export class InvoiceReportController {
  constructor(private svc: OrderInvoiceReportService) {}
  /** The Invoice Report: ?view= list, industry, region, dispatch, pending or production; filters month, from, to, region, industry, partyId, allBranches and q. */
  @Get() @RequirePerm('rpt.invoice.view')
  async view(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: InvoiceReportQuery) {
    const v = q.view ?? 'list';
    return this.svc.page(u, q, v, INVOICE_REPORT_VIEWS[v].columns, await this.svc.invoiceRows(u, ctx, q));
  }
  /** The same view with a Total row, .xlsx or ?format=pdf. Audited EXPORT. */
  @Get('export') @RequirePerm('rpt.invoice.export')
  async export(@CurrentUser() u: AuthUser, @Context() ctx: WorkContext, @Query() q: InvoiceReportQuery) {
    const v = q.view ?? 'list';
    return this.svc.export(u, q, `invoice-report-${v}`, INVOICE_REPORT_VIEWS[v].columns, await this.svc.invoiceRows(u, ctx, q));
  }
}

/** The Order Report and the Invoice Report. They read orders, invoices and the stock ledger, and store nothing. */
@Module({ imports: [StoresModule], providers: [OrderInvoiceReportService], controllers: [OrderReportController, InvoiceReportController] })
export class OrderInvoiceReportsModule {}
