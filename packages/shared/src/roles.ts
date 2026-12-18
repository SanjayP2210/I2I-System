import { Action, ALL_PERMISSIONS, MODULES, permKey } from './catalog';

/** The 12 role keys seeded for every company (05_ROLES_PERMISSIONS). Stored in sys_role.key. */
export const ROLE_KEYS = [
  'admin', 'owner', 'sales', 'order_control', 'design', 'production',
  'purchase', 'stores', 'quality', 'billing', 'accounts', 'service',
] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

/** Admin is detected by this key, never by the role's name. */
export const ADMIN_ROLE: RoleKey = 'admin';

/** Name and description each seeded role starts with. A company may rename them; the key stays. */
export const SEEDED_ROLES: Readonly<Record<RoleKey, { name: string; description: string }>> = {
  admin: { name: 'Admin', description: 'Company, users, roles, masters and audit' },
  owner: { name: 'Owner / Management', description: 'Reports, dashboard and high-value approvals' },
  sales: { name: 'Sales', description: 'Inquiries, quotations, proformas, order view and party view' },
  order_control: { name: 'Order control and planning', description: 'Order booking, order clearance, stock block, planning and invoice clearance' },
  design: { name: 'Design and BOM', description: 'Part codes and bills of material' },
  production: { name: 'Production', description: 'Production orders, indents for customised parts, inspection' },
  purchase: { name: 'Purchase', description: 'Shortage, indents and purchase orders' },
  stores: { name: 'Stores', description: 'Gate pass, GRN, issue and stock' },
  quality: { name: 'Quality', description: 'QC inward, inspection and rejection memos' },
  billing: { name: 'Dispatch and billing', description: 'Invoices, challans, e-way bills and dispatch serials' },
  accounts: { name: 'Accounts', description: 'Vendor bills, payments, receipts, journals and notes' },
  service: { name: 'Service', description: 'Service requests, free replacements, repairs and returns' },
};

/**
 * The admin role always keeps these (01_DECISIONS #26), so a company can always manage its users and roles.
 * Their View keys stay too, because any action includes View.
 */
export const ADMIN_LOCKED_PERMISSIONS: readonly string[] = ['sys.role.edit', 'sys.user.edit'];

/** Which seeded roles work on each screen: the Role column of 07_PAGES_AND_ROUTES. Admin has every key. */
const SCREEN_ROLES: Readonly<Record<string, readonly RoleKey[]>> = {
  'sys.audit': ['owner'],
  // 5g: Sales writes templates and sends messages; a bulk message is approved by another user.
  'sys.message_template': ['sales'],
  'sys.message': ['sales'],
  'sys.bulk_message': ['sales'],
  'mst.party': ['sales', 'accounts'],
  'mst.item': ['design', 'stores', 'purchase'],
  'mst.ledger': ['accounts'],
  'mst.currency': ['accounts'],
  'mst.payment_term': ['accounts'],
  'mst.uom': ['design', 'stores', 'purchase'],
  'mst.tax': ['accounts'],
  'mst.hsn': ['accounts', 'design'],
  'mst.godown': ['stores'],
  'mst.machine': ['sales', 'service'],
  'sal.inquiry': ['sales'],
  // 5f: service engineers write visit reports too.
  'sal.visit': ['sales', 'service'],
  'sal.quotation': ['sales'],
  'sal.proforma': ['sales'],
  // Support (order control) books and edits orders; Sales views them (01 #38). Approval stays with another user.
  'ord.order': ['order_control'],
  'ord.clearance': ['order_control'],
  'ord.stock_block': ['order_control'],
  'ord.plan': ['order_control'],
  'ord.invoice_clearance': ['order_control'],
  'ord.payment_status': ['accounts'],
  'pur.shortage': ['purchase'],
  'pur.indent': ['purchase', 'production'],
  'pur.po': ['purchase'],
  'mst.vendor_price': ['purchase'],
  'pur.stock_level': ['purchase', 'stores'],
  'sto.gate_pass': ['stores'],
  'sto.grn': ['stores'],
  'sto.issue': ['stores'],
  'sto.issue_return': ['stores', 'production'],
  'sto.stock': ['stores', 'purchase', 'production'],
  'sto.location': ['stores'],
  'sto.opening_stock': ['stores'],
  'sto.stock_journal': ['stores'],
  'sto.requisition': ['production', 'stores'],
  'sto.stock_report': ['stores'],
  'qc.inward': ['quality'],
  'qc.inspection': ['quality', 'production'],
  'qc.rejection_memo': ['quality'],
  'qc.rejection_reason': ['quality'],
  'prd.bom': ['design'],
  'prd.order': ['production'],
  'prd.order_bom': ['design'],
  'prd.jobcard': ['production'],
  'dis.invoice': ['billing'],
  'dis.challan': ['billing', 'stores'],
  'dis.eway_bill': ['billing'],
  'dis.serial': ['stores', 'billing'],
  'dis.einvoice': ['billing'],
  'acc.vendor_bill': ['accounts'],
  'acc.payment': ['accounts'],
  'acc.receipt': ['accounts'],
  'acc.cheque_return': ['accounts'],
  'acc.journal': ['accounts'],
  'acc.note': ['accounts'],
  'acc.open_item': ['accounts'],
  'acc.ledger_entry': ['accounts'],
  'acc.ledger_mapping': ['accounts'],
  'acc.opening_balance': ['accounts'],
  'acc.tds_section': ['accounts'],
  'acc.payable': ['accounts', 'owner'],
  'acc.tds_challan': ['accounts'],
  'acc.tds_return': ['accounts'],
  'acc.note_einvoice': ['accounts'],
  'acc.trial_balance': ['accounts', 'owner'],
  'acc.day_book': ['accounts'],
  'acc.cash_bank_book': ['accounts'],
  'acc.profit_loss': ['accounts', 'owner'],
  'acc.balance_sheet': ['accounts', 'owner'],
  'acc.gst_summary': ['accounts', 'owner'],
  'acc.books_check': ['accounts', 'owner'],
  'acc.year_close': ['accounts'],
  'ser.service_request': ['service'],
  // 5a: Service works the Warranty Register; Sales reads it to answer customers.
  'ser.warranty': ['service', 'sales'],
  'ser.free_replacement': ['service'],
  'ser.repair_jobcard': ['service'],
  'ser.sales_return': ['service', 'sales'],
  'rpt.order': ['order_control', 'owner'],
  'rpt.invoice': ['billing', 'owner'],
  'rpt.management': ['owner'],
};

/**
 * Masters a role picks from in its own forms without maintaining them: View only. An Item form needs the units and
 * HSN codes, a Party form the cities and payment terms, a Godown pick list the godowns.
 */
const LOOKUP_ROLES: Readonly<Record<string, readonly RoleKey[]>> = {
  // 3c: Purchase names the sales order a PO serves and picks the vendor from the parties.
  // Pre-go-live role check: Accounts picks the order a receipt's advance is held for.
  'ord.order': ['sales', 'purchase', 'accounts'],
  // 3d: Stores picks the vendor or party of a gate pass or GRN, the currency, and the PO it receives against; Quality sees GRNs waiting for QC.
  // (mst.party is listed below with Service added in 5a.)
  // Pre-go-live: Accounts reads the PO and GRN of a vendor bill (three-way match).
  'pur.po': ['stores', 'accounts'],
  'sto.grn': ['quality', 'service', 'accounts'],
  // 3e: Stores sees rejection memos to send the goods back on a return gate pass; Purchase sees them to decide on a reopen.
  'qc.rejection_memo': ['stores', 'purchase'],
  'qc.inward': ['stores', 'purchase'],
  'mst.geography': ['sales', 'accounts', 'purchase'],
  // Picked on the Party form; only Admin maintains them.
  'mst.region': ['sales', 'accounts', 'purchase'],
  'mst.industry': ['sales', 'accounts', 'purchase'],
  'mst.currency': ['sales', 'purchase', 'stores'],
  'mst.payment_term': ['sales', 'purchase', 'order_control'],
  'mst.uom': ['sales', 'production', 'billing', 'quality'],
  'mst.tax': ['design', 'stores', 'purchase', 'sales', 'billing'],
  'mst.hsn': ['stores', 'purchase', 'sales', 'billing'],
  // 5c: Service reads the repair GRN, the godowns its parts come from and the challan the machine goes back on; Stores reads the job card.
  'mst.godown': ['purchase', 'production', 'quality', 'service'],
  'dis.challan': ['service'],
  // 5f: Service reads the inquiry that asks for service; Sales reads the request it led to, and picks the items of an inquiry.
  'sal.inquiry': ['service'],
  'ser.service_request': ['sales', 'owner'],
  'ser.repair_jobcard': ['stores'],
  // 5d: Stores receives a sales return, Quality inspects it, Accounts credits it.
  'ser.sales_return': ['stores', 'quality', 'accounts'],
  'mst.machine': ['order_control', 'production', 'billing'],
  'sys.voucher_type': ['stores', 'purchase', 'billing'],
  'sto.location': ['purchase', 'quality', 'production'],
  // 3b: Production and Stores see the shortage list; Purchase sees requisitions, production orders and order BOMs it buys for.
  'pur.shortage': ['production', 'stores', 'owner'],
  'pur.stock_level': ['production'],
  'sto.requisition': ['purchase'],
  // Pre-go-live: Quality picks the production order and job card of a Daily Inspection.
  'prd.order': ['purchase', 'stores', 'owner', 'quality'],
  'prd.order_bom': ['purchase', 'production'],
  // 3f-1: Stores sees the job cards it issues to; Production sees the issues made for its job cards.
  'prd.jobcard': ['stores', 'quality'],
  'sto.issue': ['production'],
  // 3f-2: Purchase reads the Min/Max report it indents from, Production the consumption, Quality the stock it holds.
  'sto.stock_report': ['purchase', 'production', 'quality', 'owner'],
  // 6e: the Owner opens the reports behind the Management View's tiles.
  'dis.invoice': ['owner'],
  'acc.receipt': ['owner'],
  'acc.open_item': ['owner'],
  'sto.stock': ['owner'],
  // 6a: the Owner reads the year-end close and its carry-forward proof.
  'acc.year_close': ['owner'],
  // 5a: Service picks the customer and the product of a service request.
  // Pre-go-live: Order control edits and books orders; Billing makes a challan with no order; Quality inspects an item.
  'mst.party': ['purchase', 'stores', 'service', 'billing', 'order_control'],
  'mst.item': ['service', 'sales', 'quality', 'billing', 'order_control'],
};

/** Every user has staff expenses (05: base access), so every seeded role gets them. */
const BASE_MODULE = 'exp';

/**
 * Actions a seeded role starts with on its screens. Delete, approve, cancel and override are control actions:
 * an admin grants them in Role Master, with approval limits, because limits are never hardcoded.
 */
const WORKING_ACTIONS: readonly Action[] = ['view', 'create', 'edit', 'export', 'print'];

/** Starting rights of a seeded role. */
export function defaultRolePermissions(role: RoleKey): string[] {
  if (role === ADMIN_ROLE) return [...ALL_PERMISSIONS];
  const out: string[] = [];
  for (const m of MODULES) {
    for (const r of m.resources) {
      const screen = `${m.key}.${r.key}`;
      if (m.key === BASE_MODULE || SCREEN_ROLES[screen]?.includes(role)) {
        for (const a of r.actions) if (WORKING_ACTIONS.includes(a)) out.push(permKey(m.key, r.key, a));
      } else if (LOOKUP_ROLES[screen]?.includes(role) && r.actions.includes('view')) {
        out.push(permKey(m.key, r.key, 'view'));
      }
    }
  }
  return out;
}

/** Screens listed in SCREEN_ROLES, for tests: each must exist in the catalog. */
export const SEEDED_SCREENS: readonly string[] = [...Object.keys(SCREEN_ROLES), ...Object.keys(LOOKUP_ROLES)];
