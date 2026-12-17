/**
 * Permission catalog: every key the server checks and Role Master shows (05_ROLES_PERMISSIONS).
 * Key format: <module>.<resource>.<action>. The module is the short prefix of the module that owns the data
 * (its table prefix, 01_DECISIONS #16); the resource is the owning table without its prefix, singular.
 * Adding a key later: add it here, and grant it to every company's admin role in the migration that ships it.
 */

/** Every action, in the order Role Master shows them. Each resource lists the ones that apply to it. */
export const ACTIONS = ['view', 'create', 'edit', 'delete', 'approve', 'cancel', 'override', 'export', 'print'] as const;
export type Action = (typeof ACTIONS)[number];

/** The 13 module prefixes. */
export const MODULE_KEYS = ['sys', 'mst', 'sal', 'ord', 'pur', 'sto', 'qc', 'prd', 'dis', 'acc', 'ser', 'exp', 'rpt'] as const;
export type ModuleKey = (typeof MODULE_KEYS)[number];

export interface CatalogResource { key: string; label: string; actions: readonly Action[] }
export interface CatalogModule { key: ModuleKey; label: string; resources: readonly CatalogResource[] }

/** Masters are deactivated, never deleted (02 rule 5); approve is for maker-checker on masters. */
const MASTER: readonly Action[] = ['view', 'create', 'edit', 'approve', 'export', 'print'];
/** Documents move through status steps and are cancelled with a reason, never deleted (05 actions). */
const DOCUMENT: readonly Action[] = ['view', 'create', 'edit', 'approve', 'cancel', 'export', 'print'];
/** Registers kept by hand, with no approval step. */
const RECORD: readonly Action[] = ['view', 'create', 'edit', 'export', 'print'];
/** Read-only reports. */
const REPORT: readonly Action[] = ['view', 'export', 'print'];

const res = (key: string, label: string, actions: readonly Action[]): CatalogResource => ({ key, label, actions });

export const MODULES: readonly CatalogModule[] = [
  { key: 'sys', label: 'System', resources: [
    res('user', 'Users', ['view', 'create', 'edit', 'export', 'print']),
    res('role', 'Role Master', ['view', 'create', 'edit', 'delete', 'export', 'print']),
    res('setting', 'Settings', ['view', 'edit']),
    res('branch', 'Branches', ['view', 'create', 'edit', 'export', 'print']),
    res('fy', 'Financial Years', ['view', 'create', 'edit', 'export', 'print']),
    res('audit', 'Audit Log', REPORT),
    res('import', 'Data Import', ['view', 'create']),
    res('numbering', 'Number Series', ['view', 'create', 'edit']),
    res('approval_rule', 'Approval Rules', ['view', 'create', 'edit']),
    // Edit renames a device; Approve approves or blocks it.
    res('device', 'Registered Devices', ['view', 'edit', 'approve']),
    // 5g: email and SMS templates, the message log (create = send one message or retry a failed one) and bulk messages (approved by another user).
    res('message_template', 'Message Templates', RECORD),
    res('message', 'Message Log', ['view', 'create', 'export']),
    res('bulk_message', 'Bulk Messages', DOCUMENT),
    // 6d: edit = switch and limits, create = run now. Admin only to start with.
    res('scheduled_job', 'Scheduled Jobs', ['view', 'create', 'edit']),
    // Voucher types are data: number series and stock effect of every stock document (06 "Stock effect is data").
    res('voucher_type', 'Voucher Types', ['view', 'create', 'edit', 'export', 'print']),
  ] },
  { key: 'mst', label: 'Masters', resources: [
    res('party', 'Party Master', MASTER),
    res('item', 'Item Master', MASTER),
    res('ledger', 'Ledger Master', MASTER),
    res('geography', 'Geography (country, state, city)', MASTER),
    // The lists behind Region and Industry on the Party Master; kept by Admin, no approval step.
    res('region', 'Regions', RECORD),
    res('industry', 'Industries', RECORD),
    res('currency', 'Currency Master', MASTER),
    res('payment_term', 'Payment Terms', MASTER),
    res('uom', 'Units of Measure', MASTER),
    res('tax', 'GST Rates', MASTER),
    res('hsn', 'HSN and SAC Codes', MASTER),
    res('godown', 'Godowns', MASTER),
    res('machine', 'Machines', MASTER),
    // 3c: vendor, item, rate, minimum quantity and validity; approved prices are a PO line's default rate.
    res('vendor_price', 'Vendor Price Master', MASTER),
  ] },
  { key: 'sal', label: 'Sales', resources: [
    res('inquiry', 'Inquiry', DOCUMENT),
    res('visit', 'Visit', DOCUMENT),
    res('quotation', 'Quotation', DOCUMENT),
    res('proforma', 'Proforma Invoice', DOCUMENT),
  ] },
  { key: 'ord', label: 'Orders', resources: [
    res('order', 'Order Entry', DOCUMENT),
    res('clearance', 'Order Clearance', DOCUMENT),
    res('stock_block', 'Order Stock Block', DOCUMENT),
    res('plan', 'Production Planning', ['view', 'edit', 'export', 'print']),
    // Approve releases an order for invoicing; override passes the hard stop with a logged reason (Admin by default).
    res('invoice_clearance', 'Invoice Clearance', ['view', 'create', 'approve', 'override', 'export', 'print']),
    // Payment received or credit terms met, set on the order by an authorised user until Phase 4 brings receipts.
    res('payment_status', 'Order Payment Status', ['view', 'edit']),
  ] },
  { key: 'pur', label: 'Purchase', resources: [
    res('shortage', 'Material Shortage List', REPORT),
    res('indent', 'Indent', DOCUMENT),
    res('po', 'Purchase Order', DOCUMENT),
    // Minimum, maximum and batch quantity of an item in a godown (3b): items below the minimum join the shortage list.
    res('stock_level', 'Minimum Stock Levels', RECORD),
  ] },
  { key: 'sto', label: 'Stores', resources: [
    res('gate_pass', 'Gate Pass', DOCUMENT),
    res('grn', 'Goods Receipt Note', DOCUMENT),
    res('issue', 'Issue to Production', DOCUMENT),
    // 3f-1: unused material back from production (IR) and production return of finished goods or scrap (PR).
    res('issue_return', 'Issue and Production Return', DOCUMENT),
    res('stock', 'Stock Reports', REPORT),
    // Locations inside godowns (bin, rack, pallet, open space) and the location types.
    res('location', 'Godown Locations', ['view', 'create', 'edit', 'export', 'print']),
    res('opening_stock', 'Opening Stock', DOCUMENT),
    // Stock journal (3a-2): increases and decreases with a reason, through the "adjusts" voucher type.
    res('stock_journal', 'Stock Journal', DOCUMENT),
    // Requisition (3b): Production asks Stores for material. No approval step; cancel needs a reason.
    res('requisition', 'Requisition', ['view', 'create', 'edit', 'cancel', 'export', 'print']),
    // 3f-2: Stock Valuation, Stock Ageing, Non-moving Stock, Item Consumption and Min/Max reports (read only).
    res('stock_report', 'Stock Reports', ['view', 'export', 'print']),
  ] },
  { key: 'qc', label: 'Quality', resources: [
    res('inward', 'QC Inward', DOCUMENT),
    res('inspection', 'Daily Inspection', DOCUMENT),
    res('rejection_memo', 'Rejection Memo', DOCUMENT),
    // 3e: the reasons QC picks for a rejected quantity (Admin and Quality maintain them).
    res('rejection_reason', 'Rejection Reasons', RECORD),
  ] },
  { key: 'prd', label: 'Production', resources: [
    res('bom', 'Bill of Material', DOCUMENT),
    res('order', 'Production Order', DOCUMENT),
    // The copy of the master BOM for one customer order: Design changes it for that order only (06 Hybrid BOM model).
    res('order_bom', 'Order BOM', ['view', 'edit', 'export', 'print']),
    // 3f-1: manufacturing job card with material and process cost lines.
    res('jobcard', 'Manufacturing Job Card', DOCUMENT),
  ] },
  { key: 'dis', label: 'Dispatch', resources: [
    res('invoice', 'Invoice', DOCUMENT),
    res('challan', 'Dispatch Challan', DOCUMENT),
    res('eway_bill', 'E-way Bill', DOCUMENT),
    res('serial', 'Dispatch Serial Numbers', RECORD),
    // E-invoice jobs: view the status and the pending-IRN list, create = queue or retry a job, cancel = cancel the IRN.
    res('einvoice', 'E-invoice (IRN)', ['view', 'create', 'cancel']),
  ] },
  { key: 'acc', label: 'Accounts', resources: [
    // 4b: override = pass a three-way match mismatch with a reason (sys_override_log); Admin only by default.
    res('vendor_bill', 'Vendor Bill', [...DOCUMENT, 'override']),
    res('payment', 'Payment', DOCUMENT),
    res('receipt', 'Receipt', DOCUMENT),
    // 6 follow-up: a bounced receipt, reversed by a voucher of the working year.
    res('cheque_return', 'Cheque Return', DOCUMENT),
    res('journal', 'Journal', DOCUMENT),
    res('note', 'Debit and Credit Notes', DOCUMENT),
    // 4a: open items by party with ageing (Receivables) and party balances; ledger rows with running balance (Ledger View).
    res('open_item', 'Receivables and Party Balance', REPORT),
    res('ledger_entry', 'Ledger View', REPORT),
    // 4a: the company's posting ledgers (sales, GST, round-off, receivable control, bank and cash) and the books lock date.
    res('ledger_mapping', 'Ledger Mapping', ['view', 'edit']),
    // 4b: opening ledger balances and open bills per branch and year (locked once approved).
    res('opening_balance', 'Opening Balances', ['view', 'create', 'edit', 'approve', 'export', 'print']),
    // 4b: TDS sections and their dated rates (approved before use).
    res('tds_section', 'TDS Sections', MASTER),
    // 4b: Vendor Outstanding, Vendor Ledger, Payables Ageing, Bill-wise Settlement and the TDS report.
    res('payable', 'Payables reports', REPORT),
    // 4c-1: TDS challans as paid (challan no, date, BSR code, paid on), kept by hand; the TDS return built from them.
    res('tds_challan', 'TDS Challans', RECORD),
    res('tds_return', 'TDS Return', REPORT),
    // 4c-1: the IRN of a posted credit note through the GSP (status, jobs, retry a failed job).
    res('note_einvoice', 'Credit Note E-invoice', ['view', 'create']),
    // 4c-2: books of account, read from the ledger rows (the Ledger report stays acc.ledger_entry); the books check is view only.
    res('trial_balance', 'Trial Balance', REPORT),
    res('day_book', 'Day Book', REPORT),
    res('cash_bank_book', 'Cash and Bank Book', REPORT),
    res('profit_loss', 'Profit and Loss', REPORT),
    res('balance_sheet', 'Balance Sheet', REPORT),
    res('gst_summary', 'GST Summary', REPORT),
    res('books_check', 'Books Check', ['view']),
    // 6a: create = soft close, approve = hard close or send back (Admin only), cancel = re-open (Admin only).
    res('year_close', 'Year-end Closing', ['view', 'create', 'approve', 'cancel', 'export', 'print']),
  ] },
  { key: 'ser', label: 'After-sales', resources: [
    res('service_request', 'Service Request', DOCUMENT),
    // 5a: machines sold with their serial numbers and warranty (from the dispatch serial register and the invoice date).
    res('warranty', 'Warranty Register', REPORT),
    res('free_replacement', 'Free Replacement', DOCUMENT),
    res('repair_jobcard', 'Repair Job Card', DOCUMENT),
    res('sales_return', 'Sales Return', DOCUMENT),
  ] },
  { key: 'exp', label: 'Staff Expenses', resources: [
    res('cash_voucher', 'Cash Voucher', DOCUMENT),
    res('petrol_bill', 'Petrol Bill', DOCUMENT),
    res('ta_bill', 'T.A. Bill', DOCUMENT),
    res('tour_advance', 'Tour Advance', DOCUMENT),
  ] },
  { key: 'rpt', label: 'Reports', resources: [
    res('order', 'Order Report', REPORT),
    res('invoice', 'Invoice Report', REPORT),
    res('management', 'Management View', REPORT),
  ] },
];

export const permKey = (module: string, resource: string, action: string) => `${module}.${resource}.${action}`;

/** Every key in the catalog. */
export const ALL_PERMISSIONS: readonly string[] = MODULES.flatMap((m) =>
  m.resources.flatMap((r) => r.actions.map((a) => permKey(m.key, r.key, a))));

const KNOWN: ReadonlySet<string> = new Set(ALL_PERMISSIONS);
export const isKnownPermission = (key: string): boolean => KNOWN.has(key);

/** The View key of the screen a key belongs to ('sys.role.edit' gives 'sys.role.view'). */
export const viewKeyOf = (key: string): string => `${key.slice(0, key.lastIndexOf('.'))}.view`;

/**
 * Role Master's rule "any action includes View": returns the keys, without duplicates, plus the View key of every
 * screen they touch (when that screen has a View action).
 */
export function withImpliedView(keys: Iterable<string>): string[] {
  const out = new Set<string>();
  for (const k of keys) {
    out.add(k);
    const view = viewKeyOf(k);
    if (KNOWN.has(view)) out.add(view);
  }
  return [...out];
}

/**
 * Documents an approval rule can be written for: every catalog resource with an Approve action. The rule's document
 * type is the resource key without the action ('sal.quotation'); its approver needs `<docType>.approve`.
 */
export const APPROVAL_DOC_TYPES: readonly { key: string; label: string; module: string }[] = MODULES.flatMap((m) =>
  m.resources.filter((r) => r.actions.includes('approve')).map((r) => ({ key: `${m.key}.${r.key}`, label: r.label, module: m.label })));
export const isApprovalDocType = (docType: string): boolean => APPROVAL_DOC_TYPES.some((d) => d.key === docType);
