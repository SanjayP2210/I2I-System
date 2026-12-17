import { Controller, Get, Injectable } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { ageInDays, BULK_MESSAGE_DOC, EXPENSE_CLAIM_TYPES, FREE_REPLACEMENT_DOC, REPAIR_DOC, SALES_RETURN_DOC, SERVICE_REQUEST_DOC, JOURNAL_DOC, RECEIPT_DOC, CHEQUE_RETURN_DOC, NOTE_DOC, NOTE_KINDS, NoteKind, OPENING_DOC, PAYMENT_DOC, VENDOR_BILL_DOC, BOM_DOC, CHALLAN_DOC, GATE_PASS_DOC, GRN_DOC, INDENT_DOC, INVOICE_DOC, ISSUE_DOC, ISSUE_RETURN_DOC, JOB_CARD_DOC, ORDER_DOC, PO_DOC, PROD_ORDER_DOC, QC_INWARD_DOC, REJECTION_MEMO_DOC, SALES_DOCS, VENDOR_PRICE_DOC, withRevision } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuthUser, CurrentUser } from '../common/auth';
import { partyScope, scopeUserIds } from '../common/sales-scope';
import { ApprovalService, ChainStep, decideApproval } from '../workflow/approval.service';

export interface MyWorkItem { id: string; number: string; party: string | null; branch: string | null; amount: string; waitingSince: Date; ageDays: number; step: number | null; link: string }
export interface MyWorkGroup { type: string; label: string; items: MyWorkItem[] }

interface Pending { id: string; number: string; party: string | null; branch: string | null; amount: Prisma.Decimal; since: Date; enteredBy: string | null; step: number | null; approverIds: string[]; link: string }

/** What a document type contributes to My work: the approve permission and its submitted rows the user may see. */
interface Source { docType: string; label: string; load: (u: AuthUser, scope: string[] | null) => Promise<Pending[]> }

/**
 * My work, first version (08 Menu, search and profile; 13 "My work" inbox): documents and masters waiting for the
 * signed-in user to approve, grouped by type, oldest first, with their age. A row is listed only when ApprovalService's
 * own rules would let this user act on it now: not the maker, not an earlier step's approver, holding the role of the
 * step it waits at (Approval Rules) or, without rules, a limit that covers the amount. Branches: every branch the user
 * works in. Sales scope applies to parties and party documents.
 */
@Injectable()
export class MyWorkService {
  constructor(private prisma: PrismaService, private approvals: ApprovalService) {}

  private sources(): Source[] {
    const docs = (['quotation', 'proforma'] as const).map((kind): Source => ({
      docType: SALES_DOCS[kind].docType,
      label: kind === 'quotation' ? 'Quotations' : 'Proforma invoices',
      load: async (u, scope) => {
        const table = (kind === 'quotation' ? this.prisma.quotation : this.prisma.proforma) as unknown as { findMany: (a: object) => Promise<any[]> };
        const rows = await table.findMany({
          where: { tenantId: u.tenantId, status: 'SB', isActive: true, branchId: { in: u.branches.map((b) => b.id) }, ...(scope ? { party: partyScope(scope) } : {}) },
          include: { party: { select: { name: true } }, branch: { select: { code: true } } },
          orderBy: { submittedAt: 'asc' }, take: 500,
        });
        return rows.map((r) => ({
          id: r.id, number: kind === 'quotation' ? withRevision(r.docNo, r.revision) : r.docNo, party: r.party.name, branch: r.branch.code,
          amount: r.grandTotal, since: r.submittedAt ?? r.updatedAt, enteredBy: r.enteredBy, step: r.approvalStep, approverIds: r.approverIds,
          link: `/sales/${kind === 'quotation' ? 'quotations' : 'proformas'}/${r.id}`,
        }));
      },
    }));
    // Orders: booked (not drafts) and waiting for approval, or held before they were ever authorised.
    const orders: Source = {
      docType: ORDER_DOC.docType, label: 'Orders',
      load: async (u, scope) => {
        const rows = await this.prisma.order.findMany({
          where: {
            tenantId: u.tenantId, draft: false, authBy: null, status: { in: ['B', 'H'] }, isActive: true, branchId: { in: u.branches.map((b) => b.id) },
            ...(scope ? { party: partyScope(scope) } : {}),
          },
          include: { party: { select: { name: true } }, branch: { select: { code: true } } },
          orderBy: { submittedAt: 'asc' }, take: 500,
        });
        return rows.map((r) => ({
          id: r.id, number: r.docNo, party: r.party.name, branch: r.branch.code, amount: r.grandTotal, since: r.submittedAt ?? r.updatedAt,
          enteredBy: r.enteredBy, step: r.approvalStep, approverIds: r.approverIds, link: `/orders/${r.id}`,
        }));
      },
    };
    const masters = ([['party', 'Parties', 'parties'], ['item', 'Items', 'items'], ['ledger', 'Ledgers', 'ledgers']] as const).map(([kind, label, path]): Source => ({
      docType: `mst.${kind}`, label,
      load: async (u, scope) => {
        const table = (this.prisma as unknown as Record<string, { findMany: (a: object) => Promise<any[]> }>)[kind];
        const rows = await table.findMany({
          where: { tenantId: u.tenantId, approvalStatus: 'SUBMITTED', ...(kind === 'party' && scope ? partyScope(scope) : {}) },
          orderBy: { updatedAt: 'asc' }, take: 500,
        });
        return rows.map((r) => ({
          id: r.id, number: r.code, party: kind === 'party' ? r.name : null, branch: null, amount: new Prisma.Decimal(0), since: r.updatedAt,
          enteredBy: r.enteredBy, step: null, approverIds: [], link: `/masters/${path}/${r.id}`,
        }));
      },
    }));
    // Master BOMs: company masters (no branch), submitted for approval. Amount 0, as the approve action uses.
    const boms: Source = {
      docType: BOM_DOC.docType, label: 'Bills of Material',
      load: async (u) => {
        const rows = await this.prisma.bom.findMany({ where: { tenantId: u.tenantId, status: 'SB', isActive: true }, include: { item: { select: { code: true } } }, orderBy: { submittedAt: 'asc' }, take: 500 });
        return rows.map((r) => ({
          id: r.id, number: `${r.item.code} R${r.revision}`, party: null, branch: null, amount: new Prisma.Decimal(0), since: r.submittedAt ?? r.updatedAt,
          enteredBy: r.enteredBy, step: r.approvalStep, approverIds: r.approverIds, link: `/production/boms/${r.id}`,
        }));
      },
    };
    // Production orders: submitted, in the user's branches and party scope; the amount is the value made.
    const prodOrders: Source = {
      docType: PROD_ORDER_DOC.docType, label: 'Production orders',
      load: async (u, scope) => {
        const rows = await this.prisma.prodOrder.findMany({
          where: { tenantId: u.tenantId, status: 'SB', isActive: true, branchId: { in: u.branches.map((b) => b.id) }, ...(scope ? { order: { party: partyScope(scope) } } : {}) },
          include: { order: { select: { party: { select: { name: true } }, lines: { select: { itemId: true, rate: true } } } }, branch: { select: { code: true } } },
          orderBy: { submittedAt: 'asc' }, take: 500,
        });
        return rows.map((r) => ({
          id: r.id, number: r.docNo, party: r.order.party.name, branch: r.branch.code,
          amount: new Prisma.Decimal(r.qty).mul(r.order.lines.find((l) => l.itemId === r.itemId)?.rate ?? 0).toDecimalPlaces(2), since: r.submittedAt ?? r.updatedAt,
          enteredBy: r.enteredBy, step: r.approvalStep, approverIds: r.approverIds, link: `/production/orders/${r.id}`,
        }));
      },
    };
    // Invoices: submitted for issue, in the user's branches and party scope; the amount is the invoice total.
    const invoices: Source = {
      docType: INVOICE_DOC.docType, label: 'Invoices',
      load: async (u, scope) => {
        const rows = await this.prisma.invoice.findMany({
          where: { tenantId: u.tenantId, status: 'SB', isActive: true, branchId: { in: u.branches.map((b) => b.id) }, ...(scope ? { order: { party: partyScope(scope) } } : {}) },
          include: { party: { select: { name: true } }, branch: { select: { code: true } }, order: { select: { docNo: true } } },
          orderBy: { submittedAt: 'asc' }, take: 500,
        });
        return rows.map((r) => ({
          id: r.id, number: `Draft for ${r.order.docNo}`, party: r.party.name, branch: r.branch.code, amount: r.invoiceTotal, since: r.submittedAt ?? r.updatedAt,
          enteredBy: r.enteredBy, step: r.approvalStep, approverIds: r.approverIds, link: `/dispatch/invoices/${r.id}`,
        }));
      },
    };
    // Challans: submitted for issue, in the user's branches and party scope; the amount is the challan value.
    const challans: Source = {
      docType: CHALLAN_DOC.docType, label: 'Dispatch challans',
      load: async (u, scope) => {
        const rows = await this.prisma.challan.findMany({
          where: { tenantId: u.tenantId, status: 'SB', isActive: true, branchId: { in: u.branches.map((b) => b.id) }, ...(scope ? { party: partyScope(scope) } : {}) },
          include: { party: { select: { name: true } }, branch: { select: { code: true } }, order: { select: { docNo: true } } },
          orderBy: { submittedAt: 'asc' }, take: 500,
        });
        return rows.map((r) => ({
          id: r.id, number: r.order ? `Draft for ${r.order.docNo}` : 'Draft challan', party: r.party.name, branch: r.branch.code, amount: r.totalValue, since: r.submittedAt ?? r.updatedAt,
          enteredBy: r.enteredBy, step: r.approvalStep, approverIds: r.approverIds, link: `/dispatch/challans/${r.id}`,
        }));
      },
    };
    // 3c: indents waiting for approval (amount: the value at purchase rates, as the approve action uses), in the user's branches.
    const indents: Source = {
      docType: INDENT_DOC.docType, label: 'Indents',
      load: async (u) => {
        const rows = await this.prisma.indent.findMany({
          where: { tenantId: u.tenantId, status: 'SB', isActive: true, branchId: { in: u.branches.map((b) => b.id) } },
          include: { order: { select: { party: { select: { name: true } } } }, branch: { select: { code: true } } },
          orderBy: { submittedAt: 'asc' }, take: 500,
        });
        return rows.map((r) => ({
          id: r.id, number: r.docNo, party: r.order?.party.name ?? null, branch: r.branch.code, amount: r.totalValue, since: r.submittedAt ?? r.updatedAt,
          enteredBy: r.enteredBy, step: r.approvalStep, approverIds: r.approverIds, link: `/purchase/indents/${r.id}`,
        }));
      },
    };
    // 3c: purchase orders pending authorisation (amount: the grand total in INR), in the user's branches.
    const pos: Source = {
      docType: PO_DOC.docType, label: 'Purchase orders',
      load: async (u) => {
        const rows = await this.prisma.purchaseOrder.findMany({
          where: { tenantId: u.tenantId, status: 'SB', isActive: true, branchId: { in: u.branches.map((b) => b.id) } },
          include: { vendor: { select: { name: true } }, branch: { select: { code: true } } },
          orderBy: { submittedAt: 'asc' }, take: 500,
        });
        return rows.map((r) => ({
          id: r.id, number: r.docNo, party: r.vendor.name, branch: r.branch.code, amount: r.baseTotal, since: r.submittedAt ?? r.updatedAt,
          enteredBy: r.enteredBy, step: r.approvalStep, approverIds: r.approverIds, link: `/purchase/orders/${r.id}`,
        }));
      },
    };
    // 3c: vendor prices waiting for approval (a master: amount 0).
    const prices: Source = {
      docType: VENDOR_PRICE_DOC.docType, label: 'Vendor prices',
      load: async (u) => {
        const rows = await this.prisma.vendorPrice.findMany({
          where: { tenantId: u.tenantId, approvalStatus: 'SUBMITTED' }, include: { vendor: { select: { name: true } }, item: { select: { code: true } } }, orderBy: { updatedAt: 'asc' }, take: 500,
        });
        return rows.map((r) => ({
          id: r.id, number: r.item.code, party: r.vendor.name, branch: null, amount: new Prisma.Decimal(0), since: r.updatedAt,
          enteredBy: r.enteredBy, step: null, approverIds: [], link: `/masters/vendor-prices/${r.id}`,
        }));
      },
    };
    // 3d: gate passes (amount: the value at purchase rates) and GRNs (amount: in INR) waiting for approval, in the user's branches.
    const gatePasses: Source = {
      docType: GATE_PASS_DOC.docType, label: 'Gate passes',
      load: async (u) => {
        const rows = await this.prisma.gatePass.findMany({
          where: { tenantId: u.tenantId, status: 'SB', isActive: true, branchId: { in: u.branches.map((b) => b.id) } },
          include: { party: { select: { name: true } }, branch: { select: { code: true } } },
          orderBy: { submittedAt: 'asc' }, take: 500,
        });
        return rows.map((r) => ({
          id: r.id, number: r.docNo, party: r.party.name, branch: r.branch.code, amount: r.totalValue, since: r.submittedAt ?? r.updatedAt,
          enteredBy: r.enteredBy, step: r.approvalStep, approverIds: r.approverIds, link: `/stores/gate-passes/${r.id}`,
        }));
      },
    };
    const grns: Source = {
      docType: GRN_DOC.docType, label: 'Goods receipt notes',
      load: async (u) => {
        const rows = await this.prisma.grn.findMany({
          where: { tenantId: u.tenantId, status: 'SB', isActive: true, branchId: { in: u.branches.map((b) => b.id) } },
          include: { vendor: { select: { name: true } }, branch: { select: { code: true } } },
          orderBy: { submittedAt: 'asc' }, take: 500,
        });
        return rows.map((r) => ({
          id: r.id, number: r.docNo, party: r.vendor.name, branch: r.branch.code, amount: r.baseTotal, since: r.submittedAt ?? r.updatedAt,
          enteredBy: r.enteredBy, step: r.approvalStep, approverIds: r.approverIds, link: `/stores/grn/${r.id}`,
        }));
      },
    };
    // 3e: QC inward (GAM; amount: the inspected value in INR; Auth By must differ from QC By) and rejection memos waiting for approval.
    const gams: Source = {
      docType: QC_INWARD_DOC.docType, label: 'QC inward (GAM)',
      load: async (u) => {
        const rows = await this.prisma.qcInward.findMany({
          where: { tenantId: u.tenantId, status: 'SB', isActive: true, branchId: { in: u.branches.map((b) => b.id) } },
          include: { vendor: { select: { name: true } }, branch: { select: { code: true } } },
          orderBy: { submittedAt: 'asc' }, take: 500,
        });
        return rows.map((r) => ({
          id: r.id, number: r.docNo, party: r.vendor.name, branch: r.branch.code, amount: r.totalValue, since: r.submittedAt ?? r.updatedAt,
          enteredBy: r.qcBy ?? r.enteredBy, step: r.approvalStep, approverIds: r.approverIds, link: `/quality/inward/${r.id}`,
        }));
      },
    };
    const memos: Source = {
      docType: REJECTION_MEMO_DOC.docType, label: 'Rejection memos',
      load: async (u) => {
        const rows = await this.prisma.rejectionMemo.findMany({
          where: { tenantId: u.tenantId, status: 'SB', isActive: true, branchId: { in: u.branches.map((b) => b.id) } },
          include: { vendor: { select: { name: true } }, branch: { select: { code: true } } },
          orderBy: { submittedAt: 'asc' }, take: 500,
        });
        return rows.map((r) => ({
          id: r.id, number: r.docNo, party: r.vendor.name, branch: r.branch.code, amount: r.amount, since: r.submittedAt ?? r.updatedAt,
          enteredBy: r.enteredBy, step: r.approvalStep, approverIds: r.approverIds, link: `/quality/rejection-memos/${r.id}`,
        }));
      },
    };
    // 3f-1: issues to production, issue and production returns (amount: the value at cost) and job cards (amount: the
    // estimated cost) waiting for approval, in the user's branches and, for job cards, the party scope.
    const issues: Source = {
      docType: ISSUE_DOC.docType, label: 'Issues to production',
      load: async (u) => {
        const rows = await this.prisma.issue.findMany({
          where: { tenantId: u.tenantId, status: 'SB', isActive: true, branchId: { in: u.branches.map((b) => b.id) } },
          include: { order: { select: { party: { select: { name: true } } } }, branch: { select: { code: true } } },
          orderBy: { submittedAt: 'asc' }, take: 500,
        });
        return rows.map((r) => ({
          id: r.id, number: r.docNo ?? 'Draft issue', party: r.order?.party.name ?? null, branch: r.branch.code, amount: r.totalValue, since: r.submittedAt ?? r.updatedAt,
          enteredBy: r.enteredBy, step: r.approvalStep, approverIds: r.approverIds, link: `/stores/issues/${r.id}`,
        }));
      },
    };
    const issueReturns: Source = {
      docType: ISSUE_RETURN_DOC.docType, label: 'Issue and production returns',
      load: async (u) => {
        const rows = await this.prisma.issueReturn.findMany({
          where: { tenantId: u.tenantId, status: 'SB', isActive: true, branchId: { in: u.branches.map((b) => b.id) } },
          include: { order: { select: { party: { select: { name: true } } } }, branch: { select: { code: true } } },
          orderBy: { submittedAt: 'asc' }, take: 500,
        });
        return rows.map((r) => ({
          id: r.id, number: r.docNo, party: r.order?.party.name ?? null, branch: r.branch.code, amount: r.totalValue, since: r.submittedAt ?? r.updatedAt,
          enteredBy: r.enteredBy, step: r.approvalStep, approverIds: r.approverIds, link: `/stores/issue-returns/${r.id}`,
        }));
      },
    };
    const jobCards: Source = {
      docType: JOB_CARD_DOC.docType, label: 'Job cards',
      load: async (u, scope) => {
        const rows = await this.prisma.jobCard.findMany({
          where: { tenantId: u.tenantId, status: 'SB', isActive: true, branchId: { in: u.branches.map((b) => b.id) }, ...(scope ? { order: { party: partyScope(scope) } } : {}) },
          include: { order: { select: { party: { select: { name: true } } } }, branch: { select: { code: true } } },
          orderBy: { submittedAt: 'asc' }, take: 500,
        });
        return rows.map((r) => ({
          id: r.id, number: r.docNo, party: r.order.party.name, branch: r.branch.code, amount: r.estimatedAmount, since: r.submittedAt ?? r.updatedAt,
          enteredBy: r.enteredBy, step: r.approvalStep, approverIds: r.approverIds, link: `/production/job-cards/${r.id}`,
        }));
      },
    };
    // 4b: accounts documents waiting for approval, in the user's branches.
    const branchIn = (u: AuthUser) => ({ in: u.branches.map((b) => b.id) });
    const vendorBills: Source = {
      docType: VENDOR_BILL_DOC.docType, label: 'Vendor bills',
      load: async (u) => (await this.prisma.vendorBill.findMany({
        where: { tenantId: u.tenantId, status: 'SB', isActive: true, branchId: branchIn(u) }, include: { vendor: { select: { name: true } }, branch: { select: { code: true } } }, orderBy: { submittedAt: 'asc' }, take: 500,
      })).map((r) => ({
        id: r.id, number: r.billNo, party: r.vendor.name, branch: r.branch.code, amount: r.billTotal, since: r.submittedAt ?? r.updatedAt,
        enteredBy: r.enteredBy, step: r.approvalStep, approverIds: r.approverIds, link: `/accounts/vendor-bills/${r.id}`,
      })),
    };
    // 6d: receipts and journals waited for an approver without showing here, so nobody was reminded of them either.
    const receipts: Source = {
      docType: RECEIPT_DOC.docType, label: 'Receipts',
      load: async (u, scope) => (await this.prisma.receipt.findMany({
        where: { tenantId: u.tenantId, status: 'SB', isActive: true, branchId: branchIn(u), ...(scope ? { party: partyScope(scope) } : {}) }, include: { party: { select: { name: true } }, branch: { select: { code: true } } }, orderBy: { submittedAt: 'asc' }, take: 500,
      })).map((r) => ({
        id: r.id, number: r.docNo ?? 'Receipt (not numbered yet)', party: r.party.name, branch: r.branch.code, amount: r.amount, since: r.submittedAt ?? r.updatedAt,
        enteredBy: r.enteredBy, step: r.approvalStep, approverIds: r.approverIds, link: `/accounts/receipts/${r.id}`,
      })),
    };
    const chequeReturns: Source = {
      docType: CHEQUE_RETURN_DOC.docType, label: 'Cheque returns',
      load: async (u, scope) => (await this.prisma.chequeReturn.findMany({
        where: { tenantId: u.tenantId, status: 'SB', isActive: true, branchId: branchIn(u), ...(scope ? { party: partyScope(scope) } : {}) }, include: { party: { select: { name: true } }, receipt: { select: { docNo: true } }, branch: { select: { code: true } } }, orderBy: { submittedAt: 'asc' }, take: 500,
      })).map((r) => ({
        id: r.id, number: `Return of ${r.receipt.docNo ?? 'a receipt'}`, party: r.party.name, branch: r.branch.code, amount: r.amount, since: r.submittedAt ?? r.updatedAt,
        enteredBy: r.enteredBy, step: r.approvalStep, approverIds: r.approverIds, link: `/accounts/cheque-returns/${r.id}`,
      })),
    };
    const journals: Source = {
      docType: JOURNAL_DOC.docType, label: 'Journals',
      load: async (u) => (await this.prisma.accVoucher.findMany({
        where: { tenantId: u.tenantId, status: 'SB', isActive: true, sourceType: null, branchId: branchIn(u) }, include: { branch: { select: { code: true } } }, orderBy: { submittedAt: 'asc' }, take: 500,
      })).map((r) => ({
        id: r.id, number: r.docNo ?? 'Journal (not numbered yet)', party: null, branch: r.branch.code, amount: r.totalDebit, since: r.submittedAt ?? r.updatedAt,
        enteredBy: r.enteredBy, step: r.approvalStep, approverIds: r.approverIds, link: `/accounts/journals/${r.id}`,
      })),
    };
    const payments: Source = {
      docType: PAYMENT_DOC.docType, label: 'Vendor payments',
      load: async (u) => (await this.prisma.payment.findMany({
        where: { tenantId: u.tenantId, status: 'SB', isActive: true, branchId: branchIn(u) }, include: { party: { select: { name: true } }, branch: { select: { code: true } } }, orderBy: { submittedAt: 'asc' }, take: 500,
      })).map((r) => ({
        id: r.id, number: r.docNo ?? 'Payment (not numbered yet)', party: r.party.name, branch: r.branch.code, amount: r.amount, since: r.submittedAt ?? r.updatedAt,
        enteredBy: r.enteredBy, step: r.approvalStep, approverIds: r.approverIds, link: `/accounts/vendor-payments/${r.id}`,
      })),
    };
    const notes: Source = {
      docType: NOTE_DOC.docType, label: 'Debit and credit notes',
      load: async (u) => (await this.prisma.note.findMany({
        where: { tenantId: u.tenantId, status: 'SB', isActive: true, branchId: branchIn(u) }, include: { party: { select: { name: true } }, branch: { select: { code: true } } }, orderBy: { submittedAt: 'asc' }, take: 500,
      })).map((r) => ({
        id: r.id, number: `${NOTE_KINDS[r.kind as NoteKind] ?? r.kind} against ${r.sourceNo ?? ''}`, party: r.party.name, branch: r.branch.code, amount: r.total, since: r.submittedAt ?? r.updatedAt,
        enteredBy: r.enteredBy, step: r.approvalStep, approverIds: r.approverIds, link: `/accounts/notes/${r.id}`,
      })),
    };
    const openings: Source = {
      docType: OPENING_DOC.docType, label: 'Opening balances',
      load: async (u) => (await this.prisma.openingBalance.findMany({
        where: { tenantId: u.tenantId, status: 'SB', isActive: true, branchId: branchIn(u) }, include: { branch: { select: { code: true } } }, orderBy: { submittedAt: 'asc' }, take: 500,
      })).map((r) => ({
        id: r.id, number: `Opening balances ${r.fyCode}`, party: null, branch: r.branch.code, amount: r.totalDebit, since: r.submittedAt ?? r.updatedAt,
        enteredBy: r.enteredBy, step: r.approvalStep, approverIds: r.approverIds, link: `/accounts/opening-balances/${r.id}`,
      })),
    };
    // Phase 5: after-sales documents waiting for approval, in the user's branches and party scope.
    const serviceRequests: Source = {
      docType: SERVICE_REQUEST_DOC.docType, label: 'Service requests',
      load: async (u, scope) => (await this.prisma.serviceRequest.findMany({
        where: { tenantId: u.tenantId, status: 'SB', isActive: true, branchId: branchIn(u), ...(scope ? { party: partyScope(scope) } : {}) },
        include: { party: { select: { name: true } }, branch: { select: { code: true } } }, orderBy: { submittedAt: 'asc' }, take: 500,
      })).map((r) => ({
        id: r.id, number: r.docNo, party: r.party.name, branch: r.branch.code, amount: r.estimatedCharges, since: r.submittedAt ?? r.updatedAt,
        enteredBy: r.enteredBy, step: r.approvalStep, approverIds: r.approverIds, link: `/service/requests/${r.id}`,
      })),
    };
    const freeReplacements: Source = {
      docType: FREE_REPLACEMENT_DOC.docType, label: 'Free replacement requests',
      load: async (u, scope) => (await this.prisma.freeReplacement.findMany({
        where: { tenantId: u.tenantId, status: 'SB', isActive: true, branchId: branchIn(u), ...(scope ? { party: partyScope(scope) } : {}) },
        include: { party: { select: { name: true } }, branch: { select: { code: true } } }, orderBy: { submittedAt: 'asc' }, take: 500,
      })).map((r) => ({
        id: r.id, number: r.docNo, party: r.party.name, branch: r.branch.code, amount: r.totalValue, since: r.submittedAt ?? r.updatedAt,
        enteredBy: r.enteredBy, step: r.approvalStep, approverIds: r.approverIds, link: `/service/free-replacements/${r.id}`,
      })),
    };
    const repairs: Source = {
      docType: REPAIR_DOC.docType, label: 'Repair job cards',
      load: async (u, scope) => (await this.prisma.repairJobcard.findMany({
        where: { tenantId: u.tenantId, status: 'SB', isActive: true, branchId: branchIn(u), ...(scope ? { party: partyScope(scope) } : {}) },
        include: { party: { select: { name: true } }, branch: { select: { code: true } } }, orderBy: { submittedAt: 'asc' }, take: 500,
      })).map((r) => ({
        id: r.id, number: r.docNo, party: r.party.name, branch: r.branch.code, amount: r.totalCharges, since: r.submittedAt ?? r.updatedAt,
        enteredBy: r.enteredBy, step: r.approvalStep, approverIds: r.approverIds, link: `/service/repairs/${r.id}`,
      })),
    };
    const salesReturns: Source = {
      docType: SALES_RETURN_DOC.docType, label: 'Sales returns',
      load: async (u, scope) => (await this.prisma.salesReturn.findMany({
        where: { tenantId: u.tenantId, status: 'SB', isActive: true, branchId: branchIn(u), ...(scope ? { party: partyScope(scope) } : {}) },
        include: { party: { select: { name: true } }, branch: { select: { code: true } } }, orderBy: { submittedAt: 'asc' }, take: 500,
      })).map((r) => ({
        id: r.id, number: r.docNo, party: r.party.name, branch: r.branch.code, amount: r.totalValue, since: r.submittedAt ?? r.updatedAt,
        enteredBy: r.enteredBy, step: r.approvalStep, approverIds: r.approverIds, link: `/service/returns/${r.id}`,
      })),
    };
    // 5g: bulk messages waiting for another user's approval.
    const bulkMessages: Source = {
      docType: BULK_MESSAGE_DOC.docType, label: 'Bulk messages',
      load: async (u) => (await this.prisma.bulkMessage.findMany({
        where: { tenantId: u.tenantId, status: 'SB', isActive: true, branchId: branchIn(u) }, include: { branch: { select: { code: true } } }, orderBy: { submittedAt: 'asc' }, take: 500,
      })).map((r) => ({
        id: r.id, number: `${r.docNo} (${r.recipientCount} recipients)`, party: null, branch: r.branch.code, amount: new Prisma.Decimal(0), since: r.submittedAt ?? r.updatedAt,
        enteredBy: r.enteredBy, step: r.approvalStep, approverIds: r.approverIds, link: `/admin/communication/bulk/${r.id}`,
      })),
    };
    // 5h: staff expense claims waiting for their reporting head (a claimant with no head: any approver), never the claimant.
    const expenses = (Object.values(EXPENSE_CLAIM_TYPES)).map((t): Source => ({
      docType: t.docType, label: t.plural,
      load: async (u) => (await this.prisma.expenseClaim.findMany({
        where: { tenantId: u.tenantId, claimType: Object.keys(EXPENSE_CLAIM_TYPES).find((k) => EXPENSE_CLAIM_TYPES[k as keyof typeof EXPENSE_CLAIM_TYPES].docType === t.docType), status: 'SB', isActive: true, branchId: branchIn(u), userId: { not: u.userId }, user: { OR: [{ reportsToId: u.userId }, { reportsToId: null }] } },
        include: { user: { select: { fullName: true } }, branch: { select: { code: true } } }, orderBy: { submittedAt: 'asc' }, take: 500,
      })).map((r) => ({
        id: r.id, number: r.docNo, party: r.user.fullName, branch: r.branch.code, amount: r.total, since: r.submittedAt ?? r.updatedAt,
        enteredBy: r.enteredBy, step: r.approvalStep, approverIds: r.approverIds, link: `/expenses/${t.path}/${r.id}`,
      })),
    }));
    return [...docs, orders, boms, prodOrders, jobCards, invoices, challans, indents, pos, gatePasses, grns, gams, memos, issues, issueReturns, vendorBills, receipts, chequeReturns, payments, journals, notes, openings, serviceRequests, freeReplacements, repairs, salesReturns, bulkMessages, ...expenses, ...masters, prices];
  }

  /**
   * Sales activity that waits for the user (5f): their own inquiries and visits with a next action due, their lines
   * that still need a quotation, and for the service desk the lines that ask for service. Nothing is approved here.
   */
  private async followUps(u: AuthUser, scope: string[] | null, now: Date): Promise<MyWorkGroup[]> {
    const open = { tenantId: u.tenantId, status: 'OP', isActive: true, branchId: { in: u.branches.map((b) => b.id) } };
    const include = { party: { select: { name: true } }, branch: { select: { code: true } } } as const;
    const sees = (kind: string) => u.permissions.includes(kind === 'INQUIRY' ? 'sal.inquiry.view' : 'sal.visit.view');
    const item = (r: { id: string; docNo: string; kind: string; prospectName: string | null; party: { name: string } | null; branch: { code: string } }, since: Date): MyWorkItem => ({
      id: r.id, number: r.docNo, party: r.party?.name ?? r.prospectName, branch: r.branch.code, amount: '0.00', waitingSince: since, ageDays: ageInDays(since, now), step: null, link: `/sales/${r.kind === 'INQUIRY' ? 'inquiries' : 'visits'}/${r.id}`,
    });
    const out: MyWorkGroup[] = [];
    const add = (type: string, label: string, items: MyWorkItem[]) => { if (items.length) out.push({ type, label, items }); };
    const today = new Date(now.toISOString().slice(0, 10));
    const due = await this.prisma.salesActivity.findMany({ where: { ...open, ownerId: u.userId, nextActionOn: { lte: today } }, include, orderBy: { nextActionOn: 'asc' }, take: 200 });
    add('sal.follow_up', 'Follow-ups due', due.filter((r) => sees(r.kind)).map((r) => item(r, r.nextActionOn!)));
    if (u.permissions.includes('sal.quotation.create')) {
      const rows = await this.prisma.salesActivity.findMany({ where: { ...open, ownerId: u.userId, lines: { some: { quotationRequired: true, quotationId: null } } }, include, orderBy: { docDate: 'asc' }, take: 200 });
      add('sal.to_quote', 'Quotations asked for', rows.filter((r) => sees(r.kind)).map((r) => item(r, r.docDate)));
    }
    if (u.permissions.includes('ser.service_request.create')) {
      const rows = await this.prisma.salesActivity.findMany({ where: { ...open, ...(scope ? { party: partyScope(scope) } : {}), lines: { some: { serviceRequired: true, serviceRequestId: null } } }, include, orderBy: { docDate: 'asc' }, take: 200 });
      add('ser.to_request', 'Service asked for by sales', rows.filter((r) => sees(r.kind)).map((r) => item(r, r.docDate)));
    }
    return out;
  }

  async list(u: AuthUser): Promise<{ groups: MyWorkGroup[]; total: number }> {
    const scope = await scopeUserIds(this.prisma, u);
    const now = new Date();
    const groups: MyWorkGroup[] = [];
    for (const src of this.sources()) {
      const permission = `${src.docType}.approve`;
      if (!u.permissions.includes(permission)) continue;
      const [rows, grants] = await Promise.all([src.load(u, scope), this.approvals.grantsFor(u, permission)]);
      const chains = new Map<string, ChainStep[]>();
      const items: MyWorkItem[] = [];
      for (const r of rows) {
        const key = r.amount.toFixed(2);
        if (!chains.has(key)) chains.set(key, await this.approvals.chain(u.tenantId, src.docType, r.amount));
        try {
          // The same decision the approve action makes; a refusal means it is not this user's to approve.
          decideApproval({ chain: chains.get(key)!, atStep: r.step, grants, amount: r.amount, permission, userId: u.userId, entryUserId: r.enteredBy, approvedBy: r.approverIds });
        } catch {
          continue;
        }
        items.push({ id: r.id, number: r.number, party: r.party, branch: r.branch, amount: r.amount.toFixed(2), waitingSince: r.since, ageDays: ageInDays(r.since, now), step: r.step, link: r.link });
      }
      if (items.length) groups.push({ type: src.docType, label: src.label, items });
    }
    groups.push(...(await this.followUps(u, scope, now)));
    return { groups, total: groups.reduce((n, g) => n + g.items.length, 0) };
  }
}

@ApiTags('workflow')
@Controller('my-work')
export class MyWorkController {
  constructor(private svc: MyWorkService) {}

  /** Any signed-in user (05 base access): what waits for them to approve. No permission key; rows follow their rights. */
  @Get()
  list(@CurrentUser() u: AuthUser) { return this.svc.list(u); }
}
