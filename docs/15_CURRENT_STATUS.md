# 15 Current status (update at the end of every session)

Last updated 2026-12-11 (Phase 3 slice 3a, stock foundation, on branch `feat/phase3a-stock-foundation`, waiting for review and merge). **Phase 1 is closed. Phase 2 is closed** (the "done when" holds; see Summary). Every Phase 2 slice (2a, 2b, 2c, 2d-1, 2d-2) is merged to main (PR #9 to #16). Manual test guide: `docs/MANUAL_TEST_GUIDE.md`; demos: `docs/DEMO_PHASE1.md`, `docs/DEMO_PHASE2.md` (`npm run seed:demo`).

## Summary

| Phase (14_BUILD_PLAN) | State |
|---|---|
| 0 | Done. Build and tests run locally and on GitHub Actions on every push (`.github/workflows/ci.yml`: build, unit, e2e, and the Playwright path) |
| 1 | **Closed 2026-12-10.** Every Phase 1 "done when" in `14_BUILD_PLAN.md` holds: masters are created, approved (maker-checker) and imported; permissions hide screens and the server refuses the rest. Phase-end checks pass: unit and API tests, the Playwright path, the Swagger export `docs/openapi.json`, the demo guide `docs/DEMO_PHASE1.md`. Carried on: Sales' own-party scope (Phase 2), godown storage locations (Phase 3) |
| 2 | **Closed 2026-12-11** (branch `feat/phase2-closeout`). The "done when" in `14_BUILD_PLAN.md` holds: one order runs from quotation to invoice end to end, checked step by step against the code and run in the browser by `e2e/phase1.spec.ts` (one order: quotation, acceptance, draft order, booking, approval, gate 1, planning, BOM, production order, gate 2, challan with serials, invoice, IRN through the test GSP, order Executed; then Ctrl+K and Search find its documents). Phase-end checks: unit and API tests, the Playwright path, `docs/openapi.json` (193 paths), `docs/DEMO_PHASE2.md`. Not in the "done when", carried on: a real GSP adapter (next), stock (Phase 3), receipts and the open item (Phase 4). History: slice 2a built and tested: Quotation and Proforma (numbering, GST rate by date, totals, maker-checker approval, statuses with reasons, revisions, quotation.accepted), Sales own-party scope, My work (first version). Slice 2b built and tested: Order Entry, Order Clearance (gate 1), Order Stock Block (partly: stock reads zero until Phase 3), split, revisions, {B} in default patterns. Slice 2c built and tested: order edit path (hold, edit, approve again), part codes, master BOM, order BOM, planning dates, production order. Slice 2d-1 built and tested: payment status, Invoice Clearance (gate 2) with override log, Invoice Entry, their pages, and the addendum (Support books orders, proforma from an order, tax category). Slice 2d-2 built and tested: Dispatch Challan, dispatch serial register, e-invoice and e-way bill jobs through a GSP adapter (FAKE test provider), GSP credentials encrypted in Settings. Close-out: global search and Ctrl+K document search; every Phase 2 event checked |
| 3 | In progress. Slice 3a, stock foundation, built (branch `feat/phase3a-stock-foundation`): voucher types, locations, opening stock, append-only stock ledger with valuation, StockLedgerService, stock block and dispatch against real stock, Stock Statement |
| 4 to 6 | Not started |

## What is built

**API (`apps/api`).** Auth (login with company code, username and password, returning the user's branches and the company's years; refresh; logout; me), branch and financial year of every request (X-Branch, X-FY; checked against sys_user_branch and the company's years), Branch and Financial Year masters, Role Master (per-screen grid from the permission catalog, approval limits, hidden fields; the 12 seeded roles per company; Admin editable but keeps Role Master: Edit and Users: Edit; never zero active Admins), users, settings, audit log (write and list), masters (party, item, ledger; deactivate, never delete), Excel import (parties, items; dry run, clean rows only), numbering service (invoices one series per GSTIN, other documents per branch, both per financial year; refusing a closed year; gap-free under concurrent saves; {B} token; `OP` for orders; company patterns for invoices and gate passes; Number Series API: series own their pattern, padding and restart rule, fixed once a number is issued), WorkflowModule: approval rules API and ApprovalService (chain by document type, step and amount band; maker-checker; above the limit moves to the next step; audited; called by quotation, proforma, order, BOM and production order approvals). Sales (quotations, proformas, My work), Orders (order entry, clearance, planning, stock blocks, split, payment status, Invoice Clearance), Production (master BOM, order BOM, production orders), Dispatch (invoices, challans, serial register), Integrations (GSP adapter, e-invoice jobs) and Search (`GET /search`) modules. Migrations (the Phase 2 ones too, through `phase2d2_dispatch_einvoice`; the close-out adds none): `init`, `std_columns_and_perm_keys`, `auth_sessions`, `role_keys_and_catalog`, `standard_columns`, `branch_and_fy`, `invoice_series_per_gstin`, `phase1_masters`, `link_masters`, `gst_standard_slabs_and_hsn_rates`, `numbering_and_approval_rules`.

**Web (`apps/web`).** Phase 1 pages, plus Sales (quotations, proformas), Orders (Order Entry, Order Clearance, Order Stock Block, Production Planning), Production (BOMs, Order BOMs, Production Orders), Dispatch (Invoices, Dispatch Challans, Dispatch Serial Numbers, Pending IRN), Invoice Clearance, My work and Search; see Pages coverage below. Phase 1 pages: login, choose branch and year (skipped with one branch and a current year; Change link in the sidebar footer), home, branches, financial years, Role Master, users, settings, audit log, data import, party, item and ledger masters, Number Series and Approval Rules (with a "Who approves?" check). Admin pages are under `/admin/*`; old `/system/*` links redirect. Sidebar grouped by cluster (Accounts, Masters, System; 07 and 13), an icon per page; collapsed, it becomes a rail of icons with tooltips. Ctrl+K jumps to any page the user may open and to documents and masters found by number, party or code (Phase 2 close-out). Master lists have filters, saved filters and Export (with the Export right).

**Branding.** Product name I2I ERP System. Logo files are in `brand/` (source) and `apps/web/public/brand/` (served copies). Favicons, tab titles "<Page name> | I2I ERP System", a `<Logo>` component (full and mark) on the login page and in the sidebar header, a collapse toggle, and Space Grotesk (self-hosted, `@fontsource/space-grotesk`) for the wordmark and headings. Swagger title: I2I ERP System API.

**Access control.** The access token lives 15 minutes and carries identity only. AuthGuard reloads the user's active flag, roles and permissions from the database on every request, scoped by tenant, so deactivation, a removed role or a changed role is refused on the very next request. Refresh tokens are opaque, stored as hashes in `sys_user_device`, rotate on every use, and are revoked on sign-out, deactivation and password reset. The web app refreshes once on a 401 and signs out if that fails.

**Tests** (counts at the Phase 2 close-out, added up from each slice's recorded additions; CI prints the exact totals on every push).
- Unit: API about 246 (Jest; 163 after the demo seed, +46 slice 2d-1, +9 tax category, +20 slice 2d-2, +8 `phase2-events.spec`), web about 79 (vitest; 60, +1, +8, +6, +4 `search.test`). `npm test`.
- E2E: 39 files (Jest + Supertest; 325 cases at slice 2c; since then `invoices`, `dispatch-einvoice` (13), `support-role-migration` and `search` (8) were added and others extended), each run on its own database that is created, migrated and dropped (see below). Run three times in a row on 2026-12-09, all green. `npm run test:e2e` (needs `npm run db:up`). Covers tenant isolation for parties, items, ledgers, users, roles, audit log and settings; 401 and 403 on every route, found automatically from the app; hidden fields on read, write and audit; approval limits and maker-checker; per-request refusal after deactivation, role removal or permission change; refresh rotation and sign-out; seeded roles, Admin without bypass, locked Admin rights, any action includes View, never zero active Admins; 409 on a stale save for every editable resource; standard columns on every table, every foreign key indexed, enum checks, numeric types; numbering under 25 simultaneous saves, per FY and per company, company patterns and their rules; hidden fields on Excel import and on Admin; audit rolled back with the change; the list envelope on every list and the error shape for every status; branch and year masters (rules, 409, isolation); branch scope (login choices, no branch, refused branch or year, next-request effect, inactive branch); per-branch numbering and closed years; Admin grant of new permission keys (migration re-run, and every catalog key covered by a migration).
- Browser: 6 Playwright tests in `e2e/phase1.spec.ts`, one order from quotation to invoice across them (Phase 1 path; 2d-2: settings, one-click challan, serial number, DC number, one-click invoice, IRN generated, serial register, and the close-out step: order Executed, Ctrl+K jumps to the invoice by number, Search lists the party's quotation, proforma, order, production order, challan and invoice; 2d-1: Invoice Clearance stop, override with a reason shown in Audit Overrides, payment marked received, invoice for one of two pumps saved, submitted and issued from the INV series, order part executed; 2a: quotation submitted, approved from My work, accepted, proforma raised; 2b: draft order booked, approved, cleared, moved to planning; 2c: part code, master BOM, order BOM, production order approved and completed). `npm run test:ui` after `npm run build`; own database `erp_ui`, recreated per run; `PW_CHANNEL=msedge` uses the installed Edge) passes locally and runs in CI. The 32 older hand-run Edge checks are kept outside the repo.
- Build: `npm run build` passes. On Windows, `prisma generate` (first step of the API build, and of every migration) cannot replace the query-engine DLL while `npm run dev:api` is running: stop the dev API first.

**Known limitations.**
- AuthGuard does two small database reads per request (user with roles, tenant). Add a short cache only if load requires it.
- A refresh token reused after rotation is refused, but the session is not closed as stolen (no reuse detection yet).
- Tokens are kept in sessionStorage, per browser tab: a new tab needs a new sign-in.
- On a 409 the form offers a reload, which drops the user's unsaved edits.
- Role Master and the user form load roles with one page of 100; a company with more roles than that would need paging there.
- Approval rules and limits are tested on ApprovalService and through the approve endpoints of quotation, proforma, order, BOM and production order.
- No web unit tests yet for the sales, orders, production and My work pages (Invoice Entry, Invoice Clearance, challans and search have them). `invoice.cleared` and `invoice.issued` are raised with no listener yet, documented in 04 and checked by `phase2-events.spec` (Invoice Entry and challans read the release directly; Phase 4 posts the receivable, Phase 5 starts warranty).
- Number Series: a change of pattern in Settings starts new series only; a series already used keeps its own pattern (gap-free). The page lists only active branches.
- Not built yet from 13_UX_GUIDELINES: the 5-open-items strip, column chooser, group by, print, bulk approve, record timeline. Saved filters and export are built on master lists.
- The per-address sign-in limit is in memory per API instance and sees the proxy's address unless the API is told to trust the proxy (set when deploying behind one).

**E2E runs are isolated (fixed 2026-12-09).** The intermittent failure of a whole e2e suite (the sessions suite, once) had this cause: every run emptied one shared database, erp_e2e, at its start, so a run started while another was going wiped the first run's test data mid-suite. Reproduced by starting two runs 25 s apart; the first failed. The overlapping run was not found: erp-68 and erp-88, the sessions still open, had not run the suite, so it was probably a session that has since closed. Now each run creates its own database (`<base>_<UTC time>_<random>`), migrates it and drops it at the end; leftovers older than 6 h are dropped at the next start (`test/e2e-db.ts`, `test/run-isolation.e2e-spec.ts`).

**Local dev database** (invented data, not in the repo or the seed; safe to delete). Each tenant has one branch, HO, and every user works there (migration branch_and_fy). Tenants DEMO, TESTB and UI<hex> (browser checks); in DEMO, role Clerk, users clerk1 / clerk<digits>, parties SMOKE1 / SMK<digits>, items SMOKE-I1 / IMP<digits>A.

**Repository.** `origin` is github.com/SanjayP2210/I2I-System, branch `main`. `.env` is ignored and untracked; the only env file tracked is `.env.example`, which holds no secrets.

## Done: Phase 3 slice 3a, stock foundation (branch `feat/phase3a-stock-foundation`, 2026-12-11)

- **Data** (migration `20261218090000_phase3a_stock_foundation`): sys_voucher_type, sto_location_type, sto_location, sto_opening_stock (+ line), sto_stock_ledger with an append-only trigger (UPDATE, DELETE, TRUNCATE refused), checks and a reverse-once index; standard voucher and location types seeded for every company; new keys `sys.voucher_type.*`, `sto.location.*`, `sto.opening_stock.*` granted to Admin, and to the seeded Stores role where they fit (no approve or cancel). New series OS, ISP, IR, PR, AD. Setting `allowNegativeStock` (off).
- **API**: StockLedgerService (post, reverse, usable, balances, valuation FIFO or weighted average, allocate, dispatch), Opening Stock with Approval Rules, numbering and Excel import with dry run, Stock Statement with export and saved filters, voucher type and location masters. StockService now reads usable stock from the ledger. Challan and invoice issue post through their voucher type (DC, SI; SSI none) and are refused beyond usable stock (STOCK_NOT_AVAILABLE) unless negative stock is allowed; cancel reverses; the order's blocks are used up on dispatch.
- **Web**: Voucher Types, Location Types, Godown Locations (tree on the godown form), Opening Stock (list, form and record, import), Stock Statement; Stores sidebar group.
- **Tests**: API unit +17 (`stores/stock.spec`: valuation FIFO and weighted average, reversals, stock types, voucher data, posting and balances); e2e `stock.e2e-spec` (11: masters, maker-checker, stale rowVersion, append-only, stock block and dispatch against real stock, hidden purchase rate, import dry run, tenant isolation); the invoice and dispatch suites use `allowDispatchWithoutStock` (a godown per branch, negative stock allowed); web +4; Playwright step "Phase 3a" (opening stock posted by the second user, shown in the Stock Statement) before the dispatch steps, which now take the pumps from stock.
- **Decisions taken in the build** (no owner answer needed, change if wrong): stock is valued per item and branch; a stock statement row's value is its quantity times the item's valuation rate; a dispatch without a godown on the document takes usable stock from the branch's godowns and locations in code order; cancelling a challan does not restore the order's used-up blocks; opening stock is a go-live balance (no automatic year-end carry forward, balances run across years).
- **Not in 3a** (next slices): godown pick on challan and invoice, GRN, QC hold to fresh, issue and returns, stock journal (ADJ) screen, item ledger drill-down, valuation and ageing reports, the Swagger export (at the Phase 3 close-out).

## Done: Phase 2 close-out (branch `feat/phase2-closeout`, 2026-12-11)

1. "Done when" checked against the code, step by step (quotation to invoice, both gates, BOM, production, challan, serials, e-invoice): no part fails. Caveats outside the test: the GSP is the FAKE test provider; stock blocks read zero stock until Phase 3; the payment marker stands in for receipts until Phase 4.
2. Global search: `GET /search?q=&type=&limit=` (SearchModule; base access like My work, no new permission key, so no migration): quotations, proformas, orders, production orders, challans and invoices by number or party name or code; parties by code, name or GSTIN; items by code or name. Each type only with its `.view` key; documents in the request's branch and year (X-Branch, X-FY) and the Sales scope; list envelope; at least 2 characters; read-only, nothing audited. Web: `/search` (grouped results, query in the address bar) and Ctrl+K (pages, then 3 records per type, then "See all results"); header button and Home hint updated.
3. Events: `phase2-events.spec` reads the app's @OnEvent metadata and requires exactly the handlers listed in 04 (quotation.accepted: QuotationHandoff; order.confirmed and production.completed: InvoiceClearanceListener), unit-tests each handler (success, failure never thrown back, production complete only when no production order is open), and requires 04 to say "no listener yet" for invoice.cleared and invoice.issued. 04 rows corrected (order.confirmed no longer lists handlers that do not exist).
4. Playwright: the 2d-2 test ends with the close-out step (order Executed, Ctrl+K to the invoice, Search lists the party's documents with statuses).
5. Docs: `openapi.json` regenerated (193 paths), `MANUAL_TEST_GUIDE.md` (h9 to h16 challan, serials, e-invoice, Pending IRN; i6 to i9 search; t4), `DEMO_PHASE2.md` (new), 04, 07, 13, 14 (Phase 2 closed), this file.
6. Tests run locally: API and web type checks, `phase2-events.spec` (8), `search.e2e-spec` (8), web `search.test` and `lib.test` (21). Not run locally (CI runs them): the full suites and Playwright, including the new close-out step. `route-guards` lists `GET /search` as signed-in only.

## Done: Phase 2 slice 2d-2, Dispatch Challan, serials, e-invoice and e-way bill (branch `feat/phase2d2-dispatch-einvoice`, merged in PR #15, 2026-12-11)

1. Dispatch Challan (`dis_challan`, `dis_challan_line`): one click from a released order to a draft with everything left to dispatch; challans without an order (sample, returnable, repair return); DC number on the last approval (maker-checker, Approval Rules); reject and cancel with a reason; cancel refused while a live invoice is made from it; one click from an issued challan to its draft invoice. The setting `challanRequiredBeforeInvoice` (already in Settings) now blocks invoices without a challan at save, submit and issue. Challans and invoices of one order share one lock and the gate-2 check (`dispatch/order-gate.ts`). My work lists submitted challans.
2. Dispatch serial register (`dis_dispatch_serial`): serials per challan or invoice line, at most one per unit, never live twice for the same item (checked first, and a partial unique index); a challan's serials follow it to its invoice; cancel releases them. Register page `/dispatch/serials`.
3. E-invoice and e-way bill (IntegrationsModule): `GspAdapter` with FAKE and FAKE_FAIL test providers (refused in production); invoice approval queues a job in its transaction (`int_einvoice_log`), BullMQ runs it after the commit (`REDIS_URL`; in-process without Redis), retries with back-off up to `gsp.maxAttempts`, copies IRN, acknowledgement, signed QR and e-way bill; a failed job leaves the invoice issued and listed in Pending IRN, with Retry for `dis.einvoice.create` (new keys `dis.einvoice.view/create/cancel`, Admin grant by migration). Cancelling an issued invoice queues the IRN cancel within `gsp.irnCancelHours`.
4. Settings: GSP provider list, username, attempts, cancel window, on switch; GSP credentials saved AES-256-GCM encrypted (`GSP_CREDENTIALS_KEY`), never returned, logged or audited.
5. Dev and CI: Redis service in CI with `REDIS_URL` (compose already had Redis); `.env.example` has `REDIS_URL`, `GSP_CREDENTIALS_KEY`, `GSP_RETRY_DELAY_MS`; e2e runs use their own queue prefix and a throwaway key. Migration `phase2d2_dispatch_einvoice`. `docs/openapi.json` regenerated (192 paths).
6. Tests: API unit +20 (`integrations.spec`: encryption, adapter, credential redaction, job rules, queue; `challans.spec`: statuses, setting, serial rules, keys); web unit +6 (`challanForm.test`); e2e new `dispatch-einvoice` (13: one-click challan and invoice, DC number, maker-checker, reasons, setting on and off, stale rowVersion, serial uniqueness, register, release on cancel, credentials never exposed, job lifecycle with FAKE: success, IRN cancel, cancel window, FAKE_FAIL retries to FAILED, pending list, retry rights and rowVersion, B2C and GSP off, tenant isolation); Playwright: 2d-1 now invoices one of two pumps, new 2d-2 step (settings, one-click challan, serial, approval, one-click invoice, IRN shown, serial register). Locally: build, API and web type checks, the changed unit tests, the new e2e file with Redis (BullMQ) and without (in-process), and the invoice, settings, grants, route-guard and schema e2e files passed; Playwright not run locally (CI runs it).

CI fix (PR #15): a challan now counts what was already invoiced without a challan, so it never offers goods twice (e2e added). The order, BOM, order BOM, production order, challan and invoice pages now keep the saved record (its new rowVersion) before they refetch, so an action right after a save no longer gets a 409; that race made the Playwright path fail now and then. Playwright passed twice locally (Edge, Redis).

Known limits: no real GSP adapter yet (the interface and test provider are built; choose the GSP and add its adapter); stock does not leave on the challan until the Phase 3 ledger; a returnable challan has no return flow yet; the e-way bill is generated only with the IRN (no separate e-way bill for a challan); the serial register is per dispatch, not yet linked to production orders and warranty (`sto_serial`, Phase 3 and 5).

## Done: tax category on every sales document (branch `fix/tax-category-everywhere`, 2026-12-11)

- Shared `lineTax` / `lineTaxTotals` (`packages/shared/src/line-tax.ts`) used by quotations, proformas, orders (save, retotal, split, tax panel) and invoices; the screens' live totals use it too.
- Migration `tax_category_everywhere`: `tax_category` on quotation, proforma and order lines; `non_taxable_total` on their headers. Older lines stay TAXABLE until their document is saved again.
- Quotation, proforma and order pages show a Tax category column and the non-taxable value in the totals.
- Invoice Entry and Invoice Clearance logic moved to `invoiceForm.ts` and `invoiceClearanceRules.ts`, with web unit tests (8). API unit tests for the shared function (9). E2E: the same lines give the same totals on a quotation, proforma, order and invoice, within the state and across states.
- Next: slice 2d-2 (e-invoice, e-way bill, challan, serials).

## Done: Phase 2 slice 2d-1, Invoice Clearance and Invoice Entry (branch `feat/phase2d1-invoice`, 2026-12-11)

Second session (addendum and pages, migration `phase2d1_addendum`):
A. Owner's addendum, recorded as 01 #38 to #42 and resolved in 16: (a) Support (order_control) books and edits orders, Sales views them, approval by another user; seeded roles changed, and the migration applies it to existing companies' seeded Sales and Support roles only when never saved in Role Master (row_version 1). (b) Proforma from an order of an advance-payment customer, `POST /sales/proformas/from-order/:orderId`, same PRO numbering and approval (`sal_proforma.order_id`, quotation_id now optional, check one of the two). (c) The payment-received marker is the Invoice Clearance source until Phase 4 (recorded; tests added). (d) Tax category on `mst_hsn` with an override on `mst_item`; invoice lines keep it, non-Taxable lines get 0% GST, `dis_invoice.non_taxable_total` holds their value apart; shown on the HSN, Item and Invoice forms. Assumptions of 16 accepted for now (01 #42); later work added to 16: discount limits per role with approval, and which report the owners read weekly.
B. Web pages: `/orders/invoice-clearance` (list, record view, Release, Override with a reason, payment marker), `/dispatch/invoices` (list, form, record view: submit, approve and issue, reject and cancel with a reason, number and status), Audit page Overrides tab, sidebar entries (Orders: Invoice Clearance; new Dispatch group: Invoices); order record Raise proforma; proforma links its order. New `GET /dispatch/invoices/eligible` for the order picker.
C. Demo seed: Owner approves orders and invoices (Support books orders now, so it cannot approve them); Support releases at gate 2. Manual test guide (f) and (h) updated. The Playwright database gives both branches a sample GSTIN.
D. Tests: API unit +5 (`invoices.spec` addendum: tax category, non-taxable totals, proforma from order, payment marker, Support rights), `catalog.spec` role rights; e2e: Support books, Sales view only (`orders`), proforma from order (`sales-docs`), tax category and payment marker and eligible orders (`invoices`), the migration's role update (`support-role-migration`, new); web unit +1 (sidebar); Playwright +1 (2d-1 path). Locally: shared build, API and web type checks, API unit (dispatch, roles, sales, orders, demo), web unit (61) and the changed e2e files passed; Playwright not run locally (CI runs it). `docs/openapi.json` regenerated (176 paths).

First session (API, migration `phase2d1_invoice`, tests):
1. Payment status on the order (`payment_status` PENDING, RECEIVED, CREDIT_OK; who, when, remarks), set by `PUT /orders/:id/payment-status` with the new key `ord.payment_status.edit`. **Until Phase 4 brings receipts, Invoice Clearance takes payment status from this field** (noted in 04).
2. Invoice Clearance (gate 2): `ord_invoice_clearance`, one request per order, opened by `order.confirmed` (orders cleared earlier: by the migration); `production.completed` marks production complete once no production order of the order is open. Release (`ord.invoice_clearance.approve`, another user than the order's maker) is a hard stop: advance client paid (RECEIVED), credit client's terms met (CREDIT_OK or RECEIVED), none for free-replacement orders; the order authorised or part executed and cleared at gate 1. Override (`ord.invoice_clearance.override`, Admin) passes the payment stop with a reason, written to `sys_override_log`, audited OVERRIDE, listed by `GET /audit/overrides`. Both raise `invoice.cleared` after the commit; a re-authorised order needs the release again.
3. Invoice Entry (`dis_invoice`, `dis_invoice_line`, DispatchModule): GST Tax, GST OGS, GST Service and Free Replacement invoices from a released order; lines within the quantity left; GST rate on the invoice date; CGST and SGST or IGST by the bill-to party's state against the branch's; totals with round-off to the rupee (new setting `invoiceRoundOff`, on by default); ship-to and transporter fields. Draft, submit, approve (ApprovalService, maker-checker, Approval Rules), reject and cancel with a reason. Numbered on the last approval from the GSTIN's INV, SINV or FOC series (no branch code, 16 characters at most), so drafts leave no gaps. Order A to PE on the first invoice, PE to E when all is invoiced (allowed transitions only, audited); `invoice.issued` after the commit. Branch, year and Sales scope, rowVersion, approved masters only, tenant isolation as before; an invoiced order can no longer be edited. My work lists submitted invoices.
4. New permission keys `ord.payment_status.view`, `.edit`: granted to every Admin role (and the seeded Accounts role) by the migration; the every-key test covers them.
5. Tests: API unit +41 (`dispatch/invoices.spec`: tax totals, rounding, clearance rules, invoice types, statuses, order transitions, keys); e2e new `invoices` (clearance request, hard stop, payment status rights, maker-checker, credit client, override and override log, GST rate by date, IGST, round-off, quantity and type checks, stale rowVersion, A to PE to E, reject and cancel reasons, per-GSTIN numbering across two branches on one GSTIN and a third on another, My work, tenant isolation, branch and Sales scope). `docs/openapi.json` regenerated (174 paths). Locally: shared build, API type check, the e2e file type check and the unit tests passed; the e2e suite was not run locally (Docker Desktop was not running): CI runs it.

Known limits: an issued invoice of an executed order is reversed only by a credit note (Phase 4). E-invoice, e-way bill, challan and dispatch serials are slice 2d-2.

Known limits (addendum): the tax category is applied on invoices only; quotations, proformas and orders still show GST at the HSN rate for a non-Taxable item (their totals can differ from the invoice's). The GSTR-1 and GSTR-3B mapping of the categories is open (16). No print of the invoice yet; no web unit tests for the new pages (Playwright covers the path).

Next: review and merge this branch; then slice 2d-2 (e-invoice and e-way bill GSP jobs, Dispatch Challan, dispatch serials).

## Done: manual test guide and demo seed (branch `feat/manual-test-guide`, 2026-12-10)

1. `npm run seed:demo` (`apps/api/prisma/seed-demo.ts`, data in `apps/api/src/demo/demo-data.ts`): company DMO with invented data (3 branches, two on one GSTIN; the current year; 13 users, one per role plus sales2 reporting to sales1; 6 customers, 3 vendors; 20 items with units, HSN and GST; payment terms, godowns, machines, ledgers; hidden fields; approval limits and rules; number series) and a second company DMO2 for isolation checks. Master BOMs are loaded only when the slice 2c tables exist. Password from `DEMO_PASSWORD`, printed to the console only. Safe to run twice (checked on a scratch database, with and without the 2c migration).
2. `docs/MANUAL_TEST_GUIDE.md`: the full flow step by step (user, route, input, expected result, build state) with a Pass/Fail checklist.
3. Tests: unit `demo-data.spec` (9: one user per role, GSTINs and states, catalog keys, hideable fields, bands, financial year).

Next: Invoice Clearance (slice 2d); then update the guide's (h) steps.

## Done: Phase 2 slice 2c (merged in PR #9, 2026-12-10)

1. Order edit path: an authorised order is held, edited and approved again. The edit is a new revision (snapshot kept), voids its authorisation, clearance and planning, and it waits (still held) for another user's approval, which moves it H to A; the hold and both authorisations are audited with their revision. Refused once the order has a production order (`PRODUCTION_STARTED`).
2. Part codes: Design creates them in Item Master before the BOM. A new item saved without a code gets one from the company setting `partCodePattern` (Settings; default `{G}{T}{YY}{N:4}`: item group, item type, year, serial; also {YYYY}, {MM}), the next serial after the highest used with that prefix (advisory lock). Item fields item_group, item_type, source (Mfg Inhouse, Mfg Outsource, Bought Out). **The rule is a proposal to be confirmed with Design** (legacy codes look like 03TP + yymmddnn).
3. Master BOM `/production/boms` (`prd_bom`, `prd_bom_line`, migration `phase2c_bom_production`): one per product model, lines with item, quantity per unit, unit, scrap %; approved, active items only; draft, submit, approve through ApprovalService and Approval Rules (doc type prd.bom, maker-checker), reject with a reason, revise (revision + 1, the authorised version kept). Only Design (prd.bom.create, edit) creates or revises it.
4. Order BOM `/production/order-boms` (`prd_order_bom`, `_line`): made when an order is authorised, in the same transaction, from the authorised master BOMs of its products (lines per unit, master revision kept); empty for a fully custom machine. Design adds, removes or changes lines for that order only; masters are never written. Copy from master later for a master approved after the order. BOM status on the order list and record and on the Order BOMs list: red (no BOM), amber (some products), green.
5. Planning: dates (design, purchase, production start and end) on the order, `PUT /orders/:id/plan-dates`; board `/orders/planning`.
6. Production order `/production/orders` (`prd_order`, `prd_order_progress`): from a cleared order in planning, per product, within the quantity still to produce and only with order BOM lines; number `{T}/{B}/PROD/{N:5}/{FY}` (unused PROD series moved to the new default by the migration); its own approval (doc type prd.order, amount = quantity x order rate); progress entries: the first moves the order A to PE, the last completes it (CL) and raises `production.completed`; cancel with a reason before anything is made; progress waits while the order is held.
7. My work lists submitted BOMs and production orders. Every change audited; refused status changes logged; rowVersion on every save and action; hidden cost_price strips BOM costs; Order Entry's scope (branch, year, Sales' own parties) applies to order BOMs and production orders.
8. New permission keys `prd.order_bom.view/edit/export/print`, granted to every Admin role (and the seeded Design role) by the migration; the every-key test passes.
9. Tests: API unit 154 (new `production.spec`: BOM status and lines, copy, BOM status indicator, order BOM edit rules, gate, progress, planning dates, part codes, keys), web 60, e2e 325 (new `production`: edit path, part codes, master BOM, Approval Rules, revision, order BOM copy and edit with the master unchanged, custom machine, copy from master, clearance and planning gate, PROD number, maker-checker, progress to PE and production.completed, stale rowVersion, tenant isolation, branch and Sales scope, hidden cost), Playwright: new Phase 2c step. `docs/openapi.json` regenerated (161 paths).

Known limits: the Playwright path passes in CI (run 48587542748); it was not run locally (Docker Desktop had stopped). The first CI run failed because the Item form label "Code" had been renamed; it is kept. A master BOM under revision is not copied to new orders until it is approved again (the earlier authorised revision is kept only as history). Order BOM lines are per product item, not per order line. Production order types Sub Production and Production Stock, material availability (needs the Phase 3 stock ledger), sub-BOMs and BOM import are not built.

Next: Invoice Clearance (slice 2d).

## Done: Phase 2 slice 2b (branch `feat/phase2b-order-entry`, 2026-12-10)

1. Numbering: default patterns of quotation, proforma and order carry the branch code: `{T}/{B}/QT/{N:5}/{FY}`, `{T}/{B}/PRO/{N:4}/{FY}`, `{T}/{B}/OP/{N:5}/{FY}`. Invoices never carry `{B}`. Series already in use keep their own pattern.
2. Order Entry (`ord_order`, `ord_order_line`, migration `phase2b_orders`): header, 14 order types, invoice-to party and addresses, customer PO and delivery date (required to book), payment term with advance % and credit days (default from the term), 30 business term types, lines with the GST rate in force on the order date, tax panel from the lines, totals; approved masters only; hidden cost price and margin; Sales scope, branch and year scope as in 2a. Direct entry is booked at once (B, waiting for approval); `quotation.accepted` makes a draft order (book it after entering the PO). Approval through ApprovalService (maker-checker, limits, Approval Rules); My work lists orders. Hold and cancel need a reason; every change audited; refused changes audited STATUS_REFUSED. A change to a booked order is a revision (snapshot kept, approval again); an authorised order cannot be changed (A to B is not an allowed transition).
3. Split: moves line quantities to a linked child numbered `<parent>-n`, same customer, PO, terms and approval; only before clearance; blocks on moved lines released.
4. Order Clearance (gate 1): order control (another user than the maker) confirms payment terms and the advance (received must cover the order advance) and records the confirmed amount, who and when; raises `order.confirmed`. `plan` (move to planning) is refused until cleared.
5. Order Stock Block (`ord_stock_block`): per line, within what the line still needs and the stock free in the branch; released on hold, cancel, split or by hand with a reason. **StockService returns zero on-hand stock until the Phase 3 ledger exists** (noted in 04), so blocks cannot be made in production yet.
6. Web: `/orders` (list, form, record view with actions, clearance, stock block, split, revision history), `/orders/clearance`, `/orders/stock-block`; sidebar group Orders.
7. No new permission keys (ord.order, ord.clearance, ord.stock_block, ord.plan were in the catalog and granted to Admin); the every-key test passes.
8. Tests: API unit 131 (new `orders.spec`: transitions, totals, tax panel, clearance, split), web 60, e2e 306 (new `orders`: numbering, rate by date, masters, hidden cost, maker-checker and limits, transitions and refusal log, revisions, stale rowVersion, hand-off, clearance gate and event, stock block and release, split, tenant isolation, branch and Sales scope), Playwright 3 (new Phase 2b step). `docs/openapi.json` regenerated.

Known limits: the status "OP for imported legacy" in the request is the code `OB` in packages/shared (OP is the number prefix); D (deactivated) and PE/E have no action yet (production and invoicing set them later); order by / order by 2 are API fields, the form defaults the owner to the user; one clearance per order (no Confirm No history yet).

Next: push, CI, PR review; then BOM, Planning and Production Order.

## Done: Phase 2 slice 2a (branch `feat/phase2a-quotation`, 2026-12-10)

1. Quotation (`sal_quotation`, `sal_quotation_line`) and proforma (`sal_proforma`, `sal_proforma_line`), migration `phase2a_quotation`. `SalesDocsService` for both: branch and year from X-Branch and X-FY; numbers from the QT and PRO series in the save's transaction (unique per branch, since series run per branch); only approved, active party and items (`MasterApprovalService.assertUsable`); a customer with a state and a branch with a state (CGST and SGST in the same state, else IGST); unit, HSN and the GST rate in force on the document date per line; totals from `docTotals` in packages/shared (SGST takes the odd paisa); cost price (hideable `cost_price`, default the item's purchase rate) and margin (hideable `margin`) stripped for roles that hide them.
2. Statuses DR, SB, AU, RJ, CL, CN (`salesActionRefusal` in packages/shared): submit, approve through ApprovalService (maker cannot approve, limits, Approval Rules steps), reject (another user, reason), cancel (reason), close, accept (quotation.accepted event after the commit), revise (revision + 1, same number, back to draft, snapshot kept). Every action takes rowVersion (409 when stale) and is audited.
3. Proforma from an accepted quotation (`POST /sales/proformas/from-quotation/:id`), own approval.
4. Sales scope: `sys_user.reports_to_id` (User form "Reports to"; loops refused), `sys_role.own_parties_only` (Role Master checkbox; on for the seeded Sales role), `mst_party.marketing_user_id` (Party form). Applied to parties (list, read, edit, export, new party defaults to the Sales user) and to quotation and proforma lists and reads.
5. My work `/my-work`: what waits for this user to approve, grouped by type, with age.
6. No new permission keys (sal.quotation.*, sal.proforma.* were already in the catalog and granted to Admin); the every-key test passes. My work is signed-in only (route-guard allowlist).
7. Tests: unit `sales.spec` (totals, rounding, status rules), e2e `sales-docs` (19: numbering, rate by date, IGST, approved masters only, hidden cost, maker-checker, limit, reasons, 409, revise and accept event, proforma, tenant isolation, branch scope, Sales scope, reporting loop, My work), Playwright Phase 2a step. `docs/openapi.json` regenerated (124 paths).

Known limits: the item picker preview uses today's GST rate (the saved figures use the date's rate); a party approver is not limited by Sales scope (Sales roles hold no approve right by default); PDF print comes later.

## Done: Phase 1 close-out (branch `feat/phase1-closeout`, 2026-12-10)

1. Ledger import: `POST /import/ledgers` (code, name, group, openingbalance), dry run, clean rows only, duplicates per company, hidden `opening_balance` (new hideable field) dropped, submitted when master approval is on, audited IMPORT. Data Import offers Ledgers.
2. Pending Approvals: menu and route open for anyone with Approve on parties, items or ledgers (`can()` takes a list: any one); the page shows only the lists they may approve.
3. Password policy (packages/shared `password-policy`): company minimum (setting passwordMinLength, 8 to 64), not containing the username, not a common password; on user create, reset and own change (400 WEAK_PASSWORD). Sign-in limits: settings loginMaxFailures (default 5) and loginLockMinutes (default 15) lock a username (columns `failed_logins`, `locked_until`), refused with 429 TOO_MANY_ATTEMPTS and a message saying how long to wait, audited once as LOGIN_LOCKED; a successful sign-in or an admin password reset clears it; failures per client address limited too (env LOGIN_IP_MAX_FAILURES, LOGIN_IP_WINDOW_MINUTES).
4. Sidebar grouped by cluster: Accounts (ledger, currency, payment terms), Masters, System, in the order of 07 and 13 (`CLUSTERS`).
5. Saved filters (table `sys_saved_filter`, per user and list) and Export to .xlsx (the list's `.export` key; hidden-field columns dropped; audited EXPORT; at most 10,000 rows) on party, item, ledger and every reference master list; filters isActive, party type, ledger group, approval status.
6. Phase-end checks: Playwright path `e2e/phase1.spec.ts` (in CI), `docs/openapi.json` (`npm run docs:openapi`; e2e test keeps it current), demo guide `docs/DEMO_PHASE1.md`.

No new permission keys (export uses the existing Export keys, saved filters the View keys; the every-key Admin test still passes). Migration `phase1_closeout`. Tests: API unit 98, web 57, e2e 271 (new `phase1-closeout`, 23 tests), Playwright 1; all green on 2026-12-10.

## Done: Phase 1 gaps 4 and 5 (merged in PR #5)

Part 1, Registered Devices (done 2026-12-10): `sys_device`, `sys_user_device.device_id`, migration `registered_devices`; setting `deviceApprovalRequired` (off by default); held sign-in (`DEVICE_PENDING`) with Admins and a company's first sign-in exempt; the guard refuses a blocked device on its next request; page `/admin/devices`, own devices on `/profile`; keys `sys.device.*` granted to Admin. Tests: unit `devices.spec`, e2e `devices` (held and approved, blocked refusal, refresh refused, own-device block refused, 409, isolation, audit).

Part 2, master approval (done 2026-12-10): `approval_status`, `entered_by`, `approved_by`, `approved_at`, `reject_reason` on mst_party, mst_item, mst_ledger (migration `master_approval`; existing rows approved); setting `masterApprovalRequired` (off by default); saves and imports submitted (or kept as draft); approve through ApprovalService (maker-checker, Approval Rules) and reject with a reason, both audited; `?usable=true` and `MasterApprovalService.assertUsable` for documents; status on lists and forms, Pending Approvals page `/masters/approvals`. No new permission keys (the master Approve keys already exist). Tests: unit `master-approval.spec`, e2e `master-approval` (off by default, submitted, maker refused, approve, resubmit on change, reject reason, draft, Approval Rules step role, 409, isolation).

Tests now: API unit 88, web 50, e2e 248, all green on 2026-12-10.

Known limit fixed at the close-out: Pending Approvals now opens for any approver of parties, items or ledgers.

## Done: Phase 1 gap 3, Number Series and Approval Rules (merged in PR #4)

Done (2026-12-10):
- Number Series page `/admin/numbering`: every series of a year per branch, invoices per GSTIN (branches on it listed); pattern with `{N}`, padding, restart rule (every year, or carry on), first number while unused; live preview of the next number. A series that has issued a number refuses a new pattern, padding or next number (`SERIES_IN_USE`, checked again inside the update so a number issued meanwhile is not re-patterned). New columns `start_no`, `restart_rule`.
- Approval Rules page `/admin/approvals`: rules by document type, step and amount band, approver role (must hold the approve right; bands of a step must not overlap); "Who approves?" check. `ApprovalService.approve` decides APPROVED or NEXT_STEP and audits it; refusals audited as APPROVE_REFUSED.
- Keys `sys.numbering.*` and `sys.approval_rule.*` (view, create, edit) granted to every Admin role by migration `numbering_and_approval_rules`.
- Tests: API unit 75 (12 approval rules, numbering helpers), web 48, e2e 232 (new: number-series, approval-rules: isolation, 409, gap-free lock, per-GSTIN, carry-on, audit).

Next: push, CI, PR review. Then device approval; ledger import; maker-checker on masters.

## Done: Phase 1 gap 2, the remaining masters (merged in PR #2 and #3)

Done and committed:
- Masters with API, pages, audit, rowVersion and tenant isolation: Geography (country, state with GST state code, city), Currency, Payment Terms, UOM, GST Rates (CGST, SGST, IGST from the total), HSN and SAC codes, Godowns (per branch; the location tree comes later as sto_location), Machines. Routes under `/masters/...`; Geography at `/masters/geography/{states,cities,countries}`. Permissions mst.geography, currency, payment_term, uom, tax, hsn, godown, machine; the migration grants them to every Admin role and gives seeded roles view-only rights on the masters their forms pick from.
- Standard data per company: India's 37 states and UTs with GST codes, 8 currencies (no exchange rates), 18 GST units (UQC), GST slabs 0, 0.25, 3, 5, 18, 40 (12 and 28 kept inactive, retired 22 September 2025). Migrations `phase1_masters`, `link_masters`.
- Links: item to unit (required) and HSN code (its GST rate is the code's); party to city, state and payment terms (city and GSTIN must agree with the state); branch state from the state master. Existing data moved by the migration (tested on a copy of the dev database).
- Import: parties, items, cities and HSN codes, by code or name. Profile page `/profile` with own password change (`POST /auth/password`, other sessions signed out).
- Tests: API unit 60, web 48, e2e 203 (each master: CRUD, 409, duplicate, validation, isolation, audit; links; imports; profile).

Next (fresh session):
1. Done: docs 03, 07, 14 and the Pages coverage table updated for the masters and Profile.
2. Push `feat/phase1-masters`, check CI, open its PR (base `feat/branch-and-fy` until that is merged).
3. Done: the one-time master-links failure (2026-12-09). Cause: `PrismaService` never disconnected, so `app.close()` left each suite's connection pool open; in one e2e run (one Jest worker) connections climbed from 7 to about 56, and with a second run or the dev API on the same Postgres (max_connections 100) a suite's setup was refused a connection. Measured with a probe per suite; the original log was lost. Fix: `onModuleDestroy` disconnects; test in run-isolation (fails without the fix: 5 connections left vs 1). The master-links setup now fails with the response instead of 11 unrelated failures. Afterwards master-links passed 10 of 10 runs; full e2e 203 passed.
4. Done (2026-12-10): GST slabs confirmed with corrections (01 #37). Standard slabs flagged is_standard and locked for companies except Active (12% and 28% reactivatable); companies add their own slabs; dated HSN rates (mst_hsn_rate, migration gst_standard_slabs_and_hsn_rates) with the rate on a date at `GET /masters/hsn/:id/rate?on=`; imports date their rates too. Web: locked slab fields, "Rate applies from" and rate history on HSN codes. Tests: gst-slabs e2e (15), web (2); full run API unit 60, web 50, e2e 218. Phase 2: tax category (nil, exempt, non-GST, zero-rated) on the item or HSN code.

## Known issues from the code review (checked against the code on 2026-12-08)

| # | Issue | State in the code | Remaining fix | Test |
|---|---|---|---|---|
| 1 | Role ids on user create or edit not checked against the tenant | Fixed (`UsersService.rolesInTenant`) | None | e2e `tenant-isolation`: tenant A cannot give its users tenant B's roles, on create or edit |
| 2 | Hidden fields leak | **Fixed** (commit 3): the item import no longer writes a hidden purchase rate; `HiddenFieldsInterceptor` removes hidden fields from every request body and response, nested ones included | None | e2e `hidden-fields` (import by a role that hides the rate stores 0; Admin role hidden fields apply); unit `common.spec` (nested strip, Decimal and Date kept) |
| 3 | rowVersion never checked; ledger lacks it | **Fixed** (commit 2): every edit, Settings included, checks `rowVersion` | None | e2e `optimistic-locking`: a stale save gets 409 and leaves the row unchanged, for party, item, ledger, user, role and settings |
| 4 | Missing standard columns | **Fixed** (commit 2, migration `standard_columns`) | None | e2e `schema`: every table has the standard columns, every foreign key is indexed (reads the database catalog, so a new table that breaks them fails) |
| 5 | Permissions in the JWT | Fixed: identity-only token, permissions read per request | None | e2e `sessions`: refusal on the next request after deactivation, role removal or permission change |
| 6 | Phase 0 build; confirm CI | **Fixed** (commit 3): `.github/workflows/ci.yml` installs, builds, runs unit tests and e2e tests on a Postgres 16 service | Confirm the first run once the branch is pushed | The workflow runs the same commands that pass locally |
| 7 | Orders under `sal` | **Fixed** (commit 1): orders under `ord`, invoice `dis.invoice`, sales return `ser.sales_return`, singular `sys` resources; stored role rights migrated (`role_keys_and_catalog`) | None | Unit `roles/catalog.spec.ts`; e2e `roles-and-admins` refuses old keys |
| 8 | New orders `OP`, `OB` only a legacy status | **Fixed** (commit 2): series `OP`; order and document status codes and transitions in `packages/shared/src/statuses.ts` | None | Unit `numbering.spec`, `statuses.spec`; e2e `numbering` (OP numbers, OB refused as a series) |
| 9 | Phase 1 gaps in 14_BUILD_PLAN | **Closed** (2026-12-10): every gap in 14 "Phase 1 gaps" is built and tested; the last ones (ledger import, approvals menu for every master approver, password policy, sign-in limits, sidebar clusters, saved filters and export) at the Phase 1 close-out | None | e2e `phase1-closeout`, Playwright `e2e/phase1.spec.ts` |

## Code compared with the docs (2026-12-08)

Plan column: **Fix** = with the known issues; **Gap** = part of known issue 9; **Phase n** = when that phase starts; **Doc** = the doc is out of date or inconsistent.

**Permission keys**
| # | Docs | Code | Plan |
|---|---|---|---|
| K1 | Invoice belongs to DispatchModule: `dis.invoice` (table `dis_invoice`) | `acc.invoice` | **Done** (commit 1) |
| K2 | Sales return belongs to ServiceModule: `ser` (table `ser_sales_return`) | `dis.return` | **Done** (commit 1): `ser.sales_return` |
| K3 | Resources are singular, e.g. `sys.role.edit` | `sys.roles`, `sys.users`, `sys.settings` | **Done** (commit 1) |
| K4 | Orders under `ord` | `ord.order` (moved by migration `std_columns_and_perm_keys`) | **Done**: doc 05 updated |
| K5 | Actions view, create, edit, approve, export, print, cancel, plus `override` on invoice clearance; 05 Phase 1 notes add Delete | view, create, edit, delete, approve, export, print, for every resource | **Done** (commit 1): each screen lists its own actions; documents have cancel; override only on invoice clearance |
| K6 | Modules pur, sto, qc, prd, exp, rpt and the Phase 1 masters | Not in the catalog | **Done** (commit 1) for all 13 groups; Phase 1 masters are added with their pages (Gap) |

**Roles**
| # | Docs | Code | Plan |
|---|---|---|---|
| R1 | 12 role keys seeded for every tenant | Seed and tests create one role named "Admin"; `sys_role` has no key column | **Done** (commit 1): `key` column; `provisionTenantRoles`; existing companies migrated |
| R2 | Admin is the role key `admin` | Admin = role named "Admin" with `is_system` | **Done** (commit 1) |
| R3 | Admin sets each role's rights in Role Master | Every system role is locked | **Done** (commit 1): every role editable; Admin keeps `sys.role.edit` and `sys.user.edit`; seeded roles cannot be deleted |
| R4 | At least two Admin users (10, unconfirmed proposal) | Only self-deactivation is blocked | **Done** (commit 1): owner decided "never zero active Admins"; enforced in the same transaction |
| R5 | Role change applies on the next request (02 rule 6, 10 decisions) | Same | **Done**: 08, 10 and the Users page now say "next request" |
| R6 | Branch scope (`sys_user_branch`); Sales sees only its own parties | Not built | **Done** for branch scope (`feat/branch-and-fy`); Sales' own-party scope: Gap |

**Phases**
| # | Docs | Code | Plan |
|---|---|---|---|
| P1 | Phase 1 now includes every master, devices, numbering and approval rules pages, and masters approval | The old status said "Phase 1 built" against the old plan | This file now says partly built |
| P2 | Phase 2 now includes BOM, production order, invoice clearance, invoice with GSP, challan, serials; vendor bill in 4; sales return in 5 | Nothing built for 2 to 6 | None |
| P3 | 16 "Build order" table puts BOM in Phase 1 | 14 puts it in Phase 2 | **Done**: 16 marks its table superseded |
| P4 | 07 has no Settings or Data Import page | Both exist | **Done**: Settings and Data Import added to 07 |
| P5 | Each phase ends with a Playwright path and a Swagger export | Browser checks by hand outside the repo; no export | Gap |
| P6 | Phase 0 includes CI | None | Fix (known issue 6) |

**Standard columns and tables**
| # | Docs | Code | Plan |
|---|---|---|---|
| C1 | Every table: id, tenant_id, created_at, created_by, updated_at, updated_by, row_version, is_active | Missing: `sys_user_role` (id, tenant_id and all the rest), `sys_role_permission` and `sys_role_hidden_field` (all but id and tenant_id), `is_active` on `sys_fy`, `sys_number_series`, `sys_user_device`; `sys_audit_log` has no update columns and no `reason` | **Done** (commit 2). Only `sys_tenant` has no tenant_id (it is the tenant) |
| C2 | Money numeric(18,2), rates numeric(18,4) | numeric(15,2) for money and item rates | **Done** (commit 2); GST rate stays numeric(5,2) as a percentage |
| C3 | Enumerations: text with a check constraint, values in `packages/shared` | Party type and ledger group live only in the API DTOs | **Done** (commit 2): values in `packages/shared`, check constraints in the database |
| C4 | `sys_financial_year` (is_open), `sys_device` (device approval), `sys_setting`, `acc_ledger`, hidden fields as JSON on `sys_role_permission`, `amount_limit`, `sys_permission` table | `sys_fy` (is_current), `sys_user_device` (sessions), settings JSON on `sys_tenant`, `mst_ledger`, `sys_role_hidden_field`, `approval_limit` (decision 7), catalog in `packages/shared` | **Done**: 03 updated; table names kept (01_DECISIONS #28) |
| C5 | Party, item and user columns in 03 (roles, addresses, contacts, category, region, industry, payment term, marketing user; item group, source, UOM and HSN masters, serial flag; user reporting head, mobile, department) | Thin versions | Gap |
| C6 | Number series unique per tenant, branch, type and FY | No branch; FY as a code | **Done**: series per branch and year (`feat/branch-and-fy`) |

**rowVersion**
| # | Docs | Code | Plan |
|---|---|---|---|
| V1 | Every edit sends `rowVersion`; 409 if changed | Settings save does not | **Done** (commit 2) |
| V2 | Tested | Unit test of the helper only | **Done** (commit 2): `test/optimistic-locking.e2e-spec.ts` |
| V3 | 04: PATCH with `row_version`; 02: `rowVersion` | PUT with `rowVersion` | Keep `rowVersion` (02 rule 3); PATCH with the API conventions (X3) |

**Order number and status (OB vs OP)**
| # | Docs | Code | Plan |
|---|---|---|---|
| N1 | New orders `{T}/OP/nnnnn/{FY}` | Default series `OB` | **Done** (commit 2) |
| N2 | Order status codes B, A, H, PE, E, F, X, D, OB with allowed transitions | Not in the code | **Done** (commit 2): `packages/shared/src/statuses.ts` |
| N3 | 08 Order Entry says `{T}/OB`; schema comment "QT, PRO, OB" | **Done**: 08 and the schema comment fixed |
| N4 | PO `{T}/G/POI/{FY}/nnnn`, repair job card `{T}/RJC/...`; invoice and gate pass series written as `REG/...`, `RES/...`, `REFOC/...`, `REG/RGP/...` | No POI or RJC; no invoice or gate pass series | **Done** (commit 2): POI and RJC; invoice and gate-pass patterns are company settings with neutral defaults |

**Other**
| # | Docs | Code | Plan |
|---|---|---|---|
| X1 | Hidden fields removed by a server filter on every response | Per service; Excel item import writes the hidden purchase rate | **Done** (commit 3) |
| X2 | Audit written for every change in the same transaction | Written after the change commits; a failed audit write leaves an unaudited change | **Done** (commit 3): `AuditService.log(entry, tx)` in every change; e2e `audit-atomicity` |
| X3 | API: list returns items, total, page, summary; `page_size`, `sort`, `date_from`, `date_to`; `GET /me`; PATCH; errors with code, message, field errors, correlation id; X-Branch and X-FY headers; `/admin/roles/:id/permissions` | rows and total; `pageSize`; `/auth/me`; PUT; Nest's default error body; no headers; `PUT /roles/:id` | **Done** (commit 3): envelope `{ items, total, page, pageSize }` and error shape; kept `pageSize`, `/auth/me`, PUT (01_DECISIONS #33); 04 updated. X-Branch and X-FY: Gap |
| X4 | Web routes `/admin/users`, `/admin/roles`, `/admin/audit`; `/profile`, `/my-work`, `/search` | `/system/...`; the other three missing | **Done** (commit 1) for the admin pages; `/profile`, `/my-work`, `/search`: Gap and Phase 2 |
| X5 | Branch and FY chosen at login; device approval | Company, username, password | **Done** for branch and FY (`feat/branch-and-fy`); device approval: Gap |
| X6 | Modules under `src/modules/<name>/`, NumberingModule, TenantModule | `src/<name>/<name>.module.ts`; numbering is a bare provider | **Done**: 04 keeps `src/<name>/`; NumberingModule with the Number Series page (**Done**) |
| X7 | Masters go through maker-checker ("created, approved and imported") | Masters save directly | **Done**: company setting masterApprovalRequired (feat/phase1-devices-master-approval) |
| X8 | Sidebar by cluster (Ledger Master under Accounts), open-items strip, saved filters, column chooser, export, timeline | Masters and System groups; none of the rest | Phase 2 list and record components |
| X9 | Password policy, rate limits | None; no refresh-token reuse detection | Before the first client |
| X10 | Redis and BullMQ for jobs | In docker compose, still unused (2026-12-11) | Phase 2 (GSP jobs, slice 2g) |
| X11 | | `CLAUDE.md`, `README.md` and three code comments point at the old doc names | **Done**: `CLAUDE.md`, `README.md` and the code comments point at the numbered docs |

## Pages coverage

Every page in `07_PAGES_AND_ROUTES.md`, with its phase. **Built**: the page covers its phase scope in 08 and 03. **Partly built**: the page exists but documented parts are missing (listed). **Not started**: no page.

Totals (75 distinct pages with Order BOMs, added in 2c; Home `/` not counted): built 33, partly built 8, not started 34. Every Phase 2 page is built except My work and Order Stock Block (partly: see their rows). Home `/` is built (Home.tsx) and is now listed in 07. Old `/system/*` links redirect to `/admin/*`.

| Cluster | Page | Route (07) | Phase | Status | What exists, what is missing |
|---|---|---|---|---|---|
| Shell | Login | /login | 1 | Built | Company code, username, password, refresh tokens; a user without a branch cannot sign in; device approval (Registered Devices); password policy; sign-in lock after the company's limit of failures (429 with a clear message, audited LOGIN_LOCKED) and a limit per client address |
| Shell | Choose branch and year | /context | 1 | Built | After sign-in (skipped with one branch and a current year) and from the sidebar; sent as X-Branch and X-FY |
| Shell | My work | /my-work | 2 | Partly built | Submitted quotations, proformas, orders, BOMs, production orders, challans, invoices and masters this user may approve now (ApprovalService rules), grouped by type, oldest first, with age; link at the top of the sidebar. Missing: QC, hard stops, ageing escalation, the home-page summary |
| Shell | Global search results | /search | 2 | Built | Phase 2 close-out: documents (quotation, proforma, order, production order, challan, invoice) by number or party, parties by code, name or GSTIN, items by code or name; each type only with its view right; documents in the chosen branch and year and the Sales scope; grouped by type with status and a link. Ctrl+K shows pages, then 3 records per type, then "See all results". Missing: other phases' documents as they are built, search by serial number (use the serial register) |
| Shell | Profile and password | /profile | 1 | Built | Own name, username, email, branches and roles; change own password (current password checked, other sessions signed out, audited). An admin can still reset any password (Users) |
| Shell | Management View | /dashboard/management | 6 | Not started | |
| A Sales | Inquiry Entry | /sales/inquiries | 5 | Not started | |
| A Sales | Visit Entry | /sales/visits | 5 | Not started | |
| A Sales | Sales Activity | /sales/activity | 5 | Not started | |
| A Sales | Customer Quotation Entry | /sales/quotations | 2 | Built | List (status and customer filters, saved filters, export), form and record view: party (approved customers in scope), contact, items (unit, HSN, GST rate in force on the date), qty, list rate, discount, cost and margin (hideable), CGST/SGST or IGST by state, payment and delivery terms, business terms, validity, notes, totals; QT numbering per branch; submit, approve (maker-checker, limits, Approval Rules), reject and cancel with a reason, close, customer accepted (event), revise (R1, R2 ...). Missing: PDF print, inquiry link, currency, principal |
| A Sales | Proforma Invoice | /sales/proformas | 2 | Built | Created from an accepted quotation (lines, terms, prices copied; GST at the proforma date), PRO numbering, customer PO, its own approval and statuses. Also from an order of an advance-payment customer (2d-1). Missing: advance received (Phase 4), print |
| A Sales | Order Entry | /orders | 2 | Built | List (status, type, draft filters, saved filters, export, BOM status: red when no BOM), form and record view (2b): customer, invoice-to, PO, 14 order types, business terms, lines with the GST rate of the order date, tax panel, totals; book, approve (maker-checker, Approval Rules), hold, release, cancel, split, revisions. 2c: an authorised order is held, edited (new revision, authorisation and clearance voided) and approved again; planning dates, BOM status and production orders on the record. Missing: timeline of the whole chain, print |
| A Sales | Customer Setup | /sales/customer-setup | 5 | Not started | |
| B Order control | Order Clearance | /orders/clearance | 2 | Built | Worklist (2b); clearing on the order record: payment terms confirmed, advance received, confirmed amount; another user than the maker; order.confirmed. Missing: several clearances per order (Confirm No), Make Invoice flag, production quantity |
| B Order control | Order Stock Block | /orders/stock-block | 2 | Built | List of blocks (2b); blocking on the order record within the line need and the usable stock of the branch from the stock ledger (3a), less other blocks; released on hold, cancel, split or by hand; used up when the order's goods are dispatched. Missing: block by godown |
| B Order control | Production Planning | /orders/planning | 2 | Built | Board (2c) of orders in planning: delivery (red when overdue), design, purchase and production dates, BOM status, production orders; dates set on the order record (ord.plan.edit). Missing: clash warning against shortage (Phase 3), drag on a calendar |
| B Order control | Invoice Clearance | /orders/invoice-clearance | 2 | Built | 2d-1: worklist with why each order is stopped, record view, Release (hard stop on payment, another user than the maker), Override with a reason (override log), payment marker until Phase 4 receipts, production-complete flag from production.completed |
| B Order control | Order Report | /reports/orders | 6 | Not started | |
| C Purchase | Material Shortage List | /purchase/shortage | 3 | Not started | |
| C Purchase | Indent List | /purchase/indents | 3 | Not started | |
| C Purchase | Purchase Order | /purchase/orders | 3 | Not started | |
| C Purchase | Purchase Lines View | /purchase/lines | 3 | Not started | |
| D Stores and QC | Gate Pass | /stores/gate-passes | 3 | Not started | |
| D Stores and QC | Goods Receipt Note | /stores/grn | 3 | Not started | |
| D Stores and QC | GRN and Pending Views | /stores/grn-pending | 3 | Not started | |
| D Stores and QC | QC Inward | /quality/inward | 3 | Not started | |
| D Stores and QC | Daily Inspection | /quality/inspection | 3 | Not started | |
| D Stores and QC | Stock Statement | /stores/stock-statement | 3 | Built | 3a: by item, godown, location and stock type from the stock ledger, usable flag, quantity, rate and value (FIFO or weighted average), as-on date, filters, saved filters, export, totals; no rate or value for a role hiding the purchase rate. Missing: item ledger drill-down, valuation and ageing reports |
| D Stores and QC | Opening Stock | /stores/opening-stock | 3 | Built | 3a: lines by item, godown, location, stock type, qty, rate; Approval Rules, OS number on posting; cancel reverses (refused when used); Excel import with preview. Missing: print |
| I Admin and masters | Voucher Types | /masters/voucher-types | 3 | Built | 3a: code (fixed), name, number series, stock effect (+1, 0, -1, adjusts); standard types seeded. Missing: allow print, auto-print flags |
| I Admin and masters | Godown Locations, Location Types | /masters/locations, /masters/location-types | 3 | Built | 3a: tree per godown, rejected-stock flag; the godown form shows the tree |
| D Stores and QC | Stock in WIP | /stores/stock/wip | 3 | Not started | |
| D Stores and QC | Item Consumption | /stores/stock/consumption | 3 | Not started | |
| D Stores and QC | Min and Max Report | /stores/stock/min-max | 3 | Not started | |
| E Production | Bill of Material | /production/boms | 2 | Built | List, form and record view (2c): one master BOM per product model; lines with item, quantity per unit, unit, scrap; cost roll-up (hidden with cost_price); submit, approve through Approval Rules (maker-checker), reject with a reason, revise (revision + 1, history kept); orders that copied it. Design only. Missing: multi-level (sub-BOM), make or buy per line, drawing revision, vendor, copy from another BOM, BOM import |
| E Production | Production Order List | /production/orders | 2 | Built | List, form and record view (2c): S.O. Production from a cleared order in planning, per product within the pending quantity and with order BOM lines; PROD number with the branch code; own approval; progress entries (order to Part Execute, then Completed and production.completed); cancel before anything is made. Missing: Sub Production and Production Stock types, material availability (red or green) until the Phase 3 stock ledger, job cards |
| E Production | Order BOMs (added in 2c) | /production/order-boms | 2 | Built | List of authorised orders with BOM status (red: none, amber: some products, green: all; filter No BOM yet) and the order BOM page: lines per product, copied from the master (revision kept) or added, changed for this order only, quantity to issue, copy from master. Design (prd.order_bom) |
| F Dispatch | Invoice Entry | /dispatch/invoices | 2 | Built | 2d-1; 2d-2 adds the challan link, serials per line and the e-invoice panel with Retry |
| F Dispatch | Dispatch Serial Numbers | /dispatch/serials | 2 | Built | 2d-2: register, search, dispatched or released |
| F Dispatch | Dispatch Challan | /dispatch/challans | 2 | Built | 2d-2: one click from a released order and to the invoice; setting `challanRequiredBeforeInvoice` enforced |
| F Dispatch | Pending IRN | /dispatch/einvoice/pending | 2 | Built | 2d-2: invoices whose IRN or its cancel is pending or failed |
| F Dispatch | Invoice Report | /reports/invoices | 6 | Not started | |
| G Accounts | Vendor Bill | /accounts/vendor-bills | 4 | Not started | |
| G Accounts | Payment | /accounts/payments | 4 | Not started | |
| G Accounts | Receipt | /accounts/receipts | 4 | Not started | |
| G Accounts | Journal | /accounts/journals | 4 | Not started | |
| G Accounts | Debit and Credit Notes | /accounts/notes | 4 | Not started | |
| G Accounts | Ledger View | /accounts/ledger | 4 | Not started | |
| G Accounts | Party Balance | /accounts/party-balance | 4 | Not started | |
| G Accounts | Receivables | /accounts/receivables | 4 | Not started | |
| G Accounts | Ledger Master | /masters/ledgers | 1 | Partly built | Code, name, fixed group (asset, liability, income, expense), opening balance. Excel import, maker-checker, filters by group, saved filters, export. Missing: account groups master, party link, GST nature, payment term (Phase 4 needs) |
| G Accounts | Currency Master | /masters/currencies | 1 | Built | Code (fixed), name, symbol, rate to INR (INR always 1); 8 common currencies seeded without rates |
| G Accounts | Payment Terms | /masters/payment-terms | 1 | Built | Code, name, advance and balance % (add up to 100), trigger (order, dispatch, delivery, invoice), days |
| H After-sales | Service Request | /service/requests | 5 | Not started | |
| H After-sales | Free Replacement Req | /service/free-replacements | 5 | Not started | |
| H After-sales | Repair JobCard | /service/repairs | 5 | Not started | |
| H After-sales | Sales Return | /service/returns | 5 | Not started | |
| I Admin and masters | Pending Approvals | /masters/approvals | 1 | Built | Submitted parties, items and ledgers; approve (maker-checker, Approval Rules) or reject with a reason; opens for anyone with Approve on any of the three and shows only the lists they may approve |
| I Admin and masters | Party Master | /masters/parties | 1 | Partly built | Code, name, type (customer, vendor, both), GSTIN with format check, PAN, city, state (from the city or GSTIN; a mismatch is refused) and payment terms from their masters, phone, email; Excel import (cities created when missing). Missing: party roles (customer, supplier, principal, transporter, group company), addresses, contacts, category, region, industry, duplicate check on GSTIN and name, GSTIN lookup. Built since: marketing user (2a), maker-checker (master approval) |
| I Admin and masters | Geography (country, state, city) | /masters/geography | 1 | Built | Tabs for states (GST state code), cities (STD code) and countries; India and its 37 states and UTs seeded; city import |
| I Admin and masters | Units of Measure | /masters/uoms | 1 | Built | Code (GST UQC), name; 18 units seeded |
| I Admin and masters | GST Rates | /masters/tax-rates | 1 | Built | Total rate, CGST and SGST half each, IGST the total, effective dates; standard slabs seeded and locked (only Active changes), companies add their own |
| I Admin and masters | HSN and SAC Codes | /masters/hsn | 1 | Built | Code (HSN 4 to 8 digits, SAC 6 digits starting 99), description, GST rate with dated history (a change needs the date it applies from); import |
| I Admin and masters | Godowns | /masters/godowns | 1 | Built | Branch, code, name, address. Storage locations (rack, bin) come with Stores, Phase 3 |
| I Admin and masters | Machines | /masters/machines | 1 | Built | Model, name, category, warranty months |
| I Admin and masters | Item Master | /masters/items | 1 | Partly built | Part code (from the company rule when left blank: group, type, year, serial; 2c), item group, item type, source (make or buy; 2c), name, unit and HSN from their masters (GST rate from the HSN code), sales and purchase rate (purchase rate hidden per role); Excel import by unit and HSN code. Missing: category, serial flag, usage flags, vendor price grid, godown min and max |
| I Admin and masters | User Master | /admin/users | 1 | Partly built | Create, edit, deactivate, reset password (password policy; a reset lifts a sign-in lock, shown on the form), roles and branches from the same tenant only, reporting head (Reports to). Missing: mobile, department |
| I Admin and masters | Role Master | /admin/roles | 1 | Partly built | Per-screen grid of the permission catalog, approval limit on Approve, hidden fields, user count per role, the 12 seeded roles (Admin editable, locked rights). Missing: Users tab, copy rights from another role, "who can do this screen" search |
| I Admin and masters | Registered Devices | /admin/devices | 1 | Built | Approve, block, rename; own devices on /profile; approval is a company setting |
| I Admin and masters | Number Series | /admin/numbering | 1 | Built | Per branch, invoices per GSTIN; preview; pattern fixed once used |
| I Admin and masters | Approval Rules | /admin/approvals | 1 | Built | Steps and amount bands; limits stay in Role Master; "Who approves?" check |
| I Admin and masters | Audit and Override Log | /admin/audit | 1 | Partly built | Audit list with filters, hidden fields removed per viewer; Overrides tab (sys_override_log, 2d-1). Missing: reason column on the audit list |
| I Admin and masters | Branches | /admin/branches | 1 | Built | Code (fixed), name, GSTIN, state from the state master (must match the GSTIN), address, active; the creator works in the new branch; at least one active branch |
| I Admin and masters | Financial Years | /admin/financial-years | 1 | Built | 1 April to 31 March; one current year, which must be open; closing a year stops new numbers |
| I Admin and masters | Settings | /admin/settings | 1 | Built | Challan before invoice, stock valuation, GSP provider, username, attempts and IRN cancel window, GSP credentials (encrypted, 2d-2), number patterns for invoices and gate passes, device and master approval, shortest password, failed sign-ins before a lock and its length |
| I Admin and masters | Data Import | /admin/import | 1 | Built | Parties, items, ledgers, cities and HSN codes: dry run, row errors, duplicates, clean rows only; hidden fields dropped; imported masters submitted when master approval is on. BOM import comes with BOM (Phase 2) |
| I Admin and masters | Communication | /admin/communication | 5 | Not started | |
| I Admin and masters | Staff Expenses | /expenses | 5 | Not started | |

## Next
0. Review and merge `feat/phase3a-stock-foundation` (CI runs unit, e2e and the Playwright path with the new Phase 3a step). Then slice 3b: shortage list and indent (14_BUILD_PLAN "Phase 3 order of work").
2. Owner: choose the GSP (01 #10 names none) and get sandbox credentials; then build its adapter behind `GspAdapter` and test it against the sandbox. Until then production cannot issue IRNs (FAKE is refused there).
3. Phase 3 (stores): stock ledger, so Order Stock Block has real stock, stock leaves on the challan, production shows material availability, and the serial register links to production orders; shortage, indent, PO, gate pass, GRN, QC.
4. Phase 2 items left open (not in its "done when"): print of quotation, proforma, order, challan and invoice; record timeline of the whole chain; My work escalation and home summary; web unit tests for the sales, orders and production pages; BOM import, sub-BOMs, production order types Sub Production and Production Stock; returnable challan return flow; a separate e-way bill for a challan.
