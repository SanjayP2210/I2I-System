# 07 React pages and routes

The complete page list for the new ERP: about 70 pages that replace the 98 pages of the legacy system (see `09_LEGACY_PAGE_MAP.md`). Source: Technical Design, "React pages and routes".

Phase numbers here match `14_BUILD_PLAN.md`: 1 masters and system, 2 order to cash core, 3 purchase and stores, 4 accounts, 5 after-sales and support modules, 6 reports and dashboard.

Rules for every page:
- One folder per page under `apps/web/src/pages/<module>/` with the same files: List, Form (or Record view), hooks.
- Routes: the list at the path, `/new` for a new record, `/:id` for a record.
- Every page declares the permission key it needs; the router hides pages the user cannot view.
- Behaviour of each page is in `08_PAGE_GUIDE.md`; field-level detail from the legacy screens is in `12_*_SCREEN_REFERENCE.md`.

## React pages and routes

Each page is a folder under apps/web/src/pages with the same files: List, Form (or Record view), and hooks. Routes: list at the path, new at /new, a record at /:id. Phase: 1 masters and system, 2 order to cash core, 3 purchase and stores, 4 accounts, 5 after-sales and support modules, 6 reports and dashboard.

### Shell and shared

| Page | Route | Phase |
|---|---|---|
| Login | /login | 1 |
| Choose branch and year (after sign-in; switch from the sidebar) | /context | 1 |
| Home (landing page after sign-in: welcome, the pages the user may open by sidebar group, Ctrl+K hint; built in `apps/web/src/pages/Home.tsx`) | / | 1 |
| My work | /my-work | 2 |
| Global search results (built at the Phase 2 close-out: documents by number or party, parties and items by code, name or GSTIN; only types the user may view, documents in the chosen branch and year and Sales scope; `apps/web/src/pages/Search.tsx`, API `GET /search`) | /search | 2 |
| Profile and password (own details, branches, roles; change own password, which signs out other sessions) | /profile | 1 |
| Management View | /dashboard/management | 6 |

Management View was built in 6e (2026-12-17): `/dashboard/management`, ReportingModule, roles owner and admin.

### A. Sales

| Page | Route | Module | Role | Phase |
|---|---|---|---|---|
| Inquiry Entry | /sales/inquiries | SalesModule | sales | 5 (built 5f) |
| Visit Entry | /sales/visits | SalesModule | sales, service | 5 (built 5f) |
| Sales Activity | /sales/activity | SalesModule | sales | 5 |
| Customer Quotation Entry | /sales/quotations | SalesModule | sales | 2 |
| Proforma Invoice | /sales/proformas | SalesModule | sales | 2 |
| Order Entry (built 2b: list, form and record view at /orders/:id) | /orders | OrdersModule | order_control (books, 01 #38), sales (view) | 2 |
| Customer Setup | /sales/customer-setup | SalesModule | sales | 5 |

### B. Order control

| Page | Route | Module | Role | Phase |
|---|---|---|---|---|
| Order Clearance (built 2b: worklist; clearing on the order record) | /orders/clearance and the order record | OrdersModule | order_control | 2 |
| Order Stock Block (built 2b: list; blocking on the order record) | /orders/stock-block | OrdersModule | order_control | 2 |
| Production Planning (built 2c: board; dates on the order record) | /orders/planning | OrdersModule | order_control | 2 |
| Invoice Clearance (built 2d-1: worklist and record view) | /orders/invoice-clearance | OrdersModule | order_control, admin (override) | 2 |
| Order Report (built, Phase 6 follow-up) | /reports/orders | OrderInvoiceReportsModule | order_control, owner | 6 |

### C. Purchase

| Page | Route | Module | Role | Phase |
|---|---|---|---|---|
| Material Shortage List (built 3b) | /purchase/shortage | PurchaseModule | purchase (production and stores view) | 3 |
| Indent List (built 3b) | /purchase/indents, /purchase/indents/:id (new: a manual indent) | PurchaseModule | purchase, production | 3 |
| Minimum Stock Levels (built 3b) | /purchase/stock-levels | PurchaseModule | purchase, stores (production views) | 3 |
| Purchase Order (built 3c: list, form with Pending indents, record view) | /purchase/orders, /purchase/orders/new, /purchase/orders/:id | PurchaseModule | purchase | 3 |
| PO Pending Authorisation (built 3c: the list filtered to submitted POs) | /purchase/orders/pending (opens /purchase/orders?status=SB) | PurchaseModule | purchase, approvers | 3 |
| Pending Indents (built 3c: approved indent lines to draft POs by vendor) | /purchase/orders/from-indents | PurchaseModule | purchase | 3 |
| Purchase Lines View (built 3c) | /purchase/po-lines | PurchaseModule | purchase | 3 |

### D. Stores and Quality

| Page | Route | Module | Role | Phase |
|---|---|---|---|---|
| Gate Pass (built 3d: list, form, record with returns) | /stores/gate-passes, /stores/gate-passes/new, /stores/gate-passes/:id | StoresModule | stores | 3 |
| Goods Receipt Note (built 3d: list, form with Pending PO items and Pending gate pass, record) | /stores/grn, /stores/grn/new, /stores/grn/:id | StoresModule | stores | 3 |
| GRN and Pending Views (built 3d) | /stores/grn-pending?view=po\|qc\|bill | StoresModule | stores, quality | 3 |
| QC Inward (built 3e: list, form from a GRN, record) | /quality/inward, /quality/inward/new?grnId=, /quality/inward/:id | QualityModule | quality | 3 |
| QC Pending (built 3e) | /quality/pending | QualityModule | quality, stores | 3 |
| Rejection Memos (built 3e: list, record with approval, return gate pass, reopen on PO) | /quality/rejection-memos, /quality/rejection-memos/:id | QualityModule | quality, stores, purchase | 3 |
| Supplier Rejections (built 3e) | /quality/supplier-rejections | QualityModule | quality, purchase | 3 |
| Rejection Reasons (built 3e) | /quality/rejection-reasons, /quality/rejection-reasons/:id | QualityModule | admin, quality | 3 |
| Daily Inspection (built 3f-2: list with filters and export, form, record with approval) | /quality/daily-inspection, /quality/daily-inspection/new?jobCardId=, /quality/daily-inspection/:id | QualityModule | quality, production | 3 |
| Stock Statement (built 3a) | /stores/stock-statement | StoresModule | stores, purchase, production | 3 |
| Item Ledger (built 3a-2: drill-down from the Stock Statement) | /stores/item-ledger?itemId= | StoresModule | stores, purchase, production | 3 |
| Stock Journal (built 3a-2) | /stores/stock-journal, /stores/stock-journal/:id | StoresModule | stores | 3 |
| Opening Stock (built 3a) | /stores/opening-stock, /stores/opening-stock/import | StoresModule | stores | 3 |
| Requisition (built 3b) | /stores/requisitions, /stores/requisitions/:id | PurchaseModule (RequisitionService) | production, stores (purchase views) | 3 |
| Issue to Production (built 3f-1: list, form with Pending Requisition or from a job card, record with returns) | /stores/issues, /stores/issues/new?jobCardId=, /stores/issues/:id | IssueModule | stores | 3 |
| Issue and Production Returns (built 3f-1: list, form from an issue or a job card, record) | /stores/issue-returns, /stores/issue-returns/new?issueId=, /stores/issue-returns/:id | IssueModule | stores, production | 3 |
| Stock in WIP (built 3f-1) | /stores/wip | IssueModule | stores, production | 3 |
| Stock Valuation (built 3f-2) | /stores/stock/valuation | StockReportsModule | stores (purchase, production, quality view) | 3 |
| Stock Ageing (built 3f-2) | /stores/stock/ageing | StockReportsModule | stores (purchase, production, quality view) | 3 |
| Non-moving Stock (built 3f-2) | /stores/stock/non-moving | StockReportsModule | stores (purchase, production, quality view) | 3 |
| Item Consumption (built 3f-2) | /stores/stock/consumption | StockReportsModule | stores (purchase, production, quality view) | 3 |
| Min and Max Report (built 3f-2: raise a minimum-stock indent from it) | /stores/stock/min-max | StockReportsModule | stores, purchase | 3 |

### E. Production

| Page | Route | Module | Role | Phase |
|---|---|---|---|---|
| Bill of Material (built 2c: master BOM list, form and record view) | /production/boms | ProductionModule | design | 2 |
| Order BOMs (added 2c: orders with BOM status; one order's BOM) | /production/order-boms | ProductionModule | design | 2 |
| Production Order List (built 2c: list, form, record view with progress) | /production/orders | ProductionModule | production | 2 |
| Manufacturing Job Card (built 3f-1: list, form from an authorised production order, record with material and process cost, New requisition, Issue, Produce item) | /production/job-cards, /production/job-cards/:id | ProductionModule | production (stores view) | 3 |

### F. Dispatch and Invoice

| Page | Route | Module | Role | Phase |
|---|---|---|---|---|
| Invoice Entry (built 2d-1) | /dispatch/invoices | DispatchModule | billing | 2 |
| Dispatch Serial Numbers (built 2d-2) | /dispatch/serials | DispatchModule | stores, billing | 2 |
| Dispatch Challan (built 2d-2) | /dispatch/challans | DispatchModule | billing, stores | 2 |
| Challan Returns (built 5e) | /dispatch/challan-returns | DispatchModule | billing, stores | 5 |
| Pending IRN (built 2d-2) | /dispatch/einvoice/pending | DispatchModule, IntegrationsModule | billing | 2 |
| Invoice Report (built, Phase 6 follow-up) | /reports/invoices | OrderInvoiceReportsModule | billing, owner | 6 |

### G. Accounts

| Page | Route | Module | Role | Phase |
|---|---|---|---|---|
| Vendor Bill (built 4b) | /accounts/vendor-bills | AccountsModule | accounts | 4 |
| Vendor Payment (built 4b; API /accounts/payments) | /accounts/vendor-payments | AccountsModule | accounts | 4 |
| Opening Balances (built 4b) | /accounts/opening-balances | AccountsModule | accounts | 4 |
| Import Opening Balances (built pre-go-live) | /accounts/opening-balances/import (acc.opening_balance.create; button Import from Excel on the list) | AccountsModule | accounts | 6 |
| TDS Sections (built 4b) | /accounts/tds-sections | AccountsModule | accounts | 4 |
| Receipt (built 4a) | /accounts/receipts | AccountsModule | accounts | 4 |
| Cheque Return (built, Phase 6 follow-up) | /accounts/cheque-returns, /new, /:id | AccountsModule | accounts | 6 |
| Journal (built 4a) | /accounts/journals | AccountsModule | accounts | 4 |
| Debit and Credit Notes (built 4b; QC accepted and rejected beside a sales return credit note, Phase 5 wrap-up) | /accounts/notes | AccountsModule | accounts | 4 |
| Vendor Outstanding (built 4b) | /accounts/vendor-outstanding | AccountsModule | accounts, owner | 4 |
| Payables Ageing (built 4b) | /accounts/payables-ageing | AccountsModule | accounts, owner | 4 |
| Vendor Ledger (built 4b) | /accounts/vendor-ledger | AccountsModule | accounts, owner | 4 |
| Bill-wise Settlement (built 4b) | /accounts/bill-settlement | AccountsModule | accounts, owner | 4 |
| TDS Report (built 4b) | /accounts/tds-report | AccountsModule | accounts, owner | 4 |
| TDS Challans (built 4c-1) | /accounts/tds-challans | AccountsModule | accounts | 4 |
| TDS Return (built 4c-1; 26Q file card in the Phase 5 wrap-up) | /accounts/tds-return | AccountsModule | accounts | 4 |
| Trial Balance (built 4c-2) | /accounts/trial-balance | AccountsModule | accounts, owner | 4 |
| Day Book (built 4c-2) | /accounts/day-book | AccountsModule | accounts | 4 |
| Cash and Bank Book (built 4c-2) | /accounts/cash-bank-book | AccountsModule | accounts | 4 |
| Profit and Loss (built 4c-2) | /accounts/profit-loss | AccountsModule | accounts, owner | 4 |
| Balance Sheet (built 4c-2) | /accounts/balance-sheet | AccountsModule | accounts, owner | 4 |
| GST Summary (built 4c-2; taxable value and Total row in the Phase 5 wrap-up) | /accounts/gst-summary | AccountsModule | accounts, owner | 4 |
| Books Check (built 4c-2) | /accounts/books-check | AccountsModule | accounts, owner | 4 |
| Year-end Closing (built 6a) | /accounts/year-end, /accounts/year-end/:id | AccountsModule | admin, accounts, owner (view) | 6 |
| Print layout (built 6b) | /admin/settings/print | PrintModule | admin | 6 |
| Email and GSP connections (built 6c) | /admin/settings/connections | CommunicationModule, IntegrationsModule | admin | 6 |
| Scheduled Jobs (built 6d) | /admin/scheduled-jobs | JobsModule | admin | 6 |
| Ledger View (built 4a) | /accounts/ledger | AccountsModule | accounts | 4 |
| Ledger Mapping (built 4a) | /accounts/ledger-mapping | AccountsModule | accounts | 4 |
| Party Balance (built 4a) | /accounts/party-balance | AccountsModule | accounts, owner | 4 |
| Receivables (built 4a) | /accounts/receivables | AccountsModule | accounts, owner | 4 |
| Ledger Master | /masters/ledgers | AccountsModule | accounts | 1 |
| Currency Master | /masters/currencies | MastersModule | accounts | 1 |
| Payment Terms | /masters/payment-terms | MastersModule | accounts | 1 |

### H. After-sales

| Page | Route | Module | Role | Phase |
|---|---|---|---|---|
| Service Request | /service/requests | ServiceModule | service | 5 (built 5a) |
| Warranty Register | /service/warranty | ServiceModule | service, sales | 5 (built 5a) |
| Free Replacement Req | /service/free-replacements | ServiceModule | service | 5 (built 5b) |
| Repair JobCard | /service/repairs | ServiceModule | service | 5 (built 5c) |
| Sales Return | /service/returns | ServiceModule | service, sales | 5 (built 5d) |

### I. Admin and masters

| Page | Route | Module | Role | Phase |
|---|---|---|---|---|
| Pending Approvals (opens for anyone with Approve on parties, items or ledgers; lists only those they may approve) | /masters/approvals | MastersModule | approvers of masters | 1 |
| Party Master | /masters/parties | MastersModule | admin, sales, accounts | 1 |
| Geography (tabs: states, cities, countries; /masters/geography opens states) | /masters/geography/states, /cities, /countries | ReferenceMastersModule | admin | 1 |
| Regions (picked on Party Master) | /masters/regions | ReferenceMastersModule | admin (sales, accounts, purchase view) | 6 |
| Industries (picked on Party Master) | /masters/industries | ReferenceMastersModule | admin (sales, accounts, purchase view) | 6 |
| Currency Master | /masters/currencies | ReferenceMastersModule | admin, accounts | 1 |
| Payment Terms | /masters/payment-terms | ReferenceMastersModule | admin, accounts | 1 |
| Units of Measure | /masters/uoms | ReferenceMastersModule | admin, design, stores, purchase | 1 |
| GST Rates | /masters/tax-rates | ReferenceMastersModule | admin, accounts | 1 |
| HSN and SAC Codes | /masters/hsn | ReferenceMastersModule | admin, accounts, design | 1 |
| Godowns (location tree on the form, 3a) | /masters/godowns | ReferenceMastersModule | admin, stores | 1 |
| Godown Locations (built 3a) | /masters/locations | ReferenceMastersModule | admin, stores | 3 |
| Location Types (built 3a) | /masters/location-types | ReferenceMastersModule | admin, stores | 3 |
| Voucher Types (built 3a) | /masters/voucher-types | ReferenceMastersModule | admin (stores, purchase, billing view) | 3 |
| Machines | /masters/machines | ReferenceMastersModule | admin, sales, service | 1 |
| Item Master | /masters/items | MastersModule | admin, design, stores, purchase | 1 |
| Vendor Price Master (built 3c) | /masters/vendor-prices, /masters/vendor-prices/:id | MastersModule | admin, purchase | 3 |
| User Master | /admin/users | UsersModule | admin | 1 |
| Role Master | /admin/roles | RolesModule | admin | 1 |
| Registered Devices | /admin/devices | DevicesModule | admin | 1 |
| Number Series | /admin/numbering | NumberingModule | admin | 1 |
| Approval Rules | /admin/approvals | WorkflowModule | admin | 1 |
| Audit and Override Log | /admin/audit | AuditModule | admin, owner | 1 |
| Branches | /admin/branches | TenantModule | admin | 1 |
| Financial Years | /admin/financial-years | TenantModule | admin | 1 |
| Settings (TDS return card for the 26Q deductor, Phase 5 wrap-up) | /admin/settings | SettingsModule | admin | 1 |
| Data Import | /admin/import | ImportModule | admin | 1 (6g: customers, vendors, templates with allowed values, CSV, all or nothing) |
| Communication | /admin/communication, /admin/communication/bulk, /admin/communication/templates | CommunicationModule | admin, sales | 5 (built 5g) |
| Staff Expenses | /expenses, /expenses/:kind/new, /expenses/:kind/:id | ExpenseModule | all users | 5 (built 5h) |


## What is built

Phase 6f (built 2026-12-18, hardening): no new page. API routes `GET /health/live` and `GET /health/ready` (public). Browser path `e2e/phase6.spec.ts`: Profit and Loss, Balance Sheet and Day Book; Order Report export (Excel) and Invoice Report PDF; an invoice Print download; Manufacturing Job Cards list and form; Year-end Closing and its checks.

Phase 5h (built 2026-12-17): Staff Expenses `/expenses` (a tab per kind: cash vouchers, petrol bills, T.A. bills, tour advances; filters, Mine only, For me to approve, export), `/expenses/:kind/new` and `/expenses/:kind/:id` (kinds `cash-vouchers`, `petrol-bills`, `ta-bills`, `tour-advances`): the claimant's form with the employee's account, purpose, lines with their expense heads (petrol: km and rate; T.A.: route and mode and the tour advance it settles); the record with Submit, Approve and Reject (the reporting head), Cancel, what Accounts has paid and the postings.

Phase 5g (built 2026-12-16): Communication `/admin/communication` (message log, Send message to a party, Send again), `/admin/communication/bulk` with `/new` and `/:id` (template, audience, preview with who is left out, approval that sends, progress), `/admin/communication/templates` with `/new` and `/:id`. Settings has the email and SMS providers; Party Master has No promotional messages.

Phase 5f (built 2026-12-16): Inquiries `/sales/inquiries` and Visit Reports `/sales/visits`, each with `/new` and `/:id`: customer or prospect, contact, products with Quotation required and Service required, conclusion, next action; Make quotation and Make service request above the form; Report a visit from an inquiry. My work shows follow-ups due and the hand-offs that wait.

Phase 5e (built 2026-12-16): Challan Returns `/dispatch/challan-returns` (goods out on returnable and sample challans, overdue first, export); the challan form asks for the expected return date and an issued one shows Receive goods back (quantities, serial numbers, godown), which opens the draft return GRN.

Phase 5d (built 2026-12-16): Sales Returns `/service/returns`, `/new` and `/:id`: the invoice's goods and serial numbers, reason, decision; after approval Receive goods (a draft return GRN), and after QC Make credit note, Make replacement order or Make repair job card. The GRN page links back to the return.

Phase 5c (built 2026-12-16): Repair Job Cards `/service/repairs`, `/new` (also `?serviceRequestId=`) and `/:id`: the machine from its repair GRN, its serial number for the warranty, parts and labour; after approval the work done panel (result, test report, repaired and tested by), then Make service order, Make repair-return challan and Close. A closed, chargeable service request shows Make service order.

Phase 5b (built 2026-12-16): Free Replacement Requests `/service/free-replacements` (list with filters and export), `/new` (also from a service request: `?serviceRequestId=`) and `/:id`: pick the invoice, its goods and serial numbers show with their warranty, add the faulty ones, submit; the approval makes the free order, linked both ways (Order Entry shows the request number).

Phase 5a (built 2026-12-14, warranty and service request; ServiceModule): Service Requests `/service/requests` (req. no, date, customer, service type, product with serial, warranty, complaint by, service by, charges, close date, status; filters status, service type, type of service, warranty, dates; search; export), `/service/requests/new` and `/service/requests/:id` (find the machine by its serial number: product, customer, invoice, warranty on the request date and earlier requests; or choose the product; service type, type of service, complaint, complaint by and mobile, Service By, Request By, team, charges unless non-chargeable with the estimate, visits grid; the form while draft or rejected; the record with Submit, Approve and assign (not the entry user), Reject and Cancel with a reason; while assigned, the visits and Close with closing date and remarks). Warranty Register `/service/warranty` (serial, item, customer, invoice, warranty from and to, status on a chosen date; filter warranty, ending between; search; export). Item Master: Warranty (months). Settings: Default warranty (months). Sidebar group After-sales.

Phase 4b (built 2026-12-12, bills, payments, notes, opening balances; AccountsModule): Vendor Bills `/accounts/vendor-bills`, `/new`, `/:id` (list: number, date, vendor, vendor bill no, PO, GRN, match, totals, TDS, net payable; form: vendor, PO or GRN, vendor invoice no and date, lines pulled from what QC accepted and is not billed, TDS section, round-off; record: the three-way match per line, the payable open item and what settled it, postings; Admin override of a mismatch with a reason on the page), Vendor Payments `/accounts/vendor-payments`, `/new`, `/:id` (as Receipts: open bills oldest first, part payment, advance, TDS, cheque details and print name, allocate later, cancel with reason), Debit and Credit Notes `/accounts/notes`, `/new`, `/:id` (kind, the bill or invoice, its lines with room left, QC rejection memos on a debit note, tax, adjustment), Opening Balances `/accounts/opening-balances`, `/new`, `/:id` (ledger lines and open bills, running Dr, Cr and suspense; locked once approved), TDS Sections `/accounts/tds-sections`, `/new`, `/:id` (dated rates, approval, end a rate), reports Vendor Outstanding, Payables Ageing, Vendor Ledger, Bill-wise Settlement, TDS Report (filters, totals, export). Ledger Mapping, Settings (bill tolerances), Party Master (credit limit, TDS section) and Invoice Clearance (credit position) extended.

Phase 4c-2 (built 2026-12-12, books of account): Trial Balance `/accounts/trial-balance` (ledger, nature, opening Dr and Cr, debit, credit, closing Dr and Cr; totals row; the check line "debits equal credits"; each ledger opens its Ledger View), Day Book `/accounts/day-book` (every posting in order, voucher type filter, totals), Cash and Bank Book `/accounts/cash-bank-book` (each cash and bank ledger of the Ledger Mapping with opening, receipts, payments and closing; choose one for its book with running balance), Profit and Loss `/accounts/profit-loss` (income and expenses side by side, net profit or loss), Balance Sheet `/accounts/balance-sheet` (as on a date; liabilities and capital with the year's profit and earlier years' not closed, assets, an unclassified section when a ledger group has no nature; the check line), GST Summary `/accounts/gst-summary` (month, branch, GSTIN, output and input CGST, SGST, IGST, net payable) and Books Check `/accounts/books-check` (the three checks with Agrees or Does not agree and the parties that differ). Every report: from, to (the year chosen at the top), ledger group, All my branches, export when permitted; no opening for a role hiding opening_balance.

Phase 6b (built 2026-12-17): a Print button on every document page with a layout (shown with the document's Print right; downloads the PDF), a PDF button beside Export on every list and report, and Print layout (`/admin/settings/print`, linked from Settings).

Phase 6 follow-up (built 2026-12-17): Order Report `/reports/orders` and Invoice Report `/reports/invoices` (a button per view, filters kept while the view changes, totals of every row, Export and PDF; a document number opens its document, a month, region, customer, industry or item the list behind its figures). Cheque Returns `/accounts/cheque-returns` (pick the receipt that came back, of any year; also from a link on a posted receipt, which shows its return). Year-end Closing: the closing stock per branch with its journal, reversal and what is still to do, and Propose again. A closing-stock journal on `/accounts/journals/:id` says what it is and cannot be changed. Ledger Mapping: the two stock ledgers. Party Master and its import: Region and Industry, dropdowns from the pages Regions and Industries (`fix/region-industry-lists`: an Admin keeps both lists). Print buttons on Indent, Requisition, Job Card, Production Order and Cheque Return.

Phase 4c-1 (built 2026-12-12): Vendor Bills take expense and service lines (an "Expense and service lines" card on the form: expense ledger, description, SAC code, tax category, quantity, rate, discount; the record lists them apart from the three-way match; list filter Kind), so a bill needs no GRN for freight, repairs, rent, power or services. Debit and Credit Notes: a posted note with an unadjusted amount shows "Apply to other bills" (or invoices) on the page with the party's open items and amounts (oldest first by default) and lists what the note settled; a credit note shows its e-invoice (status, IRN, acknowledgement, jobs, Retry for a failed job). TDS Challans `/accounts/tds-challans`, `/new`, `/:id` (section, period, challan no and date, BSR code, paid on, TDS, interest, fee; deactivate with a reason on the page) and TDS Return `/accounts/tds-return` (deductions with their challan, section summary deducted, deposited and to deposit, export as one workbook).

Phase 3f-2 (built 2026-12-12, reports and close-out): Daily Inspection `/quality/daily-inspection` (number, date, shift, item, process or machine, job card or production order, inspector, quantity, result with failed count, auth by, status; filters status, result, subject, shift, dates; export), `/new?jobCardId=` and `/:id` (the form while draft or rejected: date, shift, what is inspected, job card or production order, inspector, quantity, remarks, parameter lines with specification, value measured, pass or fail, remarks; otherwise the record with Submit, Approve, Reject, Cancel). Stock reports `/stores/stock/valuation`, `/ageing`, `/non-moving`, `/consumption`, `/min-max` (filters godown, item, item group, as-on date or period, and each report's own; totals; export; rates hidden for roles that hide them; Min/Max raises a minimum-stock indent for the items below minimum). The job card shows failed inspections and has Issue Return All and New inspection; a scrap line of a production return names the material it came from.

Phase 3f-1 (built 2026-12-12, issue to production and job card): Manufacturing Job Card `/production/job-cards` (number, date, type, production order, parent production order, order, item, BOM, machine, godown, quantity, completed; material lines from the order BOM with required, issued, returned, cost rate and amount; process lines with start, end, hours, cost per hour and amount, recorded while authorised too; material, process and overall cost in total and per unit; approval; buttons New requisition, Issue and Produce item). Issue to Production `/stores/issues` (number, date, voucher type, godown, issue to, department, job card, production order, requisition, serial IDs; lines with requested quantity, usable stock, issue quantity, location, remarks; Pending Requisition pulls open requisition lines in; approval posts the stock out; cancel with a reason reverses it). Issue and Production Returns `/stores/issue-returns` (issue return of unused material against an issue; production return of the finished item or scrap). Stock in WIP `/stores/wip` (filters, export, rates hidden). Requisitions link their job card and their issues. Sidebar: Stores gets Issue to Production, Issue and Production Returns and Stock in WIP; Production gets Job Cards.

Phase 3e (built 2026-12-12, QC and rejection): QC Inward `/quality/inward` (GAM no, date, godown, GRN no, party, ref no, total, rejected and accepted quantity, QC by, auth by, status; filter status), `/new?grnId=` and `/:id` (the form while draft or rejected: date, GRN waiting for QC, vendor and godown, ref no and date, rejected-stock location, remarks; one line per GRN line waiting: item, waiting, accepted, rejected, reason, remarks; lines left at 0 stay on QC hold; otherwise the record with Submit (QC By), Approve (Auth By), Reject and Cancel with a reason, lines with stock type, GRN quantity, accepted, rejected, reason, location and the rejection memo). QC Pending `/quality/pending` (GRN lines waiting for QC with age, filters vendor, item, dates, totals, export, "Inspect (new GAM)"). Rejection Memos `/quality/rejection-memos` (filters status, goods still to go back) and `/:id` (vendor, item, reason, rejected, returned and to return, GAM, GRN and PO; reason and remarks while draft or rejected; Submit, Approve, Reject; "Create return gate pass" for Stores; "Reopen on PO" with quantity and reason for the buyer; its return gate passes). Supplier Rejections `/quality/supplier-rejections` (by vendor, item and reason: rejections, quantity, returned, value unless hidden; filters, totals, export). Rejection Reasons `/quality/rejection-reasons` and `/:id` (code, reason, status; full page). Sidebar: a Quality group with QC Inward, QC Pending, Rejection Memos, Supplier Rejections, Rejection Reasons.

Phase 4a (built 2026-12-11, receipts and open items; AccountsModule): Receipts `/accounts/receipts`, `/accounts/receipts/new`, `/accounts/receipts/:id` (party, bank or cash ledger, date, amount, mode, instrument details, optional order the advance is held for; the party's open bills with an amount to allocate on each, filled oldest first and changeable, the rest shown as advance; record view with allocations, postings, Submit, Approve, Reject, Cancel, and Allocate advance on a posted receipt). Journals `/accounts/journals`, `/accounts/journals/new`, `/accounts/journals/:id` (date, reference, narration, reason; debit and credit lines with live totals and difference; Submit, Approve, Reject, Cancel). Receivables `/accounts/receivables` (open bills by party with ageing buckets as on a date, totals, a party's bills, export). Party Balance `/accounts/party-balance` (each customer ledger's balance, open bills and advance; opens the Ledger View). Ledger View `/accounts/ledger?ledgerId=` (rows with running balance, date and voucher filters, export; no opening balance for a role hiding it). Ledger Mapping `/accounts/ledger-mapping` (posting ledgers, bank and cash ledgers, books lock date, Post pending invoices). Invoice Clearance's payment card shows what receipts cover of what the order needs and the basis of a release; the payment marker is labelled Manual marker (fallback).
Phase 3d (built 2026-12-11, gate pass and GRN): Gate Pass `/stores/gate-passes` (number, date, kind, party, purpose, quantity, still out, expected back with overdue, value unless hidden, entered and authorised by, status; filters status, kind, goods still out), `/new` and `/:id` (the form while draft or rejected: kind, date, expected back for RGP, party, godown, purpose, vehicle, address, lines by item, location, quantity; otherwise the record with Submit, Approve, Reject and Cancel with a reason, lines with HSN, returned and their return GRNs). Goods Receipt Note `/stores/grn` (GRN no, date, voucher type, vendor, ref no and date, PO, quantity, waiting for QC, amount unless hidden, auth and entry by, status; filters status, voucher type), `/new` and `/:id` (voucher type, date, vendor, godown, currency, ref, challan, gate entry, transporter, vehicle, driver, LR, department, address, no-PO reason; Pending PO items or Pending gate pass adds lines; lines with location, package nos and qty, received, rejected, rate; the record shows stock type QC hold, pending, PO or gate pass link and waiting for QC). GRN and Pending Views `/stores/grn-pending` (tabs Pending PO items, GRNs waiting for QC, GRNs not yet billed; filters vendor, item, dates, overdue; totals; export). Sidebar: Gate Pass, Goods Receipt Note, GRN and Pending Views under Stores. Settings: GRN over-receipt tolerance.

Phase 3c (built 2026-12-11, purchase order): Vendor Price Master `/masters/vendor-prices` (vendor, item, unit, currency, rate unless hidden, from quantity, valid from and to, vendor part code, approval status; filters vendor, item, valid on, approval and active; export) and `/masters/vendor-prices/new`, `/:id` (Save and submit for approval or keep as draft; Approve and Reject with a reason for another user). Purchase Orders `/purchase/orders` (number, date, vendor, type, ref no, order, machine, required by (overdue in words), quantity, total unless hidden, QC, entered and authorised by, status; status filter), PO Pending Authorisation `/purchase/orders/pending` (the list of submitted POs with the role each waits for and when it was submitted), `/purchase/orders/new` and `/purchase/orders/:id` (the form while draft or rejected: vendor, address, PO type, tax type, QC type, ref no and date, required and delivery dates, currency and rate, payment terms, sales order, machine details; lines with item, quantity, rate (blank: the vendor price), discount, delivery days, remarks; a Pending indents panel that adds approved indent lines with the quantity left or less; business terms; otherwise the record with Submit for approval, Approve, Reject and Cancel with a reason, lines with their indent, received quantity and due date, the tax summary and totals). Pending Indents `/purchase/orders/from-indents` (approved indent lines with what is left and the suggested vendor; tick, set quantity or vendor, Make draft POs: one per vendor). Purchase Lines View `/purchase/po-lines` (PO, date, vendor, item, order, indent, ordered, received, pending, rate unless hidden, delivery date with overdue, status; filters vendor, item, dates, status, pending only, overdue; totals; export). Sidebar: Purchase Orders, PO Pending Authorisation, Pending Indents and Purchase Lines View under Purchase; Vendor Price Master under Masters. PDF print of the PO is later.

Phase 3a-2 (built 2026-12-11, godown and journal): Stock Journal `/stores/stock-journal`, `/stores/stock-journal/new`, `/stores/stock-journal/:id` (date, reason for the adjustment, lines by item, godown, location, stock type, Increase or Decrease, quantity and, for an increase, rate; the record view with Submit, Approve and post, Reject, Cancel), Item Ledger `/stores/item-ledger?itemId=` (opened from a Stock Statement row: date, voucher, document link, in, out, balance, type, godown, location, rate and value unless hidden; item, from and to dates, godown, stock type and voucher type filters; opening, in, out and closing totals; Export). Challan and invoice lines get a "From godown" picker (main godown by default, each godown and location with the item's usable stock); the record shows the godown. The Branch form gets Main godown.

Phase 3a (built 2026-12-11, stock foundation): Voucher Types `/masters/voucher-types` (code, name, number series, stock effect +1, 0, -1 or adjusts; the code of a type never changes), Location Types `/masters/location-types`, Godown Locations `/masters/locations` (godown, parent location in the same godown, type, code, rejected-stock flag; `?godownId=` from the godown form) and the Godown form's location tree; Opening Stock `/stores/opening-stock` (list), `/stores/opening-stock/new` and `/:id` (lines by item, godown, location, stock type, quantity and rate while draft or rejected; Submit, Approve and post, Reject, Cancel with a reason), `/stores/opening-stock/import` (Excel preview, then the clean rows as a draft); Stock Statement `/stores/stock-statement` (item, godown, location, stock type, usable, quantity, rate and value; filters godown, stock type, usable only, as-on date and item search; saved filters; export; totals). A role that hides the purchase rate sees no rate or value. Sidebar: a Stores group (Stock Statement, Opening Stock); Godown Locations, Location Types and Voucher Types under Masters.

Phase 2d-1 (built 2026-12-11): Invoice Clearance `/orders/invoice-clearance` (worklist of requests with basis, payment, invoiced amount and the stop that holds each; filter Pending, Released, Overridden) and `/orders/invoice-clearance/:id` (record view: Release for invoicing, Override with a reason, and the payment-received marker for ord.payment_status.edit); Invoices `/dispatch/invoices` (list with status and type filters), `/dispatch/invoices/new?orderId=` and `/dispatch/invoices/:id` (the form while draft or rejected: released order, type, date, addresses, transport, quantity per order line with its tax category; otherwise the record view with Submit, Approve and issue, Reject, Cancel with a reason, the number once issued, lines and totals with the non-taxable value apart); the Overrides tab on the Audit page `/admin/audit?view=overrides`. Sidebar: Invoice Clearance under Orders, a new Dispatch group with Invoices. Addendum (01 #38 to #41): the order record offers Raise proforma for an advance-payment customer, the proforma record links its order, the HSN and Item forms have Tax category.

Phase 2c (built 2026-12-10): Bill of Material `/production/boms`, `/production/boms/new`, `/production/boms/:id` (the form while draft or rejected, otherwise the record view with Submit, Approve, Reject, Revise); Order BOMs `/production/order-boms` and `/production/order-boms/:orderId` (key prd.order_bom, new); Production Orders `/production/orders`, `/production/orders/new?orderId=`, `/production/orders/:id` (progress entered on the record); Production Planning `/orders/planning`. The order record shows the planning dates, BOM status and its production orders; the order list has a BOM column. Sidebar group Production (after Orders); Production Planning is in Orders.

Phase 2a (built 2026-12-10): Quotations `/sales/quotations`, `/sales/quotations/new`, `/sales/quotations/:id` (the form while draft or rejected, otherwise the record view with Submit, Approve, Reject, Customer accepted, Revise, Close, Cancel and Create proforma); Proforma Invoices `/sales/proformas`, `/sales/proformas/:id` (new ones only from an accepted quotation); My work `/my-work` (link at the top of the sidebar for everyone). The sidebar's Sales group comes first.

Phase 2d-2 (built 2026-12-11): Dispatch Challans `/dispatch/challans` (list with status and type filters; a Ready to dispatch panel lists orders released by Invoice Clearance, each with Make challan: one click to the draft), `/dispatch/challans/new` (a challan without an order: sample, returnable, repair return; party and item lines) and `/dispatch/challans/:id` (the form while draft or rejected; otherwise the record view with Submit, Approve and issue, Reject, Cancel with a reason, the DC number, lines, serial numbers per line, and Make invoice: one click to the draft invoice); Dispatch Serial Numbers `/dispatch/serials` (the register: search by serial, item, party, challan or invoice number; dispatched or released); Pending IRN `/dispatch/einvoice/pending` (issued invoices whose IRN or its cancellation is pending or failed). The invoice record shows its challan, serial numbers per line and an E-invoice and e-way bill panel (status, IRN, acknowledgement, e-way bill and validity, the jobs with attempts and errors, Retry for dis.einvoice.create; refreshes itself while a job runs). Settings: GSP provider (list), username, attempts per call, IRN cancel window, the on switch, and a separate GSP credentials form (saved encrypted, shown only as saved). Sidebar, Dispatch group: Invoices, Dispatch Challans, Dispatch Serial Numbers, Pending IRN.

Sidebar (built 2026-12-10): grouped by the clusters above in this order: Sales, Orders, Purchase, Stores, Quality, Production, Dispatch, Accounts, After-sales, then cluster I as two groups, Masters and System. Phase 1 shows Accounts (Ledger Master, Currency Master, Payment Terms: section G), Masters and System; a group shows only when the user may open one of its pages. The order is `CLUSTERS` in `apps/web/src/lib/nav.ts`, checked by a test.

The Pages coverage table in `15_CURRENT_STATUS.md` lists every page above with its phase and whether it is built, partly built or not started. Update that table, not this file, when a page is built.

Number Series (`/admin/numbering`, `/admin/numbering/:id`, `/admin/numbering/new?docType=&fyCode=&branchId=` for a series not used yet) and Approval Rules (`/admin/approvals`, `/admin/approvals/:id`) are built, and so is Registered Devices (`/admin/devices`, `/admin/devices/:id`; own devices on `/profile`). Pending Approvals (`/masters/approvals`) lists submitted parties, items and ledgers the user may approve; the party, item and ledger forms show the approval status and Approve / Reject. The reference masters (Geography to Machines) share one list and form pattern (`apps/web/src/pages/masters/reference.tsx`); roles other than those listed may have view-only lookup access (`LOOKUP_ROLES` in packages/shared).
