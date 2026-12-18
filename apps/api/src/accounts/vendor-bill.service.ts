import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  CUSTOMER_GRN_VOUCHERS,
  ACC_DOC_STATUS_LABEL, ACC_VOUCHER, AccDocStatus, billLineKindRefusal, billLineTax, billLineTaxRefusal, billMatchStatus, billVoucherLines, DEFAULT_SETTINGS, dueDateFor, expenseLedgerRefusal,
  MATCH_OVERRIDE_RULE, MATCH_STATUSES, MatchLineInput, MatchStatus, matchLine, matchRefusal, normalBillNo, roundOffRefusal, TenantSettings, threeWayMatch, VENDOR_BILL_DOC, VENDOR_BILL_KINDS,
  VENDOR_PARTY_TYPES, VendorBillKind, vendorBillKind, vendorBillTotals,
} from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { listPage, paging } from '../common/list';
import { ExportColumn } from '../common/list-tools';
import { NumberingService } from '../numbering/numbering.service';
import { ApprovalService } from '../workflow/approval.service';
import { MasterApprovalService } from '../masters/master-approval';
import { hsnRateOn, lineTaxCategory } from '../masters/gst-rates';
import { day, fail, num, PostingService, ymd } from './posting.service';
import { refuseStatus, runFlow, FlowAction } from './doc-flow';
import { TdsService } from './tds.service';
import type { BillableQuery, VendorBillDto, VendorBillLineDto, VendorBillListQuery } from './payables.dto';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
const DOC = VENDOR_BILL_DOC.docType;
const r2 = (n: number) => Math.round(n * 100) / 100;
const r4 = (n: number) => Math.round(n * 10000) / 10000;
/** Role Master hidden field: the rates of a bill (the amounts stay). */
const RATE_FIELD = 'purchase_rate';
const RATE_KEYS = ['rate', 'netRate', 'poRate', 'grnRate', 'maxRate'] as const;

export async function tenantSettings(db: Db, tenantId: string): Promise<TenantSettings> {
  const t = await db.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } });
  return { ...DEFAULT_SETTINGS, ...(t.settings as Partial<TenantSettings>) };
}

const GRN_LINE_INCLUDE = {
  doc: { select: { id: true, docNo: true, docDate: true, vendorId: true, branchId: true, status: true, currencyRate: true, poId: true } },
  poLine: { select: { id: true, docId: true, netRate: true, qty: true, doc: { select: { id: true, docNo: true, currencyRate: true, paymentTerm: { select: { days: true } } } } } },
  item: { select: { id: true, code: true, name: true, uomId: true, hsnId: true, taxCategory: true } },
  uom: { select: { id: true, code: true } },
} as const;
type GrnLineRow = Prisma.GrnLineGetPayload<{ include: typeof GRN_LINE_INCLUDE }>;

/**
 * Vendor Bill (12 Accounts 5; 08 G: "Shows the three-way match ... Checked By then Auth By"). The vendor's invoice is
 * booked against GRN lines of the vendor (of a PO or a GRN) and matched three ways: the quantity may not pass what QC
 * accepted (plus the quantity tolerance, Settings) less what other live bills charge, the rate may not pass the PO's
 * net rate (or the GRN's) plus the rate tolerance. A mismatch is a hard stop at submit and approval; only
 * acc.vendor_bill.override (Admin) passes it with a reason, written to sys_override_log. The vendor's invoice number
 * is unique per vendor and year (bills not cancelled; also a database index). Line tax goes through the shared
 * line-tax rule with the HSN's slab on the bill date and the tax category; TDS from the vendor's section (or the one
 * chosen) in force on the bill date. The last approval numbers it (PB series), posts Dr purchase and input GST, Cr
 * vendor (net of TDS) and TDS payable, makes the payable open item and fills the GRN lines' billed quantity. Cancel
 * reverses it while nothing settles it. Branch and year scope; rowVersion; audited in the transaction.
 */
@Injectable()
export class VendorBillService {
  constructor(
    private prisma: PrismaService, private audit: AuditService, private numbering: NumberingService, private approvals: ApprovalService,
    private masters: MasterApprovalService, private posting: PostingService, private tds: TdsService,
  ) {}

  private where(u: AuthUser, ctx: WorkContext, extra: Prisma.VendorBillWhereInput = {}): Prisma.VendorBillWhereInput {
    return { tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, ...extra };
  }

  /** Removes the rates (not the amounts) for a role hiding purchase_rate. */
  private hideRates<T>(u: AuthUser, v: T): T {
    if (!u.hiddenFields.includes(RATE_FIELD)) return v;
    const walk = (x: unknown): unknown => {
      if (Array.isArray(x)) return x.map(walk);
      if (x && typeof x === 'object' && Object.getPrototypeOf(x) === Object.prototype) {
        return Object.fromEntries(Object.entries(x as Record<string, unknown>).filter(([k]) => !(RATE_KEYS as readonly string[]).includes(k)).map(([k, val]) => [k, walk(val)]));
      }
      return x;
    };
    return walk(v) as T;
  }

  private readonly listInclude = {
    vendor: { select: { id: true, code: true, name: true } }, po: { select: { id: true, docNo: true } }, grn: { select: { id: true, docNo: true } },
  } as const;

  private listWhere(u: AuthUser, ctx: WorkContext, q: VendorBillListQuery) {
    const text = q.q?.trim();
    return this.where(u, ctx, {
      ...(q.status ? { status: q.status } : {}), ...(q.kind ? { kind: q.kind } : {}), ...(q.vendorId ? { vendorId: q.vendorId } : {}), ...(q.matchStatus ? { matchStatus: q.matchStatus } : {}),
      ...(q.from || q.to ? { docDate: { ...(q.from ? { gte: day(q.from) } : {}), ...(q.to ? { lte: day(q.to) } : {}) } } : {}),
      ...(text ? { OR: [{ docNo: { contains: text, mode: 'insensitive' } }, { billNo: { contains: text, mode: 'insensitive' } }, { vendor: { name: { contains: text, mode: 'insensitive' } } }] } : {}),
    });
  }

  async list(u: AuthUser, ctx: WorkContext, q: VendorBillListQuery) {
    const p = paging(q);
    const where = this.listWhere(u, ctx, q);
    const [items, total, sum] = await Promise.all([
      this.prisma.vendorBill.findMany({ where, include: this.listInclude, orderBy: [{ docDate: 'desc' }, { createdAt: 'desc' }], take: p.take, skip: p.skip }),
      this.prisma.vendorBill.count({ where }),
      this.prisma.vendorBill.aggregate({ where, _sum: { billTotal: true, tdsAmount: true, netPayable: true } }),
    ]);
    return { ...listPage(items, total, p), summary: { billTotal: num(sum._sum.billTotal).toFixed(2), tdsAmount: num(sum._sum.tdsAmount).toFixed(2), netPayable: num(sum._sum.netPayable).toFixed(2) } };
  }

  readonly exportColumns: ExportColumn<Record<string, any>>[] = [
    { header: 'Number', field: 'docNo' }, { header: 'Date', field: 'docDate' }, { header: 'Status', field: 'status', value: (r) => ACC_DOC_STATUS_LABEL[r.status as AccDocStatus] ?? r.status },
    { header: 'Kind', field: 'kind', value: (r) => VENDOR_BILL_KINDS[r.kind as VendorBillKind] ?? r.kind },
    { header: 'Vendor', field: 'vendor', value: (r) => r.vendor?.name }, { header: 'Vendor bill no', field: 'billNo' }, { header: 'Bill date', field: 'billDate' }, { header: 'Due', field: 'dueDate' },
    { header: 'PO', field: 'po', value: (r) => r.po?.docNo ?? '' }, { header: 'GRN', field: 'grn', value: (r) => r.grn?.docNo ?? '' },
    { header: 'Match', field: 'matchStatus', value: (r) => MATCH_STATUSES[r.matchStatus as MatchStatus] ?? r.matchStatus },
    { header: 'Basic', field: 'basic' }, { header: 'Tax', field: 'taxTotal' }, { header: 'Bill total', field: 'billTotal' }, { header: 'TDS', field: 'tdsAmount' }, { header: 'Net payable', field: 'netPayable' },
  ];
  async exportRows(u: AuthUser, ctx: WorkContext, q: VendorBillListQuery, take: number) {
    return this.prisma.vendorBill.findMany({ where: this.listWhere(u, ctx, q), include: this.listInclude, orderBy: [{ docDate: 'desc' }, { createdAt: 'desc' }], take });
  }

  async load(db: Db, u: AuthUser, ctx: WorkContext, id: string) {
    const row = await db.vendorBill.findFirst({ where: { id, ...this.where(u, ctx) } });
    if (!row) throw new NotFoundException('Vendor bill not found');
    return row;
  }

  async get(u: AuthUser, ctx: WorkContext, id: string, db: Db = this.prisma) {
    await this.load(db, u, ctx, id);
    const row = await db.vendorBill.findFirstOrThrow({
      where: { id, ...this.where(u, ctx) },
      include: {
        ...this.listInclude, tdsSection: { select: { id: true, code: true, name: true } },
        lines: { orderBy: { seq: 'asc' }, include: { item: { select: { code: true, name: true } }, uom: { select: { code: true } }, hsn: { select: { code: true } }, ledger: { select: { id: true, code: true, name: true } }, grnLine: { select: { id: true, qcAcceptedQty: true, billedQty: true, doc: { select: { docNo: true } } } }, poLine: { select: { doc: { select: { docNo: true } } } } } },
      },
    });
    const s = await tenantSettings(db, u.tenantId);
    const tol = { qtyPct: s.billQtyTolerancePct, ratePct: s.billRateTolerancePct };
    const lines = row.lines.map((l) => {
      // An expense line has nothing to match (no GRN, no PO).
      if (!l.grnLine) return { ...l, grnNo: null, poNo: null, maxQty: null, maxRate: null, matchReasons: [] as string[] };
      const m = matchLine({ acceptedQty: num(l.acceptedQty), billedElsewhere: num(l.billedElsewhere), poRate: l.poRate === null ? null : num(l.poRate), grnRate: num(l.poRate ?? l.netRate), qty: num(l.qty), rate: num(l.netRate) }, tol);
      return { ...l, grnNo: l.grnLine.doc.docNo, poNo: l.poLine?.doc.docNo ?? null, maxQty: m.maxQty, maxRate: m.maxRate, matchReasons: m.reasons };
    });
    const [openItem, postings, override] = await Promise.all([
      db.openItem.findFirst({ where: { tenantId: u.tenantId, docType: DOC, docId: id }, include: { allocations: { where: { status: 'ACTIVE' }, include: { payment: { select: { id: true, docNo: true, docDate: true } }, note: { select: { id: true, docNo: true, docDate: true } } } } } }),
      row.voucherId ? db.ledgerEntry.findMany({ where: { tenantId: u.tenantId, voucherId: row.voucherId }, orderBy: { seq: 'asc' }, include: { ledger: { select: { code: true, name: true } } } }) : Promise.resolve([]),
      db.overrideLog.findFirst({ where: { tenantId: u.tenantId, rule: MATCH_OVERRIDE_RULE, entityId: id }, orderBy: { at: 'desc' } }),
    ]);
    const ids = [row.enteredBy, row.authBy, row.overrideBy].filter(Boolean) as string[];
    const users = ids.length ? await db.user.findMany({ where: { tenantId: u.tenantId, id: { in: ids } }, select: { id: true, fullName: true } }) : [];
    const name = (uid: string | null) => users.find((x) => x.id === uid)?.fullName ?? null;
    return this.hideRates(u, {
      ...row, lines, tolerance: tol, enteredByName: name(row.enteredBy), authByName: name(row.authBy), overrideByName: name(row.overrideBy), overrideLogged: !!override,
      openItem: openItem ? {
        id: openItem.id, amount: openItem.amount, settledAmount: openItem.settledAmount, outstanding: r2(num(openItem.amount) - num(openItem.settledAmount)).toFixed(2), status: openItem.status, dueDate: openItem.dueDate,
        settlements: openItem.allocations.map((a) => ({ id: a.id, amount: a.amount, kind: a.paymentId ? 'PAYMENT' : 'NOTE', docId: a.payment?.id ?? a.note?.id, docNo: a.payment?.docNo ?? a.note?.docNo, docDate: a.payment?.docDate ?? a.note?.docDate })),
      } : null,
      postings: postings.map((e) => ({ id: e.id, txnDate: e.txnDate, ledgerCode: e.ledger.code, ledgerName: e.ledger.name, debit: e.debit, credit: e.credit, reversal: !!e.reversesId })),
    });
  }

  // ---------------------------------------------------------------- what can be billed

  /** On live bills of a GRN line, other than this bill. */
  private async billedOn(db: Db, grnLineId: string, exceptBillId?: string) {
    const s = await db.vendorBillLine.aggregate({ where: { grnLineId, bill: { status: { not: 'CN' }, ...(exceptBillId ? { id: { not: exceptBillId } } : {}) } }, _sum: { qty: true } });
    return num(s._sum.qty);
  }

  private poRateInr(l: GrnLineRow) { return l.poLine ? r4(num(l.poLine.netRate) * (num(l.poLine.doc.currencyRate) || 1)) : null; }
  private grnRateInr(l: GrnLineRow) { return r4(num(l.rate) * (num(l.doc.currencyRate) || 1)); }

  /** The vendor's authorised GRN lines in the branch (of a PO or a GRN) with what QC accepted and what is left to bill. */
  async billable(u: AuthUser, ctx: WorkContext, q: BillableQuery) {
    const rows = await this.prisma.grnLine.findMany({
      where: { tenantId: u.tenantId, doc: { vendorId: q.vendorId, branchId: ctx.branchId, status: 'AU', voucherType: { code: { notIn: [...CUSTOMER_GRN_VOUCHERS] } }, ...(q.grnId ? { id: q.grnId } : {}) }, ...(q.poId ? { poLine: { docId: q.poId } } : {}) },
      include: GRN_LINE_INCLUDE, orderBy: [{ doc: { docDate: 'asc' } }, { seq: 'asc' }],
    });
    const out = [];
    for (const l of rows) {
      const billed = await this.billedOn(this.prisma, l.id);
      const toBill = r4(num(l.qcAcceptedQty) - billed);
      out.push({
        grnLineId: l.id, grnId: l.doc.id, grnNo: l.doc.docNo, grnDate: l.doc.docDate, poId: l.poLine?.doc.id ?? null, poNo: l.poLine?.doc.docNo ?? null,
        itemId: l.item.id, itemCode: l.item.code, itemName: l.item.name, uom: l.uom.code, receivedQty: l.qty, acceptedQty: l.qcAcceptedQty, billedQty: billed, toBill: Math.max(0, toBill),
        poRate: this.poRateInr(l), grnRate: this.grnRateInr(l),
      });
    }
    return this.hideRates(u, { items: out.filter((x) => x.toBill > 0 || num(x.acceptedQty) === 0) });
  }

  // ---------------------------------------------------------------- save

  private async prepare(tx: Tx, u: AuthUser, ctx: WorkContext, dto: VendorBillDto, billId?: string) {
    const { tenantId } = u;
    const docDate = day(dto.docDate);
    const billDate = day(dto.billDate);
    await this.posting.assertOpenPeriod(tx, tenantId, ctx.fyCode, docDate);
    if (ymd(billDate) > ymd(docDate)) throw fail('INVALID_DATES', 'The vendor\'s bill date cannot be after the entry date', 'billDate');
    await this.masters.assertUsable(tx, 'party', tenantId, dto.vendorId);
    const vendor = await tx.party.findFirstOrThrow({ where: { tenantId: u.tenantId, id: dto.vendorId }, select: { type: true, stateId: true, tdsSectionId: true, paymentTerm: { select: { days: true } } } });
    if (!(VENDOR_PARTY_TYPES as readonly string[]).includes(vendor.type)) throw fail('PARTY_NOT_VENDOR', 'A vendor bill is from a vendor party', 'vendorId');

    // The vendor's invoice number once per vendor and year (bills not cancelled).
    const billNoKey = normalBillNo(dto.billNo);
    if (!billNoKey) throw fail('BILL_NO_REQUIRED', 'Enter the vendor\'s invoice number', 'billNo');
    const dup = await tx.vendorBill.findFirst({ where: { tenantId, vendorId: dto.vendorId, fyCode: ctx.fyCode, billNoKey, status: { not: 'CN' }, ...(billId ? { id: { not: billId } } : {}) }, select: { docNo: true, billNo: true } });
    if (dup) throw fail('DUPLICATE_BILL', `The vendor's invoice ${dup.billNo} is already entered this year${dup.docNo ? ` (${dup.docNo})` : ''}`, 'billNo');

    let poTermDays: number | null = null;
    if (dto.poId) {
      const po = await tx.purchaseOrder.findFirst({ where: { id: dto.poId, tenantId, branchId: ctx.branchId, vendorId: dto.vendorId }, select: { paymentTerm: { select: { days: true } } } });
      if (!po) throw fail('PO_NOT_OF_VENDOR', 'The PO is not a purchase order of this vendor in this branch', 'poId');
      poTermDays = po.paymentTerm?.days ?? null;
    }
    if (dto.grnId && !(await tx.grn.count({ where: { id: dto.grnId, tenantId, branchId: ctx.branchId, vendorId: dto.vendorId, status: 'AU' } }))) throw fail('GRN_NOT_OF_VENDOR', 'The GRN is not an authorised GRN of this vendor in this branch', 'grnId');

    const branch = await tx.branch.findFirstOrThrow({ where: { tenantId: u.tenantId, id: ctx.branchId }, select: { stateId: true } });
    const intraState = !vendor.stateId || !branch.stateId || vendor.stateId === branch.stateId;
    const s = await tenantSettings(tx, tenantId);
    const tol = { qtyPct: s.billQtyTolerancePct, ratePct: s.billRateTolerancePct };
    const hide = u.hiddenFields.includes(RATE_FIELD);

    const seen = new Set<string>();
    const lines = [];
    const reserved = await this.reservedLedgers(tx, tenantId);
    for (const [i, l] of dto.lines.entries()) {
      const kind = l.kind ?? 'GRN';
      const shape = billLineKindRefusal({ kind, grnLineId: l.grnLineId, ledgerId: l.ledgerId, description: l.description }, i);
      if (shape) throw fail(shape.code, shape.message, shape.field);
      if (kind === 'EXPENSE') {
        lines.push(await this.expenseLine(tx, u, l, i, { billDate, intraState, reserved, hide }));
        continue;
      }
      if (seen.has(l.grnLineId!)) throw fail('DUPLICATE_LINE', `Line ${i + 1}: the GRN line is billed twice`, `lines.${i}.grnLineId`);
      seen.add(l.grnLineId!);
      const g = await tx.grnLine.findFirst({ where: { id: l.grnLineId, tenantId, doc: { vendorId: dto.vendorId, branchId: ctx.branchId, status: 'AU' } }, include: GRN_LINE_INCLUDE });
      if (!g) throw fail('GRN_LINE_NOT_FOUND', `Line ${i + 1}: not a line of an authorised GRN of this vendor in this branch`, `lines.${i}.grnLineId`);
      if (dto.poId && g.poLine?.docId !== dto.poId) throw fail('LINE_NOT_OF_PO', `Line ${i + 1}: the GRN line is not against the chosen PO`, `lines.${i}.grnLineId`);
      if (dto.grnId && g.docId !== dto.grnId) throw fail('LINE_NOT_OF_GRN', `Line ${i + 1}: the line is not of the chosen GRN`, `lines.${i}.grnLineId`);
      if (poTermDays === null && g.poLine?.doc.paymentTerm) poTermDays = g.poLine.doc.paymentTerm.days;
      const poRate = this.poRateInr(g);
      const grnRate = this.grnRateInr(g);
      const rate = hide || l.rate === undefined ? poRate ?? grnRate : l.rate;
      const discPct = l.discPct ?? 0;
      // Tax: the item's HSN slab in force on the bill date and its tax category (01 #41, one line-tax rule).
      const hsnId = g.item.hsnId;
      const taxCategory = hsnId ? await lineTaxCategory(tx, tenantId, hsnId, g.item.taxCategory) : (g.item.taxCategory ?? 'TAXABLE');
      const why = billLineTaxRefusal({ taxCategory, hsnId }, i);
      if (why) throw fail(why.code, why.message, why.field);
      const slab = hsnId && taxCategory === 'TAXABLE' ? num((await hsnRateOn(tx, tenantId, hsnId, ymd(billDate))).tax.rate) : 0;
      const t = billLineTax({ qty: l.qty, rate, discPct, gstRate: slab, taxCategory }, intraState);
      const billedElsewhere = await this.billedOn(tx, g.id, billId);
      const m = matchLine({ acceptedQty: num(g.qcAcceptedQty), billedElsewhere, poRate, grnRate, qty: l.qty, rate: t.rate }, tol);
      lines.push({
        tenantId, seq: i + 1, kind: 'GRN', ledgerId: null as string | null, description: null as string | null, grnLineId: g.id as string | null, poLineId: g.poLine?.id ?? null, itemId: g.item.id, uomId: g.uomId, hsnId, qty: l.qty, rate, discPct, netRate: t.rate, amount: t.amount,
        taxCategory: t.taxCategory, gstRate: t.gstRate, cgstAmount: t.cgstAmount, sgstAmount: t.sgstAmount, igstAmount: t.igstAmount,
        acceptedQty: num(g.qcAcceptedQty), billedElsewhere, poRate, matchStatus: m.status, remarks: l.remarks?.trim() || null, createdBy: u.userId, updatedBy: u.userId,
        _match: { acceptedQty: num(g.qcAcceptedQty), billedElsewhere, poRate, grnRate, qty: l.qty, rate: t.rate } as MatchLineInput | null,
      });
    }
    // The three-way match is for the GRN lines; expense lines have nothing to match.
    const match = threeWayMatch(lines.flatMap((l) => (l._match ? [l._match] : [])), tol);

    const roundOff = dto.roundOff ?? 0;
    const ro = roundOffRefusal(roundOff);
    if (ro) throw fail(ro.code, ro.message, ro.field);
    const tdsSectionId = dto.tdsSectionId === undefined ? vendor.tdsSectionId : dto.tdsSectionId;
    const section = tdsSectionId ? await this.tds.inForce(tx, tenantId, tdsSectionId, billDate) : null;
    const totals = vendorBillTotals(lines.map((l) => ({ qty: l.qty, rate: l.rate, discPct: l.discPct, gstRate: l.gstRate, taxCategory: l.taxCategory })), intraState, { roundOff, tdsRatePct: section?.ratePct ?? 0, tdsOnBasic: section?.onBasic ?? true });
    const dueDate = day(dto.dueDate ?? dueDateFor(ymd(billDate), poTermDays ?? vendor.paymentTerm?.days ?? 0));
    if (ymd(dueDate) < ymd(billDate)) throw fail('INVALID_DATES', 'The due date cannot be before the bill date', 'dueDate');
    return {
      data: {
        docDate, kind: vendorBillKind(lines), vendorId: dto.vendorId, poId: dto.poId ?? null, grnId: dto.grnId ?? null, billNo: dto.billNo.trim(), billNoKey, billDate, dueDate, intraState,
        basic: totals.basic, taxableTotal: totals.taxableTotal, nonTaxableTotal: totals.nonTaxableTotal, cgstTotal: totals.cgstTotal, sgstTotal: totals.sgstTotal, igstTotal: totals.igstTotal,
        taxTotal: totals.taxTotal, roundOff: totals.roundOff, billTotal: totals.billTotal, tdsSectionId: section?.id ?? null, tdsRatePct: section?.ratePct ?? 0,
        tdsOnBasic: section?.onBasic ?? true, tdsBase: totals.tdsBase, tdsAmount: totals.tdsAmount, netPayable: totals.netPayable,
        // Any change drops an earlier override: the new figures are matched again.
        matchStatus: billMatchStatus(match.status, false), overrideReason: null, overrideBy: null, overrideAt: null, remarks: dto.remarks?.trim() || null,
      },
      lines: lines.map(({ _match, ...l }) => l),
      match,
    };
  }

  /** Posting control ledgers that are never an expense head: bank, cash, GST, TDS, creditors, receivable, round-off, suspense. */
  private async reservedLedgers(tx: Tx, tenantId: string): Promise<string[]> {
    const m = await this.posting.mapping(tx, tenantId);
    return [
      m.salesLedgerId, m.cgstLedgerId, m.sgstLedgerId, m.igstLedgerId, m.roundOffLedgerId, m.receivableLedgerId, m.purchaseLedgerId, m.cgstInLedgerId, m.sgstInLedgerId,
      m.igstInLedgerId, m.payableLedgerId, m.tdsPayableLedgerId, m.openingSuspenseLedgerId, ...m.bankLedgerIds, ...m.cashLedgerIds,
    ].filter((x): x is string => !!x);
  }

  /**
   * An expense or service line (4c-1): booked to an approved expense head (an expense or asset ledger, not a party's or
   * a posting control ledger) with a description and no item; tax through the same line-tax rule, from the SAC/HSN
   * code's slab on the bill date and the tax category (a taxable line needs the code). Nothing to match.
   */
  private async expenseLine(tx: Tx, u: AuthUser, l: VendorBillLineDto, i: number, o: { billDate: Date; intraState: boolean; reserved: string[]; hide: boolean }) {
    const { tenantId } = u;
    if (o.hide) throw fail('RATE_HIDDEN', `Line ${i + 1}: an expense line needs its rate, which your role does not see: ask a user who sees purchase rates`, `lines.${i}.rate`);
    if (l.rate === undefined) throw fail('RATE_REQUIRED', `Line ${i + 1}: give the rate of the expense`, `lines.${i}.rate`);
    await this.masters.assertUsable(tx, 'ledger', tenantId, l.ledgerId!);
    const ledger = await tx.ledger.findFirstOrThrow({ where: { id: l.ledgerId!, tenantId }, select: { id: true, group: true, partyId: true } });
    const bad = expenseLedgerRefusal(ledger, o.reserved, i);
    if (bad) throw fail(bad.code, bad.message, bad.field);
    const hsnId = l.hsnId ?? null;
    if (hsnId && !(await tx.hsn.count({ where: { id: hsnId, tenantId, isActive: true } }))) throw fail('HSN_NOT_FOUND', `Line ${i + 1}: the SAC/HSN code is not an active code of the company`, `lines.${i}.hsnId`);
    const taxCategory = hsnId ? await lineTaxCategory(tx, tenantId, hsnId, l.taxCategory ?? null) : (l.taxCategory ?? 'TAXABLE');
    const why = billLineTaxRefusal({ taxCategory, hsnId }, i);
    if (why) throw fail(why.code, why.message, `lines.${i}.hsnId`);
    const slab = hsnId && taxCategory === 'TAXABLE' ? num((await hsnRateOn(tx, tenantId, hsnId, ymd(o.billDate))).tax.rate) : 0;
    const discPct = l.discPct ?? 0;
    const t = billLineTax({ qty: l.qty, rate: l.rate, discPct, gstRate: slab, taxCategory }, o.intraState);
    return {
      tenantId, seq: i + 1, kind: 'EXPENSE', ledgerId: ledger.id as string | null, description: l.description!.trim() as string | null, grnLineId: null as string | null, poLineId: null as string | null,
      itemId: null as string | null, uomId: null as string | null, hsnId, qty: l.qty, rate: l.rate, discPct, netRate: t.rate, amount: t.amount,
      taxCategory: t.taxCategory, gstRate: t.gstRate, cgstAmount: t.cgstAmount, sgstAmount: t.sgstAmount, igstAmount: t.igstAmount,
      acceptedQty: 0, billedElsewhere: 0, poRate: null as number | null, matchStatus: 'OK', remarks: l.remarks?.trim() || null, createdBy: u.userId, updatedBy: u.userId,
      _match: null as MatchLineInput | null,
    };
  }

  async create(u: AuthUser, ctx: WorkContext, dto: VendorBillDto) {
    return this.prisma.$transaction(async (tx) => {
      const vt = await this.posting.voucherType(tx, u.tenantId, ACC_VOUCHER.PURCHASE);
      const { data, lines } = await this.prepare(tx, u, ctx, dto);
      const row = await tx.vendorBill.create({ data: { ...data, tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, voucherTypeId: vt.id, status: 'DR', enteredBy: u.userId, createdBy: u.userId, updatedBy: u.userId } });
      await tx.vendorBillLine.createMany({ data: lines.map((l) => ({ ...l, billId: row.id })) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: DOC, entityId: row.id, after: { ...data, lines: lines.length } }, tx);
      return this.get(u, ctx, row.id, tx);
    });
  }

  async update(u: AuthUser, ctx: WorkContext, id: string, { rowVersion, ...dto }: VendorBillDto & { rowVersion: number }) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await refuseStatus(this.audit, u, DOC, 'Vendor bill', before, 'edit');
      const { data, lines } = await this.prepare(tx, u, ctx, dto, id);
      const res = await tx.vendorBill.updateMany({ where: { id, tenantId: u.tenantId, rowVersion, status: before.status }, data: { ...data, status: 'DR', approvalStep: null, approverIds: [], ...versionBump(u) } });
      assertVersionMatched(res.count);
      await tx.vendorBillLine.deleteMany({ where: { billId: id } });
      await tx.vendorBillLine.createMany({ data: lines.map((l) => ({ ...l, billId: id })) });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: DOC, entityId: id, before, after: { ...data, status: 'DR', lines: lines.length } }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /** The match again with today's figures (other bills may have taken the accepted quantity meanwhile). */
  private async rematch(tx: Tx, tenantId: string, billId: string) {
    const lines = await tx.vendorBillLine.findMany({ where: { billId, grnLineId: { not: null } }, include: { grnLine: { include: GRN_LINE_INCLUDE } } });
    const s = await tenantSettings(tx, tenantId);
    const inputs = [];
    for (const l of lines) {
      const g = l.grnLine!;
      inputs.push({ acceptedQty: num(g.qcAcceptedQty), billedElsewhere: await this.billedOn(tx, g.id, billId), poRate: this.poRateInr(g), grnRate: this.grnRateInr(g), qty: num(l.qty), rate: num(l.netRate) });
    }
    return threeWayMatch(inputs, { qtyPct: s.billQtyTolerancePct, ratePct: s.billRateTolerancePct });
  }

  /** Submit and approval stop on a mismatch unless an Admin overrode it (MATCH_FAILED). */
  private async checkMatch(tx: Tx, u: AuthUser, bill: { id: string; matchStatus: string }) {
    const now = await this.rematch(tx, u.tenantId, bill.id);
    const status = now.status === 'MATCHED' ? 'MATCHED' : bill.matchStatus === 'OVERRIDDEN' ? 'OVERRIDDEN' : 'MISMATCH';
    if (status !== bill.matchStatus) await tx.vendorBill.update({ where: { tenantId: u.tenantId, id: bill.id }, data: { matchStatus: status } });
    const why = matchRefusal(status);
    if (why) {
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'STATUS_REFUSED', entity: DOC, entityId: bill.id, reason: why.message });
      throw fail(why.code, why.message);
    }
  }

  async act(u: AuthUser, ctx: WorkContext, id: string, action: FlowAction, dto: { rowVersion: number; reason?: string }) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await runFlow(tx, this.audit, this.approvals, u, before, action, dto, {
        docType: DOC, label: 'Vendor bill',
        update: (t, where, data) => t.vendorBill.updateMany({ where, data }),
        amount: (b) => b.billTotal.toString(),
        check: (t, b) => this.checkMatch(t, u, b),
        post: (t, b) => this.postBill(t, u, b),
        cancelPosted: (t, b, reason) => this.reverseBill(t, u, b, reason),
      });
      return this.get(u, ctx, id, tx);
    });
  }

  /** The last approval: PB number, purchase voucher, payable open item, billed quantity on the GRN lines. */
  private async postBill(tx: Tx, u: AuthUser, b: Prisma.VendorBillGetPayload<object>) {
    await this.posting.assertOpenPeriod(tx, u.tenantId, b.fyCode, b.docDate);
    const vt = await this.posting.voucherType(tx, u.tenantId, ACC_VOUCHER.PURCHASE);
    const docNo = await this.numbering.next({ tenantId: u.tenantId, branchId: b.branchId, fyCode: b.fyCode }, vt.seriesCode ?? ACC_VOUCHER.PURCHASE, tx);
    const party = await this.posting.partyLedger(tx, u.tenantId, u.userId, b.vendorId);
    const m = await this.posting.mapping(tx, u.tenantId);
    const billLines = await tx.vendorBillLine.findMany({ where: { billId: b.id }, select: { kind: true, grnLineId: true, ledgerId: true, qty: true, amount: true } });
    // Expense lines debit their own expense ledger; GRN lines debit purchases.
    const { lines, missing } = billVoucherLines(
      { basic: num(b.basic), cgstTotal: num(b.cgstTotal), sgstTotal: num(b.sgstTotal), igstTotal: num(b.igstTotal), roundOff: num(b.roundOff), billTotal: num(b.billTotal), tdsAmount: num(b.tdsAmount) },
      { party, purchase: m.purchaseLedgerId, cgst: m.cgstInLedgerId, sgst: m.sgstInLedgerId, igst: m.igstInLedgerId, roundOff: m.roundOffLedgerId, tds: m.tdsPayableLedgerId },
      billLines.filter((l) => l.kind === 'EXPENSE' && l.ledgerId).map((l) => ({ ledgerId: l.ledgerId!, amount: num(l.amount) })),
    );
    if (missing.length) throw fail('LEDGER_MAPPING_MISSING', `Set the ${missing.join(', ')} ledger on the Ledger Mapping page`);
    const v = await this.posting.post(tx, u, {
      voucherCode: ACC_VOUCHER.PURCHASE, branchId: b.branchId, fyCode: b.fyCode, docDate: b.docDate, docNo, sourceType: DOC, sourceId: b.id, partyId: b.vendorId,
      narration: `Vendor bill ${b.billNo} (${docNo})`, refNo: b.billNo, lines, enteredBy: b.enteredBy, authBy: u.userId,
    });
    if (num(b.netPayable) > 0) {
      const item = await tx.openItem.create({
        data: {
          tenantId: u.tenantId, branchId: b.branchId, fyCode: b.fyCode, side: 'P', partyId: b.vendorId, ledgerId: party, docType: DOC, docId: b.id, docNo, docDate: b.billDate, dueDate: b.dueDate,
          voucherId: v.id, amount: b.netPayable, createdBy: u.userId, updatedBy: u.userId,
        },
      });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: 'acc.open_item', entityId: item.id, after: { side: 'P', docType: DOC, docNo, amount: b.netPayable, dueDate: ymd(b.dueDate) } }, tx);
    }
    for (const l of billLines) if (l.grnLineId) await tx.grnLine.update({ where: { tenantId: u.tenantId, id: l.grnLineId }, data: { billedQty: { increment: l.qty }, updatedBy: u.userId, rowVersion: { increment: 1 } } });
    return { docNo, voucherId: v.id };
  }

  /** Cancel of a posted bill: refused while payments or notes settle it; reverses the voucher, cancels the open item, gives the GRN quantity back. */
  private async reverseBill(tx: Tx, u: AuthUser, b: Prisma.VendorBillGetPayload<object>, reason: string) {
    const item = await tx.openItem.findFirst({ where: { tenantId: u.tenantId, docType: DOC, docId: b.id } });
    if (item && (await tx.allocation.count({ where: { openItemId: item.id, status: { in: ['ACTIVE', 'PLANNED'] } } }))) {
      throw fail('BILL_SETTLED', 'Payments or notes are set against this bill: cancel them first');
    }
    if (await tx.note.count({ where: { tenantId: u.tenantId, sourceType: DOC, sourceId: b.id, status: { not: 'CN' } } })) throw fail('BILL_HAS_NOTES', 'Debit notes are made against this bill: cancel them first');
    if (b.voucherId) {
      await this.posting.reverse(tx, u, b.voucherId, `Vendor bill ${b.docNo} cancelled: ${reason}`);
      await tx.accVoucher.update({ where: { tenantId: u.tenantId, id: b.voucherId }, data: { status: 'CN', reason: reason.slice(0, 500), updatedBy: u.userId, rowVersion: { increment: 1 } } });
    }
    if (item) await tx.openItem.update({ where: { tenantId: u.tenantId, id: item.id }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: reason.slice(0, 500), updatedBy: u.userId, rowVersion: { increment: 1 } } });
    const lines = await tx.vendorBillLine.findMany({ where: { billId: b.id, grnLineId: { not: null } }, select: { grnLineId: true, qty: true } });
    for (const l of lines) await tx.grnLine.update({ where: { tenantId: u.tenantId, id: l.grnLineId! }, data: { billedQty: { decrement: l.qty }, updatedBy: u.userId, rowVersion: { increment: 1 } } });
    await tx.vendorBill.update({ where: { tenantId: u.tenantId, id: b.id }, data: { cancelledBy: u.userId, cancelledAt: new Date() } });
  }

  /**
   * An Admin passes a mismatch (acc.vendor_bill.override): a reason, another user than the bill's maker, written to
   * sys_override_log (rule three_way_match) and audited OVERRIDE. A later edit matches again and drops the override.
   */
  async overrideMatch(u: AuthUser, ctx: WorkContext, id: string, dto: { rowVersion: number; reason?: string }) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      const reason = dto.reason?.trim();
      if (!reason) throw fail('REASON_REQUIRED', 'Give a reason to override the three-way match', 'reason');
      if (!['DR', 'RJ', 'SB'].includes(before.status)) throw fail('INVALID_STATUS', 'Only a bill not yet posted has its match overridden');
      const now = await this.rematch(tx, u.tenantId, id);
      if (now.status === 'MATCHED') throw fail('NOTHING_TO_OVERRIDE', 'The bill matches the PO and the QC accepted quantity: nothing to override');
      if (before.enteredBy === u.userId) {
        await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'OVERRIDE_REFUSED', entity: DOC, entityId: id, reason: 'maker cannot override own bill' });
        throw new ForbiddenException({ code: 'MAKER_CHECKER', message: 'You entered this bill, so another user must override its match' });
      }
      const at = new Date();
      const res = await tx.vendorBill.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: before.status }, data: { matchStatus: 'OVERRIDDEN', overrideReason: reason, overrideBy: u.userId, overrideAt: at, ...versionBump(u) } });
      assertVersionMatched(res.count);
      await tx.overrideLog.create({ data: { tenantId: u.tenantId, rule: MATCH_OVERRIDE_RULE, entity: DOC, entityId: id, docNo: before.docNo ?? before.billNo, approverId: u.userId, reason, at, createdBy: u.userId, updatedBy: u.userId } });
      await this.audit.log({
        tenantId: u.tenantId, userId: u.userId, action: 'OVERRIDE', entity: DOC, entityId: id, before: { matchStatus: before.matchStatus },
        after: { matchStatus: 'OVERRIDDEN', lines: now.lines.map((l) => ({ status: l.status, reasons: l.reasons })) }, reason,
      }, tx);
      return this.get(u, ctx, id, tx);
    });
  }
}
