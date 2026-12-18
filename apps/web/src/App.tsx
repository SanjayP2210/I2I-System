import { lazy, ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Layout } from '@/components/Layout';
import { RequireAuth, RequireContext, RequirePerm } from '@/components/guards';
import { MASTER_APPROVER_KEYS } from '@/lib/nav';
import Login from '@/pages/Login';
import Home from '@/pages/Home';
import ChooseContext from '@/pages/ChooseContext';

const Parties = lazy(() => import('@/pages/masters/Parties'));
const PartyForm = lazy(() => import('@/pages/masters/PartyForm'));
const Items = lazy(() => import('@/pages/masters/Items'));
const ItemForm = lazy(() => import('@/pages/masters/ItemForm'));
const Ledgers = lazy(() => import('@/pages/masters/Ledgers'));
const LedgerForm = lazy(() => import('@/pages/masters/LedgerForm'));
const Roles = lazy(() => import('@/pages/system/Roles'));
const RoleForm = lazy(() => import('@/pages/system/RoleForm'));
const Users = lazy(() => import('@/pages/system/Users'));
const UserForm = lazy(() => import('@/pages/system/UserForm'));
const Settings = lazy(() => import('@/pages/system/Settings'));
const ManagementView = lazy(() => import('@/pages/reports/ManagementView'));
const OrderReport = lazy(() => import('@/pages/reports/OrderInvoiceReport').then((m) => ({ default: m.OrderReport })));
const InvoiceReport = lazy(() => import('@/pages/reports/OrderInvoiceReport').then((m) => ({ default: m.InvoiceReport })));
const ScheduledJobs = lazy(() => import('@/pages/system/ScheduledJobs'));
const Connections = lazy(() => import('@/pages/system/Connections'));
const PrintProfilePage = lazy(() => import('@/pages/system/PrintProfilePage'));
const Import = lazy(() => import('@/pages/system/Import'));
const Audit = lazy(() => import('@/pages/system/Audit'));
const Branches = lazy(() => import('@/pages/system/Branches'));
const Profile = lazy(() => import('@/pages/Profile'));
const RefList = lazy(() => import('@/pages/masters/reference').then((m) => ({ default: ({ k }: { k: string }) => <m.ReferenceList def={m.MASTERS[k]} /> })));
const RefForm = lazy(() => import('@/pages/masters/reference').then((m) => ({ default: ({ k }: { k: string }) => <m.ReferenceForm def={m.MASTERS[k]} /> })));
/** Reference masters: key in MASTERS, route under /masters, permission prefix. */
const REFERENCE: [string, string, string][] = [
  ['states', 'geography/states', 'mst.geography'], ['cities', 'geography/cities', 'mst.geography'], ['countries', 'geography/countries', 'mst.geography'],
  ['regions', 'regions', 'mst.region'], ['industries', 'industries', 'mst.industry'],
  ['currencies', 'currencies', 'mst.currency'], ['payment-terms', 'payment-terms', 'mst.payment_term'], ['uoms', 'uoms', 'mst.uom'],
  ['tax-rates', 'tax-rates', 'mst.tax'], ['hsn', 'hsn', 'mst.hsn'], ['godowns', 'godowns', 'mst.godown'], ['machines', 'machines', 'mst.machine'],
  ['voucher-types', 'voucher-types', 'sys.voucher_type'], ['location-types', 'location-types', 'sto.location'], ['locations', 'locations', 'sto.location'],
];
const BranchForm = lazy(() => import('@/pages/system/BranchForm'));
const FinancialYears = lazy(() => import('@/pages/system/FinancialYears'));
const FinancialYearForm = lazy(() => import('@/pages/system/FinancialYearForm'));
const NumberSeries = lazy(() => import('@/pages/system/NumberSeries'));
const NumberSeriesForm = lazy(() => import('@/pages/system/NumberSeriesForm'));
const ApprovalRules = lazy(() => import('@/pages/system/ApprovalRules'));
const ApprovalRuleForm = lazy(() => import('@/pages/system/ApprovalRuleForm'));
const Devices = lazy(() => import('@/pages/system/Devices'));
const PendingApprovals = lazy(() => import('@/pages/masters/PendingApprovals'));
const DeviceForm = lazy(() => import('@/pages/system/DeviceForm'));
const ActivityList = lazy(() => import('@/pages/sales/ActivityList'));
const ActivityPage = lazy(() => import('@/pages/sales/ActivityPage'));
const MessageLog = lazy(() => import('@/pages/communication/MessageLog'));
const TemplateList = lazy(() => import('@/pages/communication/Templates').then((m) => ({ default: m.TemplateList })));
const TemplatePage = lazy(() => import('@/pages/communication/Templates').then((m) => ({ default: m.TemplatePage })));
const BulkList = lazy(() => import('@/pages/communication/BulkMessages').then((m) => ({ default: m.BulkList })));
const BulkPage = lazy(() => import('@/pages/communication/BulkMessages').then((m) => ({ default: m.BulkPage })));
const ExpenseList = lazy(() => import('@/pages/expenses/ExpenseList'));
const ExpensePage = lazy(() => import('@/pages/expenses/ExpensePage'));
const SalesList = lazy(() => import('@/pages/sales/SalesList'));
const SalesDocPage = lazy(() => import('@/pages/sales/SalesDocPage'));
const MyWork = lazy(() => import('@/pages/MyWork'));
const Search = lazy(() => import('@/pages/Search'));
const OrdersList = lazy(() => import('@/pages/orders/OrdersList'));
const OrderPage = lazy(() => import('@/pages/orders/OrderPage'));
const ClearanceList = lazy(() => import('@/pages/orders/ClearanceList'));
const StockBlockList = lazy(() => import('@/pages/orders/StockBlockList'));
const PlanningList = lazy(() => import('@/pages/orders/PlanningList'));
const BomList = lazy(() => import('@/pages/production/BomList'));
const BomPage = lazy(() => import('@/pages/production/BomPage'));
const OrderBomList = lazy(() => import('@/pages/production/OrderBomList'));
const OrderBomPage = lazy(() => import('@/pages/production/OrderBomPage'));
const ProdOrderList = lazy(() => import('@/pages/production/ProdOrderList'));
const ProdOrderPage = lazy(() => import('@/pages/production/ProdOrderPage'));
const InvoiceClearanceList = lazy(() => import('@/pages/orders/InvoiceClearance').then((m) => ({ default: m.InvoiceClearanceList })));
const InvoiceClearancePage = lazy(() => import('@/pages/orders/InvoiceClearance').then((m) => ({ default: m.InvoiceClearancePage })));
const InvoiceList = lazy(() => import('@/pages/dispatch/InvoiceList'));
const InvoicePage = lazy(() => import('@/pages/dispatch/InvoicePage'));
const ChallanList = lazy(() => import('@/pages/dispatch/ChallanList'));
const ChallanPage = lazy(() => import('@/pages/dispatch/ChallanPage'));
const ChallanReturns = lazy(() => import('@/pages/dispatch/ChallanReturns'));
const SerialRegister = lazy(() => import('@/pages/dispatch/SerialRegister'));
const PendingIrnList = lazy(() => import('@/pages/dispatch/PendingIrnList'));
const OpeningStockList = lazy(() => import('@/pages/stores/OpeningStockList'));
const OpeningStockPage = lazy(() => import('@/pages/stores/OpeningStockPage'));
const OpeningStockImport = lazy(() => import('@/pages/stores/OpeningStockImport'));
const StockStatement = lazy(() => import('@/pages/stores/StockStatement'));
const ItemLedger = lazy(() => import('@/pages/stores/ItemLedger'));
const StockJournalList = lazy(() => import('@/pages/stores/StockJournalList'));
const StockJournalPage = lazy(() => import('@/pages/stores/StockJournalPage'));
const RequisitionList = lazy(() => import('@/pages/stores/RequisitionList'));
const RequisitionPage = lazy(() => import('@/pages/stores/RequisitionPage'));
const IssueList = lazy(() => import('@/pages/stores/IssueList'));
const IssuePage = lazy(() => import('@/pages/stores/IssuePage'));
const IssueReturnList = lazy(() => import('@/pages/stores/IssueReturnList'));
const IssueReturnPage = lazy(() => import('@/pages/stores/IssueReturnPage'));
const StockInWip = lazy(() => import('@/pages/stores/StockInWip'));
const StockReport = lazy(() => import('@/pages/stores/StockReport'));
const DailyInspectionList = lazy(() => import('@/pages/quality/DailyInspectionList'));
const DailyInspectionPage = lazy(() => import('@/pages/quality/DailyInspectionPage'));
const ServiceRequestList = lazy(() => import('@/pages/service/ServiceRequestList'));
const ServiceRequestPage = lazy(() => import('@/pages/service/ServiceRequestPage'));
const FreeReplacementList = lazy(() => import('@/pages/service/FreeReplacementList'));
const FreeReplacementPage = lazy(() => import('@/pages/service/FreeReplacementPage'));
const RepairList = lazy(() => import('@/pages/service/RepairList'));
const RepairPage = lazy(() => import('@/pages/service/RepairPage'));
const SalesReturnList = lazy(() => import('@/pages/service/SalesReturnList'));
const SalesReturnPage = lazy(() => import('@/pages/service/SalesReturnPage'));
const WarrantyRegister = lazy(() => import('@/pages/service/WarrantyRegister'));
const JobCardList = lazy(() => import('@/pages/production/JobCardList'));
const JobCardPage = lazy(() => import('@/pages/production/JobCardPage'));
const GatePassList = lazy(() => import('@/pages/stores/GatePassList'));
const GatePassPage = lazy(() => import('@/pages/stores/GatePassPage'));
const GrnList = lazy(() => import('@/pages/stores/GrnList'));
const GrnPage = lazy(() => import('@/pages/stores/GrnPage'));
const GrnPending = lazy(() => import('@/pages/stores/GrnPending'));
const QcInwardList = lazy(() => import('@/pages/quality/QcInwardList'));
const QcInwardPage = lazy(() => import('@/pages/quality/QcInwardPage'));
const QcPending = lazy(() => import('@/pages/quality/QcPending'));
const RejectionMemoList = lazy(() => import('@/pages/quality/RejectionMemoList'));
const RejectionMemoPage = lazy(() => import('@/pages/quality/RejectionMemoPage'));
const SupplierRejections = lazy(() => import('@/pages/quality/SupplierRejections'));
const RejectionReasons = lazy(() => import('@/pages/quality/RejectionReasons'));
const RejectionReasonForm = lazy(() => import('@/pages/quality/RejectionReasonForm'));
const ShortageList = lazy(() => import('@/pages/purchase/ShortageList'));
const IndentList = lazy(() => import('@/pages/purchase/IndentList'));
const IndentPage = lazy(() => import('@/pages/purchase/IndentPage'));
const StockLevels = lazy(() => import('@/pages/purchase/StockLevels'));
const ReceiptList = lazy(() => import('@/pages/accounts/ReceiptList'));
const ReceiptPage = lazy(() => import('@/pages/accounts/ReceiptPage'));
const ChequeReturnList = lazy(() => import('@/pages/accounts/ChequeReturnList'));
const ChequeReturnPage = lazy(() => import('@/pages/accounts/ChequeReturnPage'));
const JournalList = lazy(() => import('@/pages/accounts/JournalList'));
const JournalPage = lazy(() => import('@/pages/accounts/JournalPage'));
const Receivables = lazy(() => import('@/pages/accounts/Receivables'));
const PartyBalance = lazy(() => import('@/pages/accounts/PartyBalance'));
const LedgerView = lazy(() => import('@/pages/accounts/LedgerView'));
const LedgerMapping = lazy(() => import('@/pages/accounts/LedgerMapping'));
const VendorBillList = lazy(() => import('@/pages/accounts/VendorBillList'));
const VendorBillPage = lazy(() => import('@/pages/accounts/VendorBillPage'));
const PaymentList = lazy(() => import('@/pages/accounts/PaymentList'));
const PaymentPage = lazy(() => import('@/pages/accounts/PaymentPage'));
const NoteList = lazy(() => import('@/pages/accounts/NoteList'));
const NotePage = lazy(() => import('@/pages/accounts/NotePage'));
const OpeningList = lazy(() => import('@/pages/accounts/OpeningList'));
const OpeningPage = lazy(() => import('@/pages/accounts/OpeningPage'));
const OpeningImport = lazy(() => import('@/pages/accounts/OpeningImport'));
const TdsSectionList = lazy(() => import('@/pages/accounts/TdsSectionList'));
const TdsSectionPage = lazy(() => import('@/pages/accounts/TdsSectionPage'));
const Payables = lazy(() => import('@/pages/accounts/Payables'));
const VendorLedger = lazy(() => import('@/pages/accounts/VendorLedger'));
const BillSettlement = lazy(() => import('@/pages/accounts/BillSettlement'));
const TdsReport = lazy(() => import('@/pages/accounts/TdsReport'));
const TdsChallanList = lazy(() => import('@/pages/accounts/TdsChallanList'));
const TdsChallanPage = lazy(() => import('@/pages/accounts/TdsChallanPage'));
const TdsReturn = lazy(() => import('@/pages/accounts/TdsReturn'));
const TrialBalance = lazy(() => import('@/pages/accounts/TrialBalance'));
const DayBook = lazy(() => import('@/pages/accounts/DayBook'));
const CashBankBook = lazy(() => import('@/pages/accounts/CashBankBook'));
const ProfitLoss = lazy(() => import('@/pages/accounts/ProfitLoss'));
const BalanceSheet = lazy(() => import('@/pages/accounts/BalanceSheet'));
const GstSummary = lazy(() => import('@/pages/accounts/GstSummary'));
const BooksCheck = lazy(() => import('@/pages/accounts/BooksCheck'));
const YearEnd = lazy(() => import('@/pages/accounts/YearEnd'));
const YearClosePage = lazy(() => import('@/pages/accounts/YearClosePage'));
const PoList = lazy(() => import('@/pages/purchase/PoList'));
const PoPage = lazy(() => import('@/pages/purchase/PoPage'));
const PendingIndents = lazy(() => import('@/pages/purchase/PendingIndents'));
const PoLines = lazy(() => import('@/pages/purchase/PoLines'));
const VendorPriceList = lazy(() => import('@/pages/masters/VendorPrices').then((m) => ({ default: m.VendorPriceList })));
const VendorPricePage = lazy(() => import('@/pages/masters/VendorPrices').then((m) => ({ default: m.VendorPricePage })));

/** Route permissions match docs/07_PAGES_AND_ROUTES.md and lib/nav.ts. The server checks the same keys on every call. */
const guard = (permission: string | readonly string[], page: ReactNode) => <RequirePerm permission={permission}>{page}</RequirePerm>;

/** Admin pages moved from /system/* to /admin/*: old bookmarks land on the same page. */
function MovedToAdmin() {
  const { pathname, search } = useLocation();
  return <Navigate to={pathname.replace(/^\/system/, '/admin') + search} replace />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      {/* After sign-in, and to switch: the branch and financial year of this tab (sent as X-Branch, X-FY). */}
      <Route path="/context" element={<RequireAuth><ChooseContext /></RequireAuth>} />
      <Route element={<RequireAuth><RequireContext><Layout /></RequireContext></RequireAuth>}>
        <Route index element={<Home />} />
        <Route path="masters/parties" element={guard('mst.party.view', <Parties />)} />
        <Route path="masters/parties/:id" element={guard('mst.party.view', <PartyForm />)} />
        <Route path="masters/items" element={guard('mst.item.view', <Items />)} />
        <Route path="masters/items/:id" element={guard('mst.item.view', <ItemForm />)} />
        <Route path="masters/ledgers" element={guard('mst.ledger.view', <Ledgers />)} />
        <Route path="masters/ledgers/:id" element={guard('mst.ledger.view', <LedgerForm />)} />
        <Route path="admin/roles" element={guard('sys.role.view', <Roles />)} />
        <Route path="admin/roles/:id" element={guard('sys.role.view', <RoleForm />)} />
        <Route path="admin/users" element={guard('sys.user.view', <Users />)} />
        <Route path="admin/users/:id" element={guard('sys.user.view', <UserForm />)} />
        <Route path="admin/settings" element={guard('sys.setting.view', <Settings />)} />
        <Route path="admin/scheduled-jobs" element={guard('sys.scheduled_job.view', <ScheduledJobs />)} />
        <Route path="admin/settings/connections" element={guard('sys.setting.view', <Connections />)} />
        <Route path="admin/settings/print" element={guard('sys.setting.view', <PrintProfilePage />)} />
        <Route path="admin/import" element={guard('sys.import.create', <Import />)} />
        <Route path="admin/audit" element={guard('sys.audit.view', <Audit />)} />
        <Route path="profile" element={<Profile />} />
        <Route path="dashboard/management" element={guard('rpt.management.view', <ManagementView />)} />
        <Route path="reports/orders" element={guard('rpt.order.view', <OrderReport />)} />
        <Route path="reports/invoices" element={guard('rpt.invoice.view', <InvoiceReport />)} />
        <Route path="my-work" element={<MyWork />} />
        <Route path="search" element={<Search />} />
        <Route path="admin/communication" element={guard('sys.message.view', <MessageLog />)} />
        <Route path="admin/communication/templates" element={guard('sys.message_template.view', <TemplateList />)} />
        <Route path="admin/communication/templates/new" element={guard('sys.message_template.create', <TemplatePage key="new" />)} />
        <Route path="admin/communication/templates/:id" element={guard('sys.message_template.view', <TemplatePage />)} />
        <Route path="admin/communication/bulk" element={guard('sys.bulk_message.view', <BulkList />)} />
        <Route path="admin/communication/bulk/new" element={guard('sys.bulk_message.create', <BulkPage key="new" />)} />
        <Route path="admin/communication/bulk/:id" element={guard('sys.bulk_message.view', <BulkPage />)} />
        <Route path="expenses" element={<ExpenseList />} />
        <Route path="expenses/:type/new" element={<ExpensePage key="new" />} />
        <Route path="expenses/:type/:id" element={<ExpensePage />} />
        <Route path="sales/inquiries" element={guard('sal.inquiry.view', <ActivityList key="inquiries" kind="INQUIRY" />)} />
        <Route path="sales/inquiries/new" element={guard('sal.inquiry.create', <ActivityPage key="new-inquiry" kind="INQUIRY" />)} />
        <Route path="sales/inquiries/:id" element={guard('sal.inquiry.view', <ActivityPage key="inquiry" kind="INQUIRY" />)} />
        <Route path="sales/visits" element={guard('sal.visit.view', <ActivityList key="visits" kind="VISIT" />)} />
        <Route path="sales/visits/new" element={guard('sal.visit.create', <ActivityPage key="new-visit" kind="VISIT" />)} />
        <Route path="sales/visits/:id" element={guard('sal.visit.view', <ActivityPage key="visit" kind="VISIT" />)} />
        <Route path="sales/quotations" element={guard('sal.quotation.view', <SalesList kind="quotation" />)} />
        <Route path="sales/quotations/:id" element={guard('sal.quotation.view', <SalesDocPage kind="quotation" />)} />
        <Route path="sales/proformas" element={guard('sal.proforma.view', <SalesList kind="proforma" />)} />
        <Route path="sales/proformas/:id" element={guard('sal.proforma.view', <SalesDocPage kind="proforma" />)} />
        <Route path="orders" element={guard('ord.order.view', <OrdersList />)} />
        <Route path="orders/clearance" element={guard('ord.clearance.view', <ClearanceList />)} />
        <Route path="orders/stock-block" element={guard('ord.stock_block.view', <StockBlockList />)} />
        <Route path="orders/planning" element={guard('ord.plan.view', <PlanningList />)} />
        <Route path="orders/invoice-clearance" element={guard('ord.invoice_clearance.view', <InvoiceClearanceList />)} />
        <Route path="orders/invoice-clearance/:id" element={guard('ord.invoice_clearance.view', <InvoiceClearancePage />)} />
        <Route path="orders/:id" element={guard('ord.order.view', <OrderPage />)} />
        <Route path="production/boms" element={guard('prd.bom.view', <BomList />)} />
        <Route path="production/boms/:id" element={guard('prd.bom.view', <BomPage />)} />
        <Route path="production/order-boms" element={guard('prd.order_bom.view', <OrderBomList />)} />
        <Route path="production/order-boms/:id" element={guard('prd.order_bom.view', <OrderBomPage />)} />
        <Route path="production/orders" element={guard('prd.order.view', <ProdOrderList />)} />
        <Route path="production/orders/:id" element={guard('prd.order.view', <ProdOrderPage />)} />
        <Route path="production/job-cards" element={guard('prd.jobcard.view', <JobCardList />)} />
        <Route path="production/job-cards/:id" element={guard('prd.jobcard.view', <JobCardPage />)} />
        <Route path="dispatch/invoices" element={guard('dis.invoice.view', <InvoiceList />)} />
        <Route path="dispatch/invoices/:id" element={guard('dis.invoice.view', <InvoicePage />)} />
        <Route path="dispatch/challans" element={guard('dis.challan.view', <ChallanList />)} />
        <Route path="dispatch/challans/:id" element={guard('dis.challan.view', <ChallanPage />)} />
        <Route path="dispatch/challan-returns" element={guard('dis.challan.view', <ChallanReturns />)} />
        <Route path="dispatch/serials" element={guard('dis.serial.view', <SerialRegister />)} />
        <Route path="dispatch/einvoice/pending" element={guard('dis.einvoice.view', <PendingIrnList />)} />
        <Route path="stores/opening-stock" element={guard('sto.opening_stock.view', <OpeningStockList />)} />
        <Route path="stores/opening-stock/import" element={guard('sto.opening_stock.create', <OpeningStockImport />)} />
        <Route path="stores/opening-stock/:id" element={guard('sto.opening_stock.view', <OpeningStockPage />)} />
        <Route path="stores/stock-statement" element={guard('sto.stock.view', <StockStatement />)} />
        <Route path="stores/item-ledger" element={guard('sto.stock.view', <ItemLedger />)} />
        <Route path="stores/stock-journal" element={guard('sto.stock_journal.view', <StockJournalList />)} />
        <Route path="stores/stock-journal/:id" element={guard('sto.stock_journal.view', <StockJournalPage />)} />
        <Route path="stores/requisitions" element={guard('sto.requisition.view', <RequisitionList />)} />
        <Route path="stores/requisitions/:id" element={guard('sto.requisition.view', <RequisitionPage />)} />
        <Route path="stores/issues" element={guard('sto.issue.view', <IssueList />)} />
        <Route path="stores/issues/:id" element={guard('sto.issue.view', <IssuePage />)} />
        <Route path="stores/issue-returns" element={guard('sto.issue_return.view', <IssueReturnList />)} />
        <Route path="stores/issue-returns/:id" element={guard('sto.issue_return.view', <IssueReturnPage />)} />
        <Route path="stores/wip" element={guard('sto.stock.view', <StockInWip />)} />
        <Route path="stores/stock/valuation" element={guard('sto.stock_report.view', <StockReport key="valuation" kind="valuation" />)} />
        <Route path="stores/stock/ageing" element={guard('sto.stock_report.view', <StockReport key="ageing" kind="ageing" />)} />
        <Route path="stores/stock/non-moving" element={guard('sto.stock_report.view', <StockReport key="non-moving" kind="non-moving" />)} />
        <Route path="stores/stock/consumption" element={guard('sto.stock_report.view', <StockReport key="consumption" kind="consumption" />)} />
        <Route path="stores/stock/min-max" element={guard('sto.stock_report.view', <StockReport key="min-max" kind="min-max" />)} />
        <Route path="stores/gate-passes" element={guard('sto.gate_pass.view', <GatePassList />)} />
        <Route path="stores/gate-passes/:id" element={guard('sto.gate_pass.view', <GatePassPage />)} />
        <Route path="stores/grn" element={guard('sto.grn.view', <GrnList />)} />
        <Route path="stores/grn/:id" element={guard('sto.grn.view', <GrnPage />)} />
        <Route path="stores/grn-pending" element={guard('sto.grn.view', <GrnPending />)} />
        <Route path="quality/inward" element={guard('qc.inward.view', <QcInwardList />)} />
        <Route path="quality/daily-inspection" element={guard('qc.inspection.view', <DailyInspectionList />)} />
        <Route path="quality/daily-inspection/new" element={guard('qc.inspection.create', <DailyInspectionPage key="new" />)} />
        <Route path="quality/daily-inspection/:id" element={guard('qc.inspection.view', <DailyInspectionPage />)} />
        <Route path="service/requests" element={guard('ser.service_request.view', <ServiceRequestList />)} />
        <Route path="service/requests/new" element={guard('ser.service_request.create', <ServiceRequestPage key="new" />)} />
        <Route path="service/requests/:id" element={guard('ser.service_request.view', <ServiceRequestPage />)} />
        <Route path="service/free-replacements" element={guard('ser.free_replacement.view', <FreeReplacementList />)} />
        <Route path="service/free-replacements/new" element={guard('ser.free_replacement.create', <FreeReplacementPage key="new" />)} />
        <Route path="service/free-replacements/:id" element={guard('ser.free_replacement.view', <FreeReplacementPage />)} />
        <Route path="service/repairs" element={guard('ser.repair_jobcard.view', <RepairList />)} />
        <Route path="service/repairs/new" element={guard('ser.repair_jobcard.create', <RepairPage key="new" />)} />
        <Route path="service/repairs/:id" element={guard('ser.repair_jobcard.view', <RepairPage />)} />
        <Route path="service/returns" element={guard('ser.sales_return.view', <SalesReturnList />)} />
        <Route path="service/returns/new" element={guard('ser.sales_return.create', <SalesReturnPage key="new" />)} />
        <Route path="service/returns/:id" element={guard('ser.sales_return.view', <SalesReturnPage />)} />
        <Route path="service/warranty" element={guard('ser.warranty.view', <WarrantyRegister />)} />
        <Route path="quality/inward/:id" element={guard('qc.inward.view', <QcInwardPage />)} />
        <Route path="quality/pending" element={guard('qc.inward.view', <QcPending />)} />
        <Route path="quality/rejection-memos" element={guard('qc.rejection_memo.view', <RejectionMemoList />)} />
        <Route path="quality/rejection-memos/:id" element={guard('qc.rejection_memo.view', <RejectionMemoPage />)} />
        <Route path="quality/supplier-rejections" element={guard('qc.rejection_memo.view', <SupplierRejections />)} />
        <Route path="quality/rejection-reasons" element={guard('qc.rejection_reason.view', <RejectionReasons />)} />
        <Route path="quality/rejection-reasons/:id" element={guard('qc.rejection_reason.view', <RejectionReasonForm />)} />
        <Route path="purchase/shortage" element={guard('pur.shortage.view', <ShortageList />)} />
        <Route path="purchase/indents" element={guard('pur.indent.view', <IndentList />)} />
        <Route path="purchase/indents/:id" element={guard('pur.indent.view', <IndentPage />)} />
        <Route path="purchase/stock-levels" element={guard('pur.stock_level.view', <StockLevels />)} />
        <Route path="accounts/receipts" element={guard('acc.receipt.view', <ReceiptList />)} />
        <Route path="accounts/receipts/:id" element={guard('acc.receipt.view', <ReceiptPage />)} />
        <Route path="accounts/cheque-returns" element={guard('acc.cheque_return.view', <ChequeReturnList />)} />
        <Route path="accounts/cheque-returns/:id" element={guard('acc.cheque_return.view', <ChequeReturnPage />)} />
        <Route path="accounts/journals" element={guard('acc.journal.view', <JournalList />)} />
        <Route path="accounts/journals/:id" element={guard('acc.journal.view', <JournalPage />)} />
        <Route path="accounts/receivables" element={guard('acc.open_item.view', <Receivables />)} />
        <Route path="accounts/party-balance" element={guard('acc.open_item.view', <PartyBalance />)} />
        <Route path="accounts/ledger" element={guard('acc.ledger_entry.view', <LedgerView />)} />
        <Route path="accounts/ledger-mapping" element={guard('acc.ledger_mapping.view', <LedgerMapping />)} />
        <Route path="accounts/vendor-bills" element={guard('acc.vendor_bill.view', <VendorBillList />)} />
        <Route path="accounts/vendor-bills/:id" element={guard('acc.vendor_bill.view', <VendorBillPage />)} />
        <Route path="accounts/vendor-payments" element={guard('acc.payment.view', <PaymentList />)} />
        <Route path="accounts/vendor-payments/:id" element={guard('acc.payment.view', <PaymentPage />)} />
        <Route path="accounts/notes" element={guard('acc.note.view', <NoteList />)} />
        <Route path="accounts/notes/:id" element={guard('acc.note.view', <NotePage />)} />
        <Route path="accounts/opening-balances" element={guard('acc.opening_balance.view', <OpeningList />)} />
        <Route path="accounts/opening-balances/import" element={guard('acc.opening_balance.create', <OpeningImport />)} />
        <Route path="accounts/opening-balances/:id" element={guard('acc.opening_balance.view', <OpeningPage />)} />
        <Route path="accounts/tds-sections" element={guard('acc.tds_section.view', <TdsSectionList />)} />
        <Route path="accounts/tds-sections/:id" element={guard('acc.tds_section.view', <TdsSectionPage />)} />
        <Route path="accounts/vendor-outstanding" element={guard('acc.payable.view', <Payables />)} />
        <Route path="accounts/payables-ageing" element={guard('acc.payable.view', <Payables ageing />)} />
        <Route path="accounts/vendor-ledger" element={guard('acc.payable.view', <VendorLedger />)} />
        <Route path="accounts/bill-settlement" element={guard('acc.payable.view', <BillSettlement />)} />
        <Route path="accounts/tds-report" element={guard('acc.payable.view', <TdsReport />)} />
        <Route path="accounts/tds-challans" element={guard('acc.tds_challan.view', <TdsChallanList />)} />
        <Route path="accounts/tds-challans/:id" element={guard('acc.tds_challan.view', <TdsChallanPage />)} />
        <Route path="accounts/tds-return" element={guard('acc.tds_return.view', <TdsReturn />)} />
        <Route path="accounts/trial-balance" element={guard('acc.trial_balance.view', <TrialBalance />)} />
        <Route path="accounts/day-book" element={guard('acc.day_book.view', <DayBook />)} />
        <Route path="accounts/cash-bank-book" element={guard('acc.cash_bank_book.view', <CashBankBook />)} />
        <Route path="accounts/profit-loss" element={guard('acc.profit_loss.view', <ProfitLoss />)} />
        <Route path="accounts/balance-sheet" element={guard('acc.balance_sheet.view', <BalanceSheet />)} />
        <Route path="accounts/gst-summary" element={guard('acc.gst_summary.view', <GstSummary />)} />
        <Route path="accounts/books-check" element={guard('acc.books_check.view', <BooksCheck />)} />
        <Route path="accounts/year-end" element={guard('acc.year_close.view', <YearEnd />)} />
        <Route path="accounts/year-end/:id" element={guard('acc.year_close.view', <YearClosePage />)} />
        <Route path="purchase/orders" element={guard('pur.po.view', <PoList />)} />
        <Route path="purchase/orders/pending" element={<Navigate to="/purchase/orders?status=SB" replace />} />
        <Route path="purchase/orders/from-indents" element={guard('pur.po.create', <PendingIndents />)} />
        <Route path="purchase/orders/:id" element={guard('pur.po.view', <PoPage />)} />
        <Route path="purchase/po-lines" element={guard('pur.po.view', <PoLines />)} />
        <Route path="masters/vendor-prices" element={guard('mst.vendor_price.view', <VendorPriceList />)} />
        <Route path="masters/vendor-prices/:id" element={guard('mst.vendor_price.view', <VendorPricePage />)} />
        <Route path="masters/geography" element={<Navigate to="/masters/geography/states" replace />} />
        {REFERENCE.flatMap(([k, route, perm]) => [
          <Route key={k} path={`masters/${route}`} element={guard(`${perm}.view`, <RefList k={k} />)} />,
          <Route key={`${k}-id`} path={`masters/${route}/:id`} element={guard(`${perm}.view`, <RefForm k={k} />)} />,
        ])}
        <Route path="admin/branches" element={guard('sys.branch.view', <Branches />)} />
        <Route path="admin/branches/:id" element={guard('sys.branch.view', <BranchForm />)} />
        <Route path="admin/financial-years" element={guard('sys.fy.view', <FinancialYears />)} />
        <Route path="admin/financial-years/:id" element={guard('sys.fy.view', <FinancialYearForm />)} />
        <Route path="admin/numbering" element={guard('sys.numbering.view', <NumberSeries />)} />
        <Route path="admin/numbering/:id" element={guard('sys.numbering.view', <NumberSeriesForm />)} />
        <Route path="admin/approvals" element={guard('sys.approval_rule.view', <ApprovalRules />)} />
        <Route path="admin/approvals/:id" element={guard('sys.approval_rule.view', <ApprovalRuleForm />)} />
        <Route path="admin/devices" element={guard('sys.device.view', <Devices />)} />
        <Route path="masters/approvals" element={guard(MASTER_APPROVER_KEYS, <PendingApprovals />)} />
        <Route path="admin/devices/:id" element={guard('sys.device.view', <DeviceForm />)} />
        <Route path="system/*" element={<MovedToAdmin />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
