import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Prisma } from '@prisma/client';
import {
  ageInDays, billableQty, billPending, poReceivedNetOfReopen, GRN_DOC, GRN_POSTED, GRN_RECEIPT_STOCK_TYPE, GRN_STATUS_LABEL, GRN_VOUCHERS, GrnAction, grnActionRefusal, grnLineQtyRefusal, grnNetQty,
  grnOverReceiptRefusal, grnReferenceRefusal, grnReturnRefusal, GrnStatus, grnTotals, GrnVoucher, LIVE_GRN_STATUSES, PO_DOC, poLinePendingReceipt, poStatusAfterReceipt,
  qcPending, returnPending, round,
  returnVoucher, challanReturnRefusal, isReturnableChallan,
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
import { StockLedgerService } from './stock-ledger.service';
import { hidesCost } from './opening-stock.service';
import { fail, GatePassService } from './gate-pass.service';
import type { GrnDto, GrnListQuery, GrnPendingQuery, OpeningStockActDto, PendingPoQuery, UpdateGrnDto } from './stores.dto';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const day = (d: string) => new Date(d.slice(0, 10));
const ymd = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const DOC = GRN_DOC.docType;
const LIVE = [...LIVE_GRN_STATUSES];
type LineData = Omit<Prisma.GrnLineCreateManyInput, 'docId'>;
const strip = (o: Record<string, unknown>, keys: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
const HEADER_MONEY = ['totalAmount', 'baseTotal'];
const LINE_MONEY = ['rate', 'amount'];

/** Raised after a GRN's last approval commits: its goods are on QC hold in the stock ledger (04 Events). */
export interface GrnPostedEvent {
  tenantId: string; grnId: string; docNo: string; branchId: string; fyCode: string; voucher: string; vendorId: string; godownId: string; postedBy: string;
  lines: { lineId: string; itemId: string; qty: string; locationId: string | null; poLineId: string | null; gatePassLineId: string | null }[];
}

/** One row of the GRN and Pending Views; the fields depend on the view. Money is left out for a role hiding the purchase rate. */
export type PendingRow = Record<string, string | number | boolean | null>;

/**
 * Goods Receipt Note ({T}/{B}/GR/{FY}/nnnnn; 06 Purchase to pay step 4 and rule 1; 12 Stores "Goods Receive Note form").
 * Only Stores raises it (sto.grn.create, seeded on the Stores role). Voucher type GRN (goods receipt: lines from open
 * authorised PO lines of the vendor through Pending PO items, or without a PO with a reason), REP (repairing material) or
 * GRG (return gate pass: goods back on a returnable gate pass). Over-receipt beyond a PO line is refused unless the
 * company's tolerance (Settings) allows it. Numbered on saving; the last approval (Approval Rules on the amount in INR,
 * maker-checker) posts the goods through the voucher type into the godown ON QC HOLD (never usable stock until QC accepts
 * it), updates the PO's received quantity (a fully received PO closes) or the gate pass's returned quantity, and raises
 * grn.posted after the commit. Reject and cancel need a reason; cancel is refused once QC has acted on any of it, it is
 * billed, or its stock is used. Branch and year scope, rowVersion, hidden purchase rate, audit in the same transaction.
 */
@Injectable()
export class GrnService {
  constructor(
    private prisma: PrismaService, readonly audit: AuditService, private numbering: NumberingService, private approvals: ApprovalService,
    private masters: MasterApprovalService, private ledger: StockLedgerService, private gatePasses: GatePassService, private events: EventEmitter2,
  ) {}

  private where(u: AuthUser, ctx: WorkContext, extra: Prisma.GrnWhereInput = {}): Prisma.GrnWhereInput {
    return { tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, ...extra };
  }

  private shape<T extends Record<string, unknown>>(u: AuthUser, row: T): T {
    if (!hidesCost(u)) return row;
    const out = strip(row, HEADER_MONEY);
    if (Array.isArray(row.lines)) out.lines = (row.lines as Record<string, unknown>[]).map((l) => strip(l, LINE_MONEY));
    return out as T;
  }

  private async names(db: Db, tenantId: string, ids: (string | null)[]) {
    const list = [...new Set(ids.filter(Boolean))] as string[];
    const users = list.length ? await db.user.findMany({ where: { tenantId, id: { in: list } }, select: { id: true, fullName: true } }) : [];
    return (id: string | null) => users.find((x) => x.id === id)?.fullName ?? null;
  }

  async list(u: AuthUser, ctx: WorkContext, q: GrnListQuery) {
    const p = paging(q);
    const text = q.q?.trim();
    const where = this.where(u, ctx, {
      ...(q.status ? { status: q.status } : {}), ...(q.vendorId ? { vendorId: q.vendorId } : {}), ...(q.poId ? { lines: { some: { poLine: { docId: q.poId } } } } : {}),
      ...(q.voucher ? { voucherType: { code: q.voucher } } : {}),
      ...(text ? { OR: [
        { docNo: { contains: text, mode: 'insensitive' } }, { refNo: { contains: text, mode: 'insensitive' } }, { challanNo: { contains: text, mode: 'insensitive' } },
        { vendor: { name: { contains: text, mode: 'insensitive' } } }, { po: { docNo: { contains: text, mode: 'insensitive' } } },
        { lines: { some: { item: { OR: [{ code: { contains: text, mode: 'insensitive' } }, { name: { contains: text, mode: 'insensitive' } }] } } } },
      ] } : {}),
    });
    const [items, total] = await Promise.all([
      this.prisma.grn.findMany({
        where, orderBy: q.status === 'SB' ? [{ submittedAt: 'asc' }] : [{ docDate: 'desc' }, { docNo: 'desc' }], take: p.take, skip: p.skip,
        include: {
          vendor: { select: { id: true, code: true, name: true } }, voucherType: { select: { code: true, name: true } }, po: { select: { id: true, docNo: true } },
          lines: { select: { qty: true, qcAcceptedQty: true, qcRejectedQty: true } },
        },
      }),
      this.prisma.grn.count({ where }),
    ]);
    const name = await this.names(this.prisma, u.tenantId, items.flatMap((r) => [r.enteredBy, r.authBy]));
    return listPage(items.map(({ lines, ...r }) => this.shape(u, {
      ...r, qcPending: r.status === 'AU' ? round(lines.reduce((s, l) => s + qcPending(num(l.qty), num(l.qcAcceptedQty), num(l.qcRejectedQty)), 0), 4) : 0,
      enteredByName: name(r.enteredBy), authByName: name(r.authBy),
    })), total, p);
  }

  async load(db: Db, u: AuthUser, ctx: WorkContext, id: string) {
    const row = await db.grn.findFirst({ where: { id, ...this.where(u, ctx) } });
    if (!row) throw new NotFoundException('GRN not found');
    return row;
  }

  async get(u: AuthUser, ctx: WorkContext, id: string, db: Db = this.prisma) {
    await this.load(db, u, ctx, id);
    const row = await db.grn.findFirstOrThrow({
      where: { id, ...this.where(u, ctx) },
      include: {
        branch: { select: { id: true, code: true, name: true } }, voucherType: { select: { id: true, code: true, name: true } },
        vendor: { select: { id: true, code: true, name: true, gstin: true } }, currency: { select: { id: true, code: true } },
        godown: { select: { id: true, code: true, name: true } }, po: { select: { id: true, docNo: true } },
        lines: {
          orderBy: { seq: 'asc' },
          include: {
            item: { select: { id: true, code: true, name: true } }, uom: { select: { id: true, code: true } }, location: { select: { id: true, code: true, name: true } },
            poLine: { select: { id: true, seq: true, qty: true, grnQty: true, doc: { select: { id: true, docNo: true } } } },
            challanLine: { select: { id: true, seq: true, qty: true, doc: { select: { id: true, docNo: true } } } },
            salesReturnLine: { select: { id: true, seq: true, qty: true, doc: { select: { id: true, docNo: true } } } },
            gatePassLine: { select: { id: true, seq: true, qty: true, returnedQty: true, doc: { select: { id: true, docNo: true } } } },
          },
        },
      },
    });
    const name = await this.names(db, u.tenantId, [row.enteredBy, row.authBy, row.cancelledBy]);
    const waitingFor = row.status === 'SB' ? (await this.approvals.chain(u.tenantId, DOC, row.baseTotal, db)).find((s) => s.step === row.approvalStep)?.roleName ?? null : null;
    // 3e: accepted and rejected quantity per line (for the Phase 4 vendor bill and debit note) and what is still billable.
    const lines = row.lines.map((l) => ({
      ...l, qcPending: row.status === 'AU' ? qcPending(num(l.qty), num(l.qcAcceptedQty), num(l.qcRejectedQty)) : 0, billableQty: billableQty(num(l.qcAcceptedQty), num(l.billedQty)),
    }));
    return this.shape(u, {
      ...row, lines, waitingFor, qcDone: row.lines.some((l) => num(l.qcAcceptedQty) + num(l.qcRejectedQty) > 0), billed: row.lines.some((l) => num(l.billedQty) > 0),
      enteredByName: name(row.enteredBy), authByName: name(row.authBy), cancelledByName: name(row.cancelledBy),
    });
  }

  // ---------------------------------------------------------------- checks and lines

  /** One lock per branch for receipts: two GRNs cannot both receive the same PO or gate pass quantity. */
  private lock(tx: Tx, tenantId: string, branchId: string) {
    return tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`grn-receipt:${tenantId}:${branchId}`}))`;
  }

  /** The GRN's voucher type: one of GRN, REP, GRG, active, and adding stock (+1) since received goods come in. */
  private async voucher(tx: Tx, tenantId: string, code: string) {
    const vt = await this.ledger.voucher(tx, tenantId, code);
    if (vt.stockEffect !== '1') throw fail('VOUCHER_EFFECT', `Voucher type ${vt.code} must add stock (+1) to take GRNs: change it on the Voucher Types page`);
    return vt;
  }

  /** The currency of the GRN: as given (INR is none), else the PO's; a GRN against a PO is in the PO's currency. */
  private async currency(tx: Tx, tenantId: string, dto: GrnDto, po: { currencyId: string | null; currencyRate: Prisma.Decimal } | null) {
    let currencyId: string | null = null;
    let rate = 1;
    if (dto.currencyId) {
      const c = await tx.currency.findFirst({ where: { id: dto.currencyId, tenantId, isActive: true }, select: { code: true, rateToInr: true } });
      if (!c) throw new NotFoundException('Currency not found');
      if (c.code !== 'INR') { currencyId = dto.currencyId; rate = dto.currencyRate ?? num(c.rateToInr); }
    }
    if (po) {
      if (dto.currencyId && currencyId !== po.currencyId) throw fail('CURRENCY_MISMATCH', 'A GRN against a purchase order is in the PO\'s currency', 'currencyId');
      currencyId = po.currencyId;
      rate = po.currencyId ? dto.currencyRate ?? num(po.currencyRate) : 1;
    }
    if (!(rate > 0)) throw fail('CURRENCY_RATE_REQUIRED', 'Give the rate of the currency to INR', 'currencyRate');
    return { currencyId, currencyRate: rate };
  }

  /**
   * Checks a GRN and works out its lines: the date in the year, the voucher type, an approved vendor (a supplier for a
   * goods receipt), a godown and locations of the branch, approved items, the references the voucher type allows (PO
   * lines of the vendor's authorised POs; lines of the party's authorised returnable gate passes), the rate (the PO
   * line's net rate; the gate pass line's rate; else typed or the item's purchase rate), and, under the branch's lock,
   * the over-receipt and return rules against what other live GRNs already hold.
   */
  private async prepare(tx: Tx, u: AuthUser, ctx: WorkContext, dto: GrnDto, grnId?: string) {
    const { tenantId } = u;
    const fy = await tx.financialYear.findFirst({ where: { tenantId, code: ctx.fyCode } });
    const docDate = dto.docDate.slice(0, 10);
    if (fy && (docDate < ymd(fy.startDate)! || docDate > ymd(fy.endDate)!)) throw fail('DATE_OUTSIDE_YEAR', `The date must be in the financial year ${fy.code}`, 'docDate');
    const voucher = dto.voucher as GrnVoucher;
    const vt = await this.voucher(tx, tenantId, voucher);
    await this.masters.assertUsable(tx, 'party', tenantId, dto.vendorId);
    const vendor = await tx.party.findFirstOrThrow({ where: { tenantId: u.tenantId, id: dto.vendorId }, select: { type: true } });
    if (voucher === 'GRN' && vendor.type === 'CUSTOMER') throw fail('PARTY_NOT_VENDOR', 'The party is a customer only: goods are received from suppliers', 'vendorId');
    await this.ledger.assertPlace(tx, tenantId, ctx.branchId, dto.godownId, null, 'Godown');
    const refs = grnReferenceRefusal(voucher, dto.lines, dto.noPoReason);
    if (refs) throw fail(/reason/.test(refs) ? 'NO_PO_REASON_REQUIRED' : 'INVALID_REFERENCE', refs, /reason/.test(refs) ? 'noPoReason' : 'lines');

    // The PO lines and gate pass lines named, checked against the vendor, branch, status and item.
    const poLines = new Map<string, Prisma.PurchaseOrderLineGetPayload<{ include: { doc: true } }>>();
    const gpLines = new Map<string, Prisma.GatePassLineGetPayload<{ include: { doc: true } }>>();
    for (const [i, l] of dto.lines.entries()) {
      const at = `Line ${i + 1}`;
      if (l.poLineId && !poLines.has(l.poLineId)) {
        const pl = await tx.purchaseOrderLine.findFirst({ where: { id: l.poLineId, tenantId }, include: { doc: true } });
        if (!pl || pl.doc.branchId !== ctx.branchId) throw new NotFoundException(`${at}: purchase order line not found`);
        if (pl.doc.status !== 'AU') throw fail('PO_NOT_OPEN', `${at}: purchase order ${pl.doc.docNo} is not open for receipt (${pl.doc.status === 'CL' ? 'fully received' : 'not authorised'})`, `lines.${i}.poLineId`);
        if (pl.doc.vendorId !== dto.vendorId) throw fail('PO_VENDOR_MISMATCH', `${at}: purchase order ${pl.doc.docNo} is from another vendor`, `lines.${i}.poLineId`);
        poLines.set(l.poLineId, pl);
      }
      if (l.gatePassLineId && !gpLines.has(l.gatePassLineId)) {
        const gl = await tx.gatePassLine.findFirst({ where: { id: l.gatePassLineId, tenantId }, include: { doc: true } });
        if (!gl || gl.doc.branchId !== ctx.branchId) throw new NotFoundException(`${at}: gate pass line not found`);
        if (gl.doc.kind !== 'RGP' || gl.doc.status !== 'AU') throw fail('GATE_PASS_NOT_OPEN', `${at}: gate pass ${gl.doc.docNo} is not an authorised returnable pass with goods out`, `lines.${i}.gatePassLineId`);
        if (gl.doc.partyId !== dto.vendorId) throw fail('GATE_PASS_PARTY_MISMATCH', `${at}: gate pass ${gl.doc.docNo} went to another party`, `lines.${i}.gatePassLineId`);
        gpLines.set(l.gatePassLineId, gl);
      }
    }
    const returns = await this.returnLines(tx, ctx, dto, voucher);
    const pos = [...new Map([...poLines.values()].map((pl) => [pl.docId, pl.doc])).values()];
    if (new Set(pos.map((p) => p.currencyId ?? '')).size > 1) throw fail('CURRENCY_MISMATCH', 'The purchase orders of one GRN must be in the same currency', 'lines');
    const { currencyId, currencyRate } = await this.currency(tx, tenantId, dto, pos[0] ?? null);

    const hide = hidesCost(u);
    const lines: LineData[] = [];
    for (const [i, l] of dto.lines.entries()) {
      const at = `Line ${i + 1}`;
      await this.masters.assertUsable(tx, 'item', tenantId, l.itemId);
      if (l.locationId) await this.ledger.assertPlace(tx, tenantId, ctx.branchId, dto.godownId, l.locationId, at);
      const bad = grnLineQtyRefusal(l.receivedQty, l.rejectedQty ?? 0);
      if (bad) throw fail('INVALID_QTY', `${at}: ${bad}`, `lines.${i}.rejectedQty`);
      const item = await tx.item.findFirstOrThrow({ where: { id: l.itemId, tenantId }, select: { code: true, uomId: true, purchaseRate: true } });
      const pl = l.poLineId ? poLines.get(l.poLineId)! : null;
      const gl = l.gatePassLineId ? gpLines.get(l.gatePassLineId)! : null;
      const retId = l.salesReturnLineId ?? l.challanLineId;
      const ret = retId ? returns.get(retId)! : null;
      if ((pl && pl.itemId !== l.itemId) || (gl && gl.itemId !== l.itemId) || (ret && ret.itemId !== l.itemId)) throw fail('ITEM_NOT_ON_REFERENCE', `${at}: ${item.code} is not the item of the ${pl ? 'PO' : gl ? 'gate pass' : 'return'} line`, `lines.${i}.itemId`);
      // 5c: a customer's machine is not ours: it comes in at the item's present stock rate, so it changes no stock value.
      const typed = hide ? undefined : l.rate;
      const rate = pl ? num(pl.netRate) : gl ? num(gl.rate) : ret && voucher !== 'REP' ? ret.cost ?? num(item.purchaseRate) : typed ?? (currencyId ? 0 : voucher === 'REP' ? (await this.ledger.valuation(tenantId, ctx.branchId, l.itemId, tx)).rate || 0 : num(item.purchaseRate));
      const qty = grnNetQty(l.receivedQty, l.rejectedQty ?? 0);
      lines.push({
        tenantId, seq: i + 1, itemId: l.itemId, uomId: item.uomId, locationId: l.locationId ?? null, stockType: GRN_RECEIPT_STOCK_TYPE,
        pkgNos: l.pkgNos?.trim() || null, pkgQty: l.pkgQty ?? null, receivedQty: l.receivedQty, rejectedQty: l.rejectedQty ?? 0, qty, rate, amount: round(qty * rate, 2),
        poLineId: l.poLineId ?? null, gatePassLineId: l.gatePassLineId ?? null, salesReturnLineId: l.salesReturnLineId ?? null, challanLineId: l.challanLineId ?? null, serialIds: l.serialIds ?? [], remarks: l.remarks?.trim() || null, createdBy: u.userId, updatedBy: u.userId,
      });
    }
    await this.checkReceipts(tx, u, ctx, lines, poLines, grnId);
    await this.checkReturns(tx, u, ctx, lines, returns, grnId);

    const totals = grnTotals(lines.map((l) => ({ receivedQty: num(l.receivedQty), rejectedQty: num(l.rejectedQty), rate: num(l.rate) })), currencyRate);
    const header = {
      docDate: day(docDate), voucherTypeId: vt.id, vendorId: dto.vendorId, vendorAddress: dto.vendorAddress?.trim() || null, currencyId, currencyRate,
      refNo: dto.refNo?.trim() || null, refDate: dto.refDate ? day(dto.refDate) : null, transporter: dto.transporter?.trim() || null, gateEntryNo: dto.gateEntryNo?.trim() || null,
      vehicleNo: dto.vehicleNo?.trim() || null, driverName: dto.driverName?.trim() || null, lrNo: dto.lrNo?.trim() || null, lrDate: dto.lrDate ? day(dto.lrDate) : null,
      godownId: dto.godownId, department: dto.department?.trim() || null, challanNo: dto.challanNo?.trim() || null, poId: pos.length === 1 ? pos[0].id : null,
      noPoReason: voucher === 'GRN' && lines.some((l) => !l.poLineId) ? dto.noPoReason?.trim() || null : null, remarks: dto.remarks?.trim() || null, ...totals,
    };
    return { header, lines, voucher, vt };
  }

  /**
   * The over-receipt and return rules, under the branch's lock: the lines of this GRN on one PO line, with what other
   * live GRNs hold on it, may not pass the PO quantity plus the company's tolerance (OVER_RECEIPT); the lines on one
   * gate pass line may not pass what is still out (RETURN_ABOVE_PENDING). Each line keeps the PO quantity still pending
   * after it.
   */
  private async checkReceipts(tx: Tx, u: AuthUser, ctx: WorkContext, lines: LineData[], poLines: Map<string, { qty: Prisma.Decimal; reopenedQty: Prisma.Decimal; doc: { docNo: string } }>, grnId?: string) {
    if (!lines.some((l) => l.poLineId || l.gatePassLineId)) return;
    await this.lock(tx, u.tenantId, ctx.branchId);
    const tolerancePct = (await this.ledger.settings(tx, u.tenantId)).grnOverReceiptPct ?? 0;
    const others = async (field: 'poLineId' | 'gatePassLineId', id: string) =>
      num((await tx.grnLine.aggregate({ where: { [field]: id, doc: { status: { in: LIVE }, ...(grnId ? { id: { not: grnId } } : {}) } }, _sum: { qty: true } }))._sum.qty);
    const seen = new Map<string, number>();
    for (const l of lines) {
      const key = l.poLineId ?? l.gatePassLineId;
      if (!key) continue;
      // 3e: quantity the buyer reopened after a QC rejection is open to receive again (the replacement).
      const reopened = l.poLineId ? num(poLines.get(l.poLineId)!.reopenedQty) : 0;
      const before = seen.get(key) ?? poReceivedNetOfReopen(await others(l.poLineId ? 'poLineId' : 'gatePassLineId', key), reopened);
      const requested = num(l.qty);
      if (l.poLineId) {
        const pl = poLines.get(l.poLineId)!;
        const why = grnOverReceiptRefusal({ poQty: num(pl.qty), onOtherGrns: before, requested, tolerancePct });
        if (why) {
          await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'OVER_RECEIPT_REFUSED', entity: DOC, entityId: grnId, after: { poLineId: l.poLineId, qty: requested, tolerancePct }, reason: why });
          throw fail('OVER_RECEIPT', `Line ${l.seq} (PO ${pl.doc.docNo}): ${why}`, `lines.${l.seq - 1}.receivedQty`);
        }
        l.pendingQty = poLinePendingReceipt(num(pl.qty), before + requested);
      } else {
        const gl = await tx.gatePassLine.findUniqueOrThrow({ where: { tenantId: u.tenantId, id: key }, select: { qty: true, doc: { select: { docNo: true } } } });
        const why = grnReturnRefusal({ sent: num(gl.qty), onOtherGrns: before, requested });
        if (why) throw fail('RETURN_ABOVE_PENDING', `Line ${l.seq} (gate pass ${gl.doc.docNo}): ${why}`, `lines.${l.seq - 1}.receivedQty`);
        l.pendingQty = returnPending(num(gl.qty), before + requested);
      }
      seen.set(key, round(before + requested, 4));
    }
  }

  /**
   * The lines of sales returns a GRN names (5d): authorised returns of this customer and branch that come in on this
   * voucher type, with the most each may receive and the cost the goods left at (the stock rows of their invoice or
   * challan), so a return puts back the value the sale took out.
   */
  private async returnLines(tx: Tx, ctx: WorkContext, dto: GrnDto, voucher: GrnVoucher) {
    const out = new Map<string, { itemId: string; docNo: string; qty: number; cost: number | null; kind: 'return' | 'challan'; serialsOut?: number; serialsNamed?: number }>();
    for (const [i, l] of dto.lines.entries()) {
      const at = `Line ${i + 1}`;
      if (l.serialIds?.length && !l.challanLineId) throw fail('SERIALS_NOT_ALLOWED', `${at}: only goods back against a challan name serial numbers on the GRN`, `lines.${i}.serialIds`);
      if (l.challanLineId) {
        if (out.has(l.challanLineId)) throw fail('DUPLICATE_LINE', `${at}: the challan line is received once on a GRN`, `lines.${i}.challanLineId`);
        const cl = await tx.challanLine.findFirst({ where: { id: l.challanLineId, tenantId: ctx.tenantId }, include: { doc: true } });
        if (!cl || cl.doc.branchId !== ctx.branchId) throw new NotFoundException(`${at}: challan line not found`);
        if (cl.doc.status !== 'AU' || !isReturnableChallan(cl.doc.challanType)) throw fail('CHALLAN_NOT_RETURNABLE', `${at}: challan ${cl.doc.docNo ?? '(draft)'} is not an issued returnable or sample challan`, `lines.${i}.challanLineId`);
        if (cl.doc.partyId !== dto.vendorId) throw fail('CHALLAN_PARTY_MISMATCH', `${at}: challan ${cl.doc.docNo} went to another party`, `lines.${i}.challanLineId`);
        const live = await tx.dispatchSerial.findMany({ where: { tenantId: ctx.tenantId, challanLineId: cl.id, status: 'LIVE' }, select: { id: true } });
        const named = new Set(l.serialIds ?? []);
        if ([...named].some((id) => !live.some((x) => x.id === id))) throw fail('SERIAL_NOT_OUT', `${at}: a serial number is not out on challan ${cl.doc.docNo}`, `lines.${i}.serialIds`);
        out.set(cl.id, { itemId: cl.itemId, docNo: cl.doc.docNo!, qty: num(cl.qty), cost: await this.dispatchCost(tx, ctx.tenantId, [cl.id]), kind: 'challan', serialsOut: live.length, serialsNamed: named.size });
        continue;
      }
      if (!l.salesReturnLineId || out.has(l.salesReturnLineId)) continue;
      const rl = await tx.salesReturnLine.findFirst({ where: { id: l.salesReturnLineId, tenantId: ctx.tenantId }, include: { doc: true, invoiceLine: { select: { id: true, challanLineId: true } } } });
      if (!rl || rl.doc.branchId !== ctx.branchId) throw new NotFoundException(`${at}: sales return line not found`);
      if (rl.doc.status !== 'AU') throw fail('RETURN_NOT_OPEN', `${at}: sales return ${rl.doc.docNo} is not authorised and waiting for goods`, `lines.${i}.salesReturnLineId`);
      if (rl.doc.partyId !== dto.vendorId) throw fail('RETURN_PARTY_MISMATCH', `${at}: sales return ${rl.doc.docNo} is of another customer`, `lines.${i}.salesReturnLineId`);
      if (returnVoucher(rl.doc.decision) !== voucher) throw fail('RETURN_VOUCHER', `${at}: sales return ${rl.doc.docNo} comes in on a ${GRN_VOUCHERS[returnVoucher(rl.doc.decision)].toLowerCase()} GRN`, 'voucher');
      out.set(rl.id, { itemId: rl.itemId, docNo: rl.doc.docNo, qty: num(rl.qty), cost: await this.dispatchCost(tx, ctx.tenantId, [rl.invoiceLineId, rl.invoiceLine.challanLineId]), kind: 'return' });
    }
    return out;
  }

  /** The rate goods left stock at on these invoice or challan lines (net of reversals), or null when none did. */
  private async dispatchCost(tx: Tx, tenantId: string, docLineIds: (string | null)[]) {
    const rows = await tx.stockLedger.findMany({ where: { tenantId, docLineId: { in: docLineIds.filter(Boolean) as string[] }, qtyOut: { gt: 0 }, reversesId: null, reversedBy: { none: {} } }, select: { qtyOut: true, value: true } });
    const qty = rows.reduce((s, r) => s + num(r.qtyOut), 0);
    return qty > 0 ? round(rows.reduce((s, r) => s + num(r.value), 0) / qty, 4) : null;
  }

  /** Serial numbers back on a challan return GRN leave the dispatch register when it is authorised, and are out again when it is cancelled (5e). */
  private async serialsBack(tx: Tx, u: AuthUser, ids: string[], docNo: string, back: boolean) {
    if (!ids.length) return;
    const res = await tx.dispatchSerial.updateMany({
      where: { tenantId: u.tenantId, id: { in: ids }, status: back ? 'LIVE' : 'RELEASED' }, data: { status: back ? 'RELEASED' : 'LIVE', releasedReason: back ? `Returned on GRN ${docNo}` : null, updatedBy: u.userId },
    });
    if (back && res.count !== ids.length) throw fail('SERIAL_NOT_OUT', 'A serial number of this GRN is no longer out on its challan: change the GRN');
  }

  /** A return line never receives more than was authorised, over all its live GRNs. */
  private async checkReturns(tx: Tx, u: AuthUser, ctx: WorkContext, lines: LineData[], returns: Map<string, { docNo: string; qty: number; kind: 'return' | 'challan'; serialsOut?: number; serialsNamed?: number }>, grnId?: string) {
    if (!returns.size) return;
    await this.lock(tx, u.tenantId, ctx.branchId);
    for (const [id, r] of returns) {
      const other = num((await tx.grnLine.aggregate({ where: { [r.kind === 'challan' ? 'challanLineId' : 'salesReturnLineId']: id, doc: { status: { in: LIVE }, ...(grnId ? { id: { not: grnId } } : {}) } }, _sum: { qty: true } }))._sum.qty);
      const asked = lines.filter((l) => l.salesReturnLineId === id || l.challanLineId === id).reduce((s, l) => s + num(l.qty), 0);
      const left = Math.max(0, round(r.qty - other, 4));
      if (round(asked, 4) > left) throw fail('RETURN_ABOVE_PENDING', `Only ${left} more can come in against ${r.kind === 'challan' ? 'challan' : 'sales return'} ${r.docNo}; ${round(asked, 4)} is too much`, 'lines');
      const why = r.kind === 'challan' ? challanReturnRefusal({ qty: round(asked, 4), out: left, serialsOut: r.serialsOut ?? 0, serialsNamed: r.serialsNamed ?? 0 }) : null;
      if (why) throw fail('RETURN_SERIALS', `Challan ${r.docNo}: ${why}`, 'lines');
    }
  }

  private auditLines(u: AuthUser, lines: LineData[]) {
    return hidesCost(u) ? lines.map((l) => strip(l as Record<string, unknown>, LINE_MONEY)) : lines;
  }
  private auditHeader(u: AuthUser, header: Record<string, unknown>) { return hidesCost(u) ? strip(header, HEADER_MONEY) : header; }

  /** Creates a draft GRN, numbered from its voucher type's series (GR) of the branch. */
  create(u: AuthUser, ctx: WorkContext, dto: GrnDto) { return this.prisma.$transaction((tx) => this.createIn(tx, u, ctx, dto)); }

  /** Creates a draft GRN in the caller's transaction (5d: the return GRN of a sales return). */
  async createIn(tx: Tx, u: AuthUser, ctx: WorkContext, dto: GrnDto) {
    const { header, lines, vt } = await this.prepare(tx, u, ctx, dto);
    const docNo = await this.numbering.next({ tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode }, vt.seriesCode ?? GRN_DOC.series, tx);
    const row = await tx.grn.create({ data: { ...header, tenantId: u.tenantId, branchId: ctx.branchId, fyCode: ctx.fyCode, docNo, status: 'DR', createdBy: u.userId, updatedBy: u.userId } });
    await tx.grnLine.createMany({ data: lines.map((l) => ({ ...l, docId: row.id })) });
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'CREATE', entity: DOC, entityId: row.id, after: { docNo, voucher: vt.code, ...this.auditHeader(u, header), lines: this.auditLines(u, lines) } }, tx);
    return this.get(u, ctx, row.id, tx);
  }

  private async refuse(u: AuthUser, row: { id: string; status: string }, action: GrnAction, o: { qcDone?: boolean; billed?: boolean } = {}) {
    const why = grnActionRefusal(row.status as GrnStatus, action, o);
    if (!why) return;
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'STATUS_REFUSED', entity: DOC, entityId: row.id, before: { status: row.status }, after: { action }, reason: why });
    throw fail('INVALID_STATUS', why);
  }

  /** Changes a draft or rejected GRN (back to draft). */
  update(u: AuthUser, ctx: WorkContext, id: string, { rowVersion, ...dto }: UpdateGrnDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      await this.refuse(u, before, 'edit');
      const { header, lines } = await this.prepare(tx, u, ctx, dto, id);
      const res = await tx.grn.updateMany({ where: { id, tenantId: u.tenantId, rowVersion, status: before.status }, data: { ...header, status: 'DR', approvalStep: null, approverIds: [], ...versionBump(u) } });
      assertVersionMatched(res.count);
      await tx.grnLine.deleteMany({ where: { docId: id } });
      await tx.grnLine.createMany({ data: lines.map((l) => ({ ...l, docId: id })) });
      await this.audit.log({
        tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: DOC, entityId: id,
        before: this.shape(u, before as never), after: { ...this.auditHeader(u, header), status: 'DR', lines: this.auditLines(u, lines) },
      }, tx);
      return this.get(u, ctx, id, tx);
    });
  }

  /**
   * Keeps PO lines in step with the GRNs that receive them, in the GRN's (or the reopen's) transaction: grn_qty =
   * quantity on authorised GRN lines less what the buyer reopened after a QC rejection (3e). An authorised PO whose every line is fully received closes (CL); a closed one whose GRN is cancelled
   * opens again (AU). Each PO status change is audited.
   */
  async syncPos(tx: Tx, u: AuthUser, poLineIds: (string | null)[], reason?: string) {
    const ids = [...new Set(poLineIds.filter(Boolean))] as string[];
    if (!ids.length) return;
    const poIds = new Set<string>();
    for (const id of ids) {
      const s = await tx.grnLine.aggregate({ where: { poLineId: id, doc: { status: 'AU' } }, _sum: { qty: true } });
      const { reopenedQty } = await tx.purchaseOrderLine.findUniqueOrThrow({ where: { tenantId: u.tenantId, id }, select: { reopenedQty: true } });
      const line = await tx.purchaseOrderLine.update({ where: { tenantId: u.tenantId, id }, data: { grnQty: poReceivedNetOfReopen(num(s._sum.qty), num(reopenedQty)), updatedBy: u.userId }, select: { docId: true } });
      poIds.add(line.docId);
    }
    for (const poId of poIds) {
      const po = await tx.purchaseOrder.findUniqueOrThrow({ where: { tenantId: u.tenantId, id: poId }, select: { status: true, lines: { select: { qty: true, grnQty: true } } } });
      const to = poStatusAfterReceipt(po.status, po.lines.map((l) => ({ qty: num(l.qty), grnQty: num(l.grnQty) })));
      if (!to) continue;
      await tx.purchaseOrder.update({ where: { tenantId: u.tenantId, id: poId }, data: { status: to, rowVersion: { increment: 1 }, updatedBy: u.userId } });
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: to === 'CL' ? 'CLOSE' : 'REOPEN', entity: PO_DOC.docType, entityId: poId, before: { status: po.status }, after: { status: to }, reason: to === 'CL' ? 'fully received' : reason ?? 'a GRN was cancelled' }, tx);
    }
  }

  /**
   * Submit; approve (Approval Rules on the amount in INR, maker-checker; the last approval posts the goods on QC hold
   * and updates the PO or gate pass); reject and cancel with a reason. grn.posted goes out after the commit.
   */
  async act(u: AuthUser, ctx: WorkContext, id: string, action: Exclude<GrnAction, 'edit'>, dto: OpeningStockActDto) {
    let posted: GrnPostedEvent | null = null;
    const result = await this.prisma.$transaction(async (tx) => {
      const before = await this.load(tx, u, ctx, id);
      const lines = await tx.grnLine.findMany({ where: { docId: id }, orderBy: { seq: 'asc' } });
      await this.refuse(u, before, action, { qcDone: lines.some((l) => num(l.qcAcceptedQty) + num(l.qcRejectedQty) > 0), billed: lines.some((l) => num(l.billedQty) > 0) });
      const reason = dto.reason?.trim() || null;
      if ((action === 'reject' || action === 'cancel') && !reason) {
        throw new BadRequestException({ code: 'REASON_REQUIRED', message: `Give a reason to ${action} the GRN`, fieldErrors: [{ field: 'reason', message: 'Required' }] });
      }
      const now = new Date();
      let data: Prisma.GrnUncheckedUpdateManyInput;
      let auditAction = action.toUpperCase();
      let sync = false;
      switch (action) {
        case 'submit': {
          await this.masters.assertUsable(tx, 'party', u.tenantId, before.vendorId);
          for (const l of lines) await this.masters.assertUsable(tx, 'item', u.tenantId, l.itemId);
          const first = await this.approvals.nextApprover(u.tenantId, DOC, before.baseTotal.toString());
          data = { status: 'SB', enteredBy: u.userId, submittedAt: now, approvalStep: first?.step ?? null, approverIds: [], reason: null };
          break;
        }
        case 'approve': {
          await this.masters.assertUsable(tx, 'party', u.tenantId, before.vendorId);
          for (const l of lines) await this.masters.assertUsable(tx, 'item', u.tenantId, l.itemId);
          const d = await this.approvals.approve(u, { docType: DOC, docId: id, amount: before.baseTotal.toString(), entryUserId: before.enteredBy, atStep: before.approvalStep, approvedBy: before.approverIds }, tx);
          const approverIds = [...before.approverIds, u.userId];
          if (d.outcome !== 'APPROVED') { data = { approvalStep: d.nextStep, approverIds }; auditAction = 'NEXT_STEP'; break; }
          await this.assertReferencesOpen(tx, u.tenantId, lines);
          const vt = await tx.voucherType.findUniqueOrThrow({ where: { tenantId: u.tenantId, id: before.voucherTypeId } });
          if (vt.stockEffect !== '1') throw fail('VOUCHER_EFFECT', `Voucher type ${vt.code} must add stock (+1) to take GRNs: change it on the Voucher Types page`);
          // In on QC hold, never as usable stock (06 rule 1), valued in INR.
          await this.ledger.post(tx, u, {
            branchId: before.branchId, fyCode: before.fyCode, txnDate: before.docDate, voucherCode: vt.code, docType: DOC, docId: id, docNo: before.docNo, remarks: `GRN ${before.docNo}`,
            lines: lines.filter((l) => num(l.qty) > 0).map((l) => ({
              lineId: l.id, itemId: l.itemId, godownId: before.godownId, locationId: l.locationId, stockType: GRN_RECEIPT_STOCK_TYPE, qty: num(l.qty), rate: round(num(l.rate) * num(before.currencyRate), 4),
            })),
          });
          await this.serialsBack(tx, u, lines.flatMap((l) => l.serialIds), before.docNo, true);
          data = { status: 'AU', authBy: u.userId, authAt: now, approverIds, reason: null };
          auditAction = 'POST';
          sync = true;
          posted = {
            tenantId: u.tenantId, grnId: id, docNo: before.docNo, branchId: before.branchId, fyCode: before.fyCode, voucher: vt.code, vendorId: before.vendorId, godownId: before.godownId, postedBy: u.userId,
            lines: lines.map((l) => ({ lineId: l.id, itemId: l.itemId, qty: l.qty.toString(), locationId: l.locationId, poLineId: l.poLineId, gatePassLineId: l.gatePassLineId })),
          };
          break;
        }
        case 'reject':
          if (before.enteredBy === u.userId) {
            await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'REJECT_REFUSED', entity: DOC, entityId: id, reason: 'maker cannot reject own document' });
            throw new ForbiddenException({ code: 'MAKER_CHECKER', message: 'You submitted this GRN, so another user must reject it' });
          }
          data = { status: 'RJ', reason };
          break;
        case 'cancel':
          // A received GRN: its QC-hold stock is taken back (refused when it is no longer there), the PO and gate pass reopen.
          if (before.status === 'AU') {
            // 5c: the machine is on a repair job card: cancel the card first.
            const jc = await tx.repairJobcard.findFirst({ where: { tenantId: u.tenantId, grnLine: { docId: id }, status: { notIn: ['CN', 'RJ'] } }, select: { docNo: true } });
            if (jc) throw fail('GRN_ON_JOB_CARD', `GRN ${before.docNo} is on repair job card ${jc.docNo}: cancel the job card first`);
            await this.lock(tx, u.tenantId, before.branchId);
            await this.ledger.reverse(tx, u, DOC, id, `GRN ${before.docNo} cancelled: ${reason}`, { guard: true });
            await this.serialsBack(tx, u, lines.flatMap((l) => l.serialIds), before.docNo, false);
            sync = true;
          }
          data = { status: 'CN', reason, cancelledBy: u.userId, cancelledAt: now };
          break;
      }
      const res = await tx.grn.updateMany({ where: { id, tenantId: u.tenantId, rowVersion: dto.rowVersion, status: before.status }, data: { ...data, ...versionBump(u) } });
      assertVersionMatched(res.count);
      if (sync) {
        await this.syncPos(tx, u, lines.map((l) => l.poLineId));
        await this.gatePasses.syncReturns(tx, u, lines.map((l) => l.gatePassLineId));
      }
      await this.audit.log({
        tenantId: u.tenantId, userId: u.userId, action: auditAction, entity: DOC, entityId: id,
        before: { status: before.status }, after: { status: data.status ?? before.status, ...(data.approvalStep ? { approvalStep: data.approvalStep } : {}) }, reason: reason ?? undefined,
      }, tx);
      return this.get(u, ctx, id, tx);
    });
    if (posted) await this.events.emitAsync(GRN_POSTED, posted);
    return result;
  }

  /** On posting, every PO and gate pass received against must still be open (not cancelled or closed meanwhile). */
  private async assertReferencesOpen(tx: Tx, tenantId: string, lines: { poLineId: string | null; gatePassLineId: string | null }[]) {
    const poLineIds = lines.map((l) => l.poLineId).filter(Boolean) as string[];
    const gpLineIds = lines.map((l) => l.gatePassLineId).filter(Boolean) as string[];
    const closedPo = poLineIds.length ? await tx.purchaseOrderLine.findFirst({ where: { id: { in: poLineIds }, tenantId, doc: { status: { not: 'AU' } } }, select: { doc: { select: { docNo: true } } } }) : null;
    if (closedPo) throw fail('PO_NOT_OPEN', `Purchase order ${closedPo.doc.docNo} is no longer open for receipt: change the GRN`);
    const closedGp = gpLineIds.length ? await tx.gatePassLine.findFirst({ where: { id: { in: gpLineIds }, tenantId, doc: { status: { not: 'AU' } } }, select: { doc: { select: { docNo: true } } } }) : null;
    if (closedGp) throw fail('GATE_PASS_NOT_OPEN', `Gate pass ${closedGp.doc.docNo} has no goods out any more: change the GRN`);
  }

  // ---------------------------------------------------------------- Pending PO items (GRN form)

  /**
   * Pending PO items: lines of authorised POs of the branch (any year) still to receive, net of every live GRN (drafts
   * too, except the GRN being edited), for a vendor or a PO; with the PO's currency and the net rate unless hidden.
   */
  async pendingPo(u: AuthUser, ctx: WorkContext, q: PendingPoQuery) {
    const p = paging(q);
    const text = q.q?.trim();
    const lines = await this.prisma.purchaseOrderLine.findMany({
      where: {
        tenantId: u.tenantId, ...(q.itemId ? { itemId: q.itemId } : {}),
        doc: { branchId: ctx.branchId, status: 'AU', ...(q.vendorId ? { vendorId: q.vendorId } : {}), ...(q.poId ? { id: q.poId } : {}) },
        ...(text ? { OR: [{ item: { code: { contains: text, mode: 'insensitive' } } }, { item: { name: { contains: text, mode: 'insensitive' } } }, { doc: { docNo: { contains: text, mode: 'insensitive' } } }] } : {}),
      },
      include: {
        item: { select: { code: true, name: true } }, uom: { select: { code: true } },
        doc: { select: { id: true, docNo: true, docDate: true, vendorId: true, currencyId: true, currencyRate: true, currency: { select: { code: true } }, vendor: { select: { name: true } } } },
        grnLines: { where: { doc: { status: { in: LIVE }, ...(q.grnId ? { id: { not: q.grnId } } : {}) } }, select: { qty: true } },
      },
      orderBy: [{ doc: { docDate: 'asc' } }, { doc: { docNo: 'asc' } }, { seq: 'asc' }],
    });
    const hide = hidesCost(u);
    const rows = lines
      .map((l) => {
        const onGrns = poReceivedNetOfReopen(l.grnLines.reduce((s, g) => s + num(g.qty), 0), num(l.reopenedQty));
        return {
          poLineId: l.id, poId: l.doc.id, poNo: l.doc.docNo, poDate: ymd(l.doc.docDate), vendorId: l.doc.vendorId, vendorName: l.doc.vendor.name,
          currencyId: l.doc.currencyId, currencyCode: l.doc.currency?.code ?? 'INR', currencyRate: num(l.doc.currencyRate),
          itemId: l.itemId, itemCode: l.item.code, itemName: l.item.name, uom: l.uom.code, qty: num(l.qty), receivedQty: num(l.grnQty), onGrns,
          pending: poLinePendingReceipt(num(l.qty), onGrns), dueDate: ymd(l.dueDate), ...(hide ? {} : { rate: num(l.netRate) }),
        };
      })
      .filter((r) => r.pending > 0);
    return listPage(rows.slice(p.skip, p.skip + p.take), rows.length, p);
  }

  // ---------------------------------------------------------------- GRN and Pending Views

  /**
   * The GRN and Pending Views of the branch (any year: pending work carries over):
   * - po: pending PO items by vendor: authorised PO lines not fully received (ordered, received on authorised GRNs, pending, due date, overdue);
   * - qc: GRNs waiting for QC: received lines with quantity on QC hold not yet accepted or rejected, with their age;
   * - bill: GRNs not yet billed: goods receipt lines whose quantity not rejected by QC is not all billed.
   * Filters: vendor, item, dates (PO or GRN date), overdue (po). Rates and amounts only for roles that see the purchase rate.
   */
  async pendingRows(u: AuthUser, ctx: WorkContext, q: GrnPendingQuery, take = 10001): Promise<PendingRow[]> {
    const hide = hidesCost(u);
    const text = q.q?.trim();
    const dates = q.from || q.to ? { docDate: { ...(q.from ? { gte: day(q.from) } : {}), ...(q.to ? { lte: day(q.to) } : {}) } } : {};
    const today = new Date().toISOString().slice(0, 10);
    const itemText = text ? { OR: [{ item: { code: { contains: text, mode: 'insensitive' as const } } }, { item: { name: { contains: text, mode: 'insensitive' as const } } }, { doc: { docNo: { contains: text, mode: 'insensitive' as const } } }] } : {};
    if (q.view === 'po') {
      const lines = await this.prisma.purchaseOrderLine.findMany({
        where: { tenantId: u.tenantId, ...(q.itemId ? { itemId: q.itemId } : {}), doc: { branchId: ctx.branchId, status: 'AU', ...(q.vendorId ? { vendorId: q.vendorId } : {}), ...dates }, ...itemText },
        include: { item: { select: { code: true, name: true } }, uom: { select: { code: true } }, doc: { select: { id: true, docNo: true, docDate: true, vendor: { select: { code: true, name: true } } } } },
        orderBy: [{ doc: { vendor: { name: 'asc' } } }, { doc: { docDate: 'asc' } }, { seq: 'asc' }], take,
      });
      return lines
        .map((l): PendingRow => {
          const pending = poLinePendingReceipt(num(l.qty), num(l.grnQty));
          const due = ymd(l.dueDate);
          return {
            id: l.id, docId: l.doc.id, docNo: l.doc.docNo, docDate: ymd(l.doc.docDate), vendorCode: l.doc.vendor.code, vendorName: l.doc.vendor.name,
            itemCode: l.item.code, itemName: l.item.name, uom: l.uom.code, qty: num(l.qty), receivedQty: num(l.grnQty), pending, dueDate: due,
            overdue: pending > 0 && !!due && due < today, ...(hide ? {} : { rate: num(l.netRate), pendingAmount: round(pending * num(l.netRate), 2) }),
          };
        })
        .filter((r) => (r.pending as number) > 0 && (q.overdue !== 'true' || r.overdue));
    }
    const lines = await this.prisma.grnLine.findMany({
      where: {
        tenantId: u.tenantId, ...(q.itemId ? { itemId: q.itemId } : {}), qty: { gt: 0 },
        doc: { branchId: ctx.branchId, status: 'AU', ...(q.vendorId ? { vendorId: q.vendorId } : {}), ...(q.view === 'bill' ? { voucherType: { code: 'GRN' } } : { voucherType: { code: { not: 'REP' } } }), ...dates }, ...itemText,
      },
      include: {
        item: { select: { code: true, name: true } }, uom: { select: { code: true } }, location: { select: { code: true } }, poLine: { select: { doc: { select: { docNo: true } } } },
        doc: { select: { id: true, docNo: true, docDate: true, refNo: true, authAt: true, vendor: { select: { code: true, name: true } }, godown: { select: { code: true } }, voucherType: { select: { code: true } } } },
      },
      orderBy: [{ doc: { docDate: 'asc' } }, { doc: { docNo: 'asc' } }, { seq: 'asc' }], take,
    });
    return lines
      .map((l): PendingRow => {
        const left = q.view === 'qc' ? qcPending(num(l.qty), num(l.qcAcceptedQty), num(l.qcRejectedQty)) : billPending(num(l.qty), num(l.qcRejectedQty), num(l.billedQty));
        return {
          id: l.id, docId: l.doc.id, docNo: l.doc.docNo, docDate: ymd(l.doc.docDate), voucher: GRN_VOUCHERS[l.doc.voucherType.code as GrnVoucher] ?? l.doc.voucherType.code,
          vendorCode: l.doc.vendor.code, vendorName: l.doc.vendor.name, refNo: l.doc.refNo, poNo: l.poLine?.doc.docNo ?? null, itemCode: l.item.code, itemName: l.item.name, uom: l.uom.code,
          godown: l.doc.godown.code, location: l.location?.code ?? null, qty: num(l.qty), qcAcceptedQty: num(l.qcAcceptedQty), qcRejectedQty: num(l.qcRejectedQty), billedQty: num(l.billedQty),
          pending: left, ageDays: ageInDays(l.doc.authAt ?? l.doc.docDate), ...(hide ? {} : { rate: num(l.rate), pendingAmount: round(left * num(l.rate), 2) }),
        };
      })
      .filter((r) => (r.pending as number) > 0);
  }

  async pending(u: AuthUser, ctx: WorkContext, q: GrnPendingQuery) {
    const p = paging(q);
    const all = await this.pendingRows(u, ctx, q);
    const summary = { lines: all.length, pending: round(all.reduce((s, r) => s + (r.pending as number), 0), 4), ...(hidesCost(u) ? {} : { pendingAmount: round(all.reduce((s, r) => s + ((r.pendingAmount as number) ?? 0), 0), 2) }) };
    return { ...listPage(all.slice(p.skip, p.skip + p.take), all.length, p), summary };
  }

  pendingColumns(u: AuthUser, view: string): ExportColumn<PendingRow>[] {
    const money: ExportColumn<PendingRow>[] = hidesCost(u) ? [] : [{ header: 'Rate', field: 'rate' }, { header: 'Pending amount', field: 'pendingAmount' }];
    const item: ExportColumn<PendingRow>[] = [{ header: 'Item code', field: 'itemCode' }, { header: 'Item', field: 'itemName' }, { header: 'UOM', field: 'uom' }];
    if (view === 'po') {
      return [
        { header: 'Vendor', field: 'vendorName' }, { header: 'PO number', field: 'docNo' }, { header: 'PO date', field: 'docDate' }, ...item,
        { header: 'Ordered', field: 'qty' }, { header: 'Received', field: 'receivedQty' }, { header: 'Pending', field: 'pending' }, { header: 'Delivery date', field: 'dueDate' },
        { header: 'Overdue', field: 'overdue', value: (r) => (r.overdue ? 'Yes' : '') }, ...money,
      ];
    }
    const head: ExportColumn<PendingRow>[] = [
      { header: 'GRN number', field: 'docNo' }, { header: 'GRN date', field: 'docDate' }, { header: 'Voucher type', field: 'voucher' }, { header: 'Vendor', field: 'vendorName' },
      { header: 'Ref no', field: 'refNo' }, { header: 'PO number', field: 'poNo' }, ...item, { header: 'Received (QC hold)', field: 'qty' },
    ];
    return view === 'qc'
      ? [...head, { header: 'Godown', field: 'godown' }, { header: 'Location', field: 'location' }, { header: 'Waiting for QC', field: 'pending' }, { header: 'Age (days)', field: 'ageDays' }, ...money]
      : [...head, { header: 'QC rejected', field: 'qcRejectedQty' }, { header: 'Billed', field: 'billedQty' }, { header: 'To bill', field: 'pending' }, ...money];
  }

  static statusLabel(s: string) { return GRN_STATUS_LABEL[s as GrnStatus] ?? s; }
}
