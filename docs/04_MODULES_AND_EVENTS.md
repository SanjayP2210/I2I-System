# 04 NestJS modules and events

One module per business area, a modular monolith. Each module lives in `apps/api/src/<name>/` (the convention the code uses; keep it) with its controller, service, DTOs and tests. A small module keeps them in one `<name>.module.ts` file and splits it into files as it grows. Modules talk through events or exported services and never read each other's tables directly.

Cluster letters match the functional documents: A Sales and pre-sales, B Order control and planning, C Purchase, D Stores and quality, E Production, F Dispatch and invoice, G Accounts, H After-sales, I Admin and masters.

## NestJS modules

One module per business area. The cluster letter matches the functional documents. The prefix is the database table prefix owned by the module (next section).

| Module | Cluster | Prefix | Responsibility |
|---|---|---|---|
| AuthModule | I | sys_ | Login, refresh token, device check, password change |
| DevicesModule | I | sys_ | Registered Devices: device status at sign-in, the device check on every request, the admin page API |
| TenantModule | I | sys_ | Branches and financial years (`apps/api/src/tenant`); company settings are in SettingsModule |
| UsersModule | I | sys_ | Users, reporting tree, branch access |
| RolesModule | I | sys_ | Roles, permissions, approval limits, hidden fields |
| MastersModule | I | mst_ | Party, item, geography, UOM, HSN and tax, currency, payment terms, machine; master approval (`MasterApprovalService`, through WorkflowModule's ApprovalService) |
| NumberingModule | I | sys_ | Document number series by type, branch (invoices: GSTIN) and financial year; `NumberingService.next` and the Number Series page API |
| WorkflowModule | all | sys_ | Approval rules (steps, amount bands) and `ApprovalService` (maker-checker, limits, next approver); later status transitions, approval requests, My work inbox |
| AuditModule | all | sys_ | Change history, override log (override log not built yet) |
| SettingsModule | I | sys_ | Company settings (`GET`, `PUT /settings`; stored as JSON on sys_tenant) |
| ImportModule | I | none | Excel import of masters (`POST /import/:kind`) |
| AttachmentsModule | all | sys_ | Files and comments on any record |
| NotificationsModule | all | sys_ | In-app, email, WhatsApp and SMS alerts |
| SalesModule | A | sal_ | Inquiry, visit, sales activity, quotation, proforma. Built (2a): quotation and proforma (`SalesDocsService`), My work first version (`MyWorkService`) |
| OrdersModule | B | ord_ | Order entry, clearance, stock block, planning, invoice clearance. Built (2b, 2c, 2d-1): order entry, clearance, stock block, planning, split, payment status, invoice clearance |
| PurchaseModule | C | pur_ | Shortage, indent, purchase order |
| StoresModule | D | sto_ | Gate pass, GRN, stock ledger, serial register. Built (3a): StockLedgerService (exported to Orders and Dispatch), Opening Stock, Stock Statement; voucher types and locations are reference masters |
| QualityModule | D | qc_ | QC inward, daily inspection, rejection memo |
| ProductionModule | E | prd_ | BOM, production order, progress. Built (2c): master BOM, order BOM, production order (S.O. Production type) with progress |
| DispatchModule | F | dis_ | Invoice, e-invoice and e-way bill, challan, dispatch serials. Built: Invoice Entry (2d-1); Dispatch Challan, dispatch serial register, e-invoice status and retry (2d-2) |
| AccountsModule | G | acc_ | Ledgers, vendor bill, payment, receipt, journal, debit and credit notes, open items |
| ServiceModule | H | ser_ | Service request, free replacement, repair job card, sales return |
| ExpenseModule | I | exp_ | Cash voucher, petrol, T.A., tour advance, events |
| CommunicationModule | I | com_ | Email and SMS templates, bulk messages |
| ReportsModule | all | none | Read-only reports and the management dashboard (views and queries) |
| IntegrationsModule | F, G | int_ | GST e-invoice and e-way bill provider, GSTIN lookup, WhatsApp provider. Built (2d-2): GSP adapter with FAKE test providers, encrypted credentials, BullMQ job queue, int_einvoice_log |

### Events between modules

Phase 2 events are checked by `apps/api/src/common/phase2-events.spec.ts`: the handlers in the app's @OnEvent metadata must match this table, each handler has a unit test there (and e2e tests in sales-docs, orders, invoices), and an event without a listener must say "no listener yet" here.

| Event | Raised by | Handled by |
|---|---|---|
| quotation.accepted | SalesModule (built: `POST /sales/quotations/:id/accept`, raised after the commit with tenantId, quotationId, docNo, partyId, grandTotal, acceptedBy; @nestjs/event-emitter) | OrdersModule (built 2b: `QuotationHandoff` creates a draft order; a failure is audited HANDOFF_FAILED and never undoes the acceptance) |
| order.confirmed | OrdersModule (built 2b: raised after Order Clearance commits, with tenantId, orderId, docNo, branchId, confirmedAmount, clearedBy) | OrdersModule (built 2d-1: opens the Invoice Clearance request of the order). Later: PurchaseModule (shortage, Phase 3). The order BOM is copied when the order is approved and stock blocks are made by hand, not by this event |
| shortage.calculated | PurchaseModule | PurchaseModule (draft indent) |
| indent.approved | PurchaseModule | PurchaseModule (draft PO by vendor) |
| grn.posted | StoresModule | QualityModule (QC hold item) |
| qc.accepted | QualityModule | StoresModule (release stock) |
| qc.rejected | QualityModule | AccountsModule (debit note draft) |
| production.completed | ProductionModule (built 2c: raised after the progress entry that completes a production order commits, with tenantId, prodOrderId, docNo, orderId, orderNo, branchId, itemId, qty, completedBy) | OrdersModule (built 2d-1: when no production order of the order is still open, its Invoice Clearance request shows production complete) |
| invoice.cleared | OrdersModule (built 2d-1: raised after Invoice Clearance releases or overrides an order and commits, with tenantId, orderId, docNo, branchId, override, releasedBy) | No listener yet (planned: DispatchModule invoice draft). Invoice Entry and Dispatch Challan read the release directly when a document is made |
| invoice.issued | DispatchModule (built 2d-1: raised after the last approval numbers an invoice and commits, with tenantId, invoiceId, docNo, orderId, branchId, gstin, invoiceTotal, issuedBy) | No listener yet (planned: AccountsModule open item in Phase 4, ServiceModule warranty start in Phase 5). The e-invoice job is queued inside the approval transaction, not by this event |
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

Status actions are explicit endpoints, never a free status field: POST /resource/:id/submit, /approve, /reject, /cancel, and per document /hold, /release, /close, /accept, /revise, /book, /clear, /plan, /finish, /progress (see Key endpoints). Each takes { rowVersion } and a reason where 06 needs one. There is no /check or /authorise route: authorising a document is /approve through ApprovalService.

Errors: every failed request returns (01_DECISIONS #33):

```json
{ "statusCode": 400, "code": "VALIDATION_FAILED", "message": "Some fields are not valid: code, type",
  "fieldErrors": [{ "field": "code", "message": "code must be a string" }], "correlationId": "4f0c..." }
```

- `code` is stable, for programs. General codes: BAD_REQUEST, VALIDATION_FAILED, UNAUTHORIZED, FORBIDDEN, NOT_FOUND, CONFLICT, DUPLICATE (a unique field already used), PAYLOAD_TOO_LARGE, INTERNAL_ERROR. Business codes: VERSION_CONFLICT, LAST_ADMIN, ADMIN_RIGHTS_LOCKED, SELF_DEACTIVATION, SEEDED_ROLE, ROLE_IN_USE, UNKNOWN_PERMISSION; branch and year: NO_BRANCH, BRANCH_NOT_ALLOWED, BRANCH_NOT_FOUND, FY_NOT_FOUND, FY_CLOSED, CONTEXT_REQUIRED, CODE_FIXED, LAST_BRANCH, STATE_CODE_MISMATCH, FY_INVALID, FY_CURRENT_REQUIRED.
- `message` is plain words for the user. A 500 says only that something went wrong and gives the reference: the stack and SQL go to the server log, never to the browser.
- `fieldErrors` names each field, with dotted paths for nested ones (`gsp.provider`, `numberPatterns.INV`).
- `correlationId` is also sent in the `X-Correlation-Id` response header and written in the server log. A caller may send its own `X-Correlation-Id` (8 to 64 letters, digits, dot, dash or underscore); otherwise the server makes one.

Built in `apps/api/src/common/errors.ts`, wired in `app.setup.ts`, tested in `test/api-shapes.e2e-spec.ts`.

Every request is scoped by the tenant in the token, and by the branch and financial year the user chose after sign-in, sent as headers with their codes (01_DECISIONS #36):

- `X-Branch: HO` must be one of the user's active branches (sys_user_branch), or the request gets 403 `BRANCH_NOT_ALLOWED`, on every route.
- `X-FY: 2627` must be an active year of the company, or 400 `FY_NOT_FOUND`. A closed year may be chosen to read; numbering refuses it (`FY_CLOSED`).
- Routes that write branch-owned data (documents, from Phase 2) take `@Context() ctx: WorkContext` and filter every query by `ctx.tenantId`, `ctx.branchId` and the year; without both headers they return 400 `CONTEXT_REQUIRED`. Numbering (`NumberingService.next(ctx, docType, tx)`) is per branch and year.
- Masters, users, roles and settings are company-wide: they accept the headers (and check them) but do not filter by them.

All routes are documented in Swagger and exported to `docs/openapi.json` at the end of each phase (`npm run docs:openapi`).

#### Key endpoints

| Action | Endpoint |
|---|---|
| Login, refresh, logout | POST /auth/login (returns tokens, the user's branches and the company's years, current first; 403 NO_BRANCH without a branch), /auth/refresh, /auth/logout |
| Branches and financial years | GET, POST /branches; GET, PUT /branches/:id; the same for /financial-years (sys.branch.*, sys.fy.*) |
| Devices | GET /devices?status=&q=; GET /devices/:id (sys.device.view); PUT /devices/:id { name, rowVersion } (sys.device.edit); POST /devices/:id/approve and /devices/:id/block { rowVersion, reason? } (sys.device.approve; blocking your own device: 400 `OWN_DEVICE`). GET /auth/devices: the signed-in user's own devices (no key). Login takes `deviceId` (and optional `deviceName`); it may answer 403 `DEVICE_PENDING`, 403 `DEVICE_BLOCKED` or 400 `DEVICE_ID_REQUIRED`. The access token carries the device (`did`); a request from a device no longer approved gets 401 `DEVICE_BLOCKED` |
| Master approval | GET /masters/{parties,items,ledgers}?approvalStatus=&usable=true (usable: approved and active, for document pickers); POST /masters/{parties,items,ledgers}/:id/approve { rowVersion } and /:id/reject { rowVersion, reason } (mst.<master>.approve). Create and update take an optional `draft`. Codes: `NOT_SUBMITTED`, `REASON_REQUIRED` (400), `MAKER_CHECKER` (403), `MASTER_NOT_APPROVED` (from `MasterApprovalService.assertUsable`, which Phase 2 documents call). Every master response has `approvalStatus`, `enteredByName`, `approvedByName` |
| Number series | GET /numbering/series?fyCode=&docType=&branchId= (every series of the year, stored or not yet used, with `nextNumber`, `lastNumber`, `issued`, `locked`); GET /numbering/series/:id; POST /numbering/series (docType, fyCode, branchId: for invoices any branch on the GSTIN; pattern with a bare `{N}`, padding 1 to 9, restartRule, optional startNo); PUT /numbering/series/:id with rowVersion. A series that has issued numbers refuses a new pattern, padding or next number with 400 `SERIES_IN_USE` (sys.numbering.*) |
| Approval rules | GET, POST /workflow/approval-rules; GET, PUT /workflow/approval-rules/:id (rowVersion); GET /workflow/approval-rules/chain?docType=&amount= (the steps that amount would follow). Codes: `DOC_TYPE_UNKNOWN`, `BAND_INVALID`, `BAND_OVERLAP`, `ROLE_CANNOT_APPROVE`, `ROLE_INACTIVE` (sys.approval_rule.*) |
| Sign-in limits and password policy | POST /auth/login answers 429 `TOO_MANY_ATTEMPTS` { message, retryAfterSeconds } while a username is locked (settings loginMaxFailures, loginLockMinutes; audited once as LOGIN_LOCKED) or a client address has too many failures (LOGIN_IP_MAX_FAILURES, default 50 per LOGIN_IP_WINDOW_MINUTES, default 15; in memory per API instance). Every password set (POST /users, PUT /users/:id, POST /auth/password) checks the policy: 400 `WEAK_PASSWORD` with fieldErrors (shorter than passwordMinLength, contains the username, a common password) |
| Master list export and saved filters | GET /masters/<list>/export?<the list's filters> (.xlsx download, `<module>.<resource>.export`; at most 10,000 rows, else 400 `EXPORT_TOO_LARGE`; hidden-field columns left out; audited EXPORT). GET, POST /masters/<list>/saved-filters { name, params } and DELETE /masters/<list>/saved-filters/:id (the list's View key; the user's own filters only, a name saved again replaces it). <list>: parties, items, ledgers and every reference master. Lists take ?isActive=; parties ?type=, ledgers ?group= |
| Excel import | POST /import/{parties,items,ledgers,cities,hsn}?dryRun=true|false (sys.import.create): dry run reports clean rows, errors per Excel row and duplicates; import saves only clean rows. Ledgers: code, name, group, openingbalance. Hidden fields are dropped from the rows; with master approval on, imported parties, items and ledgers are submitted |
| API description | Swagger at /docs; exported to `docs/openapi.json` with `npm run docs:openapi` (an e2e test fails when the file misses a route) |
| Quotations | GET /sales/quotations?status=&partyId=&accepted=&q=, GET /:id, POST, PUT /:id (rowVersion; draft or rejected only) (sal.quotation.view/create/edit); POST /:id/submit, /close, /accept, /revise (edit); /approve, /reject { reason } (approve); /cancel { reason } (cancel); every action takes { rowVersion }. Export and saved filters as on master lists. Need X-Branch and X-FY: documents are listed and opened in that branch and year only. Codes: INVALID_STATUS, REASON_REQUIRED, MAKER_CHECKER, ABOVE_LIMIT, NOT_STEP_APPROVER, MASTER_NOT_APPROVED, PARTY_NOT_CUSTOMER, PARTY_STATE_REQUIRED, BRANCH_STATE_REQUIRED, ITEM_HSN_REQUIRED, NO_RATE_ON_DATE, VALIDITY_BEFORE_DATE, CONTEXT_REQUIRED |
| Proformas | POST /sales/proformas/from-quotation/:quotationId { docDate? } (sal.proforma.create; the quotation must be authorised and accepted: QUOTATION_NOT_ACCEPTED); POST /sales/proformas/from-order/:orderId { docDate? } (sal.proforma.create; 01 #39: an advance-payment customer's order, booked, authorised or part executed, in the branch and the user's scope: NOT_ADVANCE_CUSTOMER, ORDER_NOT_LIVE, 404); GET, PUT /:id, submit, approve, reject, cancel, close as for quotations (sal.proforma.*); the party stays the source's (PARTY_FIXED) |
| My work | GET /my-work (any signed-in user): { groups: [{ type, label, items: [{ id, number, party, branch, amount, waitingSince, ageDays, step, link }] }], total }: submitted quotations, proformas, orders, BOMs, production orders and masters this user may approve now, decided by ApprovalService's own rules, oldest first |
| Sales scope | Parties (list, read, export, edit) and quotation and proforma lists and reads follow the user's scope; a scoped user's new party is theirs; GET /masters/parties/marketing-users (mst.party.view) lists who may be named; users take reportsToId (REPORTING_LOOP), roles ownPartiesOnly |
| Current user with permissions | GET /auth/me (kept, 01_DECISIONS #33): also the branch and year choices and the context of the request |
| My work inbox (later) | GET /my-work adds QC, hard stops and ageing (not built; today approvals only) |
| Global search | GET /search?q= (not built) |
| Quotation to order | POST /sales/quotations/:id/accept { rowVersion } (sal.quotation.edit) raises `quotation.accepted`; its OrdersModule listener makes a draft order. There is no /convert route |
| Orders | GET /orders?status=&type=&q=, GET /:id, POST, PUT /:id (ord.order.view/create/edit); export and saved filters as on master lists. POST /orders/:id/book, /hold, /release, /finish, /split (ord.order.edit); /approve (ord.order.approve: authorises a booked order, maker-checker); /cancel { reason } (ord.order.cancel). Every action takes { rowVersion }; need X-Branch and X-FY |
| Order clearance and planning | GET /orders/clearance (ord.clearance.view) worklist; POST /orders/:id/clear (ord.clearance.create; another user than the maker; raises `order.confirmed`). GET /orders/planning (ord.plan.view); POST /orders/:id/plan and PUT /orders/:id/plan-dates (ord.plan.edit). There is no /clearance or /authorise route on an order |
| Reserve stock | POST /orders/:id/stock-blocks (ord.stock_block.create); GET /orders/stock-blocks (ord.stock_block.view); POST /orders/stock-blocks/:blockId/release { reason } (ord.stock_block.edit). Blocks only up to the usable stock of the branch from the stock ledger (3a), less other active blocks |
| Release invoice (hard stop) | Built in 2d-1: POST /orders/invoice-clearance/:cid/release; override: POST /orders/invoice-clearance/:cid/override with reason (see "Built in slice 2d-1") |
| Shortage and draft indent | GET /purchase/shortage; POST /purchase/shortage/draft-indent |
| Draft POs from approved indents | POST /purchase/indents/draft-pos |
| Post GRN from PO | POST /stores/grn (po_id) |
| Accept or reject at QC | POST /quality/inward/:id/lines/:lineId/decide |
| Bill of material | GET, POST /production/boms; GET, PUT /:id (prd.bom.view/create/edit); POST /:id/submit (edit), /approve, /reject (prd.bom.approve), /revise (prd.bom.create) |
| Order BOM | GET /production/order-boms, GET, PUT /:id, POST /:id/copy-master (prd.order_bom.view/edit) |
| Production order | GET /production/orders, GET /production/orders/eligible (prd.order.create: cleared orders in planning), GET /:id, POST, PUT /:id (prd.order.view/create/edit); POST /:id/submit, /progress (edit; completion raises `production.completed`), /approve, /reject (prd.order.approve), /cancel (prd.order.cancel; only before any progress) |
| Create invoice draft from cleared order | Built in 2d-1: GET /dispatch/invoices/eligible (released orders with quantity left), GET /dispatch/invoices/from-order/:orderId, POST /dispatch/invoices |
| Generate e-invoice and e-way bill | Built in 2d-2: queued by the invoice approval (no endpoint to call); GET /dispatch/invoices/:id/einvoice (jobs), POST /dispatch/invoices/:id/einvoice/retry, GET /dispatch/einvoice/pending |
| Record dispatch serials | Built in 2d-2: PUT /dispatch/challans/:id/serials, PUT /dispatch/invoices/:id/serials; register GET /dispatch/serials |
| Receipt with allocation | POST /accounts/receipts (with allocations to open items) |
| Vendor bill with three-way match | POST /accounts/vendor-bills; GET /accounts/vendor-bills/:id/match |
| Role rights | GET /roles/catalog; GET /roles, GET /roles/:id; PUT /roles/:id with permissions, hidden fields and approval limits |

### Cross-cutting services

| Service | How it works |
|---|---|
| Status engine | One table-driven definition per document type of allowed transitions, who can do them and what each triggers. Rejected transitions return an error and are logged. |
| Approvals | Built: `ApprovalService.approve(user, { docType, docId, amount, entryUserId, atStep, approvedBy }, tx)` reads the chain from sys_approval_rule and the approver's limit from Role Master. Refused (403): the entry user (maker-checker), a user who approved an earlier step, a user without the step's role or the approve permission, an amount above the limit at the last step. Within the limit: `APPROVED`; above it: `NEXT_STEP` with the next step's role. No rule for the amount: the limit alone decides (one step). Each result is audited: `APPROVE`, `APPROVE_STEP` (in the document's transaction) or `APPROVE_REFUSED` with the reason (kept even if the caller rolls back). `nextApprover(tenant, docType, amount, afterStep)` names the next role. Later: sys_approval_request rows and the My work inbox. |
| Audit | Every create, update, delete, approve and override writes sys_audit_log with old and new values, in the same transaction as the change (`AuditService.log(entry, tx)`), so a change is never saved without its audit row (01_DECISIONS #32). Overrides also write sys_override_log. |
| Hidden fields | `HiddenFieldsInterceptor` (global) removes the user's hidden fields from every JSON request body, before validation, and from every response, at any depth. File imports apply the same rule to their rows. |
| Attachments and comments | Any record can hold files and comments through sys_attachment and sys_comment; one component serves every page. |
| Notifications | Events create sys_notification rows; BullMQ jobs send email, WhatsApp or SMS; each user can set which alerts they receive. |
| Ageing and escalation | A nightly job finds documents pending beyond a set age (QC, indents, POs, clearances, invoices) and notifies the owner, then the reporting head. |
| Numbering | NumberingModule locks the series row inside the document transaction, so numbers are gap-free and unique. The series row keeps its own pattern; once it has issued a number its pattern is fixed for the year. |
| E-invoice and e-way bill | IntegrationsModule wraps the GST provider. Calls run as background jobs with retries; the request and response are stored in int_einvoice_log; the IRN and acknowledgement are copied to the invoice. |
| Stock posting | Built in 3a (StockLedgerService): every stock document posts through its voucher type's stock effect, in the document's transaction, audited; a cancel posts reversing rows; balances, usable stock and values are worked out from sto_stock_ledger. Opening stock, challans and invoices post now; QC, issue and GRN in later slices. |
| Open items | Issuing an invoice or vendor bill writes an acc_open_item; receipts and payments settle it through acc_allocation. |
| Import | One import tool per master (party, item, ledger, BOM) with a validation report, duplicate check on GSTIN and name, and a dry run. Built: parties, items, ledgers, cities, HSN codes (ImportModule); BOM in Phase 2. |
| Backup and security | Daily database backups, encrypted files, password policy, device approval, rate limits and an access log. Built: password policy (packages/shared password-policy), sign-in lock per username and per client address (AuthModule, login-limits), device approval, audit of sign-ins and locks. |

## OrdersModule (built in Phase 2b)

API under `/orders`: list, export, saved filters, read, create (booked at once), edit (draft, booked, or held; a booked or held order's change is a new revision; a held order that was authorised loses its authorisation, clearance and planning and waits for approval again, H to A; refused with `PRODUCTION_STARTED` once a production order exists), and actions `book`, `approve` (ApprovalService, doc type `ord.order`), `hold` and `cancel` (reason), `release`, `finish`, `split`, `clear` (`ord.clearance.create`), `plan` (`ord.plan.edit`, refused until cleared), `stock-blocks` (`ord.stock_block.create`). Worklists `GET /orders/clearance` and `GET /orders/stock-blocks`, release `POST /orders/stock-blocks/:id/release`. Status rules are `orderActionRefusal` in packages/shared `orders.ts` over ORDER_TRANSITIONS; a refused change is audited STATUS_REFUSED.

**StockService** (`apps/api/src/orders/stock.service.ts`): `onHand` is the usable stock of the branch from the stock ledger (3a: `StockLedgerService.usable`: fresh stock outside rejected-stock locations); `available` = on hand less active blocks of the branch. Blocks of one item are serialised with an advisory lock per item (the same lock stock posting takes).

Built in 2c: approving an order (status A) copies the authorised master BOMs into its order BOM in the same transaction (`copyOrderBom`, apps/api/src/production/order-bom-copy.ts), and so does a split of an authorised order for the child. Lists and the record carry `bomStatus` (NONE, PARTIAL, FULL) and production orders. Production Planning: `GET /orders/planning` (ord.plan.view, orders moved to planning) and `PUT /orders/:id/plan-dates` { rowVersion, designStart, designEnd, purchaseStart, purchaseEnd, productionStart, productionEnd } (ord.plan.edit; `NOT_IN_PLANNING`, `INVALID_DATES`; audited PLAN_DATES).

## ProductionModule (built in Phase 2c)

Rules shared with the web app are in packages/shared `production.ts`.

- **Master BOM** `/production/boms` (prd.bom.*; a company master, no X-Branch scope): list (?status, ?itemId, ?q), read (lines, cost roll-up `costPrice` from purchase rates, hideable as cost_price; revisions; orders that copied it), create (draft; one per product, 409 `BOM_EXISTS`), edit (draft or rejected; `PRODUCT_FIXED`), `submit`, `approve` (ApprovalService, doc type `prd.bom`, amount 0, so Approval Rules steps and maker-checker apply), `reject` { reason }, `revise` (prd.bom.create: Design; authorised to draft, revision + 1, the authorised version kept). Codes: `INVALID_BOM`, `INVALID_STATUS`, `MASTER_NOT_APPROVED`, `MAKER_CHECKER`, `REASON_REQUIRED`.
- **Order BOM** `/production/order-boms` (prd.order_bom.*, new in 2c): list of authorised, held or in-production orders with `bomStatus` (?missing=true: no lines yet), `GET /:orderId` (products with ordered quantity; lines with origin, changed, master revision and `requiredQty` = per unit x ordered x (1 + scrap %)), `PUT /:orderId` { rowVersion, remarks, lines [{ id?, productItemId, itemId, qty, scrapPct, remarks }] } (only while the order is A, H or PE; the masters are never written), `POST /:orderId/copy-master` { rowVersion? }. Orders follow Order Entry's scope (X-Branch, X-FY, Sales' own parties).
- **Production order** `/production/orders` (prd.order.*): list, `GET /eligible` (prd.order.create: cleared orders in planning with each product's ordered, on-production and pending quantity and BOM lines), read, create and edit (draft or rejected), `submit`, `approve` (doc type `prd.order`, amount = qty x the order's rate), `reject` and `cancel` (reason; cancel only before anything is produced), `progress` { rowVersion, entryDate, qty, remarks }. The gate (create, edit, submit, approve) refuses `ORDER_NOT_AUTHORISED`, `ORDER_NOT_CLEARED`, `ORDER_NOT_PLANNED`, `BOM_REQUIRED`, `QTY_ABOVE_PENDING`, `NOT_ON_ORDER` (audited GATE_REFUSED; the order row is locked). The first progress entry moves the order A to PE (audited PART_EXECUTE on the order); the entry that reaches the quantity sets CL and raises production.completed. Progress is refused while the order is held or cancelled (`ORDER_NOT_LIVE`). Number series PROD, default `{T}/{B}/PROD/{N:5}/{FY}`.
- **My work** lists submitted master BOMs and production orders.

### Built in slice 2d-1 (Invoice Clearance and Invoice Entry)

Rules shared with the web app are in packages/shared `invoices.ts`.

- **Payment status** `PUT /orders/:id/payment-status` (ord.payment_status.edit, new key): PENDING, RECEIVED or CREDIT_OK on the order, with who, when and remarks, audited. **Until Phase 4 brings receipts, Invoice Clearance takes the payment status from this field**, set by an authorised user; receipts will set it then.
- **Invoice Clearance** (gate 2, OrdersModule): one request per order (`ord_invoice_clearance`), opened by `order.confirmed` (orders cleared earlier got one from the migration). `GET /orders/invoice-clearance` (ord.invoice_clearance.view; `status` PENDING by default, RELEASED, OVERRIDDEN) with each row's basis (ADVANCE, CREDIT, FREE_REPLACEMENT) and the stop that holds it; `GET /orders/invoice-clearance/:cid`; `POST /:cid/release` (ord.invoice_clearance.approve): refused until an advance client's payment is RECEIVED or a credit client's credit terms are met (CREDIT_OK or RECEIVED), no payment step for free-replacement orders; the order must be authorised or part executed and cleared at gate 1; another user than the order's maker. `POST /:cid/override` (ord.invoice_clearance.override): passes the payment stop only, with a reason, written to `sys_override_log` and audited OVERRIDE. Both raise `invoice.cleared` after the commit. A change to an authorised order (hold, edit, approve again) puts its request back to PENDING.
- **Override log** `GET /audit/overrides` (sys.audit.view): every override with who, why and when.
- **Invoice Entry** (DispatchModule) `/dispatch/invoices` (dis.invoice.*): list, read, `GET /from-order/:orderId` (dis.invoice.create: lines and quantity left, release state, suggested type), create and edit (draft or rejected), `POST /:id/submit`, `/approve`, `/reject` (reason), `/cancel` (reason; an issued invoice only while its order is not executed). Types GST_TAX (same state, CGST and SGST), GST_OGS (other state, IGST), GST_SERVICE, FREE_REPLACEMENT (only for free-replacement orders). Refused unless Invoice Clearance released the order (INVOICE_NOT_CLEARED), at save and again at issue. Lines are order lines within the quantity not on another live invoice; the GST rate is the one in force on the invoice date; totals rounded to the rupee when the setting `invoiceRoundOff` is on (default). The number is given on the last approval (ApprovalService, doc type dis.invoice, maker-checker) from the INV, SINV or FOC series of the branch's GSTIN and year: no branch code, at most 16 characters. The first issued invoice moves the order A to PE; when every line is invoiced, PE to E (audited PART_EXECUTE, EXECUTE). Raises `invoice.issued`. An order with invoices can no longer be edited (INVOICED). My work lists submitted invoices.
- **Addendum (01 #38 to #41).** Support (order_control) books and edits orders, Sales views them (seeded roles; migration `phase2d1_addendum` for seeded roles never saved in Role Master). Proforma from an order (above). `GET /dispatch/invoices/eligible` (dis.invoice.create): live orders of the branch released at gate 2 with quantity left, the new-invoice order picker. Tax category: `taxCategory` on `/masters/hsn` and `/masters/items` (item: null = the HSN code's); each invoice line keeps the effective category, a non-Taxable line gets 0% GST and the invoice's `nonTaxableTotal` holds its value apart from `taxableTotal`; `from-order` lines show the category.
- **Tax category on every sales document (01 #41, branch `fix/tax-category-everywhere`).** One shared function, `lineTax` and `lineTaxTotals` in `packages/shared/src/line-tax.ts`, works out the line tax and the totals of quotations, proformas, orders (save, retotal, split, tax panel) and invoices (`invoiceTotals` adds only the round-off). Each line of `/sales/quotations`, `/sales/proformas` and `/orders` now returns `taxCategory` (and `gstRate` 0 when it is not Taxable), and each header `nonTaxableTotal`, so the same lines give the same totals on all four documents.
### Built in slice 2d-2 (Dispatch Challan, dispatch serials, e-invoice and e-way bill)

Rules shared with the web app are in packages/shared `dispatch.ts`.

- **Dispatch Challan** `/dispatch/challans` (dis.challan.*): list (?status, ?challanType, ?orderId, q), `GET /eligible` and `GET /from-order/:orderId` (dis.challan.create: released orders with quantity left, and their lines), **`POST /from-order/:orderId`** (one click: a draft with every line's quantity left, dated today), read (lines with their serials, the live invoice), create and edit (draft or rejected; type and order fixed), `POST /:id/submit`, `/approve`, `/reject`, `/cancel` (reasons), `PUT /:id/serials` (dis.serial.create), **`POST /:id/invoice`** (dis.invoice.create: one click to the draft invoice with the challan's lines, quantities, transport and serials). AGAINST_ORDER challans need an order released by Invoice Clearance (the shared gate `releasedOrder`, one lock per order for challans and invoices; codes ORDER_NOT_LIVE, INVOICE_NOT_CLEARED) and take order lines within the quantity not on another live challan (QTY_ABOVE_PENDING, NOTHING_TO_DISPATCH); SAMPLE, RETURNABLE and REPAIR_RETURN take a party and items (PARTY_REQUIRED, ITEM_REQUIRED). Numbered on the last approval (doc type dis.challan, maker-checker, Approval Rules) from the DC series. Cancel releases its serials; refused while a live invoice is made from it. My work lists submitted challans.
- **Challan before invoice** (setting `challanRequiredBeforeInvoice`, 01 #8): when on, an invoice must carry `challanId` (CHALLAN_REQUIRED, checked at save, submit and issue). An invoice from a challan has exactly the challan's lines and quantities (CHALLAN_LINES_DIFFER), one live invoice per challan (CHALLAN_NOT_INVOICEABLE).
- **Dispatch serials** (SerialService): `PUT /dispatch/{challans|invoices}/:id/serials` { rowVersion, lines: [{ lineId, serials[] }] } replaces the serials of those lines (trimmed, capitals; at most one per unit, SERIALS_ABOVE_QTY; INVALID_SERIALS; 409 SERIAL_ALREADY_DISPATCHED naming the document when the serial of that item is live elsewhere, also enforced by the partial unique index). Lines of an invoice from a challan take the challan's serials (SERIALS_ON_CHALLAN). Editing a draft keeps each line's serials. Cancelling an invoice gives a challan's serials back to the challan; cancelling a challan, or an invoice without one, releases them. Register `GET /dispatch/serials` (dis.serial.view; branch, year and Sales scope; q on serial, item, party, challan or invoice number; ?status, ?itemId). Audited SERIALS.
- **E-invoice and e-way bill** (IntegrationsModule, 01 #10): `GspAdapter` interface (`generateIrn`, `cancelIrn`) with `FakeGspAdapter` (FAKE succeeds: 64-hex IRN, 15-digit acknowledgement, signed QR and, with transport details, a 12-digit e-way bill; FAKE_FAIL fails as if the GSP were down); test providers are refused in production; a real GSP is one more adapter. Approving an invoice to a GST-registered buyer, with the GSP on (settings `gsp.enabled`, `gsp.provider`), creates an int_einvoice_log row and sets the invoice PENDING in the issue transaction; after the commit the job goes to **BullMQ** (Redis, `REDIS_URL`; key prefix `QUEUE_PREFIX`) or, without Redis, runs in-process with the same rules. Attempts `gsp.maxAttempts` (default 3) with exponential back-off (`GSP_RETRY_DELAY_MS`); a refusal of the data fails at once. Success copies the IRN, acknowledgement, signed QR and e-way bill to the invoice (audited IRN_GENERATED); failure sets FAILED (audited EINVOICE_FAILED): the invoice stays issued and usable and shows in `GET /dispatch/einvoice/pending` (dis.einvoice.view). `POST /dispatch/invoices/:id/einvoice/retry` { rowVersion } (dis.einvoice.create, new key) queues it again. Cancelling an issued invoice with an IRN queues a CANCEL job, refused after `gsp.irnCancelHours` (default 24; IRN_CANCEL_WINDOW_PASSED); an invoice whose IRN never came needs none. A GENERATE job skips an invoice cancelled meanwhile; an IRN that arrives after a cancel is cancelled at once.
- **GSP credentials** `GET/PUT /settings/gsp-credentials` (sys.setting.view/edit): password, client id and client secret, encrypted with AES-256-GCM (key `GSP_CREDENTIALS_KEY`), shown only as set or not set; the audit row names the fields changed, never their values; rowVersion (0 before the first save). `PUT /settings` takes `gsp.maxAttempts` (1 to 10) and `gsp.irnCancelHours` (1 to 72).
- **New permission keys** `dis.einvoice.view`, `.create` (retry), `.cancel`: granted to Admin by the migration `phase2d2_dispatch_einvoice`; the seeded Dispatch and billing role starts with view and create.

- **Part codes** (MastersModule): `POST /masters/items` without `code` takes one from Settings `partCodePattern` with the item's `itemGroup` and `itemType`.


## StoresModule (built in Phase 3a, stock foundation)

Rules shared with the web app are in packages/shared `stock.ts` (stock effects, standard voucher and location types, stock types, opening stock statuses, valuation).

- **Voucher Types** `/masters/voucher-types` (sys.voucher_type.*, new keys): code (fixed: CODE_FIXED), name, `seriesCode` (a number series; UNKNOWN_SERIES), `stockEffect` '1', '0', '-1' or 'ADJ'. Seeded for every company (migration and `provisionStandardData`): GRN, OS, IR, PR add; ISP, RGP, NGP, DC, SI reduce; SSI and RJC none; AD adjusts. Documents find their type by code (`VOUCHER` in stock.ts); an inactive type refuses to post (VOUCHER_TYPE_INACTIVE).
- **Location Types** `/masters/location-types` and **Godown Locations** `/masters/locations?godownId=` (sto.location.*, new keys): a tree per godown; the parent must be in the same godown and not a sub-location (LOCATION_PARENT); a location keeps its godown (GODOWN_FIXED); `isRejected` marks a rejected-stock location. `GET /masters/godowns/:id` returns the godown's `locations`.
- **StockLedgerService** (`apps/api/src/stores/stock-ledger.service.ts`), the API later slices use: `post(tx, u, { voucherCode, docType, docId, docNo, branchId, fyCode, txnDate, lines })` (receipts at their rate, issues at the valuation cost, ADJ by each line's direction, 0 nothing); `reverse(tx, u, docType, docId, reason, { guard })` (reversing rows; with guard refuses STOCK_IN_USE when the stock is gone, unless negative stock is allowed); `usable`, `balances` (item, godown, location, stock type, with `usable`), `valuation` (FIFO or WEIGHTED_AVG from Settings `stockValuation`), `allocate` (usable buckets by godown and location code), `freeFor` and `dispatch`. Posting takes the per-item advisory lock. Each posting and reversal is audited (entity sto.stock_ledger) in the same transaction.
- **Opening Stock** `/stores/opening-stock` (sto.opening_stock.*, new keys): list (?status, q), read, create and edit (draft or rejected; lines item, godown of the branch (GODOWN_NOT_IN_BRANCH), location of that godown (LOCATION_NOT_IN_GODOWN), stock type, qty, rate: blank or hidden purchase rate takes the item's purchase rate), `POST /:id/submit`, `/approve` (ApprovalService, doc type sto.opening_stock, amount the total value; the last approval numbers it from the OS voucher type's series and posts it), `/reject`, `/cancel` (reasons; a posted entry is reversed). `POST /stores/opening-stock/import?dryRun=true|false&docDate=` (sto.opening_stock.create; columns item, godown, location, stocktype, qty, rate; at most 500 rows): the dry run reports each Excel row's problem, the import saves the clean rows as one draft.
- **Stock Statement** `GET /stores/stock-statement` (sto.stock.view; ?q item code or name, itemId, godownId, locationId, stockType, usableOnly, asOf): rows by item, godown, location and stock type with `usable`, `qty`, `rate`, `value`, plus `summary` { totalQty, usableQty, totalValue }; `/export` (sto.stock.export) and `/saved-filters`. A role hiding `purchase_rate` gets no rate, value or totalValue (also on opening stock lines and in the export).
- **Dispatch posts stock** (3a): issuing a challan posts through voucher type DC; issuing an invoice without a challan through SI (goods) or SSI (service, no stock). When the effect is -1, a dispatch is refused beyond the usable stock less other orders' blocks (STOCK_NOT_AVAILABLE) unless Settings `allowNegativeStock` (new, off by default); goods are taken from the branch's godowns and locations by code. The order's blocks on the dispatched lines are used up (released, the rest blocked again). Cancelling an issued challan, or an invoice without a challan, posts reversing rows.
- **Grants** (migration `phase3a_stock_foundation`): every new key to Admin; seeded Stores roles get locations and opening stock (not approve or cancel) and view voucher types; Purchase and Billing view voucher types; Purchase, Quality and Production view locations.
