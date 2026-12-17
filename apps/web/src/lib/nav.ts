import { Building, MapPinned, PieChart, Reply, FileChartColumn, Banknote, QrCode, ScanBarcode, Truck, Receipt, Boxes, Factory, GanttChart, Network, Barcode, BookOpen, ShoppingCart, BadgeCheck, Lock, Building2, CalendarRange, ClipboardCheck, Hash, MonitorSmartphone, ListChecks, Coins, Cog, FileUp, Globe, HandCoins, Percent, Ruler, Warehouse, Handshake, History, Package, Settings, ShieldCheck, Users, type LucideIcon, FileText, ReceiptText, ClipboardList, PackagePlus, MapPin, Layers, Tags, ScrollText, Scale, PackageSearch, ClipboardPen, Gauge, HandHelping, ShoppingBag, Stamp, ListPlus, TableProperties, BadgeIndianRupee, DoorOpen, PackageCheck, Hourglass, Microscope, TimerReset, MessageSquareWarning, FileX2, BarChart3, Wallet, NotebookPen, CalendarClock, Landmark, BookText, Workflow, PackageMinus, Undo2, Wrench, Calculator, CalendarDays, PackageX, Flame, ArrowDownUp, SearchCheck, Construction, ReceiptIndianRupee, CreditCard, FileDiff, Vault, BadgePercent, Briefcase, FileClock, BookUser, ArrowRightLeft, TicketPercent, Ticket, FileCheck2, SquareEqual, BookCopy, PiggyBank, TrendingUp, Columns2, Sigma, AlarmClock, CheckCheck, LayoutDashboard, LockKeyhole, Headset, Gift, Drill, WalletCards, MessagesSquare, UserSearch, Footprints, CornerDownLeft, PackageOpen, ShieldPlus } from 'lucide-react';
import { can, PermissionHolder } from './permissions';

/** One sidebar entry. `permission` is what the route needs (a list: any one of them); the sidebar, Ctrl+K and route guard all read it. */
export interface NavItem {
  label: string;
  path: string;
  permission: string | readonly string[];
  /** Shown beside the label, and alone when the sidebar is collapsed. Each page has its own. */
  icon: LucideIcon;
  keywords?: string;
}

export interface NavGroup {
  label: Cluster;
  items: NavItem[];
}

/**
 * Sidebar clusters, in this order (07_PAGES_AND_ROUTES sections A to I, 13_UX_GUIDELINES). Cluster I, Admin and
 * masters, shows as two groups: Masters (shared masters) and System (administration). A group shows only when the
 * user may open one of its pages, so each role sees its own clusters.
 */
export const CLUSTERS = ['Management', 'Sales', 'Orders', 'Purchase', 'Stores', 'Quality', 'Production', 'Dispatch', 'Accounts', 'After-sales', 'Staff Expenses', 'Masters', 'System'] as const;
export type Cluster = (typeof CLUSTERS)[number];

/** Pending Approvals opens for anyone who may approve parties, items or ledgers; it lists only those they may approve. */
export const MASTER_APPROVER_KEYS = ['mst.party.approve', 'mst.item.approve', 'mst.ledger.approve'] as const;

/** Sidebar grouped by cluster. Later phases add Sales, Orders, Purchase, ... groups in CLUSTERS order. */
export const NAV: NavGroup[] = [
  {
    // 6e: the Owner's dashboard comes first.
    label: 'Management',
    items: [
      { label: 'Management View', path: '/dashboard/management', permission: 'rpt.management.view', icon: LayoutDashboard, keywords: 'management view dashboard owner sales collections ageing payables stock approvals warranty' },
    ],
  },
  {
    // 07 section A (Phase 2a).
    label: 'Sales',
    items: [
      { label: 'Inquiries', path: '/sales/inquiries', permission: 'sal.inquiry.view', icon: UserSearch, keywords: 'inquiry enquiry lead prospect exhibition follow up' },
      { label: 'Visit Reports', path: '/sales/visits', permission: 'sal.visit.view', icon: Footprints, keywords: 'visit report vr customer travel conference follow up' },
      { label: 'Quotations', path: '/sales/quotations', permission: 'sal.quotation.view', icon: FileText, keywords: 'quote qt offer price customer' },
      { label: 'Proforma Invoices', path: '/sales/proformas', permission: 'sal.proforma.view', icon: ReceiptText, keywords: 'proforma pro advance' },
    ],
  },
  {
    // 07 sections A (Order Entry) and B (Order control), Phase 2b.
    label: 'Orders',
    items: [
      { label: 'Orders', path: '/orders', permission: 'ord.order.view', icon: ShoppingCart, keywords: 'order entry booking op customer po' },
      { label: 'Order Clearance', path: '/orders/clearance', permission: 'ord.clearance.view', icon: BadgeCheck, keywords: 'clearance confirm advance payment terms gate' },
      { label: 'Order Stock Block', path: '/orders/stock-block', permission: 'ord.stock_block.view', icon: Lock, keywords: 'stock block reserve reservation' },
      { label: 'Production Planning', path: '/orders/planning', permission: 'ord.plan.view', icon: GanttChart, keywords: 'planning schedule design purchase production dates' },
      { label: 'Invoice Clearance', path: '/orders/invoice-clearance', permission: 'ord.invoice_clearance.view', icon: Banknote, keywords: 'invoice clearance gate release override payment received credit' },
      { label: 'Order Report', path: '/reports/orders', permission: 'rpt.order.view', icon: FileChartColumn, keywords: 'order report booking region month in hand pending summary lines stock bom purchase order book' },
    ],
  },
  {
    // 07 section C (Phase 3b).
    label: 'Purchase',
    items: [
      { label: 'Material Shortage List', path: '/purchase/shortage', permission: 'pur.shortage.view', icon: PackageSearch, keywords: 'shortage short bom required stock on order indent raise purchase need' },
      { label: 'Indents', path: '/purchase/indents', permission: 'pur.indent.view', icon: ClipboardPen, keywords: 'indent ind purchase request customised part manual approve' },
      { label: 'Minimum Stock Levels', path: '/purchase/stock-levels', permission: 'pur.stock_level.view', icon: Gauge, keywords: 'minimum maximum min max reorder level batch stock' },
      { label: 'Purchase Orders', path: '/purchase/orders', permission: 'pur.po.view', icon: ShoppingBag, keywords: 'purchase order po poi vendor supplier buy' },
      { label: 'PO Pending Authorisation', path: '/purchase/orders/pending', permission: 'pur.po.view', icon: Stamp, keywords: 'purchase order approve authorise pending submitted limit' },
      { label: 'Pending Indents', path: '/purchase/orders/from-indents', permission: 'pur.po.create', icon: ListPlus, keywords: 'pending indent approved draft po vendor group partial' },
      { label: 'Purchase Lines View', path: '/purchase/po-lines', permission: 'pur.po.view', icon: TableProperties, keywords: 'po lines pending received ordered delivery overdue follow up vendor' },
    ],
  },
  {
    // 07 section D (Phase 3a).
    label: 'Stores',
    items: [
      { label: 'Stock Statement', path: '/stores/stock-statement', permission: 'sto.stock.view', icon: ClipboardList, keywords: 'stock balance quantity value godown location qc hold rejected fifo average' },
      { label: 'Item Ledger', path: '/stores/item-ledger', permission: 'sto.stock.view', icon: ScrollText, keywords: 'item ledger stock movement in out balance drill down history' },
      { label: 'Stock Journal', path: '/stores/stock-journal', permission: 'sto.stock_journal.view', icon: Scale, keywords: 'stock journal adjustment increase decrease count difference damage write off ad' },
      { label: 'Opening Stock', path: '/stores/opening-stock', permission: 'sto.opening_stock.view', icon: PackagePlus, keywords: 'opening stock year start go live os import excel' },
      { label: 'Gate Pass', path: '/stores/gate-passes', permission: 'sto.gate_pass.view', icon: DoorOpen, keywords: 'gate pass rgp ngp returnable non returnable job work repair outward' },
      { label: 'Goods Receipt Note', path: '/stores/grn', permission: 'sto.grn.view', icon: PackageCheck, keywords: 'grn goods receipt inward receive po pending qc hold vendor' },
      { label: 'GRN and Pending Views', path: '/stores/grn-pending', permission: 'sto.grn.view', icon: Hourglass, keywords: 'pending po items qc waiting gam not billed grn report' },
      { label: 'Requisitions', path: '/stores/requisitions', permission: 'sto.requisition.view', icon: HandHelping, keywords: 'requisition material request production issue indent job card req' },
      { label: 'Issue to Production', path: '/stores/issues', permission: 'sto.issue.view', icon: PackageMinus, keywords: 'issue production isp material shop floor requisition job card' },
      { label: 'Issue and Production Returns', path: '/stores/issue-returns', permission: 'sto.issue_return.view', icon: Undo2, keywords: 'issue return production return ir pr unused material finished scrap' },
      { label: 'Stock in WIP', path: '/stores/wip', permission: 'sto.stock.view', icon: Construction, keywords: 'wip work in progress shop floor issued consumed job card' },
      { label: 'Stock Valuation', path: '/stores/stock/valuation', permission: 'sto.stock_report.view', icon: Calculator, keywords: 'stock valuation value fifo weighted average as on date report' },
      { label: 'Stock Ageing', path: '/stores/stock/ageing', permission: 'sto.stock_report.view', icon: CalendarDays, keywords: 'stock ageing age buckets days old receipt report' },
      { label: 'Non-moving Stock', path: '/stores/stock/non-moving', permission: 'sto.stock_report.view', icon: PackageX, keywords: 'non moving slow dead stock idle no movement days report' },
      { label: 'Item Consumption', path: '/stores/stock/consumption', permission: 'sto.stock_report.view', icon: Flame, keywords: 'item consumption issued production period job card order report' },
      { label: 'Min and Max Report', path: '/stores/stock/min-max', permission: 'sto.stock_report.view', icon: ArrowDownUp, keywords: 'min max minimum maximum reorder level below suggested order indent report' },
    ],
  },
  {
    // 07 section D, quality (Phase 3e).
    label: 'Quality',
    items: [
      { label: 'QC Inward', path: '/quality/inward', permission: 'qc.inward.view', icon: Microscope, keywords: 'qc inward gam goods acceptance memo inspect accept reject qc hold grn' },
      { label: 'QC Pending', path: '/quality/pending', permission: 'qc.inward.view', icon: TimerReset, keywords: 'qc pending waiting inspection grn age gam pending' },
      { label: 'Rejection Memos', path: '/quality/rejection-memos', permission: 'qc.rejection_memo.view', icon: FileX2, keywords: 'rejection memo rejected goods return vendor gate pass reopen po replacement' },
      { label: 'Daily Inspection', path: '/quality/daily-inspection', permission: 'qc.inspection.view', icon: SearchCheck, keywords: 'daily inspection shift parameter pass fail item process machine job card quality' },
      { label: 'Supplier Rejections', path: '/quality/supplier-rejections', permission: 'qc.rejection_memo.view', icon: BarChart3, keywords: 'supplier rejection summary vendor item reason report quality rating' },
      { label: 'Rejection Reasons', path: '/quality/rejection-reasons', permission: 'qc.rejection_reason.view', icon: MessageSquareWarning, keywords: 'rejection reason master qc reject code' },
    ],
  },
  {
    // 07 section E (Phase 2c).
    label: 'Production',
    items: [
      { label: 'Bill of Material', path: '/production/boms', permission: 'prd.bom.view', icon: Network, keywords: 'bom master parts revision design' },
      { label: 'Order BOMs', path: '/production/order-boms', permission: 'prd.order_bom.view', icon: Boxes, keywords: 'order bom custom missing red design' },
      { label: 'Production Orders', path: '/production/orders', permission: 'prd.order.view', icon: Factory, keywords: 'production order prod progress shop floor' },
      { label: 'Job Cards', path: '/production/job-cards', permission: 'prd.jobcard.view', icon: Wrench, keywords: 'job card jobcard manufacturing process labour machine time costing produce' },
    ],
  },
  {
    // 07 section F (Phase 2d-1).
    label: 'Dispatch',
    items: [
      { label: 'Invoices', path: '/dispatch/invoices', permission: 'dis.invoice.view', icon: Receipt, keywords: 'invoice billing gst tax ogs service free replacement inv' },
      { label: 'Dispatch Challans', path: '/dispatch/challans', permission: 'dis.challan.view', icon: Truck, keywords: 'challan delivery dc dispatch sample returnable repair' },
      { label: 'Challan Returns', path: '/dispatch/challan-returns', permission: 'dis.challan.view', icon: CornerDownLeft, keywords: 'returnable sample challan back overdue goods out' },
      { label: 'Dispatch Serial Numbers', path: '/dispatch/serials', permission: 'dis.serial.view', icon: ScanBarcode, keywords: 'serial number sr no machine register warranty' },
      { label: 'Pending IRN', path: '/dispatch/einvoice/pending', permission: 'dis.einvoice.view', icon: QrCode, keywords: 'e-invoice irn gsp eway e-way bill failed retry' },
      { label: 'Invoice Report', path: '/reports/invoices', permission: 'rpt.invoice.view', icon: PieChart, keywords: 'invoice report sales industry region dispatch details transporter lr pending production' },
    ],
  },
  {
    // 07 section G (Phase 4a): receipts, journals and the receivables reports; (Phase 4b) vendor bills, payments, notes, opening balances, TDS and the
    // payables reports; Ledger Master, Currency Master and Payment Terms belong to Accounts.
    label: 'Accounts',
    items: [
      { label: 'Receipts', path: '/accounts/receipts', permission: 'acc.receipt.view', icon: Wallet, keywords: 'receipt rct payment received money customer allocate advance bank cash cheque neft' },
      { label: 'Cheque Returns', path: '/accounts/cheque-returns', permission: 'acc.cheque_return.view', icon: Reply, keywords: 'cheque return bounce bounced dishonour receipt reverse cqr bank sent back' },
      { label: 'Journals', path: '/accounts/journals', permission: 'acc.journal.view', icon: NotebookPen, keywords: 'journal jv voucher adjustment debit credit write off' },
      { label: 'Receivables', path: '/accounts/receivables', permission: 'acc.open_item.view', icon: CalendarClock, keywords: 'receivables outstanding ageing overdue debtors open bills due' },
      { label: 'Party Balance', path: '/accounts/party-balance', permission: 'acc.open_item.view', icon: Landmark, keywords: 'party balance customer ledger dr cr advance' },
      { label: 'Ledger View', path: '/accounts/ledger', permission: 'acc.ledger_entry.view', icon: BookText, keywords: 'ledger view account statement running balance opening closing' },
      { label: 'Ledger Mapping', path: '/accounts/ledger-mapping', permission: 'acc.ledger_mapping.view', icon: Workflow, keywords: 'ledger mapping sales gst round off bank cash lock books post pending purchase input payable tds suspense' },
      { label: 'Vendor Bills', path: '/accounts/vendor-bills', permission: 'acc.vendor_bill.view', icon: ReceiptIndianRupee, keywords: 'vendor bill purchase invoice pb supplier three way match grn po tds payable' },
      { label: 'Vendor Payments', path: '/accounts/vendor-payments', permission: 'acc.payment.view', icon: CreditCard, keywords: 'vendor payment pmt pay supplier bank cash cheque neft advance allocate tds' },
      { label: 'Debit and Credit Notes', path: '/accounts/notes', permission: 'acc.note.view', icon: FileDiff, keywords: 'debit note credit note dn crn return rejection short supply rate difference discount' },
      { label: 'Opening Balances', path: '/accounts/opening-balances', permission: 'acc.opening_balance.view', icon: Vault, keywords: 'opening balance ob year start suspense open bills migration' },
      { label: 'TDS Sections', path: '/accounts/tds-sections', permission: 'acc.tds_section.view', icon: BadgePercent, keywords: 'tds section rate 194c 194j tax deducted at source' },
      { label: 'Vendor Outstanding', path: '/accounts/vendor-outstanding', permission: 'acc.payable.view', icon: Briefcase, keywords: 'vendor outstanding payables creditors owe overdue advance' },
      { label: 'Payables Ageing', path: '/accounts/payables-ageing', permission: 'acc.payable.view', icon: FileClock, keywords: 'payables ageing aging buckets overdue days creditors' },
      { label: 'Vendor Ledger', path: '/accounts/vendor-ledger', permission: 'acc.payable.view', icon: BookUser, keywords: 'vendor ledger supplier statement running balance' },
      { label: 'Bill-wise Settlement', path: '/accounts/bill-settlement', permission: 'acc.payable.view', icon: ArrowRightLeft, keywords: 'bill wise settlement paid notes outstanding vendor' },
      { label: 'TDS Report', path: '/accounts/tds-report', permission: 'acc.payable.view', icon: TicketPercent, keywords: 'tds report deducted section pan' },
      { label: 'TDS Challans', path: '/accounts/tds-challans', permission: 'acc.tds_challan.view', icon: Ticket, keywords: 'tds challan bsr code paid deposited' },
      { label: 'TDS Return', path: '/accounts/tds-return', permission: 'acc.tds_return.view', icon: FileCheck2, keywords: 'tds return 26q quarterly challan deductee section' },
      // 4c-2: books of account and the books check.
      { label: 'Trial Balance', path: '/accounts/trial-balance', permission: 'acc.trial_balance.view', icon: SquareEqual, keywords: 'trial balance tb debit credit opening closing ledgers' },
      { label: 'Day Book', path: '/accounts/day-book', permission: 'acc.day_book.view', icon: BookCopy, keywords: 'day book daybook vouchers postings journal register' },
      { label: 'Cash and Bank Book', path: '/accounts/cash-bank-book', permission: 'acc.cash_bank_book.view', icon: PiggyBank, keywords: 'cash book bank book receipts payments balance' },
      { label: 'Profit and Loss', path: '/accounts/profit-loss', permission: 'acc.profit_loss.view', icon: TrendingUp, keywords: 'profit and loss p&l pl income expenses net profit loss' },
      { label: 'Balance Sheet', path: '/accounts/balance-sheet', permission: 'acc.balance_sheet.view', icon: Columns2, keywords: 'balance sheet bs assets liabilities capital' },
      { label: 'GST Summary', path: '/accounts/gst-summary', permission: 'acc.gst_summary.view', icon: Sigma, keywords: 'gst summary output input net payable gstin month cgst sgst igst' },
      { label: 'Books Check', path: '/accounts/books-check', permission: 'acc.books_check.view', icon: CheckCheck, keywords: 'books check agree trial balance balanced balance sheet party open items reconcile' },
      // 6a: soft and hard close, re-open, the carry-forward proof.
      { label: 'Year-end Closing', path: '/accounts/year-end', permission: 'acc.year_close.view', icon: LockKeyhole, keywords: 'year end closing close lock reopen carry forward opening reserves profit transfer' },
      { label: 'Ledger Master', path: '/masters/ledgers', permission: 'mst.ledger.view', icon: BookOpen, keywords: 'account opening balance' },
      { label: 'Currency Master', path: '/masters/currencies', permission: 'mst.currency.view', icon: Coins, keywords: 'currency exchange rate inr usd' },
      { label: 'Payment Terms', path: '/masters/payment-terms', permission: 'mst.payment_term.view', icon: HandCoins, keywords: 'advance credit days terms' },
    ],
  },
  {
    // 07 section H (Phase 5a): service requests and the warranty of machines sold.
    label: 'After-sales',
    items: [
      { label: 'Service Requests', path: '/service/requests', permission: 'ser.service_request.view', icon: Headset, keywords: 'service request complaint call engineer visit breakdown installation warranty sr' },
      { label: 'Free Replacement Requests', path: '/service/free-replacements', permission: 'ser.free_replacement.view', icon: Gift, keywords: 'free replacement foc warranty replace fr' },
      { label: 'Repair Job Cards', path: '/service/repairs', permission: 'ser.repair_jobcard.view', icon: Drill, keywords: 'repair job card rjc machine chargeable warranty test report' },
      { label: 'Sales Returns', path: '/service/returns', permission: 'ser.sales_return.view', icon: PackageOpen, keywords: 'sales return srt goods back customer rejection credit note replace repair' },
      { label: 'Warranty Register', path: '/service/warranty', permission: 'ser.warranty.view', icon: ShieldPlus, keywords: 'warranty serial machine sold expiry guarantee' },
    ],
  },
  {
    // 07 section I (Phase 5h): every user's own claims; the reporting head approves.
    label: 'Staff Expenses',
    items: [
      { label: 'Staff Expenses', path: '/expenses', permission: ['exp.cash_voucher.view', 'exp.petrol_bill.view', 'exp.ta_bill.view', 'exp.tour_advance.view'], icon: WalletCards, keywords: 'expense claim cash voucher petrol ta travel tour advance reimbursement' },
    ],
  },
  {
    label: 'Masters',
    items: [
      { label: 'Pending Approvals', path: '/masters/approvals', permission: MASTER_APPROVER_KEYS, icon: ListChecks, keywords: 'approve reject maker checker pending masters' },
      { label: 'Party Master', path: '/masters/parties', permission: 'mst.party.view', icon: Handshake, keywords: 'customer vendor supplier gstin' },
      { label: 'Item Master', path: '/masters/items', permission: 'mst.item.view', icon: Package, keywords: 'product hsn rate' },
      { label: 'Vendor Price Master', path: '/masters/vendor-prices', permission: 'mst.vendor_price.view', icon: BadgeIndianRupee, keywords: 'vendor price rate supplier purchase minimum quantity validity' },
      { label: 'Geography', path: '/masters/geography/states', permission: 'mst.geography.view', icon: Globe, keywords: 'country state city gst state code' },
      { label: 'Regions', path: '/masters/regions', permission: 'mst.region.view', icon: MapPinned, keywords: 'sales region territory zone party' },
      { label: 'Industries', path: '/masters/industries', permission: 'mst.industry.view', icon: Building, keywords: 'industry sector segment party' },
      { label: 'Units of Measure', path: '/masters/uoms', permission: 'mst.uom.view', icon: Ruler, keywords: 'uom uqc unit' },
      { label: 'HSN and SAC Codes', path: '/masters/hsn', permission: 'mst.hsn.view', icon: Barcode, keywords: 'hsn sac gst code' },
      { label: 'GST Rates', path: '/masters/tax-rates', permission: 'mst.tax.view', icon: Percent, keywords: 'gst tax cgst sgst igst slab' },
      { label: 'Godowns', path: '/masters/godowns', permission: 'mst.godown.view', icon: Warehouse, keywords: 'godown store warehouse' },
      { label: 'Godown Locations', path: '/masters/locations', permission: 'sto.location.view', icon: MapPin, keywords: 'location rack bin pallet open space rejected' },
      { label: 'Location Types', path: '/masters/location-types', permission: 'sto.location.view', icon: Layers, keywords: 'location type bin rack pallet' },
      { label: 'Voucher Types', path: '/masters/voucher-types', permission: 'sys.voucher_type.view', icon: Tags, keywords: 'voucher type stock effect prefix series grn challan issue' },
      { label: 'Machines', path: '/masters/machines', permission: 'mst.machine.view', icon: Cog, keywords: 'machine model warranty' },
    ],
  },
  {
    label: 'System',
    items: [
      { label: 'Role Master', path: '/admin/roles', permission: 'sys.role.view', icon: ShieldCheck, keywords: 'permission access approval limit' },
      { label: 'Users', path: '/admin/users', permission: 'sys.user.view', icon: Users, keywords: 'login password' },
      { label: 'Branches', path: '/admin/branches', permission: 'sys.branch.view', icon: Building2, keywords: 'location gstin state branch' },
      { label: 'Financial Years', path: '/admin/financial-years', permission: 'sys.fy.view', icon: CalendarRange, keywords: 'fy year april march close' },
      { label: 'Number Series', path: '/admin/numbering', permission: 'sys.numbering.view', icon: Hash, keywords: 'numbering prefix series invoice number padding' },
      { label: 'Approval Rules', path: '/admin/approvals', permission: 'sys.approval_rule.view', icon: ClipboardCheck, keywords: 'approval workflow step limit maker checker' },
      { label: 'Registered Devices', path: '/admin/devices', permission: 'sys.device.view', icon: MonitorSmartphone, keywords: 'device laptop phone approve block sign in' },
      { label: 'Settings', path: '/admin/settings', permission: 'sys.setting.view', icon: Settings, keywords: 'challan valuation gsp fifo password lock sign in security' },
      { label: 'Scheduled Jobs', path: '/admin/scheduled-jobs', permission: 'sys.scheduled_job.view', icon: AlarmClock, keywords: 'scheduled jobs reminders alerts digest overdue escalation cron run log email' },
      { label: 'Communication', path: '/admin/communication', permission: 'sys.message.view', icon: MessagesSquare, keywords: 'email sms message template bulk mailer log' },
      { label: 'Data Import', path: '/admin/import', permission: 'sys.import.create', icon: FileUp, keywords: 'excel upload' },
      { label: 'Audit Log', path: '/admin/audit', permission: 'sys.audit.view', icon: History, keywords: 'history changes who' },
    ],
  },
];

/** Groups and items this user may open; empty groups are dropped. */
export function visibleNav(user: PermissionHolder | null): NavGroup[] {
  return NAV.map((g) => ({ ...g, items: g.items.filter((i) => can(user, i.permission)) })).filter((g) => g.items.length);
}

/**
 * Where to go after sign-in: the page the user was heading for, but only if this user may open it.
 * The previous user's last page (or a stale link) must not land someone on "no access".
 */
export function landingPath(user: PermissionHolder | null, wanted: string | undefined): string {
  if (!wanted || !wanted.startsWith('/') || wanted.startsWith('//')) return '/';
  const pathname = wanted.split(/[?#]/)[0];
  if (pathname === '/') return '/';
  if (pathname === '/my-work') return wanted; // everyone's page
  const item = navItemFor(pathname);
  return item && can(user, item.permission) ? wanted : '/';
}

/**
 * Page name for the browser tab title ("<Page name> | I2I ERP System"): the sidebar label of the page
 * the path belongs to, so a record (e.g. /masters/parties/12) is named after its list page.
 */
export function pageName(pathname: string): string | undefined {
  if (pathname === '/' || pathname === '') return 'Home';
  if (pathname === '/my-work') return 'My work';
  if (pathname === '/search') return 'Search';
  return navItemFor(pathname)?.label;
}

/** Ctrl+K matching: every word of the query must appear in the label, group or keywords. */
export function searchNav(user: PermissionHolder | null, query: string): (NavItem & { group: string })[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return visibleNav(user)
    .flatMap((g) => g.items.map((i) => ({ ...i, group: g.label })))
    .filter((i) => {
      const hay = `${i.label} ${i.group} ${i.keywords ?? ''}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
}

/** The page a path belongs to: the longest sidebar path it starts with, so /orders/clearance is Order Clearance, not Orders. */
export function navItemFor(pathname: string): NavItem | undefined {
  return NAV.flatMap((g) => g.items)
    .filter((i) => pathname === i.path || pathname.startsWith(i.path + '/'))
    .sort((a, b) => b.path.length - a.path.length)[0];
}
