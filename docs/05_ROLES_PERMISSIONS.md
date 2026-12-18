# 05 Roles, permissions and approvals

## Roles (seeded for every tenant)

Every company gets these 12 roles when it is created (`provisionTenantRoles` in `apps/api/src/roles/provision.ts`; existing companies got them from migration `role_keys_and_catalog`). The role key is stored in `sys_role.key`; a company may rename a seeded role, but the key stays (01_DECISIONS #25).

| Role key | Role | Main modules |
|---|---|---|
| admin | Admin | Tenant, Users, Roles, Masters, Audit |
| owner | Owner / Management | Reports, dashboard, high-value approvals |
| sales | Sales | SalesModule, order view (01 #38), party view |
| order_control | Order control and planning | OrdersModule: order booking and editing (01 #38), clearance, planning, invoice clearance, reports |
| design | Design and BOM | ProductionModule (BOM), item master |
| production | Production | ProductionModule, QualityModule (inspection) |
| purchase | Purchase | PurchaseModule |
| stores | Stores | StoresModule |
| quality | Quality | QualityModule |
| billing | Dispatch and billing | DispatchModule |
| accounts | Accounts | AccountsModule |
| service | Service | ServiceModule |

Every user also has the base access (profile, My work, search, staff expenses): every seeded role starts with the staff expense screens.

**Starting rights.** Admin starts with every key in the catalog. Each other seeded role starts with the working actions (view, create, edit, export, print) on the screens that `07_PAGES_AND_ROUTES.md` gives it in the Role column, plus staff expenses. Nobody but Admin starts with delete, approve, cancel or override: an admin grants those in Role Master, with approval limits, because limits are never hardcoded. The mapping is `defaultRolePermissions` in `packages/shared/src/roles.ts`.

**The Admin role** (01_DECISIONS #26, #27).
- Admin is the role with key `admin`, never a role found by its name.
- Admin edits every role in Role Master, the Admin role included. So Admin's rights, approval limits and hidden fields come from its role like anyone's: the server does not wave Admin through.
- The Admin role always keeps `sys.role.edit` and `sys.user.edit`, and with them `sys.role.view` and `sys.user.view` (any action includes View). The server refuses a save that removes them, so a company can always manage its users and roles.
- The company never has zero active Admins. The server refuses to deactivate a user, or to take the Admin role away, when that would leave no active user holding the `admin` role. The check runs inside the same transaction, after a lock on the company's Admin role, so two people cannot each remove "the other" last Admin at the same moment.
- Seeded roles cannot be deleted. A company's own roles can be, when no user holds them.

## Permission keys

Format: `<module>.<resource>.<action>` (01_DECISIONS #16, #24).
- The **module** is the short prefix of the module that owns the data, which is also its table prefix.
- The **resource** is the owning table's name without the prefix, in the singular: `dis.invoice` for `dis_invoice`.
- The **action** comes from the list below.

The catalog lives in `packages/shared/src/catalog.ts` (`MODULES`). Role Master reads it, and the server refuses any key that is not in it. Adding a key later means adding it to the catalog and granting it to every company's admin role in the migration that ships it.

**Actions** (in Role Master column order): view, create, edit, delete, approve, cancel, override, export, print. Each screen offers only the actions that apply to it:

| Screen type | Actions |
|---|---|
| Masters (party, item, ledger) | view, create, edit, approve (maker-checker on masters), export, print. No delete: masters are deactivated |
| Documents (quotation, order, PO, GRN, invoice, ...) | view, create, edit, approve, cancel, export, print. No delete: documents are cancelled with a reason |
| Registers kept by hand (dispatch serials) | view, create, edit, export, print |
| Reports (stock, shortage, order, invoice, management) | view, export, print |
| Users | view, create, edit, export, print (users are deactivated) |
| Role Master | view, create, edit, delete, export, print |
| Settings | view, edit |
| Data Import | view, create |
| Production planning | view, edit, export, print |
| Invoice clearance | view, create (request), approve (release), override (pass the hard stop with a logged reason), export, print |

**Any action includes View.** In the grid, ticking any action also ticks View, and clearing View clears the row. The server applies the same rule when it saves a role: it adds the View key of every screen the role acts on.

**The catalog**

| Module | Area | Resources |
|---|---|---|
| sys | System | user, role, setting, audit, import, message_template, message, bulk_message (5g: Communication) |
| mst | Masters | party, item, ledger (geography, region, industry, UOM, HSN and tax, currency, payment terms, godown and machine are added with their Phase 1 pages) |
| sal | Sales | inquiry, visit, quotation, proforma |
| ord | Orders | order, clearance, stock_block, plan, invoice_clearance |
| pur | Purchase | shortage, indent, po |
| sto | Stores | gate_pass, grn, issue, stock |
| qc | Quality | inward, inspection, rejection_memo |
| prd | Production | bom, order |
| dis | Dispatch | invoice, challan, eway_bill, serial |
| acc | Accounts | vendor_bill, payment, receipt, journal, note, open_item (Receivables and Party Balance, report), ledger_entry (Ledger View, report), ledger_mapping (Ledger Mapping: view, edit), trial_balance, day_book, cash_bank_book, profit_loss, balance_sheet, gst_summary (reports, 4c-2), books_check (view only, 4c-2) |
| ser | After-sales | service_request, free_replacement, repair_jobcard, sales_return |
| exp | Staff expenses | cash_voucher, petrol_bill, ta_bill, tour_advance |
| rpt | Reports | order, invoice, management |

Examples: `sal.quotation.create`, `ord.order.approve`, `ord.invoice_clearance.override`, `pur.po.approve`, `sto.grn.create`, `qc.inward.approve`, `dis.invoice.approve`, `acc.payment.approve`, `mst.item.edit`, `sys.role.edit`, `rpt.management.view`.

The server checks the key on every route with a guard; the React app reads the same keys to hide menus, buttons and columns. A route test (`test/route-guards.e2e-spec.ts`) proves that every route names a key from the catalog, refuses users without it, and lets in users with exactly it.

Older documents wrote keys with long module names (`sales.quotation.create`). Those are reading aids only; the code uses the short prefix. Orders were once under `sal` and moved to `ord` in migration `std_columns_and_perm_keys`. In migration `role_keys_and_catalog`, `acc.invoice` became `dis.invoice`, `dis.return` became `ser.sales_return`, and `sys.roles`, `sys.users` and `sys.settings` became singular.

## Approval model

Maker creates (entry_by). Checker (optional) checks. Approver authorises (auth_by). The three must be different people where the flow has more than one step.

Approval limits are set per role per Approve permission in Role Master (`sys_role_permission.approval_limit`, null = unlimited, 01_DECISIONS #7). The approver's highest limit among their active roles must cover the document amount (`ApprovalService.assertCanApprove`); above it, the document goes to a role with a higher limit. Approval rules by document type, step and amount band (`sys_approval_rule`, for example a PO above a limit going to the Owner) come with the Approval Rules page.

Pending approvals appear in each person's My work list with age; overdue ones escalate to the reporting head.

The overrides are Invoice Clearance (`ord.invoice_clearance.override`, given to Admin by default) and, since 4b, the vendor bill three-way match (`acc.vendor_bill.override`, Admin by default). It needs a reason, writes sys_override_log and shows in a report.

**Phase 4b keys** (migration `phase4b_bills_payments`): `acc.vendor_bill.override` (pass a three-way match mismatch with a reason; Admin only by default), `acc.opening_balance.view/create/edit/approve/export/print`, `acc.tds_section.view/create/edit/approve/export/print`, `acc.payable.view/export/print` (Vendor Outstanding, Payables Ageing, Vendor Ledger, Bill-wise Settlement, TDS report), granted to every Admin role; the seeded Accounts role starts with their working actions, the Owner role with the payables reports. Vendor bills, payments and notes use the existing `acc.vendor_bill.*`, `acc.payment.*`, `acc.note.*`; approve and cancel are granted by an admin with limits. Approval Rules doc types acc.vendor_bill (bill total), acc.payment (gross amount), acc.note (total), acc.opening_balance (total debit). The override list now has two keys: `ord.invoice_clearance.override` (also passes the 4b credit stop: overdue bills or the credit limit) and `acc.vendor_bill.override`. Hidden fields: `purchase_rate` hides a vendor bill's rates (amounts stay); `bank_details` hides a payment's instrument, bank and print name.

**Phase 4c-1 keys** (migration `phase4c1_expense_bills`): `acc.tds_challan.view/create/edit/export/print` (TDS challans entered by hand; RECORD: no approval step, deactivated with a reason), `acc.tds_return.view/export/print` (the TDS return and its workbook), `acc.note_einvoice.view/create` (a credit note's IRN jobs; create retries a failed job), granted to every Admin role and to the seeded Accounts role (row_version 1). Expense bills use `acc.vendor_bill.*`; applying a note's leftover uses `acc.note.edit`.

**Phase 4c-2 keys** (migration `phase4c2_accounts_reports`): `acc.trial_balance.view/export/print`, `acc.day_book.view/export/print`, `acc.cash_bank_book.view/export/print`, `acc.profit_loss.view/export/print`, `acc.balance_sheet.view/export/print`, `acc.gst_summary.view/export/print` and `acc.books_check.view`, granted to every Admin role and to the seeded Accounts role (row_version 1); the seeded Owner role (row_version 1) starts with the Trial Balance, Profit and Loss, Balance Sheet, GST summary and the books check. The Ledger report stays `acc.ledger_entry.*` (Ledger View). Hidden field `opening_balance`: the books reports show no opening (no opening columns in the screen or the export, opening vouchers left out, balances from the period's movements); the books check shows a failing party's difference only.

**Phase 4a keys** (migration `phase4a_receipts_openitems`): `acc.open_item.view/export/print`, `acc.ledger_entry.view/export/print`, `acc.ledger_mapping.view/edit`, granted to every Admin role; the seeded Accounts role starts with them. Receipts (`acc.receipt.*`) and journals (`acc.journal.*`) use the existing keys: Accounts works them (view, create, edit, export, print); approve and cancel are granted by an admin with limits. Approval Rules apply to doc types acc.receipt (amount: the receipt) and acc.journal (amount: total debit), with maker-checker (the approver differs from the entry user; also a database check). The manual payment marker (`ord.payment_status.edit`) stays as an audited fallback; posted receipts are the Invoice Clearance source. Hidden fields: `bank_details` hides a receipt's `bankDetails` (instrument number, date, bank); `opening_balance` hides the Ledger View's opening balance.

**Phase 5 keys** (migrations `phase5a_service_warranty` to `phase5h_staff_expenses`): new `ser.warranty.view/export/print` (5a), `sys.message_template.view/create/edit/export/print`, `sys.message.view/create/export` (create sends one message or retries a failed one) and `sys.bulk_message.view/create/edit/approve/cancel/export/print` (5g; Communication sits under `sys` because 01 #16 has no module prefix for it). Already in the catalog since `role_keys_and_catalog` and granted now that their screens exist: `ser.service_request.*` (5a), `ser.free_replacement.*` (5b), `ser.repair_jobcard.*` (5c), `ser.sales_return.*` (5d), `sal.inquiry.*` and `sal.visit.*` (5f) and `exp.cash_voucher.*`, `exp.petrol_bill.*`, `exp.ta_bill.*`, `exp.tour_advance.*` (5h). Admin holds all of them. Seeded roles never saved in Role Master start with the working actions (view, create, edit, export, print) as the Role column of 07 says: Service on service requests, the register, free replacements, repair job cards and sales returns (and View of parties, items, GRNs, godowns and challans to pick from); Sales on sales returns, inquiries and visit reports, with View of the register and of service requests; Service also writes visit reports and reads inquiries; Stores, Quality and Accounts view sales returns and Stores views repair job cards; Sales has the working actions on message templates, messages and bulk messages; **every** seeded role has the staff expense screens (base access). Nobody but Admin starts with Approve or Cancel on any of them: the Approval Rules and Role Master grant them. Approval document types added: `ser.free_replacement`, `ser.repair_jobcard`, `ser.sales_return`, `sys.bulk_message`, `exp.cash_voucher`, `exp.petrol_bill`, `exp.ta_bill`, `exp.tour_advance` (a service request has had `ser.service_request` since 5a); inquiries and visit reports have no approval step. Staff expenses are further limited to the claimant's reporting head (05 approval model, 5h).

**Phase 6a keys** (migration `phase6a_year_end`): `acc.year_close.view/create/approve/cancel/export/print`. Create is the soft close, approve the hard close and the send back, cancel the re-open; hard close and re-open also need the Admin role (ADMIN_ONLY), whatever keys a role has. Granted to every Admin role; the seeded Accounts role starts with view, create, export and print, the Owner role with view. Hidden fields: `opening_balance` leaves the ledger and open-item amounts out of the proof, `purchase_rate` the stock values; whether a line agrees still shows.

**Phase 6b**: no new keys. The `.print` keys of the catalog now have their route (`GET /print/<document>/:id`, 04 PrintModule); the print profile uses `sys.setting.view/edit`; a report as PDF uses the report's `.export` key.

**Phase 6c**: no new keys. Connections, the SMTP password and the test buttons use `sys.setting.view` and `sys.setting.edit`.

**Phase 6d keys** (migration `phase6d_scheduled_jobs`): `sys.scheduled_job.view/create/edit` (create is Run now, edit the switch and limits), granted to every Admin role only.

**Phase 6e** (migration `phase6e_management_view`): no new keys. The Management View uses `rpt.management.view` and `.export` (Admin and Owner have them). The seeded Owner role (row_version 1) also gets View, and nothing else, on the reports behind the tiles: `dis.invoice`, `acc.receipt`, `acc.open_item`, `sto.stock_report`, `pur.shortage`, `prd.order`, `sto.stock`, `ser.service_request`.

**Phase 6 follow-up** (migration `phase6f_followup`): `acc.cheque_return.view/create/edit/approve/cancel/export/print`, granted to every Admin role; the seeded Accounts role starts with all but approve and cancel. The Order and Invoice Reports use `rpt.order.*` and `rpt.invoice.*`, which exist since Phase 1 (Order Control, Billing, Owner). The closing-stock journal uses the Journal keys, proposing it again `acc.year_close.create`.

## Scope and hidden data

Branch scope from sys_user_branch: a user works only in the branches given in User Master, and every request naming another branch is refused (built; see 04, "Every request is scoped"). Sales sees only parties where marketing_user_id is the user or a report of the user, at any depth of the reporting tree (built in Phase 2a: a role flag `own_parties_only`, seeded on the Sales role and editable in Role Master; it applies when every role of the user has it, to parties and to quotations and proformas).

Hidden fields are set per role in Role Master (stored in `sys_role_hidden_field`, one row per role and field), for example purchase rate for stores. A field hidden by any of a user's active roles is hidden from that user, Admin included. The server removes hidden fields, so they never reach the browser, and a role cannot write a field it cannot see.

**6f hidden-field coverage**: every list and record (JSON) goes through HiddenFieldsInterceptor; every export drops hidden columns (`visibleColumns`); every print strips hidden keys. Fixed in 6f: the vendor bill print showed the rates to a role hiding `purchase_rate` (its page did not); it now leaves them out and keeps the amounts. `test/hardening.e2e-spec.ts` calls every export as a role with every key and every hidden field, and fails on a server error or on the hidden purchase rate in any file.

**6f sign-in and session security**: sign-in, refresh, sign-out and password change are rate limited per address (04 Hardening), on top of the username lock (`loginMaxFailures`, `loginLockMinutes` in Settings) and the address lock (`LOGIN_IP_MAX_FAILURES`). A session ends `SESSION_MAX_DAYS` (90) after its sign-in. The password policy (`passwordMinLength` in Settings, not the username, not trivial) applies to every password set. No new permission keys in 6f.

**Pre-go-live (2026-12-18)**: no new permission keys. The opening balances import page and its template endpoint use `acc.opening_balance.create` (the import was already under it), so an accountant does not need `sys.import.create`; a role hiding `opening_balance` cannot import opening balances (403 FIELD_HIDDEN, audited). The role matrix check of docs/FULL_TEST_GUIDE.md granted view lookups the seeded roles need for their own steps (packages/shared roles.ts LOOKUP_ROLES; existing companies by migration `20270117090000_pre_go_live_role_lookups`, only to seeded roles never saved in Role Master): Accounts `ord.order.view`, `pur.po.view`, `sto.grn.view`; Order control `mst.party.view`, `mst.item.view`, `mst.payment_term.view`; Quality `prd.order.view`, `prd.jobcard.view`, `mst.item.view`; Billing `mst.party.view`, `mst.item.view`. The demo Sales role (sample data only) gets `exp.cash_voucher.approve` so the reporting head approves staff vouchers. The gaps not clearly meant for a role are in docs/16 for the owner.

## Role key mapping (owner's words)

The owner described the client's roles in simpler words. Mapping:

| Owner's word | Role key |
|---|---|
| Sales | sales |
| Support (creates the order, checks payment, gives clearance) | order_control. Books and edits orders (`ord.order.create`, `.edit`); Sales has `ord.order.view` only; another user approves (01 #38) |
| Design (part codes and BOM) | design |
| Production (stock check, requisitions, indents for customised parts, marks ready) | production |
| Store (GRN, issue to production) | stores |
| Purchase | purchase |
| Dispatch (packs, invoices, ships) | billing |
| Admin (authorises where configured, overrides clearance) | admin |

## Master approval

Parties, items and ledgers go through maker-checker when the company setting `masterApprovalRequired` (Settings, off by default) is on. No new keys: approving uses the existing `mst.party.approve`, `mst.item.approve` and `mst.ledger.approve`.

- Off: every save is `APPROVED`, as before.
- On: a new or changed master (an Excel import included) is `SUBMITTED`, or `DRAFT` when saved with "Keep as draft"; the user saving it is the entry user. A change to an approved master is submitted again.
- Approve: only a submitted master; through `ApprovalService` with document type `mst.party` / `mst.item` / `mst.ledger` and amount 0, so the approver must differ from the entry user, and Approval Rules for that type decide which role approves (step 1). Reject: a submitted master, another user, and a reason. Every decision is audited (`APPROVE`, `APPROVE_REFUSED`, `REJECT` with its reason).
- Only approved, active masters can be used on documents (`?usable=true` on the lists; `MasterApprovalService.assertUsable` for document saves from Phase 2).
- Status shows on the master lists and forms; approvers work from Pending Approvals (`/masters/approvals`).

## Devices

Registered Devices (`/admin/devices`, keys `sys.device.view`, `sys.device.edit` to rename, `sys.device.approve` to approve or block; all given to Admin). The browser keeps a random device id and sends it at sign-in. The company setting `deviceApprovalRequired` (Settings, off by default) decides what a new device gets:

- Off: the device is registered and approved at once.
- On: a sign-in from a new device is held (403 `DEVICE_PENDING`, device `REQUESTED`) until an Admin approves it. Exempt, so nobody is locked out: Admins, and the first sign-in of a company with no approved device yet. A sign-in that names no device is refused (`DEVICE_ID_REQUIRED`), Admins excepted.
- A blocked device is refused on its very next request (the access token names the device and the guard checks it), cannot refresh, and cannot sign in. Its sessions are revoked. Nobody blocks their own device.
- Users see their own devices on `/profile`. Every request, approval, block and rename is audited (`DEVICE_REQUEST`, `DEVICE_APPROVE`, `DEVICE_BLOCK`, `DEVICE_RENAME`; an exemption is recorded as the reason).

## Phase 1 implementation notes

- Role Master grid: one row per screen, one column per action; a dash where the screen has no such action. Also hidden fields per role and an approval limit on each Approve cell (null = unlimited).
- Permissions are read from the database on every request, never from the token, so a role change applies on the user's next request.
- Branch scope (Phase 1) and Sales' own-party scope (Phase 2a) are built.
- Cross-tenant guard: when roles are assigned to a user, every role id must belong to the same tenant. Done, and tested in `test/tenant-isolation.e2e-spec.ts`.
