# 04 NestJS modules and events

One module per business area, a modular monolith. Each module lives in `apps/api/src/<name>/` (the convention the code uses; keep it) with its controller, service, DTOs and tests. A small module keeps them in one `<name>.module.ts` file and splits it into files as it grows. Modules talk through events or exported services and never read each other's tables directly.

Cluster letters match the functional documents: A Sales and pre-sales, B Order control and planning, C Purchase, D Stores and quality, E Production, F Dispatch and invoice, G Accounts, H After-sales, I Admin and masters.

## NestJS modules

One module per business area. The cluster letter matches the functional documents. The prefix is the database table prefix owned by the module (next section).

| Module | Cluster | Prefix | Responsibility |
|---|---|---|---|
| AuthModule | I | sys_ | Login, refresh token, device check, password change |
| TenantModule | I | sys_ | Companies, branches, financial years, settings |
| UsersModule | I | sys_ | Users, reporting tree, branch access |
| RolesModule | I | sys_ | Roles, permissions, approval limits, hidden fields |
| MastersModule | I | mst_ | Party, item, geography, UOM, HSN and tax, currency, payment terms, machine |
| NumberingModule | I | sys_ | Document number series by type, branch and financial year |
| WorkflowModule | all | sys_ | Status transitions, maker-checker, approval requests, My work inbox |
| AuditModule | all | sys_ | Change history, override log |
| AttachmentsModule | all | sys_ | Files and comments on any record |
| NotificationsModule | all | sys_ | In-app, email, WhatsApp and SMS alerts |
| SalesModule | A | sal_ | Inquiry, visit, sales activity, quotation, proforma |
| OrdersModule | B | ord_ | Order entry, clearance, stock block, planning, invoice clearance |
| PurchaseModule | C | pur_ | Shortage, indent, purchase order |
| StoresModule | D | sto_ | Gate pass, GRN, stock ledger, serial register |
| QualityModule | D | qc_ | QC inward, daily inspection, rejection memo |
| ProductionModule | E | prd_ | BOM, production order, progress |
| DispatchModule | F | dis_ | Invoice, e-invoice and e-way bill, challan, dispatch serials |
| AccountsModule | G | acc_ | Ledgers, vendor bill, payment, receipt, journal, debit and credit notes, open items |
| ServiceModule | H | ser_ | Service request, free replacement, repair job card, sales return |
| ExpenseModule | I | exp_ | Cash voucher, petrol, T.A., tour advance, events |
| CommunicationModule | I | com_ | Email and SMS templates, bulk messages |
| ReportsModule | all | none | Read-only reports and the management dashboard (views and queries) |
| IntegrationsModule | F, G | int_ | GST e-invoice and e-way bill provider, GSTIN lookup, WhatsApp provider |

### Events between modules

| Event | Raised by | Handled by |
|---|---|---|
| quotation.accepted | SalesModule | OrdersModule (create order) |
| order.confirmed | OrdersModule | ProductionModule (BOM check), PurchaseModule (shortage), StoresModule (stock block) |
| shortage.calculated | PurchaseModule | PurchaseModule (draft indent) |
| indent.approved | PurchaseModule | PurchaseModule (draft PO by vendor) |
| grn.posted | StoresModule | QualityModule (QC hold item) |
| qc.accepted | QualityModule | StoresModule (release stock) |
| qc.rejected | QualityModule | AccountsModule (debit note draft) |
| production.completed | ProductionModule | OrdersModule (invoice clearance worklist) |
| invoice.cleared | OrdersModule | DispatchModule (invoice draft) |
| invoice.issued | DispatchModule | AccountsModule (open item), ServiceModule (warranty start) |
| receipt.allocated | AccountsModule | OrdersModule (payment status) |


## Cross-cutting services

### API conventions and key endpoints

#### Conventions

Base path /api/v1. Resources are plural nouns in kebab-case: /sales/quotations, /stores/grn.

List: GET /resource with page, page_size, sort, q (search), filters as plain query parameters, date_from and date_to. Response: items, total, page, summary (when requested).

Record: GET /resource/:id returns the header, lines, status, allowed actions and the linked documents (for the side panel and timeline).

Create and update: POST /resource, PATCH /resource/:id with row_version; a stale row_version returns 409.

Status actions are explicit endpoints, never a free status field: POST /resource/:id/submit, /check, /authorise, /reject, /cancel, /hold.

Errors: a JSON body with code, message (plain words for the user), field errors, and a correlation id for support.

Every response is scoped by the tenant, branch and financial year in the token or in the X-Branch and X-FY headers.

All routes are documented in Swagger and exported to docs/ on each release.

#### Key endpoints

| Action | Endpoint |
|---|---|
| Login, refresh, logout | POST /auth/login, /auth/refresh, /auth/logout |
| Current user with permissions | GET /me |
| My work inbox | GET /my-work (approvals, QC, hard stops, ageing) |
| Global search | GET /search?q= |
| Convert quotation to order | POST /sales/quotations/:id/convert |
| Confirm order | POST /orders/:id/clearance, then /orders/:id/authorise |
| Reserve stock | POST /orders/:id/stock-block |
| Release invoice (hard stop) | POST /orders/:id/invoice-clearance; override: POST /orders/:id/invoice-clearance/override with reason |
| Shortage and draft indent | GET /purchase/shortage; POST /purchase/shortage/draft-indent |
| Draft POs from approved indents | POST /purchase/indents/draft-pos |
| Post GRN from PO | POST /stores/grn (po_id) |
| Accept or reject at QC | POST /quality/inward/:id/lines/:lineId/decide |
| Create production order | POST /production/orders |
| Create invoice draft from cleared order | POST /dispatch/invoices/from-order/:orderId |
| Generate e-invoice and e-way bill | POST /dispatch/invoices/:id/einvoice, /eway |
| Record dispatch serials | POST /dispatch/invoices/:id/serials |
| Receipt with allocation | POST /accounts/receipts (with allocations to open items) |
| Vendor bill with three-way match | POST /accounts/vendor-bills; GET /accounts/vendor-bills/:id/match |
| Role rights | GET and PUT /admin/roles/:id/permissions |

### Cross-cutting services

| Service | How it works |
|---|---|
| Status engine | One table-driven definition per document type of allowed transitions, who can do them and what each triggers. Rejected transitions return an error and are logged. |
| Approvals | WorkflowModule reads sys_approval_rule, creates sys_approval_request rows, fills My work, and blocks self-approval. |
| Audit | An interceptor writes sys_audit_log for every create, update and status action with old and new values; overrides also write sys_override_log. |
| Attachments and comments | Any record can hold files and comments through sys_attachment and sys_comment; one component serves every page. |
| Notifications | Events create sys_notification rows; BullMQ jobs send email, WhatsApp or SMS; each user can set which alerts they receive. |
| Ageing and escalation | A nightly job finds documents pending beyond a set age (QC, indents, POs, clearances, invoices) and notifies the owner, then the reporting head. |
| Numbering | NumberingModule locks the series row inside the document transaction, so numbers are gap-free and unique. |
| E-invoice and e-way bill | IntegrationsModule wraps the GST provider. Calls run as background jobs with retries; the request and response are stored in int_einvoice_log; the IRN and acknowledgement are copied to the invoice. |
| Stock posting | Accepting QC lines, issuing to production and dispatch append rows to sto_stock_ledger in the same transaction; balances are a view. |
| Open items | Issuing an invoice or vendor bill writes an acc_open_item; receipts and payments settle it through acc_allocation. |
| Import | One import tool per master (party, item, ledger, BOM) with a validation report, duplicate check on GSTIN and name, and a dry run. |
| Backup and security | Daily database backups, encrypted files, password policy, device approval, rate limits and an access log. |
