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

List: GET /resource with `q` (search), `page` and `pageSize` (default 25, at most 100), plus filters as plain query parameters. Sort and date_from and date_to are added per list as needed (the audit log has `from` and `to`). Response, for every list (01_DECISIONS #33):

```json
{ "items": [ ... ], "total": 137, "page": 1, "pageSize": 25 }
```

A summary block (totals for the filtered rows) is added to the envelope when a list needs one.

Record: GET /resource/:id returns the header, lines, status, allowed actions and the linked documents (for the side panel and timeline).

Create and update: POST /resource, PUT /resource/:id with the full record and the `rowVersion` the client loaded (01_DECISIONS #30); a stale `rowVersion` returns 409 `VERSION_CONFLICT` and changes nothing. Ids in the path are UUIDs; anything else is a 400.

Status actions are explicit endpoints, never a free status field: POST /resource/:id/submit, /check, /authorise, /reject, /cancel, /hold.

Errors: every failed request returns (01_DECISIONS #33):

```json
{ "statusCode": 400, "code": "VALIDATION_FAILED", "message": "Some fields are not valid: code, type",
  "fieldErrors": [{ "field": "code", "message": "code must be a string" }], "correlationId": "4f0c..." }
```

- `code` is stable, for programs. General codes: BAD_REQUEST, VALIDATION_FAILED, UNAUTHORIZED, FORBIDDEN, NOT_FOUND, CONFLICT, DUPLICATE (a unique field already used), PAYLOAD_TOO_LARGE, INTERNAL_ERROR. Business codes: VERSION_CONFLICT, LAST_ADMIN, ADMIN_RIGHTS_LOCKED, SELF_DEACTIVATION, SEEDED_ROLE, ROLE_IN_USE, UNKNOWN_PERMISSION.
- `message` is plain words for the user. A 500 says only that something went wrong and gives the reference: the stack and SQL go to the server log, never to the browser.
- `fieldErrors` names each field, with dotted paths for nested ones (`gsp.provider`, `numberPatterns.INV`).
- `correlationId` is also sent in the `X-Correlation-Id` response header and written in the server log. A caller may send its own `X-Correlation-Id` (8 to 64 letters, digits, dot, dash or underscore); otherwise the server makes one.

Built in `apps/api/src/common/errors.ts`, wired in `app.setup.ts`, tested in `test/api-shapes.e2e-spec.ts`.

Every response is scoped by the tenant in the token. Branch and financial year (in the token or in the X-Branch and X-FY headers) come with the branch and financial-year work (Phase 1 gap).

All routes are documented in Swagger and exported to docs/ on each release.

#### Key endpoints

| Action | Endpoint |
|---|---|
| Login, refresh, logout | POST /auth/login, /auth/refresh, /auth/logout |
| Current user with permissions | GET /auth/me (kept, 01_DECISIONS #33) |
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
| Role rights | GET /roles/catalog; GET /roles, GET /roles/:id; PUT /roles/:id with permissions, hidden fields and approval limits |

### Cross-cutting services

| Service | How it works |
|---|---|
| Status engine | One table-driven definition per document type of allowed transitions, who can do them and what each triggers. Rejected transitions return an error and are logged. |
| Approvals | WorkflowModule reads sys_approval_rule, creates sys_approval_request rows, fills My work, and blocks self-approval. |
| Audit | Every create, update, delete, approve and override writes sys_audit_log with old and new values, in the same transaction as the change (`AuditService.log(entry, tx)`), so a change is never saved without its audit row (01_DECISIONS #32). Overrides also write sys_override_log. |
| Hidden fields | `HiddenFieldsInterceptor` (global) removes the user's hidden fields from every JSON request body, before validation, and from every response, at any depth. File imports apply the same rule to their rows. |
| Attachments and comments | Any record can hold files and comments through sys_attachment and sys_comment; one component serves every page. |
| Notifications | Events create sys_notification rows; BullMQ jobs send email, WhatsApp or SMS; each user can set which alerts they receive. |
| Ageing and escalation | A nightly job finds documents pending beyond a set age (QC, indents, POs, clearances, invoices) and notifies the owner, then the reporting head. |
| Numbering | NumberingModule locks the series row inside the document transaction, so numbers are gap-free and unique. |
| E-invoice and e-way bill | IntegrationsModule wraps the GST provider. Calls run as background jobs with retries; the request and response are stored in int_einvoice_log; the IRN and acknowledgement are copied to the invoice. |
| Stock posting | Accepting QC lines, issuing to production and dispatch append rows to sto_stock_ledger in the same transaction; balances are a view. |
| Open items | Issuing an invoice or vendor bill writes an acc_open_item; receipts and payments settle it through acc_allocation. |
| Import | One import tool per master (party, item, ledger, BOM) with a validation report, duplicate check on GSTIN and name, and a dry run. |
| Backup and security | Daily database backups, encrypted files, password policy, device approval, rate limits and an access log. |
