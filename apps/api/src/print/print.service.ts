import { BadRequestException, Injectable, OnModuleInit, StreamableFile, UnprocessableEntityException } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { EMPTY_PRINT_PROFILE, ExpenseClaimType, LOGO_MAX_BYTES, PRINT_DOCS, PRINT_PROFILE_FIELDS, PrintDocKey, PrintProfile, printProfileProblems } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, WorkContext } from '../common/auth';
import { hiddenKeys, stripHiddenDeep } from '../common/hidden-fields';
import { cellValue, ExportColumn, moneyText, setReportPdf } from '../common/list-tools';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { SalesDocsService } from '../sales/sales-docs.service';
import { OrdersService } from '../orders/orders.service';
import { InvoiceService } from '../dispatch/invoice.service';
import { ChallanService } from '../dispatch/challan.service';
import { GatePassService } from '../stores/gate-pass.service';
import { GrnService } from '../stores/grn.service';
import { IssueService } from '../stores/issue.service';
import { hidesCost } from '../stores/opening-stock.service';
import { PurchaseOrderService } from '../purchase/purchase-order.service';
import { IndentService } from '../purchase/indent.service';
import { RequisitionService } from '../purchase/requisition.service';
import { JobCardService } from '../production/job-card.service';
import { ProdOrderService } from '../production/prod-order.service';
import { ChequeReturnService } from '../accounts/cheque-return.service';
import { QcInwardService } from '../quality/qc-inward.service';
import { ReceiptService } from '../accounts/receipt.service';
import { PaymentService } from '../accounts/payment.service';
import { NoteService } from '../accounts/note.service';
import { VendorBillService } from '../accounts/vendor-bill.service';
import { JournalService } from '../accounts/journal.service';
import { ServiceRequestService } from '../service/service-request.service';
import { RepairJobcardService } from '../service/repair-jobcard.service';
import { SalesReturnService } from '../service/sales-return.service';
import { ExpenseClaimService } from '../expenses/expense.service';
import { TemplateContext, TEMPLATES, TotalsMismatch } from './documents';
import { PdfLetterhead, renderPdf } from './pdf';

type Row = Record<string, any>;
const PARTY = { select: { code: true, name: true, gstin: true, phone: true, city: { select: { name: true } }, state: { select: { name: true, gstStateCode: true } } } } as const;
const ITEM = { select: { code: true, name: true, hsn: { select: { code: true } } } } as const;
const UOM = { select: { code: true } } as const;
const HSN = { select: { code: true } } as const;
const NO = { select: { docNo: true } } as const;
const ORDER_OF = { select: { docNo: true, deliveryDate: true, party: { select: { name: true } } } } as const;
const NAMED = { select: { code: true, name: true } } as const;
const LOC = { select: { code: true } } as const;
const SERIAL = { select: { serialNo: true } } as const;
const seq = { seq: 'asc' } as const;
const taxedLines = { orderBy: seq, include: { item: ITEM, uom: UOM, hsn: HSN } } as const;
const branch = { select: { code: true, name: true, address: true, gstin: true, state: { select: { name: true, gstStateCode: true } } } } as const;
const bills = { orderBy: { createdAt: 'asc' }, include: { openItem: { select: { docNo: true, docDate: true, amount: true } } } } as const;
/** Purchase cost, left out of the print for a role that hides the purchase rate (as their services do on screen). */
const COST_DOCS: readonly PrintDocKey[] = ['purchase-orders', 'grn', 'qc-inward', 'issues', 'gate-passes', 'indents'];
/** A job card hides what its material costs; the cost of its work (hours at a rate) stays, as on screen. */
const JOB_COST_KEYS = new Set(['materialAmount', 'totalAmount', 'estimatedAmount', 'costAmount']);
const COST_KEYS = new Set(['rate', 'discPct', 'netRate', 'amount', 'value', 'cgstAmount', 'sgstAmount', 'igstAmount', 'totalValue', 'totalAmount', 'baseTotal', 'subTotal', 'discountTotal', 'taxableTotal', 'nonTaxableTotal', 'cgstTotal', 'sgstTotal', 'igstTotal', 'taxTotal', 'grandTotal']);
/** A vendor bill keeps its amounts but not its rates for a role hiding the purchase rate, as on its page (6f fix: the print showed them). */
export const VENDOR_BILL_RATE_KEYS = new Set(['rate', 'netRate', 'poRate', 'grnRate', 'maxRate']);
const BANK_KEYS = new Set(['instrumentNo', 'instrumentDate', 'bankName', 'bankDetails']);

/**
 * PDF prints of documents and reports (6b). A document is first read through its own service, with the request's user,
 * branch and year: that is what keeps another company, another branch or a customer outside the user's scope out
 * (404). It is then loaded again with what the paper needs, what the role may not see is taken out, the layout of
 * documents.ts fills in and pdf.ts draws it. Every print is audited (PRINT).
 */
@Injectable()
export class PrintService implements OnModuleInit {
  constructor(private prisma: PrismaService, private audit: AuditService, private modules: ModuleRef) {}

  /** List exports ask for a PDF with ?format=pdf: common/list-tools calls back here for the company's letterhead. */
  onModuleInit() { setReportPdf((u, title, sheets, filters) => this.report(u, title, sheets, filters)); }

  private svc<T>(type: new (...args: any[]) => T): T { return this.modules.get(type, { strict: false }); }

  /** Who may read it: the document's own service decides, throwing 404 as its screen does. */
  private async assertReadable(u: AuthUser, ctx: WorkContext, doc: PrintDocKey, id: string): Promise<void> {
    const claim: Partial<Record<PrintDocKey, ExpenseClaimType>> = { 'cash-vouchers': 'CASH_VOUCHER', 'petrol-bills': 'PETROL', 'ta-bills': 'TA', 'tour-advances': 'TOUR_ADVANCE' };
    if (claim[doc]) { await this.svc(ExpenseClaimService).get(u, ctx, claim[doc]!, id); return; }
    switch (doc) {
      case 'quotations': await this.svc(SalesDocsService).get(u, ctx, 'quotation', id); return;
      case 'proformas': await this.svc(SalesDocsService).get(u, ctx, 'proforma', id); return;
      case 'orders': await this.svc(OrdersService).get(u, ctx, id); return;
      case 'invoices': await this.svc(InvoiceService).get(u, ctx, id); return;
      case 'challans': await this.svc(ChallanService).get(u, ctx, id); return;
      case 'gate-passes': await this.svc(GatePassService).get(u, ctx, id); return;
      case 'purchase-orders': await this.svc(PurchaseOrderService).get(u, ctx, id); return;
      case 'grn': await this.svc(GrnService).get(u, ctx, id); return;
      case 'qc-inward': await this.svc(QcInwardService).get(u, ctx, id); return;
      case 'issues': await this.svc(IssueService).get(u, ctx, id); return;
      case 'receipts': await this.svc(ReceiptService).get(u, ctx, id); return;
      case 'payments': await this.svc(PaymentService).get(u, ctx, id); return;
      case 'notes': await this.svc(NoteService).get(u, ctx, id); return;
      case 'vendor-bills': await this.svc(VendorBillService).get(u, ctx, id); return;
      case 'journals': await this.svc(JournalService).get(u, ctx, id); return;
      case 'indents': await this.svc(IndentService).get(u, ctx, id); return;
      case 'requisitions': await this.svc(RequisitionService).get(u, ctx, id); return;
      case 'job-cards': await this.svc(JobCardService).get(u, ctx, id); return;
      case 'production-orders': await this.svc(ProdOrderService).get(u, ctx, id); return;
      case 'cheque-returns': await this.svc(ChequeReturnService).get(u, ctx, id); return;
      case 'service-requests': await this.svc(ServiceRequestService).get(u, ctx, id); return;
      case 'repairs': await this.svc(RepairJobcardService).get(u, ctx, id); return;
      case 'sales-returns': await this.svc(SalesReturnService).get(u, ctx, id); return;
      default: throw new BadRequestException({ code: 'NO_LAYOUT', message: 'This document has no printed layout' });
    }
  }

  /** What each layout needs, by id and company (already checked by assertReadable). */
  private load(tenantId: string, doc: PrintDocKey, id: string): Promise<Row> {
    const where = { id, tenantId };
    const p = this.prisma;
    switch (doc) {
      case 'quotations': return p.quotation.findFirstOrThrow({ where, include: { branch, party: PARTY, paymentTerm: NAMED, lines: taxedLines } });
      case 'proformas': return p.proforma.findFirstOrThrow({ where, include: { branch, party: PARTY, paymentTerm: NAMED, quotation: NO, order: NO, lines: taxedLines } });
      case 'orders': return p.order.findFirstOrThrow({ where, include: { branch, party: PARTY, paymentTerm: NAMED, quotation: NO, lines: taxedLines } });
      case 'invoices': return p.invoice.findFirstOrThrow({ where, include: { branch, party: PARTY, shipTo: PARTY, order: NO, challan: NO, lines: { orderBy: seq, include: { item: ITEM, uom: UOM, hsn: HSN, serials: SERIAL } } } });
      case 'challans': return p.challan.findFirstOrThrow({ where, include: { branch, party: PARTY, order: NO, lines: { orderBy: seq, include: { item: ITEM, uom: UOM, serials: SERIAL } } } });
      case 'gate-passes': return p.gatePass.findFirstOrThrow({ where, include: { branch, party: PARTY, godown: NAMED, rejectionMemo: NO, lines: { orderBy: seq, include: { item: ITEM, uom: UOM, location: LOC } } } });
      case 'purchase-orders': return p.purchaseOrder.findFirstOrThrow({ where, include: { branch, vendor: PARTY, currency: NAMED, paymentTerm: NAMED, lines: taxedLines } });
      case 'grn': return p.grn.findFirstOrThrow({ where, include: { branch, vendor: PARTY, po: NO, currency: NAMED, godown: NAMED, voucherType: NAMED, lines: { orderBy: seq, include: { item: ITEM, uom: UOM, location: LOC } } } });
      case 'qc-inward': return p.qcInward.findFirstOrThrow({ where, include: { branch, vendor: PARTY, grn: NO, godown: NAMED, lines: { orderBy: seq, include: { item: ITEM, uom: UOM, location: LOC, rejectionReason: { select: { name: true } } } } } });
      case 'issues': return p.issue.findFirstOrThrow({ where, include: { branch, requisition: NO, jobCard: NO, prodOrder: NO, order: NO, godown: NAMED, lines: { orderBy: seq, include: { item: ITEM, uom: UOM, location: LOC } } } });
      case 'receipts': return p.receipt.findFirstOrThrow({ where, include: { branch, party: PARTY, ledger: NAMED, order: NO, allocations: bills } });
      case 'payments': return p.payment.findFirstOrThrow({ where, include: { branch, party: PARTY, ledger: NAMED, tdsSection: NAMED, allocations: bills } });
      case 'notes': return p.note.findFirstOrThrow({ where, include: { branch, party: PARTY, lines: taxedLines } });
      case 'vendor-bills': return p.vendorBill.findFirstOrThrow({ where, include: { branch, vendor: PARTY, po: NO, grn: NO, tdsSection: NAMED, lines: { orderBy: seq, include: { item: ITEM, uom: UOM, hsn: HSN, ledger: NAMED } } } });
      case 'journals': return p.accVoucher.findFirstOrThrow({ where, include: { branch, lines: { orderBy: seq, include: { ledger: NAMED } } } });
      case 'indents': return p.indent.findFirstOrThrow({ where, include: { branch, order: NO, prodOrder: NO, requisition: NO, lines: { orderBy: seq, include: { item: ITEM, uom: UOM } } } });
      case 'requisitions': return p.requisition.findFirstOrThrow({ where, include: { branch, order: NO, prodOrder: NO, jobCard: NO, godown: NAMED, lines: { orderBy: seq, include: { item: ITEM, uom: UOM } } } });
      case 'job-cards': return p.jobCard.findFirstOrThrow({ where, include: { branch, order: ORDER_OF, prodOrder: NO, parentProdOrder: NO, godown: NAMED, machine: { select: { model: true, name: true } }, item: ITEM, uom: UOM, materials: { orderBy: seq, include: { item: ITEM, uom: UOM } }, processes: { orderBy: seq } } });
      case 'production-orders': return p.prodOrder.findFirstOrThrow({ where, include: { branch, order: ORDER_OF, item: ITEM, uom: UOM, progress: { orderBy: { entryDate: 'asc' } }, jobCards: { where: { status: { not: 'CN' } }, orderBy: { docDate: 'asc' }, select: { docNo: true, docDate: true, status: true, qty: true, completedQty: true } } } });
      case 'cheque-returns': return p.chequeReturn.findFirstOrThrow({ where, include: { branch, party: PARTY, ledger: NAMED, receipt: { select: { docNo: true, docDate: true, mode: true, instrumentNo: true, instrumentDate: true, bankName: true } } } });
      case 'service-requests': return p.serviceRequest.findFirstOrThrow({ where, include: { branch, party: PARTY, item: ITEM, serial: SERIAL, invoice: NO, visits: { orderBy: seq } } });
      case 'repairs': return p.repairJobcard.findFirstOrThrow({ where, include: { branch, party: PARTY, item: ITEM, uom: UOM, serial: SERIAL, grnLine: { select: { doc: NO } }, lines: { orderBy: seq, include: { item: ITEM, uom: UOM } } } });
      case 'sales-returns': return p.salesReturn.findFirstOrThrow({ where, include: { branch, party: PARTY, invoice: NO, creditNote: NO, lines: { orderBy: seq, include: { item: ITEM, uom: UOM, serial: SERIAL } } } });
      default: return p.expenseClaim.findFirstOrThrow({ where, include: { branch, user: { select: { fullName: true } }, tourAdvance: { select: { docNo: true, total: true } }, lines: { orderBy: seq, include: { ledger: NAMED } } } });
    }
  }

  private async letterhead(tenantId: string, b?: Row | null): Promise<{ head: PdfLetterhead; profile: PrintProfile; gstin: string; state: string }> {
    const [tenant, row] = await Promise.all([this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { name: true } }), this.prisma.printProfile.findUnique({ where: { tenantId } })]);
    const profile = { ...EMPTY_PRINT_PROFILE, ...((row?.details ?? {}) as Partial<PrintProfile>) };
    const gstin = b?.gstin || profile.gstin;
    const state = b?.state ? `State: ${b.state.name} (${b.state.gstStateCode ?? ''})` : '';
    const head: PdfLetterhead = {
      name: profile.legalName || tenant.name, logo: row?.logo ? Buffer.from(row.logo) : null, footer: profile.footer,
      lines: [b?.address || profile.address, [profile.phone && `Phone: ${profile.phone}`, profile.email, profile.website].filter(Boolean).join('  |  '), [gstin && `GSTIN: ${gstin}`, state, profile.pan && `PAN: ${profile.pan}`, profile.cin && `CIN: ${profile.cin}`].filter(Boolean).join('  |  ')],
    };
    return { head, profile, gstin, state };
  }

  /** The document as a PDF download. The key `<resource>.print` is checked on the route. Audited PRINT. */
  async document(u: AuthUser, ctx: WorkContext, doc: PrintDocKey, id: string): Promise<StreamableFile> {
    await this.assertReadable(u, ctx, doc, id);
    let d = stripHiddenDeep(plain(await this.load(u.tenantId, doc, id)), hiddenKeys(u.hiddenFields)) as Row;
    if (COST_DOCS.includes(doc) && hidesCost(u)) d = stripHiddenDeep(d, COST_KEYS);
    if (doc === 'job-cards' && hidesCost(u)) d = stripHiddenDeep(d, JOB_COST_KEYS);
    if (doc === 'vendor-bills' && u.hiddenFields.includes('purchase_rate')) d = stripHiddenDeep(d, VENDOR_BILL_RATE_KEYS);
    if (u.hiddenFields.includes('bank_details')) d = stripHiddenDeep(d, BANK_KEYS);
    const { head, profile, gstin, state } = await this.letterhead(u.tenantId, d.branch);
    const ids = [d.enteredBy, d.authBy, d.qcBy, d.serviceById].filter(Boolean) as string[];
    const users = ids.length ? await this.prisma.user.findMany({ where: { tenantId: u.tenantId, id: { in: ids } }, select: { id: true, fullName: true } }) : [];
    const c: TemplateContext = { profile: { ...profile, legalName: head.name }, companyGstin: gstin, companyState: state, who: (x) => users.find((y) => y.id === x)?.fullName ?? '' };
    let out;
    try { out = TEMPLATES[doc](d, c); } catch (e) {
      if (e instanceof TotalsMismatch) throw new UnprocessableEntityException({ code: 'TOTALS_MISMATCH', message: e.message });
      throw e;
    }
    const pdf = await renderPdf(head, out);
    const number = d.docNo ? String(d.docNo) : 'draft';
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'PRINT', entity: PRINT_DOCS[doc], entityId: id, after: { docNo: d.docNo ?? null, status: d.status, bytes: pdf.length } });
    return pdfFile(pdf, `${doc}-${number}`);
  }

  /** A list or report as a landscape PDF under the company's letterhead (the columns are already those the role may see). */
  async report(u: AuthUser, title: string, sheets: { name: string; columns: ExportColumn[]; rows: unknown[] }[], filters: object): Promise<Buffer> {
    const { head } = await this.letterhead(u.tenantId, u.branch ? await this.prisma.branch.findFirst({ where: { id: u.branch.id, tenantId: u.tenantId }, ...branch }) : null);
    const name = title.replace(/[-_]+/g, ' ').replace(/^./, (x) => x.toUpperCase());
    const shown = Object.entries(filters).filter(([k, v]) => v && !['format', 'page', 'pageSize'].includes(k) && !/^[0-9a-f-]{36}$/.test(String(v))).map(([k, v]) => `${k.replace(/([A-Z])/g, ' $1').toLowerCase()}: ${String(v)}`).join(', ');
    return renderPdf(head, {
      title: name, landscape: true, parties: [{ heading: 'Report', lines: [u.branch ? `Branch ${u.branch.code}${u.fy ? `, year ${u.fy.code}` : ''}` : '', shown && `Filters: ${shown}`] }],
      meta: [['Printed on', new Date().toISOString().slice(0, 10).split('-').reverse().join('-')], ['Printed by', u.username]],
      tables: sheets.map((s) => ({
        ...(sheets.length > 1 ? { title: s.name } : {}),
        columns: s.columns.map((c) => ({ header: c.header, width: Math.min(26, Math.max(7, c.header.length, ...s.rows.slice(0, 60).map((r) => Math.min(26, show(c, r).length)))), right: s.rows.length > 0 && s.rows.slice(0, 60).every((r) => { const v = raw(c, r); return v === null || typeof v === 'number'; }) })),
        rows: s.rows.map((r) => s.columns.map((c) => show(c, r))),
      })),
    });
  }

  // ---------------------------------------------------------------- the print profile (Settings)

  async profile(u: AuthUser) {
    const row = await this.prisma.printProfile.findUnique({ where: { tenantId: u.tenantId } });
    return { ...EMPTY_PRINT_PROFILE, ...((row?.details ?? {}) as Partial<PrintProfile>), logo: row?.logo ? `data:${row.logoType};base64,${Buffer.from(row.logo).toString('base64')}` : null, rowVersion: row?.rowVersion ?? 0 };
  }

  async saveProfile(u: AuthUser, dto: Partial<PrintProfile> & { rowVersion: number; logo?: string | null }) {
    const details = Object.fromEntries(PRINT_PROFILE_FIELDS.map((f) => { const v = String(dto[f.key] ?? '').trim(); return [f.key, ['gstin', 'pan', 'cin', 'bankIfsc'].includes(f.key) ? v.toUpperCase() : v]; }));
    const bad = printProfileProblems(details);
    if (bad.length) throw new BadRequestException({ code: 'VALIDATION_FAILED', message: bad.map((b) => b.message).join('; '), fieldErrors: bad });
    const logo = dto.logo === undefined ? undefined : dto.logo === null ? { logo: null, logoType: null } : readLogo(dto.logo);
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.printProfile.findUnique({ where: { tenantId: u.tenantId } });
      if (!before) {
        if (dto.rowVersion !== 0) assertVersionMatched(0);
        await tx.printProfile.create({ data: { tenantId: u.tenantId, details, ...(logo ?? {}), createdBy: u.userId, updatedBy: u.userId } });
      } else assertVersionMatched((await tx.printProfile.updateMany({ where: { tenantId: u.tenantId, rowVersion: dto.rowVersion }, data: { details, ...(logo ?? {}), ...versionBump(u) } })).count);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: 'sys.print_profile', entityId: before?.id, before: before?.details, after: { ...details, ...(logo === undefined ? {} : { logo: logo.logo ? 'changed' : 'removed' }) } }, tx);
    });
    return this.profile(u);
  }
}

/** A logo given as a data URL: a PNG or JPEG by its own first bytes, at most LOGO_MAX_BYTES. */
export function readLogo(dataUrl: string): { logo: Buffer; logoType: string } {
  const no = (message: string) => new BadRequestException({ code: 'VALIDATION_FAILED', message, fieldErrors: [{ field: 'logo', message }] });
  const m = /^data:image\/(?:png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) throw no('The logo must be a PNG or JPEG picture');
  const logo = Buffer.from(m[1], 'base64');
  if (logo.length > LOGO_MAX_BYTES) throw no(`The logo is too large: at most ${LOGO_MAX_BYTES / 1024} KB`);
  const png = logo.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const jpg = logo[0] === 0xff && logo[1] === 0xd8 && logo[2] === 0xff;
  if (!png && !jpg) throw no('The logo must be a PNG or JPEG picture');
  return { logo, logoType: png ? 'image/png' : 'image/jpeg' };
}

/** Decimals and dates as plain values (numbers stay exact as text), so hidden fields can be taken out at any depth. */
const plain = (row: Row): Row => JSON.parse(JSON.stringify(row)) as Row;
const raw = (c: ExportColumn, r: unknown) => cellValue(c.value ? c.value(r as never) : (r as Row)[c.field]);
const show = (c: ExportColumn, r: unknown): string => {
  const v = raw(c, r);
  if (v === null) return '';
  const money = moneyText(c, r, v);
  if (money !== null) return money;
  if (v instanceof Date) return v.toISOString().slice(0, 10).split('-').reverse().join('-');
  if (typeof v === 'number') return v.toLocaleString('en-IN', { maximumFractionDigits: 4, minimumFractionDigits: Number.isInteger(v) ? 0 : 2 });
  return typeof v === 'boolean' ? (v ? 'Yes' : 'No') : /^\d{4}-\d{2}-\d{2}$/.test(v) ? v.split('-').reverse().join('-') : v;
};

export function pdfFile(pdf: Buffer, name: string): StreamableFile {
  return new StreamableFile(pdf, { type: 'application/pdf', disposition: `attachment; filename="${name.replace(/[^A-Za-z0-9._-]+/g, '-')}.pdf"`, length: pdf.length });
}
