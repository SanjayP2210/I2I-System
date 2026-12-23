# 15 Current status (update at the end of every session)

Last updated 2026-12-24 (scroll reset after Ctrl+K on branch `fix/nav-scroll`; before: staging password box fix on branch `fix/staging-api-basic-auth`; before: Phase 6f hardening on branch `feat/phase6f-hardening`; before: staging deploy merged; Phase 6 follow-up merged in PR #53, merge commit `986aa94`; Phase 6a to 6e merged).

## Summary

| Phase (14_BUILD_PLAN) | State |
|---|---|
| 0 | Done. Build and tests run locally and on GitHub Actions on every push (`.github/workflows/ci.yml`: build, unit, e2e, and the Playwright path) |
| 1 | **Closed 2026-12-10.** Every Phase 1 "done when" in `14_BUILD_PLAN.md` holds: masters are created, approved (maker-checker) and imported; permissions hide screens and the server refuses the rest. Phase-end checks pass: unit and API tests, the Playwright path, the Swagger export `docs/openapi.json`, the demo guide `docs/DEMO_PHASE1.md`. Carried on: Sales' own-party scope (Phase 2), godown storage locations (Phase 3) |
| 2 | **Closed 2026-12-11** (branch `feat/phase2-closeout`). The "done when" in `14_BUILD_PLAN.md` holds: one order runs from quotation to invoice end to end, checked step by step against the code and run in the browser by `e2e/phase1.spec.ts` (one order: quotation, acceptance, draft order, booking, approval, gate 1, planning, BOM, production order, gate 2, challan with serials, invoice, IRN through the test GSP, order Executed; then Ctrl+K and Search find its documents). Phase-end checks: unit and API tests, the Playwright path, `docs/openapi.json` (193 paths), `docs/DEMO_PHASE2.md`. Not in the "done when", carried on: a real GSP adapter (next), stock (Phase 3), receipts and the open item (Phase 4). History: slice 2a built and tested: Quotation and Proforma (numbering, GST rate by date, totals, maker-checker approval, statuses with reasons, revisions, quotation.accepted), Sales own-party scope, My work (first version). Slice 2b built and tested: Order Entry, Order Clearance (gate 1), Order Stock Block (partly: stock reads zero until Phase 3), split, revisions, {B} in default patterns. Slice 2c built and tested: order edit path (hold, edit, approve again), part codes, master BOM, order BOM, planning dates, production order. Slice 2d-1 built and tested: payment status, Invoice Clearance (gate 2) with override log, Invoice Entry, their pages, and the addendum (Support books orders, proforma from an order, tax category). Slice 2d-2 built and tested: Dispatch Challan, dispatch serial register, e-invoice and e-way bill jobs through a GSP adapter (FAKE test provider), GSP credentials encrypted in Settings. Close-out: global search and Ctrl+K document search; every Phase 2 event checked |
| 3 | **Closed 2026-12-12.** Merged (PR #24 to #26); its "done when" e2e and browser steps first passed in CI on main at `6ca6c2c`, after PR #32 fixed the GRN, QC and close-out tests (they had not run in CI since 3f-1) and the GRN page's Pending PO items. The "done when" runs as one e2e (`apps/api/test/phase3-closeout.e2e-spec.ts`): minimum stock level to indent (from the Min/Max report), PO, GRN on QC hold, QC accept and reject, returnable gate pass and its return GRN, job card, requisition, issue, production return with scrap, Issue Return All, and checks that the stock ledger, Stock Statement, Stock Valuation, Stock in WIP, Item Consumption and the job card cost agree. Slices: 3a stock foundation, 3a-2 godown and journal, 3b shortage and indent, 3c purchase order, 3d gate pass and GRN, 3e QC and rejection, 3f-1 issue and job card (PR #25), 3f-2 reports, Daily Inspection and close-out |
| 4 | **Closed 2026-12-12.** Merged in order: PR #32 (main's test fixes and the 4b-fix voucher balance check; PR #28 closed as included), #29 (4c-1), #30 (4c-2), #31 (close-out). Main's CI on `6ca6c2c` is green: build, unit, e2e (with the Phase 4 "done when") and the browser path (20 steps, with `e2e/phase4.spec.ts`). The "done when" (an invoice is collected and a bill is paid with allocation) runs as one e2e (`apps/api/test/phase4-closeout.e2e-spec.ts`): quotation, order, Order Clearance, Invoice Clearance (credit client), invoice, e-invoice through the FAKE GSP, receipt with allocation; indent, PO, GRN, QC, vendor bill with the three-way match and TDS, debit note, vendor payment with allocation; then the ledgers, open items, Trial Balance, Profit and Loss, Balance Sheet, Cash and Bank Book, Day Book, GST summary, TDS report and the books check agree with figures worked out by hand. Browser path `e2e/phase4.spec.ts`; demo `docs/DEMO_PHASE4.md`. Slices: 4a receipts and open items (PR #23), 4b bills, payments, notes, opening balances (PR #27), 4b-fix voucher balance check, 4c-1 expense bills, note leftovers, credit note e-invoice, TDS challans and return, 4c-2 books of account and the books check, 4d close-out. Year-end closing designed (docs/17), not built |
| 5 | **Closed 2026-12-16** (19:47 UTC): 5a in PR #35 and 5b to the close-out in PRs #37 to #44, all merged; the close-out merge commit is `e04dd9b`. The "done when" e2e and the browser path passed in CI before the merge. Wrap-up merged in PR #45, merge commit `7361584`: see "Done: Phase 5 wrap-up". |
| 6 | Slices 6a to 6e **merged 2026-12-17**: 6a year-end closing (PR #47, `4e8eb8b`), 6b print and PDF (PR #48, `dce8573`), then 6c adapters, 6d scheduled jobs and 6e Management View together in PR #51 (`b9da3b6`; PR #49 was marked merged with it, PR #50 closed as included). CI (build, unit, e2e, browser path) passed on each merged branch. The follow-up (**merged 2026-12-17**, PR #53, `986aa94`; CI passed: build, unit, e2e, browser path) adds the closing stock, cheque returns, print fonts and layouts, the Order Report and the Invoice Report. Still open before Phase 6 closes: the email and GSP accounts and a GSP sandbox run (04 "What the owner must supply"), and the owner's answers in 16 |

## Done: scroll to top after a Ctrl+K jump (branch `fix/nav-scroll`, 2026-12-24; CI runs on push)
- The sidebar is now sticky at full screen height and scrolls on its own. Every route change returns the page to its top instantly. A Ctrl+K jump also returns the sidebar to its top (smooth, or instant with reduced motion). A sidebar click leaves the sidebar where it is.
- Code: `apps/web/src/lib/scroll.ts` (+ `scroll.test.ts`), `Layout.tsx`, `CommandPalette.tsx`.
- Next: check by hand on staging (long sidebar, long page, Ctrl+K from the bottom).

## Done: staging password box vs app sign-in (branch `fix/staging-api-basic-auth`, 2026-12-19; CI runs on push)

- Found on a staging server: Caddy's site-wide basic auth read the app's own `Authorization: Bearer` header on `/api/*` and answered 401, so the password box came back after every sign-in.
- `infra/staging/Caddyfile`: order is now robots.txt, IP allowlist (`access_ip`), `/api/*`, password box (`access_auth`), `/docs` and the web app. Each `infra/staging/caddy/<mode>.caddy` defines both snippets, so `ip` and `basic_ip` still apply the allowlist to `/api/*`; `open` is unchanged.
- `docs/STAGING.md`: what each check covers, and a Troubleshooting entry. Checked: `docker compose config`, `caddy validate` for all four modes with dummy values.
- Next: on the staging server, pull this branch's change after merge and `docker compose restart caddy` (replaces the hand hotfix).

## Done: pre-go-live polish (branch `feat/pre-go-live-polish`, 2026-12-18; CI runs on push)
- **Opening balances import page** `/accounts/opening-balances/import` (button on the list): template download with allowed values (new `GET /accounts/opening-balances/template`, acc.opening_balance.create), upload, check (dry run) with the row-level error list and CSV, confirm only after a clean check, result summary (ledger lines, customer and vendor bills, totals, suspense) and a link to the draft. The service now writes the draft and its IMPORT audit in one transaction and refuses a role hiding `opening_balance` (FIELD_HIDDEN, audited). Tests: `apps/api/test/opening-import.e2e-spec.ts` (template, dry run, all or nothing, refusal audit, branch scope, maker-checker, hidden field, tenant isolation), `apps/web/src/pages/accounts/openingImportForm.test.ts`.
- **Rate limits and the sign-in address lock in Redis** (`src/common/window-store.ts`): atomic Lua check-and-count, shared by every API container; in memory only without `REDIS_URL`; a Redis error lets the request through (logged). The connection closes with the app. Each e2e file gets its own key prefix (`LIMIT_PREFIX`). DEPLOYMENT.md: the "one API container" warning is gone. Test: `src/common/window-store.spec.ts` (two stores on one Redis count together, simultaneous requests never pass the limit; runs where `REDIS_URL` is set, as in CI) and the limiter test.
- **Import limits before reading**: size, the first sheet's unpacked size (`IMPORT_MAX_UNPACKED_MB`, 50) and declared rows from the zip directory, a CSV row count; the fallback that loaded the whole workbook is removed (`IMPORT_UNREADABLE`). Tests in `src/import/sheet-reader.spec.ts`.
- **Issue to job card in the browser** (`e2e/phase6.spec.ts`, branch HO): job card from a seeded authorised production order, authorised by the second user, issue from its Issue button, posted; the job card shows it issued and Stock in WIP lists it. Seed helper `src/staging/production-sample.ts`, used by `e2e/start-api.cjs` (HO, sample items SMP-ASSY and SMP-SHAFT) and by the staging seed (HO, PMP-5HP for 2, parts in HO-MAIN).
- **Role matrix check** of FULL_TEST_GUIDE.md: 8 view lookups granted where clearly meant (05, migration `20270117090000_pre_go_live_role_lookups`) and one demo grant; the rest is a table in docs/16 for the owner.
- No new permission key; `docs/openapi.json` regenerated (the template route).
- **Next**: the owner decides the role gaps in docs/16; the first manual pass of FULL_TEST_GUIDE.md on staging.

## Done: Phase 6h full test guide (branch `feat/phase6h-test-guide`, 2026-12-18; CI runs on push)
- `docs/FULL_TEST_GUIDE.md` for a non-developer tester on staging: sign-in and the demo users and roles (no password: the staging seed prints them once), a menu map of every sidebar page, the flows in order (setup, sale inquiry to receipt and invoice PDF, purchase indent to vendor payment, production with issue, job card, returns and WIP, after-sales, accounts and stock reports with the totals that must agree, staff expenses and communication, Management View, data import, year-end with closing stock and cheque return on a backed-up copy), a checklist of rules (maker-checker, stale edit, hidden rates, isolation, cancel and reversal), a tick table of every route, the routes not in the menu, and what could not be verified.
- Built from `apps/web/src/App.tsx` and `lib/nav.ts` (the menu map and the route table are generated from them, so the names and addresses are exact) and from the button labels in the page code and the Playwright specs.
- Seed: the demo and staging data now have godown locations (Rack 1 and a rejected bay in WK-RM, a rejected bay in HO-MAIN, for QC) and a TRAVEL expense ledger (staff expenses). Test: `src/demo/demo-data.spec.ts`.
- MANUAL_TEST_GUIDE.md stays for the Phase 1 to 5 walk-through on a local demo; the full guide is the one for staging.
- No API change (`docs/openapi.json` unchanged), no permission, no migration.

## Done: Phase 6g go-live tools (branch `feat/phase6g-go-live`, 2026-12-18; CI runs on push)
- Production release path: `.github/workflows/deploy-production.yml` (manual run with a commit of `main` that passed CI; the GitHub environment `production` waits for a reviewer) and `infra/production/release.sh` (backup, `prisma migrate deploy` first, drift check through the new image command `migrate check`, start, wait for `/health/ready`). The staging Docker setup is reused, not rebuilt. Static test: `src/common/release.spec.ts`. **Not testable here**: the workflow itself and the server steps run only when the owner sets the environment, secrets and a production server.
- Tenant onboarding: `src/onboarding/onboard.ts` and the image command `onboard` (`npm run onboard:tenant`): company, standard data (states, GST slabs, regions, industries, units), 12 roles, first year, branches, Admin; the password is printed once and written nowhere. Tests: `src/onboarding/onboard.spec.ts`, `test/go-live.e2e-spec.ts`.
- Import tool: CSV and Excel read row by row with the row limit (`import/sheet-reader.ts`; ExcelJS's streaming reader fails on some workbooks, so it falls back to loading the sheet whole, with the same limit); customers and vendors kinds; templates with the company's allowed values (`import/templates.ts`); unknown dropdown values name the allowed values; row-error report (CSV); **all or nothing** (it was: clean rows only; five e2e tests changed to match); opening balances import (`POST /accounts/opening-balances/import`) and opening stock import upgraded. The Data Import page: kinds, template downloads, CSV, no import while any row has an error. Tests: `src/import/sheet-reader.spec.ts`, `test/go-live.e2e-spec.ts`, `test/master-links`, `phase1-closeout` and `stock` e2e.
- Docs: `DEPLOYMENT.md`, `ONBOARDING.md`, `USER_GUIDE.md`, `GO_LIVE_CHECKLIST.md`.
- No new permission key and no migration. The opening balance import has an API route but no web page yet.

## Done: Phase 6f2 hardening follow-up (branch `feat/phase6f2-tenant-sweep`, 2026-12-18; CI runs on push)
- Tenant sweep: all 197 lookups, updates and deletes of one row by its id alone now name the company in the query itself (`where: { id, tenantId }`); the 19 document re-reads after a load use the service's own scope (`...this.where(u, ctx)`: company, branch, year). Queue jobs and refresh tokens, which start from an id with no user, look the row up once (marked `// tenant-scan: ok`) and use the row's own `tenantId` for every write after.
- Lint: `src/common/tenant-scan.ts` reads every Prisma call with the TypeScript parser; `src/common/tenant-scope.spec.ts` fails when a new by-id call on a table with a `tenantId` has none. Cross-tenant e2e on a sample of routes across orders, dispatch, print and masters: `test/tenant-sweep.e2e-spec.ts`.
- A reused refresh token ends the session: the hashes of retired tokens are kept per session (`sys_user_device_old_token`, migration `20270116090000_phase6f2_refresh_reuse`); a retired token sent again after `REFRESH_REUSE_GRACE_SECONDS` (10) revokes the session and is audited `REFRESH_REUSE` (outside any transaction, no token in it). Tests: `test/sessions.e2e-spec.ts`, `src/auth/sessions.service.spec.ts`.
- `/health/ready` also asks Redis `PING` when `REDIS_URL` is set (503 `NOT_READY`: "Redis does not answer"). Test: `src/health.spec.ts`.
- **Done since (pre-go-live polish)**, was not done here: real Playwright steps for issue to job card. After `phase1.spec.ts` every sample order is invoiced, so no authorised production order with quantity left exists; a new one needs a whole new order through the UI (about 40 steps) or a seeded order graph in `e2e/start-api.cjs`. The service request path already runs in the browser (Phase 5a in `phase1.spec.ts`). `apps/api/test/phase3-closeout.e2e-spec.ts` still runs issue to job card end to end through the API.
- No new permission key and no new page; `docs/openapi.json` has no route change.

## Done: Phase 6f hardening (branch `feat/phase6f-hardening`, 2026-12-18; CI runs on push)
- Security headers (API and, through Caddy, a CSP for the web app), no X-Powered-By, Swagger off in production unless `API_DOCS=on`, CORS list `CORS_ORIGINS`.
- Request rate limits per address (sign-in and token routes, file routes, the rest), 429 `RATE_LIMITED`; `TRUST_PROXY=1` on staging so Caddy's address is not counted for everyone (it was: one bad guesser could lock every user out by address).
- Body errors in the standard error body (400 `BAD_JSON`, 413), never the parser's text; 500 logs without the query string, secrets masked.
- Sessions end `SESSION_MAX_DAYS` (90) after sign-in (before: a refresh token lived for ever if used).
- Uploads: size, one file, type by name and by first bytes, row cap.
- Health: `/health/live`, `/health/ready` (503 on a failed or missing migration).
- Structured JSON logs (`AppLogger`): correlation id, user and company on every line through AsyncLocalStorage; one line per request; redaction of secret keys and secret-looking text.
- Hidden fields: the vendor bill print showed rates to a role hiding the purchase rate: fixed. An e2e calls every export as a role hiding every field.
- N+1: the order page read stock twice per line; now two queries in all (`availableMany`). Item lookups in saves also filter by company (defence in depth).
- Indexes (migration `20270115090000_phase6f_hardening`): list order on ten document tables, the Audit Log, the Day Book and party ledgers; checked by query plans on a large sample (`src/perf/large-sample.ts`, `npm run perf:plans`, `test/hardening.e2e-spec.ts`).
- Backup and restore: `infra/staging/scripts/restore-check.sh` (same commands as backup.sh and restore.sh, restores into an empty database, compares every table's rows and the triggers); CI runs it on the browser path's database.
- Browser path `e2e/phase6.spec.ts`: Phase 4 reports, Order and Invoice Reports with downloads, invoice print, job cards, year-end checks.
- Tests: `src/common/hardening.spec.ts` (unit: limits, redaction, uploads, sessions, readiness, static checks for tenant ids from the client, upload options and secrets in logs), `test/hardening.e2e-spec.ts`, `test/route-guards.e2e-spec.ts` (new public health routes). Not run locally: Docker would not start on this machine, so the e2e, the query plans, the restore check and Playwright run in CI only.
- Not fixed (in 16 with a severity): id-only queries after a company check, in-memory limits, per-line queries in saves, refresh token reuse detection, Redis in readiness.
- **Next (not started, after 6f2)**: 6g go-live tools on `feat/phase6g-go-live`, based on this branch (production deploy job with manual approval and migrate deploy first; tenant onboarding script; import of customers, vendors, items, opening balances and opening stock from CSV or Excel with templates, dry run, row errors, all or nothing and value matching; DEPLOYMENT.md, ONBOARDING.md, user guides, go-live checklist). Note: the import already exists (`src/import`, `sto.opening_stock` import, Excel only, imports the clean rows and skips the rest), so 6g extends it. Then 6h `docs/FULL_TEST_GUIDE.md` on `feat/phase6h-test-guide`.
- Local setup note: the workspace links in `node_modules/@erp` pointed at an old folder (Downloads/erp-project); they were re-pointed to this repo with junctions. Run `npm install` once if type checks cannot find `@erp/shared`.

## Done: staging deploy (branch `feat/staging-deploy`, 2026-12-18, PR open; CI runs on push)
- Docker images: `apps/api/Dockerfile` (API and worker, one image; fonts copied beside dist; non-root; `prisma` moved to dependencies for `migrate deploy`) and `apps/web/Dockerfile` (nginx, non-root, port 8080). Both build on arm64 and x86-64.
- `infra/staging/`: compose (postgres 16, redis 7, a one-shot migrate service, api, worker, web, Caddy with automatic HTTPS for `STAGING_HOSTNAME`); only 80 and 443 are published; database and Redis on an internal network. Caddy: basic auth (web files and /docs; `/api/*` uses the app sign-in) or IP allowlist (everything) (`STAGING_ACCESS`), noindex header, robots.txt. Scripts: backup (nightly, retention), restore, reset, update.
- API: `APP_ENV=staging` forces the FAKE providers (adapters, message queueing and Settings refuse real ones) and stops the start when a company has one; startup checks the PDF fonts; `PROCESS_ROLE=api|worker|all` with `dist/worker.js` for BullMQ; the entrypoint refuses to start on a pending migration or schema drift; public `GET /api/v1/health`.
- Seed `src/staging/seed-staging.ts`: ABC Traders (sample) and XYZ Industries (sample), one user per role, masters, sample quotations and a requisition; one generated password per user, printed once. The demo seed now shares `src/demo/seed-company.ts`.
- Web: STAGING strip on every page when built with `VITE_APP_ENV=staging`.
- Docs: `docs/STAGING.md` (Oracle Always Free, DuckDNS, every step and troubleshooting), `docs/TESTER_FEEDBACK.md`.
- Not checked without a real server: the Docker builds, Caddy config and certificate, the compose start, the scripts and the seed against a database (Docker was not running locally). Next: the owner follows docs/STAGING.md on the server; report the first failing line.

## Done: Region and Industry masters (PR #55, merged)
- Regions `/masters/regions` and Industries `/masters/industries`: dropdowns on Party Master, kept by Admin (keys mst.region.* and mst.industry.*). Order Report, Invoice Report, the party export and the import read them.
- Migration `20270114090000_region_industry_masters` seeds both lists, merges the free text (case and spacing) and drops the two text columns. **Back up first**: after it the old spellings are gone.
- The import now refuses a region or industry that is not in the list (it took any text before).
- Roles that create or edit parties got View on both lists; other saved roles need it ticked in Role Master.
- Next: review and merge, then close Phase 6 (GSP and email accounts, see below).

## Done: Phase 6 follow-up (PR #53, merged 2026-12-17 as `986aa94`)
- Closing stock: the soft close proposes a journal per branch from the Stock Valuation; approved by two users on the Journals page; reversed on the next year's first day; the hard close waits for it (checks CLOSING_STOCK_LEDGERS and CLOSING_STOCK); Profit and Loss and Balance Sheet show it.
- Cheque return: checked first, and there was no way to reverse a receipt of a hard-closed year (cancel is refused, YEAR_HARD_CLOSED). The new voucher (CQR) does it in the current year and opens the bills again.
- Print: embedded Noto Sans and Noto Sans Gujarati (font files in `apps/api/assets/fonts`), the rupee sign on every amount, Devanagari and Gujarati names and addresses; a unit test runs every layout for empty boxes and bare amounts. New layouts: indent, requisition, job card, production order, cheque return.
- Order Report (8 views) and Invoice Report (6 views) with filters, totals, export and PDF. They group by the party's Region and Industry (masters since `fix/region-industry-lists`).
- Stock Valuation of a whole branch shows the exact value of each item (before: quantity by a rounded rate, some paise off).
- Migration `20270113090000_phase6f_followup`. Tests: `year-end.e2e-spec.ts` (closing stock, cheque return), `order-invoice-reports.e2e-spec.ts`, `print.e2e-spec.ts`, and the unit specs beside the code.
- **When deploying**: `apps/api/assets` must go with `dist`. A year that is already soft closed gets its closing-stock journals with Propose again on its page. Set Region and Industry on the customers before reading the reports by them.
- Known: no bank charges on a cheque return (a journal); between the first day of a year and its close the Balance Sheet holds no stock (periodic method).

## Phase 6 merge notes (2026-12-17)
- Two faults the branches' CI found, fixed before the merge: the larger body limit of the print profile switched off the JSON parser of every other route (6b; now covered by `app.setup.spec.ts`), and My work did not list receipts and journals waiting for approval (6d; missing since 4a).
- Deploying needs five migrations, `20270108090000_phase6a_year_end` to `20270112090000_phase6e_management_view`. Back up the database first: 6a adds a lock trigger to both ledgers.
- One e2e can fail by timing: `run-isolation.e2e-spec.ts` "closing an app releases its database connections" counted one connection fewer than before on one run and passed on the same commit in another. Not fixed.

## Done: Phase 6e Management View (PR #51)
- `/dashboard/management`, `GET /reports/management` and its export; the Owner role may open each report behind a tile.
- The tiles are the build's defaults: the owners have not said which reports they read each week (16). Not in it: top customers, order book by region and the red-flag column of 10.
- Known: it reads live and branch by branch; with many branches and a long stock ledger it may need a nightly snapshot.

## Done: Phase 6d scheduled jobs (in PR #51)
- JobsModule: five jobs, all off until an Admin turns them on; the page Scheduled Jobs with last run, run log and Run now; mails through the Communication module.
- They need an email provider (6c) and an email address on each user (User Master).
- My work now also lists receipts and journals waiting for approval (they were missing since 4a). Still not listed there, so not reminded: opening stock, stock journals, daily inspections, TDS sections, year-end closes.
- Known: the time zone is India for every company; reminders to customers are not built (an owner decision).

## Done: Phase 6c adapters (in PR #51)
- SMTP email adapter, encrypted SMTP password, GSP over HTTPS adapter (token cache, signing hook, error mapping, duplicate IRN), dead letter, connection states and test buttons, the page Email and GSP connections. New package: nodemailer.
- **Neither has been used against a real server.** The GSP's standard profile follows the government API's field names; it must be checked against the chosen GSP's document and sandbox first. Many GSPs encrypt the sign-in or the body: that needs a profile.
- Known: bounces are not read; no SMS provider.

## Done: Phase 6b print layouts and PDFs (PR #48)
- PrintModule: 22 document layouts, every report export as PDF, print profile with logo, Print buttons. Tests: `print.spec.ts` (words, totals, layouts, the PDF), `print.e2e-spec.ts`. New packages: pdfkit, qrcode.
- Known (the rupee sign, Indian scripts and the missing layouts came with the follow-up): parties have no street address in Party Master, so a document prints the address typed on it, else the city.

## Done: Phase 6a year-end closing (PR #47)
- Year-end Closing page: pre-close checks, soft close, hard close (Admin, maker-checker, Approval Rules, a reason), send back, re-open; closing journal per branch to the new RESERVES ledger; frozen closing of ledgers, open items, stock and FIFO layers; the proof page and its workbook.
- The year lock in PostingService, StockLedgerService, NumberingService and a database trigger on both ledgers. The Financial Years page and the lock date cannot undo a close. Openings are refused once they are derived.
- Pending orders, POs, indents and similar of a closed year are worked in the next one.
- Tests: `year-end.spec.ts` (unit), `year-end.e2e-spec.ts` (done when). Defaults taken are in 16 (questions 4 to 7) and wait for the owner.
- Known: receivables ageing as on a past date still shows what is open today, not what was open then; the proof is the as-on-closing list.

## Done: Phase 5 wrap-up (branch `feat/phase5-wrapup-filing`, PR #45, merged 2026-12-17 as `7361584`)
- Sales return credit note (5d): the draft credit note starts at the quantity QC accepted (settledQty for CREDIT); settling a credit when QC accepted nothing is refused. On the note Accounts sees QC accepted and QC rejected beside each quantity and may go up to what came back only with a reason (`qcRejectedReason`, migration `phase5_wrapup_filing` adds acc_note.qc_rejected_reason); a quantity above what came back is refused (NOTE_QTY_ABOVE_RETURNED). The reason and the quantities it covers are in the audit entry of the save.
- GST summary: taxable value beside the output and input tax by month and branch GSTIN, from invoice, bill and note lines through the shared line-tax rule; a Total row on the page and in the export. A journal to a GST ledger has tax and no taxable value; a cancelled document is left out.
- TDS is a whole number of rupees (50 paise or more goes up): one rule, `tdsAmount`, for bills, payments and the web preview. Bills and payments saved earlier keep the paise they were saved with.
- TDS return: besides the workbook, the Form 26Q text file for the FVU (`GET /accounts/tds-return/26q`, `/26q/check`), from the deductor's details in Settings (TDS return). **Not yet passed through the FVU**: see docs/04 for the layout used and what is unsure.
- Known: a challan is still entered in rupees and paise; one TAN for the company (no TAN per branch); a serial rejected by QC but credited with a reason stays on the serial register until released by hand.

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

## Done: maker-checker on reject (branch `fix/status-and-reject-checker`, 2026-12-16)

- The user who entered a document may not reject it, by the same rule as approve: `makerCheckerRefusal` (workflow/approval.service.ts) is shared by approve and reject; no entry user recorded, no restriction. `ApprovalService.assertCanReject` refuses with 403 MAKER_CHECKER and audits REJECT_REFUSED outside the transaction. The maker may still cancel with a reason.
- Added to: vendor bills, vendor payments, debit and credit notes and opening balances (all through `runFlow` in accounts/doc-flow.ts), receipts, journals, dispatch challans, invoices, opening stock and stock journals. TDS rates already refused the maker; their reject refusal is now audited and worded as a reject.
- Already correct: quotations, proformas, master approvals (party, item, ledger), vendor prices, BOMs, production orders, job cards, indents, purchase orders, gate passes, GRNs, issues, issue and production returns, QC inward, rejection memos, Daily Inspection, service requests.
- Earlier on 2026-12-14 (PR #35): refusal audits written with the transaction client were rolled back with the refusal; `refuseAudited` (common/refusal.ts) writes them on their own connection (Daily Inspection and Service Request had the bug).
- Tests: unit tests for the shared check (approval.spec); e2e "maker cannot reject" per document in payables, accounts, invoices, dispatch-einvoice, stock and stock-journal suites (written; CI runs them). openapi.json unchanged.

## Done: Phase 5 close-out (branch `feat/phase5-closeout`, 2026-12-17)

- **Done-when**: `apps/api/test/phase5-closeout.e2e-spec.ts` (see 14 "Phase 5 close-out"): sale with serials and warranty, service request, free replacement with its free order and FOC invoice, sales return with QC and a credit note, staff claim paid with allocation; then stock (pumps -4, valves -6 with 1 rejected), the ledgers (customer 5,310 = its open items; sales and output GST net of the return; the employee's account nil; every voucher balances), open items, maker-checker on each document and another company seeing nothing.
- **Browser path**: `e2e/phase5.spec.ts` (runs after phase1 and phase4 on the same database; `e2e/start-api.cjs` adds the expense head SMP-TRAVEL).
- **Demo**: `docs/DEMO_PHASE5.md`. **Docs**: 03, 04, 05, 07, 08, 14, 15, 16 and `openapi.json` (the slices updated 03, 04, 07, 08 and the pages table as they were built).
- **Merge order**: #37 (5b), #38 (5c), #39 (5d), #40 (5e), #41 (5f), #42 (5g), #43 (5h), then the close-out. Each branch is based on the one before, so each pull request also shows the earlier slices until they are merged.
- **Not run locally** (CLAUDE.md testing policy): the e2e and Playwright suites of 5b to 5h and this close-out. Locally each slice ran its type checks and the unit tests of the files it changed.

Owner decisions that Phase 5 needs (also in 16):

1. The email and SMS providers (and WhatsApp): only test providers exist; production sends nothing until an adapter is built.
2. The option lists the legacy screens did not show: type of service, how an inquiry came, visit types, the item and dispatch types of a free replacement request.
3. How an employee is paid: a vendor party chosen on each claim today; a link from the user to their account would remove the choice.
4. Samples the customer keeps (to bill), input GST on goods given free, an inspection fee for a repair that fails.
5. Daily Diary, Minutes of Meeting, the exhibition register and the legacy "Events" of staff expenses: build or drop.

## Done: Phase 5 slice 5h, Staff Expenses (branch `feat/phase5h-staff-expenses`, 2026-12-17)

- **API, pages and rules** as in 04 "ExpenseModule" and 07. Migration `20270106090000_phase5h_staff_expenses`. No new key (the `exp.*` keys have been in the catalog since Phase 1): granted to Admin, and the working actions to every seeded role, by migration.
- **Tests**: unit `expense.spec`; e2e `expenses.e2e-spec` (kinds and money, expense head rules, reporting head only, booking, payment with allocation, cancel, tour advance and T.A. bill, visibility, scope); web `expenseForm.test`.

Choices made in 5h (confirm or change):

1. A claim is always the entering user's own: nobody enters for another person.
2. The reporting head (Reports to in User Master) approves; with no head, any holder of the approve key except the claimant. Approval Rules still decide the steps and limits on the claim total.
3. The employee's account is a vendor party chosen on the claim: there is no user-to-party link yet.
4. The petrol rate per km is typed on each line (no company rate is stored); the Approval Rules and the head check it.
5. A tour advance is an approval only. Accounts pays it as an advance and allocates it to the T.A. bill, so the claim itself is for the whole expense and the net is settled by allocation.
6. No GST on staff claims: nothing is claimed as input credit.
7. Claims are private: own, reports' and, with the approve key, all of that kind. "Events" from the legacy menu is not built (not in the permission catalog).

## Done: Phase 5 slice 5g, Communication (branch `feat/phase5g-communication`, 2026-12-16)

- **API, pages and rules** as in 04 "CommunicationModule" and 07. Migration `20270105090000_phase5g_communication`. New keys `sys.message_template.*`, `sys.message.*`, `sys.bulk_message.*`: Admin by migration, Sales the working actions.
- **Tests**: unit `communication.spec` (with the job and its retries); e2e `communication.e2e-spec`; web `communicationForm.test`. Only the fake provider is used: nothing is sent.

**Owner**: choose the email and SMS providers (16). Until an adapter for one is built, production sends nothing.

Choices made in 5g (confirm or change):

1. The keys sit under `sys`, because 01 #16 fixes the module prefixes and has none for communication.
2. A bulk message is approved by another user before anything is sent; a single message to one party is not.
3. Promotional and transactional messages are told apart, and a party can ask for no promotional ones.
4. One bulk message has at most 1,000 recipients by default (Settings, up to 10,000).
5. Templates are not approved; what goes out in bulk is, with its final text.

## Done: Phase 5 slice 5f, Sales Activity (branch `feat/phase5f-sales-activity`, 2026-12-16)

- **API, pages and rules** as in 04 "inquiries and visit reports" and 07. Migration `20270104090000_phase5f_sales_activity`. `SalesDocsService.createIn` and `ServiceRequestService.createIn` let a hand-off commit with its activity.
- **Tests**: unit `activity.spec`; e2e `sales-activity.e2e-spec`; web `activityForm.test`.

Choices made in 5f (confirm or change):

1. No approval step on inquiries and visit reports, as 06 says; maker-checker starts at the quotation and the service request.
2. One table holds both kinds, so the hand-offs, My work and the rules are the same.
3. How an inquiry came (email, phone, verbal, website, exhibition, visit, reference, other) is a neutral first list: the legacy options were not captured.
4. A hand-off makes a draft; the desk that owns the document finishes it.
5. Daily Diary, Minutes of Meeting and the exhibition register (12 Sales 2.3, 2.4, 6) are not built: they were not in the slice.

## Done: Phase 5 slice 5e, challan returns (branch `feat/phase5e-challan-return`, 2026-12-16)

- **API, pages and rules** as in 04 "challan returns" and 07. Migration `20270103090000_phase5e_challan_return`. No new permission key: the list uses `dis.challan.view|export` and receiving `sto.grn.create`; the return GRN is the document in My work.
- **Tests**: unit `challans.spec`; e2e `challan-return.e2e-spec`; web `challanForm.test`.

Choices made in 5e (confirm or change):

1. Goods back go through a GRN and QC inward like any other receipt, never straight into fresh stock.
2. A returnable challan must name the date its goods are expected back; a sample may leave it out.
3. A sample the customer keeps stays "Still out": billing it (an order and invoice) does not close the challan line yet.
4. Returnable challans made before this slice have no date, so they show as out and never as overdue.

## Done: Phase 5 slice 5d, Sales Return (branch `feat/phase5d-sales-return`, 2026-12-16)

- **API, pages and rules** as in 04 "Sales Return" and 07. Migration `20270102090000_phase5d_sales_return`.
- **Changed elsewhere**: GRN takes sales return lines (voucher SRN, or REP for a repair); QC inward makes no rejection memo for a customer's goods; vendor bills never offer lines of customer GRNs.
- **Tests**: unit `aftersales.spec`; e2e `sales-return.e2e-spec`; web `returnForm.test`.

Choices made in 5d (confirm or change):

1. The return is made in the branch that issued the invoice, so its stock, receivable and GST stay together.
2. The customer is credited (or given replacements) for everything that came in and was inspected, also what QC rejects: QC decides where the goods go, not what the customer gets.
3. The credit note is a draft for Accounts to approve; the return shows Settled when it is made.
4. Goods come back into stock at the cost they left at.
5. A machine returned for repair stays the customer's and skips QC inward: its test is on the job card.
6. An invoice worth nothing (free replacement) cannot be credited.

## Done: Phase 5 slice 5c, Repair Job Card and service billing (branch `feat/phase5c-repair-jobcard`, 2026-12-16)

- **API, pages and rules** as in 04 "Repair Job Card and service billing" and 07. Migration `20270101090000_phase5c_repair_jobcard`.
- **Closes from 5a**: the service invoice for a chargeable visit.
- **Tests**: unit `aftersales.spec`; e2e `repair-jobcard.e2e-spec`; web `repairForm.test`.

Choices made in 5c (confirm or change):

1. Chargeable repairs and visits are billed through a Business Support order, so they pass order approval and both clearances like any sale, instead of an invoice with no order.
2. The customer's machine stays on QC hold all the time it is here, and its repair-return challan takes it from there.
3. Parts are issued from stock when the work is recorded as done, at the quantities approved; using more means changing the card and approving it again.
4. A repair that fails carries no charges and takes no parts. An inspection fee for a failed repair is not built.
5. The machine may go back before the customer pays: only the close waits for the invoice.

## Done: Phase 5 slice 5b, Free Replacement Request (branch `feat/phase5b-free-replacement`, 2026-12-16)

- **API, pages and rules** as in 04 "Free Replacement Request" and 07. Migration `20261231090000_phase5b_free_replacement`. `OrdersService.createIn` lets an approval make its order in its own transaction.
- **Changed elsewhere**: Order Clearance asks for no confirmed amount on an order worth 0; an invoice of no value queues no IRN; Order Entry shows the request it came from; service requests joined My work (left open in 5a).
- **Tests**: unit `aftersales.spec`; e2e `free-replacement.e2e-spec` on a shared setup (`test/aftersales-setup.ts`: a company that has sold goods, and `expectDocumentRules` for maker-checker, stale rowVersion, branch, year and tenant scope); web `aftersalesForm.test`.

Choices made in 5b (confirm or change):

1. A request under warranty for goods out of warranty is refused, with no override: use Additional supply free of cost (which the approver sees as such) or a chargeable repair.
2. The free order carries the goods at their rate less 100%, so the invoice total is 0 and nothing is posted to Accounts. Reversal of input GST on the goods given free is not worked out.
3. The order is made by the approval itself, booked, with the request's entry user as its maker; it still needs the order approval and both clearances.
4. The replacement machine's warranty starts afresh from its own FOC invoice, as for any invoice.
5. FR numbers use a new series `{T}/FR/{N:5}/{FY}` per branch. The legacy Item Type and Dispatch Type lists were not captured (12 Sales 5.1), so those fields are left out.

## Done: Phase 5 slice 5a, warranty and Service Request (branch `feat/phase5a-service-warranty`, merged in PR #35, 2026-12-14)

Phase 5 slices, in dependency order (5a needed nothing from Accounts, so it was built first):

| Slice | Build | Needs |
|---|---|---|
| **5a (built, PR #35)** | Warranty from the dispatch serial register (invoice.issued listener), Warranty Register, Service Request (serial lookup, warranty on the date, charges, visits, team, approval, close) | Phase 2 serials and invoices |
| **5b (built, `feat/phase5b-free-replacement`)** | Free Replacement Request: warranty check from the serial, approval, free-replacement order (order type FR) and FOC invoice with no payment step; the replaced serial and the new one linked | 5a |
| **5c (built, `feat/phase5c-repair-jobcard`)** | Repair Job Card (RJC): machine received on a REP GRN, chargeable or warranty, parts issued, chargeable ones invoiced on the SINV series, warranty ones closed without one; return on a repair-return challan | 5a, Phase 3 GRN and issue |
| **5d (built, `feat/phase5d-sales-return`)** | Sales Return (SRT): against an invoice with its serials, customer-return GRN, QC, decision replace (order), repair (5c job card) or credit (Phase 4 credit note) | 5b, 5c, Phase 4 notes |
| **5e (built, `feat/phase5e-challan-return`)** | Returnable and sample challan return: goods back into stock against the challan, overdue list | Phase 2d-2 challan, Phase 3 stock |
| **5f (built, `feat/phase5f-sales-activity`)** | Sales Activity: Inquiry and Visit Report; a product line hands off to a quotation or a service request | 5a |
| **5g (built, `feat/phase5g-communication`)** | Communication: email and SMS templates, message log, bulk messages | none |
| **5h (built, `feat/phase5h-staff-expenses`)** | Staff Expenses: cash voucher, petrol bill, T.A. bill, tour advance, event; reporting-head approval; payment through Accounts | Phase 4 payments |
| Close-out | Phase 5 "done when" check, Playwright path, demo, Swagger export | all |

- **Warranty** on `dis_dispatch_serial` (warranty_start, warranty_end): from the issued invoice's date for the item's warranty months (new `mst_item.warranty_months`) or the company setting `defaultWarrantyMonths` (new, default 12; 0 = none); end = start + months - 1 day. Stamped by `WarrantyService.onInvoiceIssued` (invoice.issued; failure audited WARRANTY_FAILED, never undoes the issue) and when serials are added to an issued invoice; cleared when the invoice is cancelled; backfilled by the migration.
- **Warranty Register** `/service/warranty` (new keys `ser.warranty.view|export|print`): branch's machines on issued invoices, any year; warranty on a chosen date, ending between, search, export.
- **Serial lookup** for the service desk: exact serial across the company (another branch may have sold it), with warranty and earlier requests; never another company's.
- **Service Request** `/service/requests` (`ser.service_request.*`): SR numbering in the save's transaction; approved customer and product; serial must be the customer's and on an issued invoice; warranty on the request date kept; service type, type of service, complaint, engineer and team (active users of the branch), charges (none when non-chargeable), visits; submit, approve through Approval Rules on the estimated charges (bands), maker-checker, reject and cancel with a reason; visits while Assigned; close with remarks when every visit is done. Branch and year scope, rowVersion, audit in the same transaction, refusals audited.
- **Web**: Service Requests list and page, Warranty Register, Item Master warranty months, Settings default warranty, After-sales sidebar group.
- **Grants** (migration `20261230090000_phase5a_service_warranty`): new and re-asserted keys to Admin (admin-grant block); Service and Sales seeded roles never saved in Role Master.
- **Tests**: unit `service.spec` (warranty dates incl. month ends and leap year, statuses, charges, visits, close, keys and grants, listener); events spec updated; e2e `service.e2e-spec` (warranty on issue and on later serials, register filters and branch scope, lookup, numbering without gaps, refusals, maker-checker, Approval Rules bands, visits and close, stale rowVersion, branch and year scope, permissions, tenant isolation); web `serviceForm.test`, nav test; Playwright step "Phase 5a".
- **Docs**: 03, 04, 07 updated.
- **Merge**: main (Phase 4 merged) merged in; migration renamed to 20261230090000 to follow 4c-2's 20261229090000. The migration's DDL was checked against `prisma migrate diff` from main's schema (identical).

Choices made in 5a (not in 01; confirm or change):

1. Type of service options are a neutral first list (Breakdown, Installation and commissioning, Preventive maintenance, Training, Other): the legacy options were not captured in 12 Sales 5.2.
2. Warranty runs from the invoice date (not the dispatch or installation date) and lasts the item's months, else the company default of 12.
3. The Warranty Register is branch-scoped (machines sold from the branch), any year; the serial lookup on the request form is company-wide so any branch can service any machine.
4. The approval amount of a service request is its estimated charges (per day x days on site + lump sum + travel + boarding); a non-chargeable request has 0 and goes to the band that starts at 0.
5. Status names: Assigned for an approved request, Closed for the legacy "Finish".

Not in 5a: service requests in My work; a service invoice (SINV) for a chargeable visit; warranty for serials added to a challan after its invoice was made (they do not reach the invoice today); 05 and 08 rows for the new keys and screens.

## Done: schema drift fix (branch `fix/schema-drift-proforma-restrict`, 2026-12-14)

- `sal_proforma.quotation_id` and `order_id` were SET NULL in schema.prisma but RESTRICT in the migrations (`phase2a_quotation`, `phase2d1_addendum`). The schema now says `onDelete: Restrict`. No migration: the database already has RESTRICT; only the schema file was out of step.
- CI has a new step, "Schema matches the migrations (no drift)", that runs `prisma migrate diff` from the migrations to the schema on a throwaway shadow database and fails on any difference.
- Checked locally on main's full migration history (through `phase4c2_accounts_reports`): before the fix the diff was exactly these two foreign keys; after it, empty (exit 0). This is the unmerged commit `2244ae9` of `feat/phase2d2-dispatch-einvoice`, redone on main; that old branch can be deleted.

## Done: Phase 4 close-out (branch `feat/phase4d-closeout`, PR #31, merged 2026-12-12)

Branched from `feat/phase4c2-accounts-reports` (which holds 4b-fix, 4c-1 and 4c-2). No production code, no migration: tests and docs only.

### Done
- **The "done when" as one e2e**, `apps/api/test/phase4-closeout.e2e-spec.ts`, through the API only with sample data. Sales: quotation (maker-checker), accepted to a draft order, booked, approved, Order Clearance, Invoice Clearance for a credit client (released from its open bills: none overdue, no limit), invoice issued by another user, IRN from the FAKE GSP in the background, sales voucher and open item due by the 30-day term, receipt of 8,000 allocated to the invoice (the maker cannot post it). Purchase: Min/Max to indent, vendor price, PO from the indent, GRN on QC hold, QC accepts 18 and rejects 2, TDS section 194C approved by another user, vendor bill (a quantity above the QC accepted is a mismatch; the matched bill with TDS 1 % posts net 2,106), debit note of one gear (118, adjusted on the bill), vendor payment of 1,500 allocated to the bill. Then, against figures worked out by hand: open items (customer owes 3,800, the bill 488), Receivables and Vendor Outstanding, the party Ledger Views, every Trial Balance row and its totals (23,542 moved, 12,306 closing each side), Profit and Loss (8,300), Balance Sheet (10,606 = 2,306 + 8,300), Cash and Bank Book, Day Book totals, GST summary (output 1,800, input 306, net 1,494), TDS report (18 on 1,800 under 194C), the books check (three checks pass with their left and right figures), five vouchers each balanced. A second case: another company gets 404 on every document of the chain, empty reports, and cannot raise a note on the chain's bill.
- **Playwright**, `e2e/phase4.spec.ts` (runs after `e2e/phase1.spec.ts` on the same `erp_ui` database and builds on its Phase 3 data): vendor bill from the QC-accepted GRN line (three-way match Matched, posted from the PB series by the second user), vendor payment with allocation (PMT), debit note against the bill (DN), Trial Balance and Books Check (every check Agrees), the Phase 3 stock reports (Stock Valuation, Item Consumption, Min and Max) and Daily Inspection (entered, submitted, approved by the second user), which had no browser test before. No change to `e2e/start-api.cjs`.
- **Demo guide** `docs/DEMO_PHASE4.md`: receivables, credit note with its e-invoice, payables from indent to payment, expense bill, a debit note's leftover applied to another bill, TDS challan and return, the books and the books check, on the demo seed's sample data.
- Docs: no `docs/status/*.md` exists on this branch, so there was nothing to fold in. Docs 03, 04 and 07 already list everything built in 4c-1 and 4c-2 (tables, endpoints, routes); nothing was missing, so they are unchanged. `docs/openapi.json` regenerated: 444 paths, no change (this slice adds no endpoint).

### Checks run locally
- Locally, against the docker-compose database: the close-out e2e (both cases) and the e2e files touched by the 4c slices; the whole browser path (`e2e/phase1.spec.ts` and `e2e/phase4.spec.ts`, 20 steps, Edge) passes. The fixes it needed: the chain books its order on the chain date (the draft from an accepted quotation is dated today); Min and Max is checked summed (All) and for MAIN; on main (PR #32) the GRN page asked for 200 pending PO lines while the API allows 100, so Pending PO items never loaded, and four older browser steps no longer matched the screens.
- In CI: main at `6ca6c2c` is green (build, unit, e2e, browser path).

### What remains for Phase 4 (one list, from the 4b, 4c-1, 4c-2 sections and the close-out)
- Year-end closing (designed in docs/17; the owner's answers in 16 first). Until then earlier years' profit shows on one line.
- TDS: the NSDL 26Q text file and its FVU validation (the return exports a workbook); rupee rounding of TDS (to the paisa now); TDS on payments matched to challans by payment date only (no deductee-wise challan split).
- Debit notes on expense lines (a journal for now).
- A pending-IRN list for credit notes (each note shows its status).
- GST summary: taxable value by rate (with the GSTR returns, Phase 5).
- Reports: print layouts (the print keys exist), comparative previous-year columns, sub-groups under the four ledger natures (no sub-group model yet).
- The ageing escalation job (Phase 6).
- Not Phase 4 but still open: a real GSP adapter (the FAKE test provider stands in).

## Done: Phase 4 slice 4c-2, accounts reports and the books check (branch `feat/phase4c2-accounts-reports`, 2026-12-12)

### Done
- Migration `20261229090000_phase4c2_accounts_reports`: grants only (no table change, so 03 is unchanged): the new keys to every Admin role, to the seeded Accounts role and (statements and the check) to the seeded Owner role, row_version 1.
- Shared `packages/shared/src/books.ts`: ledger natures, Trial Balance, Profit and Loss, Balance Sheet with the profit carried in, GST summary by month and GSTIN, the three checks.
- API (docs/04 "AccountsModule (built in Phase 4c-2)"): `/accounts/books/trial-balance|day-book|cash-bank|profit-loss|balance-sheet|gst-summary|check`, each with `/export` (not the check); one SQL statement grouped by ledger per report; working branch or `?allBranches`; year from X-FY, dates inside it; `?ledgerGroup`. The Ledger report is the Ledger View, now on the same opening rules.
- Web: Trial Balance, Day Book, Cash and Bank Book, Profit and Loss, Balance Sheet, GST Summary, Books Check pages (full-page, filters, totals, check lines, export), routes and nav.
- Design (no code): `docs/17_YEAR_END_CLOSING.md` (what closes, order of steps, approvals, P&L to reserves, open items and stock into the new year, lock and re-open, numbering, open questions); pointer and questions in 16.
- Tests: unit `apps/api/src/accounts/books.spec.ts` (natures, TB, P&L, BS, GST summary, the three checks, keys); e2e `apps/api/test/books.e2e-spec.ts` (opening flow and carry into the next year, TB and BS balanced, party ledgers equal open items, filters, branch and year scope, tenant isolation, permission refusal, hidden opening on report and export, export audit); web `booksView.test.ts`, `lib.test.ts` nav list.
- Docs 04, 05, 07, 16, 17 and `docs/openapi.json` (444 paths, regenerated without a database).

### Choices made in this slice (say if any should change)
- Opening: the OPB voucher rows (dated the year's first day) are the year's opening, not the period's movement, in every report and the Ledger View. Asset and liability ledgers carry earlier years by themselves; income and expense ledgers start each year at zero and earlier years' profit shows on one line "Profit and loss of earlier years (not closed)" until year-end closing exists.
- Ledger groups: mst_ledger.group is one of ASSET, LIABILITY, INCOME, EXPENSE (check constraint), so every ledger has a nature today; the code still shows any other group in an "Unclassified" section (Balance Sheet liabilities side) rather than dropping it. Capital is a LIABILITY ledger.
- GST summary reads the mapped GST ledgers (agrees with the books and catches notes, journals, expense bills and reversals); tax only, no taxable value; branch GSTIN as "by GSTIN".
- Party check: each party ledger's balance over all dates in the branch(es) against its open items and money on account now (not as on a date): customers' open bills less vendors' open bills, less unallocated receipts and unadjusted credit notes, plus unallocated payments and unadjusted debit notes. A journal straight to a party ledger shows as a difference (by design).
- Hidden opening_balance: no opening columns, opening vouchers left out, balances from the period's movements (checks still hold); the books check shows only each failing party's difference.
- Owner role starts with Trial Balance, Profit and Loss, Balance Sheet, GST summary and the check; not Day Book or Cash and Bank Book. The books check has a view key only (no export).
- The nav test that every page has its own icon was failing on the base branch (TDS Challans, TDS Return shared an icon); fixed here with the new pages.

### Checks run locally
- Type checks: packages/shared build, apps/api `tsc --noEmit`, apps/web `tsc --noEmit`, and the new e2e spec type-checked with the API config: no errors.
- Unit tests run once: API jest `accounts/books.spec.ts`, `roles/admin-grants.spec.ts`, `roles/catalog.spec.ts`, `accounts/expense-bills.spec.ts`: 4 suites, 46 tests pass. Web vitest `booksView.test.ts`, `lib.test.ts`: 2 files, 23 tests pass.
- Not run locally (no database): `books.e2e-spec.ts`, the other e2e suites touched by the Ledger View change (`accounts`, `payables`, `admin-grants`, `route-guards`), the migration on a fresh database and Playwright. CI runs them.

### Known issues and what remains
- Year-end closing itself (docs/17: owner answers first). Taxable value by rate in the GST summary (with the GSTR returns, Phase 5). Print layouts for the reports (the print keys exist). Comparative columns (previous year) and sub-groups under the four natures (no sub-group model yet). A Playwright step for the books pages.

## Done: Phase 4 slice 4c-1, expense bills, note leftovers, credit note e-invoice, TDS return (branch `feat/phase4c1-expense-bills`, 2026-12-12)

### Done
- Migration `20261228090000_phase4c1_expense_bills` (generated from the schema with `prisma migrate diff`, then hand-written checks and grants): acc_vendor_bill.kind; acc_vendor_bill_line.kind, ledger_id, description, grn_line_id/item_id/uom_id nullable (a check pairs each kind with its columns); acc_note e-invoice columns (only a credit note leaves NOT_REQUIRED: check); int_einvoice_log.note_id (exactly one of invoice and note: check); acc_tds_challan (checks, unique challan while active); grants (Admin every new key; seeded Accounts role its working keys).
- API (docs/04 "AccountsModule (built in Phase 4c-1)"): expense and service lines on the existing vendor bill (expense head, SAC tax through the shared line-tax rule, TDS, approval, posting to the expense ledger, payable open item; GRN lines keep the three-way match); `GET /accounts/notes/:id/applicable` and `POST /:id/apply` (a note's leftover on other bills or invoices); credit note e-invoice through the existing EinvoiceService, GSP adapter and queue (`GET /:id/einvoice`, `POST /:id/einvoice/retry`, cancel within the window); TDS challans (`/accounts/tds-challans`) and the TDS return (`/accounts/tds-return` and its three-sheet export).
- Web: Vendor Bill page (expense lines card, record table, Kind filter on the list), Note page (apply the leftover on the page, what the note settled, credit note e-invoice panel with Retry), TDS Challans list and page, TDS Return; nav and routes.
- Tests: unit `apps/api/src/accounts/expense-bills.spec.ts` (line kinds, expense head, bill kind, posting with expense ledgers and balance, leftover rules, credit note payload and need, challan and return rules, keys); web `apps/web/src/pages/accounts/expenseForm.test.ts`; e2e `apps/api/test/expense-bills.e2e-spec.ts` (expense bill posting and refusals, mixed bill with the match, stale rowVersion, maker-checker, branch and tenant scope, leftover application with allocations, audit and cancel release, settlement totals, challans, return totals equal to the TDS report, export, permissions) and two credit note cases in `dispatch-einvoice.e2e-spec.ts` (CRN payload with the invoice, cancel, FAKE_FAIL then retry, stale rowVersion, tenant isolation).
- Docs 03, 04, 05, 07 and `docs/openapi.json` (regenerated without a database).

### Choices made in this slice (say if any should change)
- Expense bills extend the existing vendor bill (a line kind GRN or EXPENSE; the bill's kind follows from its lines) rather than a new document: one number series (PB), one approval rule, one payable open item, and a goods bill may carry freight on the same invoice.
- An expense head is any approved EXPENSE or ASSET ledger that is not a party's ledger and not a posting control ledger of Ledger Mapping (bank, cash, GST, TDS, creditors, debtors, round-off, suspense, purchase, sales). The page's picker lists EXPENSE ledgers.
- An expense line with no SAC code must say its tax category (Non-GST, Exempt, ...); Taxable needs the SAC code. A role that hides purchase_rate cannot enter expense lines (RATE_HIDDEN).
- A debit note is made only against a goods bill's GRN lines; an expense line is corrected by a journal for now (note lines need an item).
- Applying a note's leftover posts nothing new (the note already moved the party ledger): it only adds allocation rows and the note's adjusted amount. It needs acc.note.edit and only works on posted notes; cancelling the note releases everything it settled.
- Only credit notes get an IRN (a debit note we raise on a vendor is the vendor's to report). The CRN carries the seller GSTIN of the invoice it reduces and no e-way bill part. A credit note whose IRN is past the cancel window cannot be cancelled.
- TDS challans are a RECORD (no approval step; they post nothing): entered by the accounts role with audit and rowVersion, deactivated with a reason. A deduction is matched to the challan of its section whose period holds the deduction date (the latest by challan date when several do). The return export is an .xlsx (Deductions, Challans, Summary), not the NSDL text file format.

### Checks run locally
- Type checks: packages/shared build, apps/api `tsc --noEmit`, apps/web `tsc --noEmit`, and the new and changed e2e spec files type-checked: no errors.
- Unit tests run once: API jest `expense-bills.spec.ts`, `payables.spec.ts`, `roles/admin-grants.spec.ts`: 3 suites, 40 tests pass. Web vitest `expenseForm.test.ts`, `payablesForm.test.ts`: 2 files, 14 tests pass.
- Not run locally (no database): the e2e suites (`expense-bills`, `dispatch-einvoice`, `payables`, `schema`), the migration on a fresh database and Playwright. CI runs them.

### Known issues and what remains
- Debit notes on expense lines; rupee rounding of TDS; the NSDL/26Q text file and its FVU validation; TDS on payments matched to challans by payment date only (no deductee-wise challan split); a pending-IRN list for credit notes (the note list shows the status per note); the ageing escalation job; a Phase 4 Playwright step and demo guide.

## Done: Phase 4 slice 4b, bills, payments, notes and opening balances (branch `feat/phase4b-bills-payments`, 2026-12-12)

### Done
- Migration `20261227090000_phase4b_bills_payments`: acc_tds_section, acc_vendor_bill (+ lines), acc_payment, acc_note (+ lines; debit and credit notes in one table), acc_opening_balance (+ lines; lock trigger); acc_open_item.side (R, P); acc_allocation.payment_id and note_id (exactly one source: check); mst_party.credit_limit and tds_section_id; ledger mapping for purchase, input GST, creditors, TDS payable, opening suspense with those standard ledgers for every company; voucher types PB, PMT, DN, CRN, OPB; checks (statuses, match, totals, maker-checker), partial unique indexes (vendor invoice per vendor and year; one live opening entry per branch and year); grants (Admin every new key; Accounts its working actions; Owner the payables reports).
- API (docs/04 "AccountsModule (built in Phase 4b)"): TDS sections; vendor bills with the three-way match, duplicate check, HSN and tax category rules through the shared line-tax rule, TDS, posting, payable open item, billed quantity on the GRN line, Admin override in sys_override_log; vendor payments with allocation, advances, TDS and cancel reversal; debit and credit notes with tax, posting and open-item adjustment, drafts from QC rejection memos; opening balances posted on the year's first day against the suspense ledger; payables reports (Vendor Outstanding, Payables Ageing, Vendor Ledger, Bill-wise Settlement, TDS report) with exports; credit-client hard stop at Invoice Clearance from overdue open items and the credit limit; vendor ledgers on approval; My work lists vendor bills, payments, notes and opening balances.
- Web: Vendor Bills, Vendor Payments, Notes, Opening Balances, TDS Sections, the five payables reports; Ledger Mapping, Settings, Party Master and Invoice Clearance extended; nav and routes.
- Tests: unit `apps/api/src/accounts/payables.spec.ts` (three-way match, tolerance, TDS, totals, postings, allocation, note effects, opening, credit stop, keys); e2e `apps/api/test/payables.e2e-spec.ts` (18: TDS approval and overlap, match and hard stop, override, tolerance, duplicate bill, maker-checker, posting with TDS, allocation, stale rowVersion, cancel reversal, payment TDS and later allocation, debit note and its cancel, opening balance lock, credit stop and override, branch scope, tenant isolation, permissions); web unit tests for the new form helpers.
- Fixed on main's code: the 3f-1 migration re-added `sto_issue_line_qty_check` that 3b had made, so `prisma migrate deploy` failed on any fresh database (every CI e2e run since 3f-1); two 3f-1 foreign keys had no index (schema rule).
- Docs 03, 04, 05, 07 and `docs/openapi.json` updated.

### Choices made in this slice (say if any should change)
- A credit client is decided by its open bills, not the CREDIT_OK marker: any overdue bill, or what it owes plus the order's uninvoiced value above its credit limit (Party Master; empty = no limit), is a hard stop; the Invoice Clearance override passes it. Overdue counts the client's bills in every branch.
- A bill line always names a GRN line: no bill without a GRN (services and expenses go through a journal for now). A bill dated before its GRN is accepted.
- The match override needs a user other than the bill's maker, and any edit after it drops it. The match is checked again at approval with that moment's figures.
- TDS on a payment is on the gross amount entered (the bank pays the net). TDS amounts are to the paisa (no rupee rounding).
- A note settles its source up to what the source still owes; the rest stays unadjusted on the note and counts as the vendor's advance in the payables reports. It is not allocated to other bills yet.
- The opening balance number series is OPB (OB is a legacy order status). An approved opening entry cannot be cancelled; corrections go through a journal.
- A party line on the opening entry uses the party's own ledger (the API replaces the ledger given).

### Checks run locally
- Shared and API type checks; API unit tests (443 pass); e2e `payables` (18 pass), `accounts` and `invoices` (45 of 46 pass: see below), `schema`, `roles-and-admins`, `admin-grants`, `route-guards`, `api-shapes`, `master-approval` pass. All migrations apply on a fresh database with no drift. Web type check and the web unit tests for the touched files.
- Two 4a tests were adjusted: a credit client released before any bill is overdue (setup order), and an invoice cancel that a whole-order invoice no longer allows (its order is set back to part executed in the test).

### Known issues and what remains
- Built in 4c-1: e-invoice for credit notes, vendor bills without a GRN (expense and service lines), applying a note's unadjusted balance to another bill or invoice, TDS challans and the TDS return export. Still not built: debit notes on expense lines, the 26Q text file, rupee rounding of TDS, the ageing escalation job, the Playwright step for 4b, a demo guide for Phase 4.
- Fixed on branch `fix/stock-e2e-main` (tests only; these suites first ran in CI once migrations were fixed and failed on main): `grn.e2e-spec` and `quality.e2e-spec` "a stale rowVersion is refused" submitted twice with the same version, which the status check refuses first (400 INVALID_STATUS), so it could never be 409; every later test then held a stale document. They now check INVALID_STATUS for the second submit and 409 VERSION_CONFLICT for a reject sent with the old version, with the document unchanged. `phase3-closeout.e2e-spec` created its HSN code without a dated GST rate (NO_RATE_ON_DATE on the PO); it now adds one, as the other purchase specs do. It also created a rejection reason with code DIM, which every company already has as a standard reason (CODE_TAKEN); it now uses the standard one, as `quality.e2e-spec` does. The draft issue the requisition's Issue button makes is dated today, so the July Item Consumption report missed it (issued 0, consumed -3); the test now dates the draft to the requisition day through the normal edit before authorising it, as a storekeeper would. Product behaviour unchanged. Browser path (`e2e/phase1.spec.ts`, not reached in CI since 3f-1): the GRN page asked for 200 pending PO lines while the API allows 100, so Pending PO items never loaded (fixed in `GrnPage.tsx`, a real bug); the tests now match the 4a Invoice Clearance wording, wait for the app before Ctrl+K and pick the palette box and the memo reason without ambiguity. All 14 browser tests pass locally. No production code changed.
- Fixed in slice 4b-fix (branch `feat/phase4b-fix`, also brought into `fix/stock-e2e-main` so main goes green in one merge): "a voucher whose rows do not balance is refused at commit". The deferred trigger `acc_ledger_entry_balance` is correct; Prisma 5 does not pass a COMMIT-time error back to an interactive transaction. `PostingService.assertBalanced` now runs the check inside the transaction (`SET CONSTRAINTS ... IMMEDIATE`, then `DEFERRED`) after every posting and reversal, and the error filter maps trigger refusals to the standard shape: an unbalanced voucher is 422 `VOUCHER_NOT_BALANCED`, an append-only or locked row is 409 `RECORD_LOCKED` (never a 500). The test inserts the row with raw SQL in a transaction, checks the refusal, the 422 shape and that nothing is kept at commit. Not run locally (no database available); CI runs it.
- The Playwright path and the full e2e suite run in CI only.

## Done: Phase 3 slice 3f-2, stock reports, Daily Inspection and Phase 3 close-out (branch `feat/phase3f2-reports-closeout`, 2026-12-12)

### Stock reports that already existed
Stock Statement (3a: by item, godown, location and stock type, with value), Item Ledger (3a-2) and Stock in WIP (3f-1). Built here: Stock Valuation, Stock Ageing, Non-moving Stock, Item Consumption, Min/Max.

### Done
- Migration `20261226090000_phase3f2_reports_inspection`: qc_inspection and qc_inspection_line (checks for status, shift, subject, result and maker-checker); sto_issue_return_line.scrap_of_item_id and scrap_of_qty (check). Grants: new keys `sto.stock_report.view|export|print` and `qc.inspection.*` to Admin; seeded roles never saved in Role Master: Stores the report working actions, Purchase, Production and Quality view; Quality and Production enter inspections (approve and cancel stay in Role Master). Series DI (`{T}/{B}/DI/nnnnn/{FY}`).
- 3f-1 carry-overs: a scrap line names the material it came from and the quantity scrapped; posted, it leaves Stock in WIP (recorded scrap replaces the BOM scrap allowance, so the two are not counted twice). Issue Return All on the job card: draft issue returns for all material still in WIP, net of open returns, one per issue.
- Daily Inspection `/quality/daily-inspection`: item, process or machine; date, shift, inspector, parameter results (pass or fail with value), remarks, job card or production order; approval by another user than the inspector and the entry user; failed inspections on the job card; list with filters and export.
- Stock reports `/stores/stock/valuation|ageing|non-moving|consumption|min-max`: filters godown, item group, item, as-on date (consumption: period, order, job card, production order, group by); totals; export; rates and values hidden for roles that hide the purchase rate. Min/Max raises a minimum-stock indent through the shortage list.
- Shared rules in `packages/shared/src/stock-reports.ts` (ageing buckets, document netting, FIFO ageing, last movement, non-moving, consumption, min/max position, inspection rules) and `shop-floor.ts` (`wipQty` with scrap, `scrapMaterialRefusal`, `returnAllLines`).
- Web: the five report pages (one component), Daily Inspection list and page, job card buttons Issue Return All and New inspection and the failed-inspection panel, scrap material fields on the return form; sidebar and routes. The nav test is brought up to date (job cards, WIP icon were missing since 3f-1).
- Tests: `apps/api/src/stores/stock-reports.spec.ts` (valuation, ageing buckets, non-moving, consumption, min/max, scrap WIP fix, Return All, inspection, grants); `apps/api/test/stock-reports.e2e-spec.ts` (figures, filters, hidden rates in screen and export, permissions, branch and year scope, tenant isolation, maker-checker, rowVersion); `apps/api/test/phase3-closeout.e2e-spec.ts` (the chain above); web `inspectionForm.test.ts`.
- Docs 03, 04, 07 and openapi.json (369 paths). The 3f-1 notes from docs/status/PHASE3F1.md are folded in below; the Phase 4 branch (4a) is merged, so docs/status is empty again.

### Choices made in this slice (say if any should change)
- The branch filter of the reports is the working branch (X-Branch), as on every other stores page; a godown of another branch is refused.
- Ageing and non-moving treat moves inside one document (QC from hold to fresh, a location change) as no movement, so goods keep the age of their receipt.
- Min/Max adds up the godowns' levels per item unless a godown is chosen; open POs and indents count only when they are for stock (not for an order), as the shortage list does.
- Daily Inspection approval uses the Approval Rules with amount 0 (no money on it).

### Checks run locally
API and web type checks; API unit suite (420 pass); web tests for the changed files (31 pass). The two new e2e specs were type-checked but not run: the e2e database (Docker, port 5433) was not up. CI runs them.

### What remains
- If CI shows a failure in the two new e2e specs, fix it from the failing lines (the close-out chain crosses every Phase 3 API).
- Playwright step for the reports and Daily Inspection (not added this slice).
- Later: print (PDF) of the reports and inspections; a Stock Reports hub page; Daily Inspection quantities (accepted, conditionally accepted, rework, rejected) from the legacy register (12) if the owner wants them.

## Done: Phase 3 slice 3f-1, issue to production and job card (branch `feat/phase3f1-issue-jobcard`, merged in PR #25, 2026-12-12)

### Done
- Migration `20261225090000_phase3f1_issue_jobcard`: prd_jobcard, prd_jobcard_material, prd_jobcard_process,
  sto_issue_return (+ line); sto_issue and sto_issue_line extended (voucher type, job card, production order, order,
  issue to, serial IDs, totals, approval and cancel columns; location, stock type FRESH only, stock qty, cost, returned);
  sto_requisition.job_card_id. Checks for statuses, kinds, purposes, quantities and maker-checker. Voucher types IR
  and PR name the screen sto.issue_return. Grants: prd.jobcard.*, sto.issue_return.*, sto.issue.* to Admin;
  Production and Stores working actions (approve and cancel stay in Role Master).
- API: Job Card (`/production/job-cards`), Issue (`/stores/issues`, Pending Requisition), Issue and Production Return
  (`/stores/issue-returns`, `/produce`), Stock in WIP (`/stores/wip` + export). Requisition takes `jobCardId`; its
  Issue button makes a numbered draft issue. Costing: issues post at the company's valuation method (FIFO or weighted
  average) at issue time; job card material cost from the ledger; finished goods come in at the job card's cost per
  unit. A production return of the finished item records progress on the production order through
  `ProdOrderService.recordProgress` (refactored out of `progress`), so `production.completed` and the Invoice Clearance
  listener work as before. My work lists issues, returns and job cards.
- Web: Job Cards list and page (process times while authorised, New requisition, Issue, Produce item), Issue to
  Production list and page, Issue and Production Returns list and page, Stock in WIP; requisition page links its job
  card and issues; sidebar entries.
- Tests: `apps/api/src/stores/shop-floor.spec.ts` (quantities, usable stock, WIP, FIFO and weighted-average cost,
  process cost, statuses, numbering, grants); `apps/api/test/shop-floor.e2e-spec.ts` (job card, requisition to issue,
  QC hold and rejected refused, FIFO cost, issue return, production return to completion and production.completed,
  maker-checker, stale rowVersion, cancel reversing stock, My work, hidden rates, branch and year scope, tenant
  isolation); `purchase.e2e-spec.ts` updated (the requisition's draft issue is now numbered); web unit tests for the
  issue, return and job card forms; Playwright step "Phase 3f-1: requisition to issue".
- Fixed on this branch: main's `e2e/phase1.spec.ts` lost the end of the 3e test and the start of the 4a comment in the
  3e/4a merge and did not parse; restored.
- Docs 03, 04, 07 and openapi.json updated. Stock in WIP route is `/stores/wip` (07 had `/stores/stock/wip`).

### Checked locally
API and web type checks; API unit specs touching the changed shared constants (265 pass); web unit tests for the new
forms (18 pass). The API e2e and Playwright run in CI only.

### Known limits (by design for this slice)
- A posted production return of the finished item cannot be cancelled (it is on the production order's progress,
  whose entries are never changed); correct it with a stock journal.
- Process times changed after a production return do not revalue finished goods already posted.
- Scrap returns bring the scrap item in at the rate given; they do not reduce a material line's WIP. **Fixed in 3f-2.**
- Serial IDs on an issue are free text until the serial register.

### Next
- Phase 3: review and merge `feat/phase3f2-reports-closeout` once CI is green; then Phase 3 is closed. Next: Phase 4 vendor bills (filling `billed_qty`), payments, credit and debit notes.
- Done in 3f-2 (below).

## Done: Phase 3 slice 3e, QC inward and rejection (branch `feat/phase3e-qc-rejection`, 2026-12-12)

Migration `20261224090000_phase3e_qc_rejection` (dated after 4a's `20261223090000`, which it shared a timestamp with before main was merged).

- **QC Inward (GAM)** `/quality/inward`: list, form from a GRN waiting for QC, record. Numbered `{T}/{B}/QC/nnnnn/{FY}`. Header: date, branch, GRN, vendor, godown, ref, remarks, rejected-stock location. Lines: item, stock type, GRN quantity, accepted, rejected with a reason, location. Accepted + rejected = inspected; partial inspection leaves the rest on QC hold. QC By (the submitter) and Auth By must differ (Approval Rules, plus a check constraint). Reject and cancel with a reason.
- **Stock on approval** (voucher type QC, adjusts): out of QC hold; accepted to fresh stock, rejected to rejected stock in a rejected-stock location, at the same cost. Rejected goods are never usable. GRN lines get `qc_accepted_qty` and `qc_rejected_qty`. `qc.accepted` and `qc.rejected` are raised after the commit.
- **Rejection Reasons** `/quality/rejection-reasons`: new keys `qc.rejection_reason.*` for Admin and Quality. Five generic reasons are seeded.
- **Rejection Memos** `/quality/rejection-memos`: one draft memo per rejected line, made by the GAM's approval (`{T}/{B}/RJM/nnnnn/{FY}`), with its own approval. A memo stays on record until the goods are returned. **Supplier Rejections** `/quality/supplier-rejections` shows counts and quantities by vendor, item and reason, with export.
- **Return gate pass**: made from a memo (Stores). It is an NGP gate pass with the new voucher type RTV (NGP series). Its approval posts the rejected stock out and clears the balance; the memo closes (CL) when everything is back.
- **Reopen on PO**: the buyer's decision only (`pur.po.edit`), with a reason, once per memo. It sets `pur_po_line.reopened_qty`; the PO opens again and the quantity shows on Pending PO items and as on order in the shortage list.
- **Shortage list**: goods waiting for QC count as on order. A rejection that leaves an order short shows again.
- **Phase 4 groundwork**: GRN lines expose `qcAcceptedQty`, `qcRejectedQty` and `billableQty`. **QC Pending** `/quality/pending` shrinks as QC is done.
- **My work**: GAMs and rejection memos waiting for me.
- **Grants**: migration `phase3e_qc_rejection` gives every qc key to Admin. Quality gets the working actions; Stores and Purchase can view GAMs and memos.
- **Tests**: unit `apps/api/src/quality/quality.spec.ts` and `apps/web/src/pages/quality/qcForm.test.ts`; e2e `apps/api/test/quality.e2e-spec.ts`; Playwright step "Phase 3e" (GRN to QC).
- **Docs**: 03, 04 (events and the QualityModule section), 07, `docs/openapi.json`.

### Choices made in this slice (say if any should change)

1. Goods waiting for QC count as on order in the shortage list, so they do not raise a second indent. A rejection takes them off.
2. A rejected quantity needs a rejected-stock location (a location marked "rejected" in the GRN's godown), chosen once per GAM. The accepted quantity stays in the GRN line's location.
3. Each rejected line gets its own rejection memo, made automatically as a draft. Only the reason and remarks can be changed on the memo. A memo is cancelled only with its GAM.
4. An approved GAM cannot be cancelled once its rejected goods are on a return gate pass or reopened on the PO.
5. Reopen is allowed once per memo, for all or part of the rejected quantity. The right used is `pur.po.edit`; no new key.
6. A return gate pass is not edited: to change it, cancel it and make it again from the memo.

### Checks run locally

API and web type checks; unit tests for the changed areas (API quality, roles, numbering, stores, purchase, masters, events: pass; web quality, stores and nav: pass); OpenAPI export. The e2e spec typechecks. The migration, the e2e spec and Playwright were not run locally because Docker is not available here; CI runs them.

### What remains

- CI result for the migration, the e2e spec and the Playwright step.
- Phase 4: debit note draft from `qc.rejected` for rejected goods already billed; the vendor bill filling `billed_qty` from `billableQty`.
- Later: GAM and memo print (PDF), serial numbers on GAM lines (Sr. No. List tab), Daily Inspection `/quality/inspection`, ageing and escalation of QC pending.

## Done: Phase 4 slice 4a, receipts and open items (branch `feat/phase4a-receipts-openitems`, 2026-12-11)

### Done
- Migration `20261223090000_phase4a_receipts_openitems` (renamed from 20261221090000 when main was merged, so it runs after 3c and 3d): acc_ledger_mapping, acc_voucher, acc_voucher_line, acc_ledger_entry (append-only trigger; deferred balance trigger per voucher), acc_open_item, acc_receipt, acc_allocation; mst_ledger.party_id; ord_order.receipts_covered; ord_invoice_clearance.payment_basis; checks (status, one-sided amounts, debit = credit, maker-checker, allocated within amount, settled within amount); voucher types SV, RCT, JV and standard posting ledgers with the mapping for every company; grants of the new keys to Admin and the seeded Accounts role.
- API (AccountsModule): voucher engine, ledger mapping with books lock date and Post pending invoices, party ledgers on approval, sales posting and open items on invoice.issued (advances held for the order applied), invoice cancel reverses and releases allocations, receipts (allocation oldest first or chosen, part payments, advances, later allocation, over-allocation refused, approval, numbering, cancel), journals, receivables with ageing, party balance, ledger view (hidden opening balance honoured), receipt.allocated handled by Orders.
- Invoice Clearance: posted receipts are the source for advance clients (`advanceRequired` vs cover); the manual marker is a labelled, audited fallback; `paymentBasis` recorded on release.
- Web: receipts, journals, receivables, party balance, ledger view, ledger mapping pages; Invoice Clearance payment card; Playwright step "Phase 4a: receipt and receivables".
- Tests: unit `apps/api/src/accounts/accounts.spec.ts` (balance, sales posting, allocation, ageing, clearance from receipts, keys), event handlers in `phase2-events.spec.ts`; e2e `apps/api/test/accounts.e2e-spec.ts` (flow invoice to open item to receipt to clearance, allocation rules, cancellations, ledger view, journals, append-only and balance triggers, stale rowVersion, maker-checker, period lock, tenant isolation, branch scope).
- After merging main: receipt and journal exports (`GET /accounts/receipts/export`, `/accounts/journals/export`; Export key; instrument columns left out for a role hiding bank_details) and the customer-only party picker (`/masters/parties?customer=true`).
- Docs 03, 04, 05, 07 and `docs/openapi.json` updated.

### Known gaps and next
- Opening balances: built in 4b (Opening Balances page). mst_ledger.opening_balance is still not posted; the Ledger View opening is the sum of postings before the from date in the branch.
- Credit clients: built in 4b (overdue open items and the credit limit).
- Receivables age by due date as on a date, but outstanding is today's (no as-of reconstruction of allocations).
- Later slices: vendor bills and payments (payables, three-way match), credit and debit notes through open items, ageing escalation job, owner role view of receivables.

## Done: Phase 3 slice 3d, gate pass and GRN (branch `feat/phase3d-gate-pass-grn`, merged in PR #22, 2026-12-11)

### Done (2026-12-11)

- **Gate Pass** `/stores/gate-passes`: returnable (RGP) and non-returnable (NGP), each its voucher type with its own number series; party, godown, purpose, expected return date (RGP), item lines with HSN, quantity and unit from the item; maker-checker approval through the Approval Rules (amount: value at purchase rates); the last approval posts the goods out of usable stock through the voucher type; returns tracked from return gate pass GRNs (the pass closes when all is back); reject and cancel with a reason (cancel reverses the stock, refused once goods came back).
- **Goods Receipt Note** `/stores/grn`: numbered `{T}/{B}/GR/{FY}/nnnnn` (the GR default changed; unused series took the new pattern in the migration); voucher types GRN, REP (new) and GRG (new), all +1 sharing the GR series; header and lines as asked; Pending PO items and Pending gate pass; GRN without a PO needs a reason; over-receipt refused unless the new company setting `grnOverReceiptPct` allows it; approval posts on QC hold (a check constraint keeps GRN lines on QC_HOLD), updates `grn_qty` and closes a fully received PO, raises `grn.posted` after the commit; cancel refused once QC acted, billed or the stock is gone.
- **GRN and Pending Views** `/stores/grn-pending`: pending PO items by vendor, GRNs waiting for QC (with age), GRNs not yet billed; filters, totals, export; rates hidden from roles that hide the purchase rate.
- **My work**: gate passes and GRNs waiting for me.
- **Grants**: no new keys (sto.gate_pass.* and sto.grn.* were in the catalog); migration `phase3d_gate_pass_grn` re-asserts them for Admin, gives Stores the working actions plus view of parties, currencies and POs, and Quality view of GRNs.
- **Tests**: unit `apps/api/src/stores/grn.spec.ts` (received quantity, tolerance, QC hold, PO close, returns, statuses, numbering, grants) and `apps/web/src/pages/stores/grnForm.test.ts`; e2e `apps/api/test/grn.e2e-spec.ts`; Playwright step "Phase 3d" in `e2e/phase1.spec.ts` (PO to GRN).
- **Docs**: 03, 04 (events and the Phase 3d section), 07, `docs/openapi.json`.

### Choices made in this slice (say if any should change)

1. "Only Stores raises a GRN" is the permission `sto.grn.create`, seeded only on Stores (and Admin, which holds every key); a company may grant it elsewhere in Role Master.
2. Rejected quantity on the GRN is refused at the gate (not taken in, not counted as received on the PO). QC rejection is the next slice.
3. Draft and submitted GRNs hold PO quantity against over-receipt (like 3c's indents); `grn_qty` counts authorised GRNs only.
4. A GRN against a PO takes the PO line's net rate and currency; returned gate pass goods come back at the pass's rate, also on QC hold.
5. GRNs not yet billed: goods receipt GRN lines whose quantity not rejected by QC is not all billed (`billed_qty`, for Phase 4 to fill).
6. Gate pass value for the Approval Rules: quantity at the item's purchase rate.

### Checks run locally

API and web type checks; unit tests for the changed areas (API stores, numbering, roles, purchase, events: pass; web stores and nav: pass); OpenAPI export. The migration, the e2e spec and Playwright were not run locally (no Docker): CI runs them.

### What remains

- CI result for the migration, the new e2e spec and the Playwright step.
- Next slice: QC Inward (moves QC hold to fresh or rejected, fills `qc_accepted_qty` and `qc_rejected_qty`, listens to `grn.posted`), rejection memo and return to vendor.
- Later: gate pass and GRN print (PDF), gate pass list export, serial numbers on GRN lines, Phase 4 vendor bill filling `billed_qty`.

## Done: Phase 3 slice 3c, purchase order (branch `feat/phase3c-purchase-order`, merged in PR #21, 2026-12-11)

### Done (2026-12-11)

- **Vendor Price Master** `/masters/vendor-prices` (new keys `mst.vendor_price.*`): vendor, item (the item's unit), currency, rate, from quantity, valid from and to, vendor part code; maker-checker approval through ApprovalService; no overlapping prices; rates hidden from roles that hide `purchase_rate` (they cannot save a price). Approved prices are a PO line's default rate (`vendorPriceOn`).
- **Purchase Orders** `/purchase/orders` (list, form, record): numbered `{T}/{B}/G/POI/{FY}/nnnn` on saving; header and lines as asked (vendor, address and GSTIN, branch, PO type, tax type, ref, required and delivery dates, QC type, currency and rate, payment terms, sales order and machine; lines with item, part code, unit, indent reference, quantity, rate, discount, delivery days, GST from the HSN rate on the PO date through the shared `lineTax`, amount, remarks); terms grid, tax summary and totals.
- **Pending indents**: a panel on the PO form and the page `/purchase/orders/from-indents` (draft POs grouped by vendor from the price master or as chosen). Partial quantities; one indent over several POs and one PO over several indents.
- **Approval**: Approval Rules with amount bands (`baseTotal`, the grand total in INR), maker-checker, next step above the approver's limit, PO Pending Authorisation (`/purchase/orders/pending`), reject and cancel with a reason, `po.approved` after the commit.
- **Indent quantities**: `pur_indent_line.po_qty` (on live POs) and new `po_auth_qty` (on authorised POs), kept in step in the PO transaction; an indent fully on authorised POs closes (CL) and reopens (AU) when such a PO is cancelled. Cancelling a PO gives its quantity back to the indent, Pending indents and the shortage list.
- **Shortage list**: `openPurchaseOrders()` now reads authorised PO lines not yet received (`openPoSupply`); open indents subtract only authorised PO quantity.
- **Purchase Lines View** `/purchase/po-lines`: ordered, received, pending, rate, delivery date and overdue; filters and export.
- **My work**: submitted indents, purchase orders and vendor prices.
- **Grants**: migration `phase3c_purchase_order` gives the new keys to Admin and the working actions to the seeded Purchase role (plus view of parties and orders for the pickers).
- **Tests**: unit `apps/api/src/purchase/purchase-order.spec.ts` (PO totals and tax, indent-to-PO quantity, open PO quantity, vendor prices, statuses, numbering, grants) and `apps/web/src/pages/purchase/poForm.test.ts`; e2e `apps/api/test/purchase-orders.e2e-spec.ts` (tenant isolation, branch and year scope, stale rowVersion, maker-checker with amount bands, partial quantities, cancel path, hidden rates, Lines View, My work); Playwright step "Phase 3c" in `e2e/phase1.spec.ts` (vendor price, Pending indents to PO, approved).
- **Docs**: 03, 04 (events table and the Phase 3c section), 07, `docs/openapi.json`.

### Choices made in this slice (say if any should change)

1. Vendor prices always need another user's approval, whatever the company setting `masterApprovalRequired` (a purchase rate is a commercial commitment).
2. A draft or submitted PO keeps its quantity "on indent" in the shortage list; it moves to "on order" only once authorised. It still holds the indent line against a second PO (no duplicate).
3. Pending indents shows authorised indents of the branch from any year (an indent approved late in a year is bought in the next).
4. Tax type has two values: GST (by the vendor's state) and No GST (import or outside GST).
5. No listener on `indent.approved`: Purchase makes the draft POs from Pending indents.
6. The Purchase Lines View route is `/purchase/po-lines` (07 had `/purchase/lines`).

### Checks run locally

API and web type checks; unit tests for the changed files (API purchase, numbering, roles, events: pass; web purchase and nav: pass); OpenAPI export. The e2e spec and Playwright were not run locally (the test database's Docker was not running): CI runs them.

### What remains

- CI result for the new e2e spec and the Playwright step.
- Later slices: PO print (PDF), PO amendment after authorisation, GRN against the PO (fills `grn_qty`, closes the PO), Stores' view of POs for receiving, export of the PO list itself.

## Done: Phase 3 slice 3b, shortage list and indent (branch `feat/phase3b-shortage-indent`, 2026-12-11)

- **Data** (migration `20261220090000_phase3b_shortage_indent`): mst_item_stock_level, pur_indent (+ line), sto_requisition (+ line), sto_issue (+ line, drafts only) with checks (statuses, departments, sources, maker-checker, quantities, levels); the IND series gets the branch code (`{T}/{B}/IND/{N:5}/{FY}`; unused series rows updated) and a new REQ series; new keys `pur.stock_level.*` and `sto.requisition.*` granted to Admin (admin-grant block); seeded Purchase, Production and Stores roles (never saved in Role Master) get their working rights (no approve or cancel).
- **API** (PurchaseModule): Material Shortage List with export and `shortage.calculated` (`ShortageService`; open POs read through `openPurchaseOrders`, empty until 3c); Raise indent; Indent CRUD with submit, approve (Approval Rules, maker-checker), reject and cancel with a reason, revise, `indent.approved` after the commit; the no-duplicate rule under a per-branch lock (also on resubmitting a rejected indent); the manual rule (reason, order, customised part or a new part code); automatic draft indent on `order.confirmed`; minimum stock levels; Requisitions with Issue (draft issue) and Indent. `MastersService.createItemIn` makes a part code inside the indent's transaction. `docs/openapi.json` regenerated (248 paths).
- **Web**: Purchase sidebar group: Material Shortage List (filters for order, item, dates, status and need; pick lines with a quantity and Raise indent; export; totals), Indents (list, manual indent form with new part code, record with actions and revisions), Minimum Stock Levels (inline form above the list); Requisitions in Stores (list, form, record with Send to Stores, Issue, Indent, Close, Cancel).
- **Tests**: API unit +17 (`purchase/purchase.spec`: shortage with stock, open POs and open indents, shared stock by delivery date, order-tied supply, rejected quantity returning, minimum stock with batches, no-duplicate, manual rule, statuses, numbering, grants) and +4 in `phase2-events.spec` (the 3b handlers; it now lists order.confirmed's two handlers, shortage.calculated and indent.approved); web unit +8 (`purchaseForm.test`) and the nav test; e2e `purchase.e2e-spec` (17: list and its sums, event, filters, hidden rates in list and export, Raise indent and IND numbering, no duplicate on raise, edit and resubmit, stale rowVersion, maker-checker and indent.approved after the commit, revise, reject returns the quantity, cancel reasons and rights, minimum stock levels and their rules, minimum-stock indent once, manual rule and new part code, requisition Issue and Indent once, automatic indent on confirmation and the production order on the lines, branch and year scope, tenant isolation); the numbering e2e tests expect the branch code in IND numbers; Playwright step "Phase 3b" (minimum stock level, shortage list, Raise indent, submitted, approved by the second user, line gone). Run locally: API and web type checks, the unit tests above, the e2e and Playwright specs type-checked; the e2e suite and Playwright were not run locally (no local e2e database; CI runs them).
- **Decisions taken in the build** (change if wrong): stock is shared across all open orders of the branch, earliest delivery date first, after each order's own POs and indents; usable stock less active order blocks counts as stock; the list shows the working year's orders (the calculation uses every open order of the branch); demand ends as production completes (no issue slice yet); minimum stock levels are per godown and add up per item for the branch, the reorder quantity fills up to the maximum in whole batches; Raise indent makes one indent per order and production order; indents are numbered on saving (like production orders), so a cancelled indent keeps its number; a manual indent needs an order, and a customised part is one Design added or changed in that order's BOM; a new part code made from an indent is bought out; the automatic indent on confirmation is entered as the user who cleared the order and has department Purchase; a requisition needs an order, production order or job card; Issue on a requisition makes one draft issue at a time with at most the free stock per line; cancel of indents and requisitions is a control right (Admin) like other documents.
- **Not in 3b**: purchase order (3c: draft POs on `indent.approved`, open POs in the shortage list), My work for indents, the issue page and posting (3f), job card register, the Purchase Lines View, ageing and escalation of pending indents.

## Done: Phase 3 slice 3a-2, godown on dispatch, stock journal and item ledger (branch `feat/phase3a2-godown-journal`, merged in PR #19, 2026-12-11)

- **Data** (migration `20261219090000_phase3a2_godown_journal`): sys_branch.godown_default_id (the main godown; set for existing branches to their first active godown by code); godown_id and location_id on dis_challan_line and dis_invoice_line (nullable: older lines keep none and work as before); used_doc_type, used_doc_id, used_qty, restored_at on ord_stock_block; sto_stock_journal (+ line) with checks (status, maker-checker, reason, direction, quantities); the AD voucher type points at sto.stock_journal; new keys `sto.stock_journal.*` granted to Admin (admin-grant block) and the working actions to seeded Stores roles.
- **API**: challan and invoice lines take a godown and location (default the main godown; GODOWN_NOT_IN_BRANCH, LOCATION_NOT_IN_GODOWN, LOCATION_REJECTED) and issue from there (STOCK_NOT_AVAILABLE_IN_GODOWN unless negative stock is allowed); `/dispatch/{challans,invoices}/godowns` lookup; cancelled dispatch restores the order's used-up blocks; Stock Journal (Approval Rules, AD numbering, posting by direction, decrease check per bucket, cancel reverses with the in-use guard); Item Ledger with running balance, filters and export; Branch main godown.
- **Web**: "From godown" picker on challan (order lines and item lines) and invoice lines with usable stock per godown and location; godown shown on the records; Stock Journal list, form and record; Item Ledger page opened from a Stock Statement row; Main godown on the Branch form; Item Ledger and Stock Journal in the Stores sidebar.
- **Tests**: API unit +10 (`stores/godown-journal.spec`: default godown, block use, restorable orders, journal totals, statuses, keys, running balance, place checks, block restore); web unit +7 (`stockJournalForm.test`, `places.test`; the challan form test checks places); e2e `stock-journal.e2e-spec` (14: main godown on the branch, godown lookup, line defaults and refusals, godown stock check incl. two lines of one place, negative stock, older lines, blocks restored after a challan and an invoice cancel, journal reason, stale rowVersion, maker-checker, two-step Approval Rules, AD numbering and posting, decrease refused, rejected stock written off, cancel guard, hidden rates, item ledger filters, opening and export, tenant isolation); Playwright step "Phase 3a-2" (stock journal posted, item ledger from the statement).
- **Decisions taken in the build** (change if wrong): the godown check comes after the branch check (blocks are per branch, not per godown); "any location" takes the godown's stock by location code; a restored block is a new block of the quantity used, not the old block reopened; a stock journal decrease is checked against its own bucket only (not against order blocks); the journal approval amount is the value moved either way; the item ledger's balance runs under the filters chosen and starts from the balance before the from date.
- **Not in 3a-2**: GRN, QC hold to fresh, issue and returns, valuation and ageing reports, year-end closing and opening-stock carry-forward (16_OPEN_QUESTIONS), the Swagger export (at the Phase 3 close-out).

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

Totals (84 pages, Home `/` not counted; recounted in 4a with Vendor Price Master and Ledger Mapping added): built 56, partly built 7, not started 21. Every Phase 2 page is built except My work and Order Stock Block (partly: see their rows). Home `/` is built (Home.tsx) and is now listed in 07. Old `/system/*` links redirect to `/admin/*`.

| Cluster | Page | Route (07) | Phase | Status | What exists, what is missing |
|---|---|---|---|---|---|
| Shell | Login | /login | 1 | Built | Company code, username, password, refresh tokens; a user without a branch cannot sign in; device approval (Registered Devices); password policy; sign-in lock after the company's limit of failures (429 with a clear message, audited LOGIN_LOCKED) and a limit per client address |
| Shell | Choose branch and year | /context | 1 | Built | After sign-in (skipped with one branch and a current year) and from the sidebar; sent as X-Branch and X-FY |
| Shell | My work | /my-work | 2 | Partly built | Submitted quotations, proformas, orders, BOMs, production orders, challans, invoices and masters this user may approve now (ApprovalService rules), grouped by type, oldest first, with age; link at the top of the sidebar. Missing: QC, hard stops, ageing escalation, the home-page summary |
| Shell | Global search results | /search | 2 | Built | Phase 2 close-out: documents (quotation, proforma, order, production order, challan, invoice) by number or party, parties by code, name or GSTIN, items by code or name; each type only with its view right; documents in the chosen branch and year and the Sales scope; grouped by type with status and a link. Ctrl+K shows pages, then 3 records per type, then "See all results". Missing: other phases' documents as they are built, search by serial number (use the serial register) |
| Shell | Profile and password | /profile | 1 | Built | Own name, username, email, branches and roles; change own password (current password checked, other sessions signed out, audited). An admin can still reset any password (Users) |
| Shell | Management View | /dashboard/management | 6 | Not started | |
| A Sales | Inquiry Entry | /sales/inquiries | 5 | Built | 5f: customer or prospect, source, products that hand off to a quotation or service request, owner and team, next action in My work, close and cancel, export. Missing: exhibition register, standard remarks |
| A Sales | Visit Entry | /sales/visits | 5 | Built | 5f: visit type, team, link to the inquiry, products and hand-offs as on an inquiry, next action in My work, export. Missing: the Others grid (head and remarks), print |
| A Sales | Sales Activity | /sales/activity | 5 | Not started | |
| A Sales | Customer Quotation Entry | /sales/quotations | 2 | Built | List (status and customer filters, saved filters, export), form and record view: party (approved customers in scope), contact, items (unit, HSN, GST rate in force on the date), qty, list rate, discount, cost and margin (hideable), CGST/SGST or IGST by state, payment and delivery terms, business terms, validity, notes, totals; QT numbering per branch; submit, approve (maker-checker, limits, Approval Rules), reject and cancel with a reason, close, customer accepted (event), revise (R1, R2 ...). Missing: PDF print, inquiry link, currency, principal |
| A Sales | Proforma Invoice | /sales/proformas | 2 | Built | Created from an accepted quotation (lines, terms, prices copied; GST at the proforma date), PRO numbering, customer PO, its own approval and statuses. Also from an order of an advance-payment customer (2d-1). Missing: advance received (Phase 4), print |
| A Sales | Order Entry | /orders | 2 | Built | List (status, type, draft filters, saved filters, export, BOM status: red when no BOM), form and record view (2b): customer, invoice-to, PO, 14 order types, business terms, lines with the GST rate of the order date, tax panel, totals; book, approve (maker-checker, Approval Rules), hold, release, cancel, split, revisions. 2c: an authorised order is held, edited (new revision, authorisation and clearance voided) and approved again; planning dates, BOM status and production orders on the record. Missing: timeline of the whole chain, print |
| A Sales | Customer Setup | /sales/customer-setup | 5 | Not started | |
| B Order control | Order Clearance | /orders/clearance | 2 | Built | Worklist (2b); clearing on the order record: payment terms confirmed, advance received, confirmed amount; another user than the maker; order.confirmed. Missing: several clearances per order (Confirm No), Make Invoice flag, production quantity |
| B Order control | Order Stock Block | /orders/stock-block | 2 | Built | List of blocks (2b); blocking on the order record within the line need and the usable stock of the branch from the stock ledger (3a), less other blocks; released on hold, cancel, split or by hand; used up when the order's goods are dispatched. Missing: block by godown |
| B Order control | Production Planning | /orders/planning | 2 | Built | Board (2c) of orders in planning: delivery (red when overdue), design, purchase and production dates, BOM status, production orders; dates set on the order record (ord.plan.edit). Missing: clash warning against shortage (Phase 3), drag on a calendar |
| B Order control | Invoice Clearance | /orders/invoice-clearance | 2 | Built | 2d-1: worklist with why each order is stopped, record view, Release (hard stop on payment, another user than the maker), Override with a reason (override log), payment marker until Phase 4 receipts, production-complete flag from production.completed |
| B Order control | Order Report | /reports/orders | 6 | Built | Views: booking, by month, by region, in hand, pending summary by customer, pending lines, stock against orders, BOM and purchase; filters month or dates, region, customer, status, branches; totals, export, PDF; every figure opens its list. Missing: buyer and division (not on an order) |
| C Purchase | Material Shortage List | /purchase/shortage | 3 | Built | 3b: per order BOM line and per item below its minimum: order, production order, item, required, stock, on order, on indent, shortage, status; filters (order, item, order dates, status, need), search, totals, export (no rate or value for a role hiding the purchase rate); pick lines with a quantity and Raise indent. Missing: open POs (3c), saved filters |
| C Purchase | Indent List | /purchase/indents | 3 | Built | 3b: list (status filter, search), manual indent form (order, production order, machine, reason, customised parts or a new part code), record with lines (source, stock, min and max, rate unless hidden), submit, approve, reject, cancel, revise, revisions. Missing: export, print, My work entry, draft POs (3c) |
| C Purchase | Minimum Stock Levels | /purchase/stock-levels | 3 | Built | 3b: item, godown, minimum, maximum, batch, usable stock in the godown, active; inline add and edit |
| C Purchase | Purchase Order | /purchase/orders | 3 | Built | 3c: list, form with Pending indents and terms, record with tax and totals; PO Pending Authorisation; Pending indents to draft POs by vendor. Missing: print, amendment after authorisation |
| C Purchase | Purchase Lines View | /purchase/po-lines | 3 | Built | 3c: ordered, received, pending, rate, delivery and overdue; filters, export |
| C Purchase | Vendor Price Master | /masters/vendor-prices | 3 | Built | 3c: vendor, item, currency, rate, from quantity, validity; maker-checker |
| D Stores and QC | Gate Pass | /stores/gate-passes | 3 | Built | 3d: RGP and NGP with own series, stock out through the voucher type, returns tracked. Missing: print, list export |
| D Stores and QC | Goods Receipt Note | /stores/grn | 3 | Built | 3d: against PO (tolerance, PO close) or returned gate pass, posted on QC hold. Missing: serials, print |
| D Stores and QC | GRN and Pending Views | /stores/grn-pending | 3 | Built | 3d: pending PO items, GRNs waiting for QC, GRNs not billed; export |
| D Stores and QC | QC Inward | /quality/inward | 3 | Built | 3e: list, form from a GRN, record; QC By and Auth By differ; stock to fresh or rejected; memos. Missing: print, serial numbers |
| D Stores and QC | QC Pending | /quality/pending | 3 | Built | 3e: GRN lines waiting for QC with age, export |
| D Stores and QC | Rejection Memos | /quality/rejection-memos | 3 | Built | 3e: approval, return gate pass (RTV), reopen on PO. Missing: debit note (Phase 4), print |
| D Stores and QC | Supplier Rejections | /quality/supplier-rejections | 3 | Built | 3e: by vendor, item and reason, export |
| D Stores and QC | Rejection Reasons | /quality/rejection-reasons | 3 | Built | 3e |
| D Stores and QC | Daily Inspection | /quality/daily-inspection | 3 | Built | 3f-2: list (filters status, result, subject, shift, dates; export), form (item, process or machine, shift, inspector, parameters pass or fail with value, job card or production order), approval; failed inspections on the job card |
| D Stores and QC | Stock Statement | /stores/stock-statement | 3 | Built | 3a: by item, godown, location and stock type from the stock ledger, usable flag, quantity, rate and value (FIFO or weighted average), as-on date, filters, saved filters, export, totals; no rate or value for a role hiding the purchase rate. Missing: item ledger drill-down, valuation and ageing reports |
| D Stores and QC | Requisition | /stores/requisitions | 3 | Built | 3b: list, form (production order, order or job card, godown, lines), record (asked, issued, free stock), Send to Stores, Issue (a draft issue), Indent (a draft indent for what stock lacks), Close, Cancel with a reason. Missing: the issue page and posting (3f), job card link |
| D Stores and QC | Item Ledger | /stores/item-ledger | 3 | Built | 3a-2: one item's ledger rows with in, out and running balance; godown, location, stock type, voucher type and date filters; opening and closing; export; hidden rates; opened from the Stock Statement |
| D Stores and QC | Stock Journal | /stores/stock-journal | 3 | Built | 3a-2: reason, lines with increase or decrease; Approval Rules, AD number on posting; cancel reverses (refused when used) |
| D Stores and QC | Opening Stock | /stores/opening-stock | 3 | Built | 3a: lines by item, godown, location, stock type, qty, rate; Approval Rules, OS number on posting; cancel reverses (refused when used); Excel import with preview. Missing: print |
| I Admin and masters | Voucher Types | /masters/voucher-types | 3 | Built | 3a: code (fixed), name, number series, stock effect (+1, 0, -1, adjusts); standard types seeded. Missing: allow print, auto-print flags |
| I Admin and masters | Godown Locations, Location Types | /masters/locations, /masters/location-types | 3 | Built | 3a: tree per godown, rejected-stock flag; the godown form shows the tree |
| D Stores and QC | Stock in WIP | /stores/wip | 3 | Built | 3f-1: by job card or production order and item, issued, returned, consumed, in WIP, value unless hidden; 3f-2: scrap recorded against a material |
| D Stores and QC | Item Consumption | /stores/stock/consumption | 3 | Built | 3f-2: issued less returned by item, job card or order, for a period |
| D Stores and QC | Stock Valuation | /stores/stock/valuation | 3 | Built | 3f-2: per item at the company method as on a date |
| D Stores and QC | Stock Ageing | /stores/stock/ageing | 3 | Built | 3f-2: age buckets from the ledger |
| D Stores and QC | Non-moving Stock | /stores/stock/non-moving | 3 | Built | 3f-2: no movement in N days |
| D Stores and QC | Issue to Production | /stores/issues | 3 | Built | 3f-1: list, form (Pending Requisition or from a job card), record with returns |
| D Stores and QC | Issue and Production Returns | /stores/issue-returns | 3 | Built | 3f-1: IR and PR; 3f-2: scrap names its material |
| D Stores and QC | Min and Max Report | /stores/stock/min-max | 3 | Built | 3f-2: below minimum, above maximum, suggested order in batches, raise indent |
| E Production | Bill of Material | /production/boms | 2 | Built | List, form and record view (2c): one master BOM per product model; lines with item, quantity per unit, unit, scrap; cost roll-up (hidden with cost_price); submit, approve through Approval Rules (maker-checker), reject with a reason, revise (revision + 1, history kept); orders that copied it. Design only. Missing: multi-level (sub-BOM), make or buy per line, drawing revision, vendor, copy from another BOM, BOM import |
| E Production | Production Order List | /production/orders | 2 | Built | List, form and record view (2c): S.O. Production from a cleared order in planning, per product within the pending quantity and with order BOM lines; PROD number with the branch code; own approval; progress entries (order to Part Execute, then Completed and production.completed); cancel before anything is made. Missing: Sub Production and Production Stock types, material availability (red or green) until the Phase 3 stock ledger, job cards |
| E Production | Manufacturing Job Card | /production/job-cards | 3 | Built | 3f-1: material and process cost, approval, New requisition, Issue, Produce item; 3f-2: Issue Return All, New inspection, failed inspections |
| E Production | Order BOMs (added in 2c) | /production/order-boms | 2 | Built | List of authorised orders with BOM status (red: none, amber: some products, green: all; filter No BOM yet) and the order BOM page: lines per product, copied from the master (revision kept) or added, changed for this order only, quantity to issue, copy from master. Design (prd.order_bom) |
| F Dispatch | Invoice Entry | /dispatch/invoices | 2 | Built | 2d-1; 2d-2 adds the challan link, serials per line and the e-invoice panel with Retry |
| F Dispatch | Dispatch Serial Numbers | /dispatch/serials | 2 | Built | 2d-2: register, search, dispatched or released |
| F Dispatch | Dispatch Challan | /dispatch/challans | 2 | Built | 2d-2: one click from a released order and to the invoice; setting `challanRequiredBeforeInvoice` enforced |
| F Dispatch | Challan Returns | /dispatch/challan-returns | 5 | Built | 5e: goods out on returnable and sample challans of any year, still out, overdue, returned; receive back into a return GRN on QC hold at cost, with serial numbers; export. Missing: billing a sample that is kept |
| F Dispatch | Pending IRN | /dispatch/einvoice/pending | 2 | Built | 2d-2: invoices whose IRN or its cancel is pending or failed |
| F Dispatch | Invoice Report | /reports/invoices | 6 | Built | Views: invoices, by industry, by region, dispatch details, pending orders, production and invoice; filters month or dates, region, industry, customer, branches; totals, export, PDF. Missing: item group and category |
| G Accounts | Vendor Bill | /accounts/vendor-bills | 4 | Built | 4b: GRN lines of a PO or GRN, three-way match (QC accepted quantity, PO rate, tolerances), hard stop, Admin override with reason, duplicate vendor invoice check, HSN tax, TDS, posting and payable open item, export. 4c-1: expense and service lines (expense ledger, SAC, no GRN) |
| G Accounts | Vendor Payment | /accounts/vendor-payments | 4 | Built | 4b: open bills oldest first or chosen, part payment, advance and later allocation, TDS, cheque details, approval, cancel reverses, export |
| G Accounts | Opening Balances | /accounts/opening-balances | 4 | Built | 4b: ledger balances and open bills per branch and year, suspense, approval, locked by trigger, export |
| G Accounts | TDS Sections | /accounts/tds-sections | 4 | Built | 4b: dated rates, approval (maker-checker), end a rate, export |
| G Accounts | Receipt | /accounts/receipts | 4 | Built | 4a: party, bank or cash, allocation oldest first or chosen, advances and later allocation, approval and RCT numbering, cancel reverses, export |
| G Accounts | Cheque Return | /accounts/cheque-returns | 6 | Built | Follow-up: picks a posted bank receipt of any year; maker-checker; CQR number; Dr party, Cr bank in the working year; the bills are open again; the receipt is Returned; cancel with a reason; export, print |
| G Accounts | Journal | /accounts/journals | 4 | Built | 4a: balanced lines, reason, approval, JV numbering, cancel reverses, export |
| G Accounts | Debit and Credit Notes | /accounts/notes | 4 | Built | 4b: against a bill or an invoice, QC rejection memos, tax, posting, open-item adjustment, cancel, export. 4c-1: the leftover applied to other bills or invoices; credit note e-invoice (status, jobs, retry) |
| G Accounts | TDS Challans | /accounts/tds-challans | 4 | Built | 4c-1: challan no, date, BSR code, period, paid on, amounts; rowVersion; deactivate with reason; export |
| G Accounts | TDS Return | /accounts/tds-return | 4 | Built | 4c-1: deductions with their challan, section summary (deducted, deposited, to deposit), three-sheet export |
| G Accounts | Vendor Outstanding, Payables Ageing, Vendor Ledger, Bill-wise Settlement, TDS Report | /accounts/vendor-outstanding and others | 4 | Built | 4b: filters, totals, export |
| G Accounts | Ledger View | /accounts/ledger | 4 | Built | 4a: rows with running balance, date and voucher filters, export, hidden opening balance honoured. Missing: master opening balances (Opening Balance Entry) |
| G Accounts | Ledger Mapping | /accounts/ledger-mapping | 4 | Built | 4a: posting ledgers, bank and cash ledgers, books lock date, post pending invoices |
| G Accounts | Party Balance | /accounts/party-balance | 4 | Built | 4a: customer ledger balance, open bills, advance; export |
| G Accounts | Receivables | /accounts/receivables | 4 | Built | 4a: open bills by party with ageing buckets as on a date, party bills, export. Missing: as-of outstanding, escalation |
| G Accounts | Ledger Master | /masters/ledgers | 1 | Partly built | Code, name, fixed group (asset, liability, income, expense), opening balance. Excel import, maker-checker, filters by group, saved filters, export. Missing: account groups master, party link, GST nature, payment term (Phase 4 needs) |
| G Accounts | Currency Master | /masters/currencies | 1 | Built | Code (fixed), name, symbol, rate to INR (INR always 1); 8 common currencies seeded without rates |
| G Accounts | Payment Terms | /masters/payment-terms | 1 | Built | Code, name, advance and balance % (add up to 100), trigger (order, dispatch, delivery, invoice), days |
| H After-sales | Service Request | /service/requests | 5 | Built | 5a: find the machine by serial (product, customer, invoice, warranty on the date, earlier requests) or choose the product; service type and type of service, complaint, engineer and team, charges, visits; SR numbering, Approval Rules on the estimated charges, maker-checker; visits and Close while assigned; list with filters and export. Missing: My work, service invoice for a chargeable visit, print |
| H After-sales | Warranty Register | /service/warranty | 5 | Built | 5a: machines sold from the branch on issued invoices with serial, customer, invoice and warranty dates; warranty on a chosen date, ending between, search, export. Warranty from the invoice date for the item's months or the company default (Settings) |
| H After-sales | Free Replacement Req | /service/free-replacements | 5 | Built | 5b: warranty check from the serial or the invoice date, quantity within the invoice, FR numbering, Approval Rules on the value, maker-checker; the approval makes the PR_FR order at 100% discount; FOC invoice with no payment step and no posting; new serial linked; My work. Missing: print |
| H After-sales | Repair JobCard | /service/repairs | 5 | Built | 5c: machine from a repair GRN on QC hold, warranty from the serial or invoice, parts and labour with Approval Rules, maker-checker, work done with test report and parts issue, service order and SINV invoice when chargeable, repair-return challan, close; My work. Missing: print, photos |
| H After-sales | Sales Return | /service/returns | 5 | Built | 5d: against an issued invoice of the branch with its serials, reason and decision, Approval Rules on the value, maker-checker, return GRN on QC hold at cost, QC inward, then credit note (with its e-invoice), free order or repair job card; My work. Missing: print |
| I Admin and masters | Pending Approvals | /masters/approvals | 1 | Built | Submitted parties, items and ledgers; approve (maker-checker, Approval Rules) or reject with a reason; opens for anyone with Approve on any of the three and shows only the lists they may approve |
| I Admin and masters | Party Master | /masters/parties | 1 | Partly built | Code, name, type (customer, vendor, both), GSTIN with format check, PAN, city, state (from the city or GSTIN; a mismatch is refused) and payment terms from their masters, phone, email; Excel import (cities created when missing). Missing: party roles (customer, supplier, principal, transporter, group company), addresses, contacts, category, duplicate check on GSTIN and name, GSTIN lookup. Built since: marketing user (2a), maker-checker (master approval), region and industry (from their masters) |
| I Admin and masters | Regions, Industries | /masters/regions, /masters/industries | 6 | Built | Name, unique whatever its case or spacing; 36 states and UTs and 17 industries seeded |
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
| I Admin and masters | Communication | /admin/communication | 5 | Built | 5g: templates with fields, message log with retry, one message to a party, bulk messages with preview, approval by another user and progress; background queue; test providers only, refused in production. Missing: a real email and SMS provider (owner to choose), attachments, WhatsApp, scheduled sending |
| I Admin and masters | Staff Expenses | /expenses | 5 | Built | 5h: four kinds (cash voucher, petrol bill, T.A. bill, tour advance) as the user's own claims, expense heads, petrol km times rate, tour advance settled by one T.A. bill, reporting head approves through Approval Rules (maker-checker), booked on approval and paid by Accounts vendor payment with allocation, cancel reverses, visibility by reporting tree, My work, export. Missing: the Events entry, receipts or attachments, a user-to-party link, print |

## Next
- Phase 5: merge PRs #37 (5b), #38 (5c), #39 (5d), #40 (5e), #41 (5f), #42 (5g), #43 (5h), then the close-out, in that order (each branch includes the one before); fix what CI finds in the e2e and Playwright steps that were written without being run locally; the owner answers the Phase 5 questions in 16. Then Phase 6 (reports, Management View, ageing and escalation jobs).
0. Review and merge `feat/phase4c1-expense-bills` (after `feat/phase4b-fix`; CI runs the e2e suites not run locally). Earlier: review and merge `feat/phase4b-bills-payments` (CI runs unit, e2e and the Playwright path; the full e2e suite and Playwright were not run locally). Then: look at the 4a balance-trigger test (Known issues in 4b); a Phase 4 Playwright step and demo; notes' e-invoice; bills without a GRN; year-end closing and carry-forward before a second financial year (16_OPEN_QUESTIONS).
2. Owner: choose the GSP (01 #10 names none) and get sandbox credentials; then build its adapter behind `GspAdapter` and test it against the sandbox. Until then production cannot issue IRNs (FAKE is refused there).
3. Phase 3 (stores): stock ledger, so Order Stock Block has real stock, stock leaves on the challan, production shows material availability, and the serial register links to production orders; shortage, indent, PO, gate pass, GRN, QC.
4. Phase 2 items left open (not in its "done when"): print of quotation, proforma, order, challan and invoice; record timeline of the whole chain; My work escalation and home summary; web unit tests for the sales, orders and production pages; BOM import, sub-BOMs, production order types Sub Production and Production Stock; returnable challan return flow; a separate e-way bill for a challan.
