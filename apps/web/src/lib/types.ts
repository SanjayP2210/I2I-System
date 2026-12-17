import type { TenantSettings as SharedSettings } from '@erp/shared';
import type { BranchChoice, YearChoice } from './workContext';

/** API shapes used by the web app (mirror apps/api responses). Decimals arrive as strings. */

export interface Profile {
  userId: string;
  tenantId: string;
  username: string;
  fullName: string;
  /** The company has master approval on (Settings): show approval status and Keep as draft. */
  masterApprovalRequired?: boolean;
  tenantName: string;
  tenantCode: string;
  permissions: string[];
  isAdmin: boolean;
  hiddenFields: string[];
  /** Branches this user works in, and the company's years (current first). */
  branches: BranchChoice[];
  financialYears: YearChoice[];
  /** Branch and year of this session, as the server checked them (null until chosen). */
  context: { branch: BranchChoice | null; fy: { id: string; code: string; isOpen: boolean } | null };
}

/** Every list endpoint returns this envelope. */
export interface Page<T> { items: T[]; total: number; page: number; pageSize: number }

/** Master approval fields of parties, items and ledgers (maker-checker when the company setting is on). */
export interface MasterApprovalFields {
  approvalStatus: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED';
  enteredBy: string | null; enteredByName: string | null; approvedBy: string | null; approvedByName: string | null;
  approvedAt: string | null; rejectReason: string | null;
}

export interface Party extends MasterApprovalFields {
  id: string; code: string; name: string; type: 'CUSTOMER' | 'VENDOR' | 'BOTH';
  gstin: string | null; pan: string | null; phone: string | null; email: string | null; noPromotions?: boolean; isActive: boolean; rowVersion: number;
  cityId: string | null; stateId: string | null; paymentTermId: string | null;
  city: { id: string; name: string } | null;
  state: { id: string; code: string; name: string; gstStateCode: string | null } | null;
  paymentTerm: { id: string; code: string; name: string } | null;
  regionId?: string | null; industryId?: string | null;
  region?: { id: string; name: string } | null;
  industry?: { id: string; name: string } | null;
  /** Sales scope: the marketing user who owns the party. */
  marketingUserId?: string | null;
  marketingUser?: { id: string; fullName: string } | null;
  /** 4b: credit limit (null: none) and the TDS section of a vendor's bills; the party's own ledger. */
  creditLimit?: string | null;
  tdsSectionId?: string | null;
  tdsSection?: { id: string; code: string; name: string; ratePct: string | number } | null;
  ledger?: { id: string; code: string; name: string } | null;
}

export interface Item extends MasterApprovalFields {
  id: string; code: string; name: string; uomId: string; hsnId: string | null;
  uom: { id: string; code: string; name: string };
  hsn: { id: string; code: string; description: string; taxCategory?: string; tax: { code: string; rate: string } } | null;
  salesRate: string; purchaseRate?: string; isActive: boolean; rowVersion: number;
  itemGroup?: string | null; itemType?: string | null; source?: string | null; taxCategory?: string | null; warrantyMonths?: number | null;
}

export interface Ledger extends MasterApprovalFields {
  id: string; code: string; name: string; group: 'ASSET' | 'LIABILITY' | 'INCOME' | 'EXPENSE';
  openingBalance: string; isActive: boolean; rowVersion: number;
}

export interface Role {
  id: string; key: string | null; name: string; description: string | null; isSystem: boolean; isActive: boolean; rowVersion: number;
  /** Sales scope: users whose every role has this see only their own (and their reports') parties. */
  ownPartiesOnly?: boolean;
  permissions: { permission: string; approvalLimit: string | null }[];
  hiddenFields: { field: string }[];
  _count: { users: number };
}

export interface User {
  id: string; username: string; fullName: string; email: string | null; isActive: boolean; rowVersion: number;
  /** Set while sign-in is locked after too many failed attempts; a password reset lifts it. */
  lockedUntil?: string | null;
  reportsToId?: string | null;
  reportsTo?: { id: string; fullName: string } | null;
  roles: { role: { id: string; name: string } }[];
  branches: { branch: BranchChoice }[];
}

export interface Branch {
  id: string; code: string; name: string; gstin: string | null; stateCode: string | null; address: string | null;
  stateId: string | null; state: { id: string; code: string; name: string; gstStateCode: string | null } | null;
  /** The main godown (3a-2): dispatch lines start with it. */
  godownDefaultId?: string | null; godownDefault?: { id: string; code: string; name: string } | null;
  isActive: boolean; rowVersion: number;
}

export interface FinancialYear {
  id: string; code: string; startDate: string; endDate: string; isCurrent: boolean; isOpen: boolean; isActive: boolean; rowVersion: number;
}

/** Settings as GET /settings returns them: the company's settings plus the rowVersion to send back on save. */
export type TenantSettings = SharedSettings & { rowVersion: number };

export interface AuditRow {
  id: string; userId: string | null; username: string | null; action: string; entity: string;
  entityId: string | null; before: unknown; after: unknown; createdAt: string;
}

export interface ImportReport {
  dryRun: boolean; total: number; valid: number; duplicates: number; created: number;
  errors: { row: number; message: string }[];
}

/** A line of the Number Series page: a stored series, or one not yet used (id null) as it would start. */
export interface NumberSeries {
  id: string | null; docType: string; label: string; fyCode: string;
  scope: 'BRANCH' | 'GSTIN'; branchId: string; gstin: string | null; branchCodes: string[];
  pattern: string; prefix: string; padding: number; restartRule: 'FY' | 'CONTINUE';
  nextNo: number; issued: number; lastNumber: string | null; nextNumber: string; locked: boolean;
  tenantCode: string; rowVersion: number | null;
}

export interface Device {
  id: string; userId: string; name: string; userAgent: string | null; status: 'REQUESTED' | 'APPROVED' | 'BLOCKED';
  lastSeenAt: string; decidedAt: string | null; createdAt: string; rowVersion: number;
  user: { id: string; username: string; fullName: string };
}

export interface ApprovalRule {
  id: string; docType: string; docTypeLabel: string; step: number; minAmount: string; maxAmount: string | null;
  roleId: string; role: { id: string; name: string }; isActive: boolean; rowVersion: number;
}

export interface ApprovalChain {
  docType: string; docTypeLabel: string; amount: string;
  steps: { ruleId: string; step: number; roleId: string; roleName: string; minAmount: string; maxAmount: string | null }[];
}

/** A quotation or proforma line as the API returns it (costPrice and margin are absent for roles that hide them). */
export interface SalesLine {
  id: string; seq: number; itemId: string; description: string | null; deliveryDays: number | null;
  item: { id: string; code: string; name: string }; uom: { id: string; code: string }; hsn: { id: string; code: string };
  gstRate: string; qty: string; listRate: string; discPct: string; rate: string; amount: string;
  cgstAmount: string; sgstAmount: string; igstAmount: string; costPrice?: string; margin?: number | null;
  /** The category the line was saved with (01 #41): not Taxable means 0% GST. */
  taxCategory: TaxCategoryCode;
}

/** Quotation or proforma (Phase 2a). Status codes: DR, SB, AU, RJ, CL, CN. */
export interface SalesDoc {
  id: string; docNo: string; displayNo: string; docDate: string; status: 'DR' | 'SB' | 'AU' | 'RJ' | 'CL' | 'CN'; reason: string | null; rowVersion: number;
  partyId: string; party: { id: string; code: string; name: string; gstin: string | null; state: { name: string } | null };
  branch: { code: string; name: string };
  contactName: string | null; contactPhone: string | null; contactEmail: string | null;
  paymentTermId: string | null; paymentTerm: { id: string; code: string; name: string } | null;
  deliveryTerms: string | null; terms: { term: string; text: string }[]; notes: string | null;
  intraState: boolean; subTotal: string; discountTotal: string; taxableTotal: string; nonTaxableTotal: string; cgstTotal: string; sgstTotal: string; igstTotal: string; taxTotal: string; grandTotal: string;
  enteredByName: string | null; authByName: string | null; authAt: string | null; submittedAt: string | null; approvalStep: number | null;
  lines: SalesLine[];
  // quotation
  revision?: number; validUntil?: string | null; acceptedAt?: string | null; quoteById?: string | null; quoteBy?: { id: string; fullName: string } | null;
  revisions?: { revision: number; at: string; grandTotal: string }[];
  proformas?: { id: string; docNo: string; status: string }[];
  // proforma
  quotationId?: string | null; quotation?: { id: string; docNo: string; revision: number } | null; order?: { id: string; docNo: string; status: string } | null; poNo?: string | null; poDate?: string | null;
}

export interface SalesDocRow {
  id: string; docNo: string; revision?: number; docDate: string; status: SalesDoc['status']; grandTotal: string; acceptedAt?: string | null;
  party: { id: string; code: string; name: string };
}

export interface MyWorkGroup {
  type: string; label: string;
  items: { id: string; number: string; party: string | null; branch: string | null; amount: string; waitingSince: string; ageDays: number; step: number | null; link: string }[];
}

/** An order line as the API returns it (costPrice and margin are absent for roles that hide them). */
export interface OrderLine extends Omit<SalesLine, 'deliveryDays'> {
  remarks: string | null; blocked: number; pendingToBlock: number; available: number;
}

export interface StockBlockRow {
  id: string; orderId: string; lineId: string; itemId: string; qty: string; status: 'ACTIVE' | 'RELEASED'; remarks: string | null;
  createdAt: string; releasedAt: string | null; releaseReason: string | null; rowVersion: number;
  item: { code: string; name: string }; line: { seq: number; qty?: string };
  order?: { id: string; docNo: string; party: { name: string } };
  blockedByName?: string | null; releasedByName?: string | null;
}

/** Order (Phase 2b). Status codes B, A, H, PE, E, F, X, D, OB (packages/shared statuses.ts). */
export interface Order {
  /** 5b: the free-replacement request this order came from. */
  freeReplacement?: { id: string; docNo: string } | null;
  id: string; docNo: string; docDate: string; deliveryDate: string | null; status: 'B' | 'A' | 'H' | 'PE' | 'E' | 'F' | 'X' | 'D' | 'OB'; draft: boolean; reason: string | null; rowVersion: number;
  partyId: string; party: { id: string; code: string; name: string; gstin: string | null; state: { name: string } | null };
  invoiceToId: string | null; invoiceTo: { id: string; code: string; name: string } | null; deliveryAddress: string | null; invoiceAddress: string | null;
  branch: { code: string; name: string }; poNo: string | null; poDate: string | null; orderType: string; dispatchRemarks: string | null;
  orderById: string | null; orderBy: { id: string; fullName: string } | null; orderBy2Id: string | null; orderBy2: { id: string; fullName: string } | null;
  paymentTermId: string | null; paymentTerm: { id: string; code: string; name: string; advancePct: string; days: number } | null;
  advancePct: string; advanceAmount: string; creditDays: number; terms: { term: string; text: string }[]; notes: string | null;
  intraState: boolean; subTotal: string; discountTotal: string; taxableTotal: string; nonTaxableTotal: string; cgstTotal: string; sgstTotal: string; igstTotal: string; taxTotal: string; grandTotal: string; totalQty: string;
  taxPanel: { title: string; rate: number; amount: number }[];
  revision: number; revisions: { revision: number; at: string; status: string; grandTotal: string | number }[];
  enteredByName: string | null; authByName: string | null; authAt: string | null; approvalStep: number | null; authBy: string | null;
  quotation: { id: string; docNo: string; revision: number } | null; parent: { id: string; docNo: string } | null;
  children: { id: string; docNo: string; status: Order['status']; grandTotal: string }[];
  paymentTermsConfirmed: boolean; advanceReceived: string; confirmedAmount: string; clearanceRemarks: string | null; clearedAt: string | null; clearedByName: string | null;
  planningReleasedAt: string | null; planningReleasedByName: string | null;
  designStart: string | null; designEnd: string | null; purchaseStart: string | null; purchaseEnd: string | null; productionStart: string | null; productionEnd: string | null;
  bomStatus: OrderBomStatus; orderBomId: string | null;
  prodOrders: { id: string; docNo: string; status: ProdStatus; qty: string; completedQty: string; item: { code: string; name: string } }[];
  lines: OrderLine[]; stockBlocks: StockBlockRow[];
}

export interface OrderRow {
  id: string; docNo: string; docDate: string; status: Order['status']; draft: boolean; grandTotal: string; poNo: string | null; orderType: string;
  deliveryDate: string | null; clearedAt: string | null; party: { id: string; code: string; name: string };
  bomStatus: OrderBomStatus; prodOrders: number;
  planningReleasedAt?: string | null; productionStart?: string | null; productionEnd?: string | null; designStart?: string | null; designEnd?: string | null; purchaseStart?: string | null; purchaseEnd?: string | null;
  rowVersion?: number;
}

// ---------------------------------------------------------------- production (Phase 2c)

export type OrderBomStatus = 'NONE' | 'PARTIAL' | 'FULL';
export type BomStatus = 'DR' | 'SB' | 'AU' | 'RJ';
export type ProdStatus = 'DR' | 'SB' | 'AU' | 'RJ' | 'CL' | 'CN';
export interface BomLine {
  id: string; seq: number; itemId: string; qty: string; scrapPct: string; remarks: string | null;
  item: { id: string; code: string; name: string; source: string | null }; uom: { id: string; code: string }; costPrice?: number;
}
export interface BomRow { id: string; itemId: string; name: string; status: BomStatus; revision: number; updatedAt: string; lineCount: number; item: { id: string; code: string; name: string } }
export interface Bom {
  id: string; itemId: string; name: string; remarks: string | null; status: BomStatus; reason: string | null; revision: number; rowVersion: number;
  revisions: { revision: number; at: string; lines: unknown[] }[]; approvalStep: number | null;
  item: { id: string; code: string; name: string; uom: { code: string } }; lines: BomLine[]; costPrice?: number;
  enteredByName: string | null; authByName: string | null; authAt: string | null; linkedOrders: { id: string; docNo: string; revision: number | null }[];
}
export interface OrderBomLine extends BomLine {
  productItemId: string; productItem: { id: string; code: string; name: string }; origin: 'MASTER' | 'ADDED'; changed: boolean; masterRevision: number | null; requiredQty: number;
}
export interface OrderBomView {
  order: { id: string; docNo: string; status: Order['status']; docDate: string; deliveryDate: string | null; party: { id: string; name: string } };
  products: { id: string; code: string; name: string; orderQty: number }[];
  bomStatus: OrderBomStatus;
  orderBom: { id: string; remarks: string | null; rowVersion: number; updatedAt: string; costPrice?: number; lines: OrderBomLine[] } | null;
}
export interface OrderBomRow {
  id: string; docNo: string; docDate: string; status: Order['status']; deliveryDate: string | null; orderType: string; party: { name: string };
  products: { code: string; name: string }[]; orderBomId: string | null; bomLines: number; bomStatus: OrderBomStatus;
}
export interface ProdProduct { itemId: string; code: string; name: string; orderQty: number; onProduction: number; pendingQty: number; bomLines: number }
export interface ProdOrderRow {
  id: string; docNo: string; docDate: string; status: ProdStatus; qty: string; completedQty: string; plannedStart: string | null; plannedEnd: string | null;
  order: { id: string; docNo: string; status: Order['status']; party: { name: string } }; item: { code: string; name: string }; uom: { code: string };
}
export interface ProdOrder extends ProdOrderRow {
  orderId: string; itemId: string; remarks: string | null; reason: string | null; rowVersion: number; approvalStep: number | null;
  startedAt: string | null; completedAt: string | null; authAt: string | null; enteredByName: string | null; authByName: string | null;
  branch: { code: string; name: string }; product: ProdProduct | null;
  order: ProdOrderRow['order'] & { productionStart: string | null; productionEnd: string | null };
  progress: { id: string; entryDate: string; qty: string; remarks: string | null; byName: string | null; createdAt: string }[];
}
export interface EligibleOrder { id: string; docNo: string; productionStart: string | null; productionEnd: string | null; party: { name: string }; products: ProdProduct[] }

// ---------------------------------------------------------------- slice 2d-1: Invoice Clearance and Invoice Entry

export type InvoiceClearanceStatusCode = 'PENDING' | 'RELEASED' | 'OVERRIDDEN';
export type PaymentStatusCode = 'PENDING' | 'RECEIVED' | 'CREDIT_OK';
export type ClearancePaymentBasisCode = 'RECEIPTS' | 'MANUAL_MARKER' | 'CREDIT_TERMS' | 'NO_PAYMENT_STEP';
export interface InvoiceClearanceRow {
  id: string; orderId: string; status: InvoiceClearanceStatusCode; rowVersion: number; requestedAt: string;
  productionCompletedAt: string | null; override: boolean; overrideReason: string | null; releasedBy: string | null; releasedAt: string | null;
  basis: 'ADVANCE' | 'CREDIT' | 'FREE_REPLACEMENT'; invoicedTotal: string; stop: { code: string; message: string } | null;
  /** 4a: what the advance needs and what posted receipts cover; wouldPassBy is the basis a release now would record. */
  payment?: { required: string; covered: string; coveredAt: string | null; wouldPassBy: ClearancePaymentBasisCode | null };
  /** The basis the release recorded (null when overridden or released before 4a). */
  paymentBasis?: ClearancePaymentBasisCode | null;
  /** 4b: a credit client's overdue bills, what it owes, its limit and what the order adds (null otherwise). */
  credit?: CreditPositionView | null;
  order: {
    id: string; docNo: string; docDate: string; deliveryDate: string | null; status: Order['status']; orderType: string; creditDays: number; advancePct: string;
    grandTotal: string; confirmedAmount: string | null; clearedAt: string | null; paymentStatus: PaymentStatusCode; paymentStatusAt: string | null;
    paymentStatusRemarks: string | null; rowVersion: number; party: { id: string; code: string; name: string }; orderBy: { fullName: string } | null;
  };
}

export type InvoiceStatusCode = 'DR' | 'SB' | 'AU' | 'RJ' | 'CN';
export type TaxCategoryCode = 'TAXABLE' | 'NIL_RATED' | 'EXEMPT' | 'NON_GST' | 'ZERO_RATED';
export interface InvoiceRow {
  id: string; docNo: string | null; docDate: string; invoiceType: string; status: InvoiceStatusCode; invoiceTotal: string; rowVersion: number;
  party: { id: string; code: string; name: string }; order: { id: string; docNo: string };
}
export interface InvoiceLine {
  id: string; seq: number; orderLineId: string; item: { id: string; code: string; name: string }; uom: { code: string }; hsn: { code: string };
  qty: string; listRate: string; discPct: string; rate: string; amount: string; gstRate: string; taxCategory: TaxCategoryCode;
  cgstAmount: string; sgstAmount: string; igstAmount: string; description: string | null; serialNos: string | null; remarks: string | null;
  /** Set when the line comes from a challan line: its serials are recorded on the challan. */
  challanLineId: string | null;
  /** Dispatch serial numbers (register, slice 2d-2). */
  serials: string[];
  /** Where the goods leave from (3a-2); null on lines saved before. */
  godownId: string | null; locationId: string | null; godown: { id: string; code: string; name: string } | null; location: { id: string; code: string; name: string } | null;
}
export interface Invoice extends InvoiceRow {
  orderId: string; gstin: string; intraState: boolean; reason: string | null; approvalStep: number | null;
  billToAddress: string | null; shipToId: string | null; shipToAddress: string | null; poNo: string | null; poDate: string | null;
  transporterName: string | null; transporterGstin: string | null; transportMode: string | null; vehicleNo: string | null; lrNo: string | null; lrDate: string | null; remarks: string | null;
  subTotal: string; discountTotal: string; taxableTotal: string; nonTaxableTotal: string; cgstTotal: string; sgstTotal: string; igstTotal: string; taxTotal: string;
  grandTotal: string; roundOff: string; totalQty: string; enteredByName: string | null; authByName: string | null; authAt: string | null;
  branch: { id: string; code: string; name: string; gstin: string | null };
  order: { id: string; docNo: string; status: Order['status']; orderType: string; poNo: string | null };
  lines: InvoiceLine[];
  challanId: string | null; challan: { id: string; docNo: string | null; status: ChallanStatusCode } | null;
  einvoiceStatus: EinvoiceStatusCode; irn: string | null; irnAt: string | null; ackNo: string | null; ackDate: string | null; signedQr: string | null;
  ewayNo: string | null; ewayDate: string | null; ewayValidUntil: string | null; irnCancelledAt: string | null;
}

// ---------------------------------------------------------------- slice 2d-2: challan, serials, e-invoice

export type EinvoiceStatusCode = 'NOT_REQUIRED' | 'PENDING' | 'GENERATED' | 'FAILED' | 'CANCEL_PENDING' | 'CANCELLED' | 'CANCEL_FAILED';
export interface PendingIrnRow extends InvoiceRow { einvoiceStatus: EinvoiceStatusCode }
export interface EinvoiceJob {
  id: string; operation: 'GENERATE' | 'CANCEL'; provider: string; status: 'QUEUED' | 'RUNNING' | 'SUCCESS' | 'FAILED' | 'SKIPPED'; attempts: number; maxAttempts: number;
  error: string | null; irn: string | null; ackNo: string | null; ewayNo: string | null; createdAt: string; finishedAt: string | null;
}
export interface GspCredentialsView { hasPassword: boolean; hasClientId: boolean; hasClientSecret: boolean; updatedAt: string | null; rowVersion: number }

export type ChallanStatusCode = 'DR' | 'SB' | 'AU' | 'RJ' | 'CN';
export type ChallanTypeCode = 'AGAINST_ORDER' | 'SAMPLE' | 'RETURNABLE' | 'REPAIR_RETURN';
export interface ChallanRow {
  id: string; docNo: string | null; docDate: string; challanType: ChallanTypeCode; status: ChallanStatusCode; totalQty: string; totalValue: string; vehicleNo: string | null; rowVersion: number;
  party: { id: string; code: string; name: string }; order: { id: string; docNo: string } | null; invoices: { id: string; docNo: string | null; status: InvoiceStatusCode }[];
}
export interface ChallanLine {
  id: string; seq: number; orderLineId: string | null; item: { id: string; code: string; name: string }; uom: { code: string }; qty: string; rate: string; amount: string;
  description: string | null; remarks: string | null; serials: string[];
  /** 5e: back on authorised return GRNs, and on any live one. */
  returned?: number; returning?: number;
  /** Where the goods leave from (3a-2); null on lines saved before. */
  godownId: string | null; locationId: string | null; godown: { id: string; code: string; name: string } | null; location: { id: string; code: string; name: string } | null;
}
export interface Challan extends Omit<ChallanRow, 'invoices'> {
  orderId: string | null; partyId: string; shipToAddress: string | null; transporterName: string | null; lrNo: string | null; lrDate: string | null; ewayNo: string | null;
  remarks: string | null; reason: string | null; approvalStep: number | null; enteredByName: string | null; authByName: string | null; authAt: string | null;
  expectedReturnDate?: string | null; returnGrns?: { id: string; docNo: string; status: string }[];
  branch: { id: string; code: string; name: string }; invoices: { id: string; docNo: string | null; status: InvoiceStatusCode }[];
  liveInvoice: { id: string; docNo: string | null; status: InvoiceStatusCode } | null; lines: ChallanLine[];
}
export interface ChallanEligibleOrder { id: string; docNo: string; party: { id: string; code: string; name: string } }
export interface SerialRow {
  id: string; serialNo: string; status: 'LIVE' | 'RELEASED'; releasedReason: string | null; createdAt: string;
  item: { id: string; code: string; name: string }; party: { id: string; name: string };
  challan: { id: string; docNo: string | null; docDate: string } | null; invoice: { id: string; docNo: string | null; docDate: string } | null;
}
export interface InvoiceEligibleOrder { id: string; docNo: string; orderType: string; intraState: boolean; party: { id: string; code: string; name: string } }
export interface InvoiceFromOrder {
  id: string; docNo: string; status: Order['status']; orderType: string; intraState: boolean; released: boolean; suggestedType: string;
  party: { id: string; code: string; name: string }; invoiceAddress: string | null; deliveryAddress: string | null;
  lines: { id: string; seq: number; itemId: string; item: { code: string; name: string }; uom: { code: string }; hsn: { code: string }; qty: string; listRate: string; discPct: string; rate: string; taxCategory: TaxCategoryCode; invoiced: number; pending: number }[];
}
export interface OverrideRow { id: string; rule: string; entity: string; entityId: string; docNo: string | null; approver: string | null; reason: string; at: string }

// ---------------------------------------------------------------- accounts (Phase 4a)

export type AccDocStatusCode = 'DR' | 'SB' | 'AU' | 'RJ' | 'CN';
export interface AccRef { id: string; code: string; name: string }
export interface BankDetails { instrumentNo: string | null; instrumentDate: string | null; bankName: string | null }
export interface ReceiptRow {
  id: string; docNo: string | null; docDate: string; /** RT: its cheque came back (a cheque return was posted). */ status: AccDocStatusCode | 'RT'; rowVersion: number; mode: string | null;
  party: AccRef; ledger: AccRef; order: { id: string; docNo: string } | null;
  amount: string; allocatedAmount: string; advance: string;
  /** Absent for a role that hides bank_details. */
  bankDetails?: BankDetails;
}
export interface Posting { id: string; txnDate: string; ledgerId: string; ledgerCode: string; ledgerName: string; debit: string; credit: string; reversal: boolean; narration: string | null }
export interface ReceiptAllocation {
  id: string; openItemId: string; amount: string; status: 'PLANNED' | 'ACTIVE' | 'RELEASED';
  openItem: { id: string; docNo: string | null; docDate: string; dueDate: string; amount: string; settledAmount: string; status: string; orderId: string | null };
}
export interface Receipt extends ReceiptRow {
  partyId: string; ledgerId: string; orderId: string | null; voucherId: string | null; remarks: string | null; reason: string | null;
  enteredByName: string | null; authByName: string | null; allocations: ReceiptAllocation[]; postings: Posting[];
  chequeReturns?: { id: string; docNo: string | null; docDate: string; fyCode: string; status: AccDocStatusCode }[];
}
/** Phase 6 follow-up: a receipt the bank sent back. */
export interface ChequeReturnBill { amount: string; openItem: { docNo: string | null; docDate: string; dueDate: string } }
export interface ChequeReturnRow {
  id: string; docNo: string | null; docDate: string; status: AccDocStatusCode; rowVersion: number; receiptId: string; returnReason: string; amount: string; party: AccRef; ledger: AccRef;
  receipt: { id: string; docNo: string | null; docDate: string; fyCode: string; mode: string; status: string; amount: string; bankDetails?: BankDetails };
}
export interface ChequeReturn extends ChequeReturnRow { remarks: string | null; reason: string | null; enteredByName: string | null; authByName: string | null; bills: ChequeReturnBill[]; postings: Posting[] }
export interface ReturnableReceipt { id: string; docNo: string | null; docDate: string; fyCode: string; mode: string; amount: string; party: AccRef; ledger: AccRef; bankDetails?: BankDetails; allocations: ChequeReturnBill[] }
export interface OpenBill { id: string; docNo: string | null; docDate: string; dueDate: string; amount: string; settledAmount: string; outstanding: string; orderId: string | null }
export interface OpenItemsForParty { items: OpenBill[]; suggestion: { openItemId: string; amount: number }[]; advance: number; partyAdvance: string }

export interface JournalRow {
  id: string; docNo: string | null; docDate: string; status: AccDocStatusCode; rowVersion: number;
  adjustReason: string; narration: string | null; refNo: string | null; totalDebit: string; totalCredit: string;
}
export interface JournalLine { id?: string; ledgerId: string; ledger: AccRef; debit: string; credit: string; remarks: string | null }
export interface Journal extends JournalRow {
  lines: JournalLine[]; postings: Posting[]; reason: string | null; enteredByName: string | null; authByName: string | null;
  /** A journal the year-end close proposed: the closing stock, or its reversal in the next year. */
  purpose?: 'CLOSING_STOCK' | 'CLOSING_STOCK_REVERSAL' | null;
  reversalOf?: { id: string; docNo: string | null; fyCode: string } | null;
  reversals?: { id: string; docNo: string | null; fyCode: string; docDate: string }[];
}

export interface AgeingBucketDef { key: string; label: string }
export interface ReceivableRow {
  partyId: string; partyCode: string; partyName: string; bills: number; oldestDue: string | null;
  outstanding: number; overdue: number; buckets: Record<string, number>; advance: number; net: number;
}
export interface ReceivablesPage extends Page<ReceivableRow> {
  summary: { asOf: string; buckets: AgeingBucketDef[]; totals: Record<string, number>; outstanding: number; overdue: number; advance: number; net: number };
}
export interface ReceivableBill {
  id: string; docNo: string | null; docDate: string; dueDate: string; amount: number; settledAmount: number; outstanding: number; daysPastDue: number; bucketLabel: string;
}

export interface PartyBalanceRow {
  partyId: string; partyCode: string; partyName: string; ledgerId: string | null; ledgerCode: string | null;
  debit: number; credit: number; balance: number; balanceLabel: string; outstanding: number; advance: number;
}
export interface PartyBalancePage extends Page<PartyBalanceRow> {
  summary: { debit: number; credit: number; balance: number; outstanding: number; advance: number };
}

export interface LedgerViewRow {
  id: string; txnDate: string; voucherCode: string; voucherName: string; docType: string; docId: string; docNo: string | null;
  partyName: string | null; narration: string | null; debit: number; credit: number; balance: number; balanceLabel: string; reversal: boolean;
}
export interface LedgerViewPage extends Page<LedgerViewRow> {
  summary: {
    ledger: AccRef & { group: string }; from: string; to: string;
    /** Absent when the role hides opening_balance: then no opening row is shown. */
    openingBalance?: number; openingLabel?: string;
    totalDebit: number; totalCredit: number; closingBalance: number; closingLabel: string;
  };
}

export const MAPPING_LEDGERS = [
  ['salesLedgerId', 'salesLedger', 'Sales'], ['cgstLedgerId', 'cgstLedger', 'CGST output'], ['sgstLedgerId', 'sgstLedger', 'SGST output'],
  ['igstLedgerId', 'igstLedger', 'IGST output'], ['roundOffLedgerId', 'roundOffLedger', 'Round off'], ['receivableLedgerId', 'receivableLedger', 'Receivable control (debtors)'],
  // 4b: purchase posting, payables, TDS and opening balances.
  ['purchaseLedgerId', 'purchaseLedger', 'Purchase'], ['cgstInLedgerId', 'cgstInLedger', 'CGST input'], ['sgstInLedgerId', 'sgstInLedger', 'SGST input'],
  ['igstInLedgerId', 'igstInLedger', 'IGST input'], ['payableLedgerId', 'payableLedger', 'Payable control (creditors)'], ['tdsPayableLedgerId', 'tdsPayableLedger', 'TDS payable'],
  ['openingSuspenseLedgerId', 'openingSuspenseLedger', 'Opening balance suspense'],
  ['reservesLedgerId', 'reservesLedger', 'Profit and loss account (reserves), for the year-end close'],
  ['closingStockLedgerId', 'closingStockLedger', 'Closing stock (an asset), for the year-end close'],
  ['stockChangeLedgerId', 'stockChangeLedger', 'Opening and closing stock (profit and loss)'],
] as const;
export type MappingLedgerKey = (typeof MAPPING_LEDGERS)[number][0];
export type LedgerMapping = { [K in MappingLedgerKey]: string | null } & {
  rowVersion: number; bankLedgerIds: string[]; cashLedgerIds: string[]; lockedUntil: string | null;
  bankLedgers: AccRef[]; cashLedgers: AccRef[];
  salesLedger?: AccRef | null; cgstLedger?: AccRef | null; sgstLedger?: AccRef | null; igstLedger?: AccRef | null; roundOffLedger?: AccRef | null; receivableLedger?: AccRef | null;
  purchaseLedger?: AccRef | null; cgstInLedger?: AccRef | null; sgstInLedger?: AccRef | null; igstInLedger?: AccRef | null; payableLedger?: AccRef | null;
  tdsPayableLedger?: AccRef | null; openingSuspenseLedger?: AccRef | null; reservesLedger?: AccRef | null; closingStockLedger?: AccRef | null; stockChangeLedger?: AccRef | null;
};
export interface PostPendingResult { posted: number; failed: { docNo: string | null; reason: string }[] }

// ---------------------------------------------------------------- payables (Phase 4b)

export type MatchStatusCode = 'MATCHED' | 'MISMATCH' | 'OVERRIDDEN';
export type MatchLineStatusCode = 'OK' | 'QTY' | 'RATE' | 'QTY_RATE';
export interface DocRef { id: string; docNo: string | null }

export interface VendorBillRow {
  id: string; docNo: string | null; docDate: string; status: AccDocStatusCode; rowVersion: number;
  vendor: AccRef; po: DocRef | null; grn: DocRef | null; billNo: string; billDate: string; dueDate: string;
  /** 4c-1: GOODS (any GRN line) or EXPENSE (expense or service lines only). */
  kind: 'GOODS' | 'EXPENSE';
  matchStatus: MatchStatusCode; billTotal: string; tdsAmount: string; netPayable: string;
}
/** Rates (rate, netRate, poRate, maxRate, amounts) are absent for a role that hides purchase_rate. */
export interface VendorBillLine {
  /** 4c-1: GRN (item, three-way match) or EXPENSE (expense head, description, no item). */
  kind: 'GRN' | 'EXPENSE'; ledgerId: string | null; ledger: AccRef | null; description: string | null; hsnId: string | null;
  id: string; seq: number; grnLineId: string | null; itemId: string | null; item: { code: string; name: string } | null; uom: { code: string } | null; hsn: { code: string } | null;
  grnNo: string | null; poNo: string | null; qty: string; rate?: string; discPct: string; netRate?: string; amount?: string;
  taxCategory: string; gstRate: string; cgstAmount?: string; sgstAmount?: string; igstAmount?: string;
  acceptedQty: string; billedElsewhere: string; poRate?: string | null; matchStatus: MatchLineStatusCode; maxQty: number | null; maxRate?: number | null; matchReasons: string[]; remarks: string | null;
}
export interface BillSettlement { id: string; kind: 'PAYMENT' | 'NOTE'; docId: string; docNo: string | null; docDate: string; amount: string }
export interface VendorBill extends VendorBillRow {
  vendorId: string; poId: string | null; grnId: string | null; intraState: boolean;
  basic: string; taxableTotal: string; nonTaxableTotal: string; cgstTotal: string; sgstTotal: string; igstTotal: string; taxTotal: string; roundOff: string;
  tdsSectionId: string | null; tdsSection: AccRef | null; tdsRatePct: string; tdsOnBasic: boolean; tdsBase: string;
  overrideReason: string | null; overrideByName: string | null; remarks: string | null; reason: string | null;
  enteredByName: string | null; authByName: string | null; tolerance: { qtyPct: number; ratePct: number };
  lines: VendorBillLine[]; postings: Posting[];
  openItem: { id: string; amount: string; settledAmount: string; outstanding: string; status: string; dueDate: string; settlements: BillSettlement[] } | null;
}
export interface BillableLine {
  grnLineId: string; grnId: string; grnNo: string | null; grnDate: string; poId: string | null; poNo: string | null;
  itemId: string; itemCode: string; itemName: string; uom: string; receivedQty: string | number; acceptedQty: string | number; billedQty: number; toBill: number;
  poRate?: number | null; grnRate?: number;
}

export interface PaymentRow {
  id: string; docNo: string | null; docDate: string; status: AccDocStatusCode; rowVersion: number; mode: string | null;
  party: AccRef; ledger: AccRef; tdsSection: { id: string; code: string } | null;
  amount: string; tdsAmount: string; netAmount: string; allocatedAmount: string; advance: string;
  /** Absent for a role that hides bank_details. */
  bankDetails?: BankDetails & { printName: string | null };
}
export interface PaymentAllocation {
  id: string; openItemId: string; amount: string; status: 'PLANNED' | 'ACTIVE' | 'RELEASED';
  openItem: { id: string; docType: string; docId: string; docNo: string | null; docDate: string; dueDate: string; amount: string; settledAmount: string; status: string };
}
export interface Payment extends PaymentRow {
  partyId: string; ledgerId: string; tdsSectionId: string | null; tdsRatePct: string; voucherId: string | null; remarks: string | null; reason: string | null;
  enteredByName: string | null; authByName: string | null; allocations: PaymentAllocation[]; postings: Posting[];
}
export interface PayableOpenBill { id: string; docType: string; docId: string; docNo: string | null; billNo: string | null; docDate: string; dueDate: string; amount: string; settledAmount: string; outstanding: string }
export interface PayableOpenItems { items: PayableOpenBill[]; suggestion: { openItemId: string; amount: number }[]; advance: number; partyAdvance: string }

export type NoteKindCode = 'DEBIT' | 'CREDIT';
export interface NoteRow {
  id: string; kind: NoteKindCode; docNo: string | null; docDate: string; status: AccDocStatusCode; rowVersion: number;
  party: AccRef; sourceType: string; sourceId: string; sourceNo: string | null; noteReason: string;
  basic: string; taxTotal: string; total: string; adjustedAmount: string;
}
export interface NoteLine {
  id: string; seq: number; sourceLineId: string; item: { code: string; name: string }; uom: { code: string }; hsn: { code: string } | null;
  rejectionMemoId: string | null; rejectionMemo: { id: string; docNo: string | null; qty: string } | null;
  qty: string; rate: string; amount: string; taxCategory: string; gstRate: string; cgstAmount: string; sgstAmount: string; igstAmount: string; remarks: string | null;
  /** A credit note of a sales return: what QC accepted and rejected of the goods that came back on this line (5d). */
  qcAccepted?: number; qcRejected?: number;
}
/** The sales return behind a credit note, with what QC accepted and rejected per invoice line of it. */
export interface NoteSalesReturn { id: string; docNo: string; lines: { sourceLineId: string; accepted: number; rejected: number }[] }
export interface Note extends NoteRow {
  partyId: string; intraState: boolean; cgstTotal: string; sgstTotal: string; igstTotal: string; unadjusted: string;
  refNo: string | null; refDate: string | null; remarks: string | null; reason: string | null; enteredByName: string | null; authByName: string | null;
  lines: NoteLine[]; postings: Posting[];
  /** Why this credit note credits goods QC rejected (null when it credits only what QC accepted), and the return it settles. */
  qcRejectedReason: string | null; salesReturn: NoteSalesReturn | null;
  /** 4c-1: a credit note's e-invoice (IRN) through the GSP. */
  einvoiceStatus: EinvoiceStatusCode; irn: string | null; irnAt: string | null; ackNo: string | null; ackDate: string | null; irnCancelledAt: string | null;
  allocations: NoteAllocation[];
}
/** 4c-1: what a note settled: its source and, with the leftover applied, other bills or invoices. */
export interface NoteAllocation {
  id: string; openItemId: string; amount: string; status: 'PLANNED' | 'ACTIVE' | 'RELEASED';
  openItem: { id: string; docNo: string | null; amount: string; settledAmount: string; status: string };
}
export interface NoteApplicable { unadjusted: string; items: OpenBill[]; suggested: { openItemId: string; amount: number }[] }
export interface NoteSource { id: string; docNo: string | null; ref: string | null; docDate: string; partyId: string; partyName: string; total: number; noted: number; room: number }
export interface NoteSourceLine {
  id: string; itemId: string; qty: number; rate: number; gstRate: number; taxCategory: string; noted: number; room: number;
  rejectionMemos: { id: string; docNo: string | null; qty: string | number }[];
}
export interface NoteSourceDetail { id: string; docNo: string | null; partyId: string; total: number; lines: NoteSourceLine[] }

export interface OpeningRow { id: string; docNo: string | null; docDate: string; status: AccDocStatusCode; rowVersion: number; totalDebit: string; totalCredit: string; suspense: string; lineCount: number; remarks: string | null }
export interface OpeningLine {
  id: string; seq: number; ledgerId: string; ledger: AccRef & { group: string }; partyId: string | null; party: (AccRef & { type: string }) | null;
  refNo: string | null; refDate: string | null; dueDate: string | null; debit: string; credit: string; remarks: string | null;
}
export interface OpeningBalance extends OpeningRow {
  locked: boolean; suspenseLedger: AccRef | null; lines: OpeningLine[]; reason: string | null; enteredByName: string | null; authByName: string | null;
}

export type TdsApprovalCode = 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED';
export interface TdsSection {
  id: string; code: string; name: string; ratePct: string; onBasic: boolean; effectiveFrom: string; effectiveTo: string | null;
  approvalStatus: TdsApprovalCode; rejectReason: string | null; enteredBy: string | null; isActive: boolean; rowVersion: number;
}

export interface SettlementRow {
  openItemId: string; partyName: string; docType: string; docId: string; docNo: string | null; billNo: string | null; docDate: string; dueDate: string;
  amount: number; paid: number; noted: number; outstanding: number; status: string; settledBy: string | null; lastSettledOn: string | null;
}
export interface SettlementPage extends Page<SettlementRow> { summary: { amount: number; paid: number; noted: number; outstanding: number } }
export interface TdsReportRow {
  docType: 'BILL' | 'PAYMENT'; docId: string; docNo: string | null; docDate: string; partyCode: string; partyName: string; pan: string | null;
  sectionCode: string; ratePct: number; base: number; tds: number;
}
export interface TdsReportPage extends Page<TdsReportRow> { summary: { base: number; tds: number; bySection: { sectionCode: string; base: number; tds: number; count: number }[] } }
/** 4b: a credit client's position at Invoice Clearance. */
export interface CreditPositionView { overdueBills: number; overdue: number; outstanding: number; creditLimit: number | null; orderPending: number }

// ---------------------------------------------------------------- TDS challans and return (4c-1)

export interface TdsChallan {
  id: string; sectionCode: string; periodFrom: string; periodTo: string; challanNo: string; challanDate: string; bsrCode: string; paidOn: string;
  tdsAmount: string; interest: string; fee: string; total: string; remarks: string | null; isActive: boolean; inactiveReason: string | null; rowVersion: number;
}
/** Whether the Form 26Q file of a quarter can be made, and what stops it. */
export interface Tds26qCheck {
  quarter: string; from: string; to: string; ready: boolean; problems: string[]; warnings: string[]; fileName: string;
  counts: { challans: number; deductees: number }; totals: { deducted: number; deposited: number };
}
export interface TdsReturnRow extends TdsReportRow { challanId?: string | null; challanNo: string | null; challanDate: string | null; bsrCode: string | null; paidOn: string | null }
export interface TdsReturnSection { sectionCode: string; deductions: number; base: number; deducted: number; deposited: number; difference: number; challans: number }
export interface TdsReturnPage extends Page<TdsReturnRow> {
  summary: {
    sections: TdsReturnSection[]; totals: { base: number; deducted: number; deposited: number; difference: number };
    challans: { id: string; sectionCode: string; periodFrom: string; periodTo: string; challanNo: string; challanDate: string; bsrCode: string; paidOn: string; tdsAmount: number }[];
  };
}

// ---------------------------------------------------------------- 4c-2: books of account

/** What every books report says about its scope; withOpening false: the role hides opening_balance. */
export interface BooksScopeSummary { fyCode: string; from: string; to: string; allBranches: boolean; withOpening: boolean }
export interface BooksCheckResult { key: string; label: string; pass: boolean; left: number; right: number; difference: number; details?: { partyId: string; partyCode: string; partyName: string; ledgerBalance?: number; openItems?: number; difference: number }[] }
export interface TrialBalanceRow {
  ledgerId: string | null; code: string; name: string; group: string; nature: string; natureLabel: string;
  opening?: number; openingDr?: number; openingCr?: number; debit: number; credit: number; closing: number; closingDr: number; closingCr: number; closingLabel: string;
}
export interface TrialBalanceTotals { openingDr?: number; openingCr?: number; debit: number; credit: number; closingDr: number; closingCr: number }
export interface TrialBalanceReport { rows: TrialBalanceRow[]; summary: BooksScopeSummary & { ledgerGroup: string | null; totals: TrialBalanceTotals; shown: TrialBalanceTotals; check: BooksCheckResult } }
export interface DayBookRow {
  id: string; txnDate: string; voucherCode: string; voucherName: string; docType: string; docId: string; docNo: string | null;
  ledgerCode: string; ledgerName: string; ledgerGroup: string; partyName: string | null; narration: string | null; debit: number; credit: number; reversal: boolean;
}
export interface DayBookPage extends Page<DayBookRow> { summary: BooksScopeSummary & { totalDebit: number; totalCredit: number } }
export interface CashBankRow { ledgerId: string; code: string; name: string; kind: 'CASH' | 'BANK'; opening?: number; receipts: number; payments: number; closing: number; closingLabel: string }
export interface CashBankReport { rows: CashBankRow[]; summary: BooksScopeSummary & { opening?: number; receipts: number; payments: number; closing: number } }
export interface StatementRow { ledgerId: string | null; code: string; name: string; group: string; nature: string; amount: number }
export interface ProfitLossReport {
  income: StatementRow[]; expense: StatementRow[]; totalIncome: number; totalExpense: number; result: number; resultLabel: string;
  summary: BooksScopeSummary & { ledgerGroup: string | null };
}
export interface BalanceSheetReport {
  assets: StatementRow[]; liabilities: StatementRow[]; unclassified: StatementRow[];
  currentPnl: number; earlierPnl: number; currentPnlLabel: string; earlierPnlLabel: string;
  totalAssets: number; totalLiabilities: number; totalUnclassified: number; totalLiabilitiesAndPnl: number; difference: number;
  check: BooksCheckResult; summary: BooksScopeSummary & { asOn: string; ledgerGroup: string | null };
}
export interface GstSummaryRow {
  month: string; branchId: string; branchCode: string; gstin: string | null;
  /** The value the tax beside it is charged on (from the document lines, less credit and debit notes). */
  taxableOut: number; cgstOut: number; sgstOut: number; igstOut: number; output: number;
  taxableIn: number; cgstIn: number; sgstIn: number; igstIn: number; input: number; net: number;
}
export interface GstSummaryReport { rows: GstSummaryRow[]; summary: BooksScopeSummary & { totals: Omit<GstSummaryRow, 'month' | 'branchId' | 'branchCode' | 'gstin'>; source: string; missing: string[] } }
export interface BooksCheckReport { checks: BooksCheckResult[]; pass: boolean; summary: BooksScopeSummary & { asOn: string } }
