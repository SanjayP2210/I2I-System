# 14 Build plan

Source: Technical Design phases, aligned with what the owner decided (Role Master and masters first, then quotation to invoice with GST, then accounts, Management View last). The earlier v1 plan used a different split; this one replaces it.

| Phase | Build | Done when |
|---|---|---|
| 0 | Repository, Docker, CI, database, Prisma, login, tenant and branch, shared types | A user can log in and see an empty shell |
| 1 | Roles and permissions, users, devices, numbering, audit; masters (party, geography, item, UOM, HSN and tax, currency, payment terms, godown, machine, ledger); Excel import tools | Masters can be created, approved and imported; permissions hide screens |
| 2 | Quotation, proforma, order, order clearance, stock block, planning, BOM (master and order BOM), production order, invoice clearance, invoice with e-invoice and e-way bill, challan, dispatch serials, My work, global search | One order runs from quotation to invoice end to end (closed 2026-12-11) |
| 3 | Shortage, indent, PO, gate pass, GRN, QC, stock ledger and stock reports (slice 3a, stock foundation, built) | Shortage becomes a PO, goods are received, QC releases stock |
| 4 | Vendor bill with three-way match, payment, receipt with allocation, journal, debit and credit notes, ledgers, receivables | An invoice can be collected and a bill paid with allocation |
| 5 | Service, free replacement, repair job card, sales return, sales activity, communication, staff expense | After-sales and support modules work |
| 6 | Reports, Management View, ageing and escalation jobs | Owners see the five reports |

Each phase ends with: unit tests on the rules, API tests on the flow, one Playwright path, a Swagger export and a demo on sample data. Tenant isolation tests (a user of tenant A can never read tenant B) and permission guard tests are mandatory from Phase 1.

## Phase 1 pages so far

Login, choose branch and year, app shell and home, Profile, Role Master, Users, Branches, Financial Years, Settings, Party Master, Item Master, Ledger Master, Geography, Currency, Payment Terms, Units of Measure, GST Rates, HSN and SAC, Godowns, Machines, Data Import, Audit Log. What each still lacks is in the Pages coverage table of `15_CURRENT_STATUS.md`.

## Phase 1 gaps

Closed, with tests: refresh tokens; per-request permission check; cross-tenant role check; e2e tests for tenant isolation and route guards; permission catalog by owning module; the 12 seeded roles with their keys, Admin editable, never zero active Admins; rowVersion on every edit including Settings; standard columns on every table; hidden fields removed on every request and response (imports included); audit in the same transaction as the change; list envelope and error shape; CI; branch and financial year (masters, choice at login, X-Branch and X-FY, branch access from sys_user_branch, per-branch numbering); invoice series per GSTIN; reference masters (geography, currency, payment terms, UOM, GST rates, HSN and SAC, godown, machine) with generic standard data, linked to item, party and branch, with imports for cities and HSN; profile and own password change; Number Series page (series per type, branch or GSTIN and year; pattern, padding, restart rule, next-number preview; pattern fixed once numbers are issued); Approval Rules page with WorkflowModule (rules by document type, step and amount band; ApprovalService decides the next approver, maker-checker, audited); Registered Devices (approval of new devices as a company setting, Admins and the first sign-in exempt; a blocked device refused on its next request); maker-checker on parties, items and ledgers (company setting, through ApprovalService; only approved masters usable on documents).

Closed at the Phase 1 close-out (2026-12-10, branch `feat/phase1-closeout`): ledger Excel import (dry run, clean rows only, hidden fields, master approval); Pending Approvals for any approver of parties, items or ledgers; password policy (company minimum length, not the username, not a common password) and sign-in rate limits (lock per username with a 429 message and a LOGIN_LOCKED audit entry, limit per client address); sidebar grouped by cluster; saved filters and Export (Export permission) on every master list.

Phase-end checks (all pass): unit tests on the rules; API tests on the flows (e2e, each run on its own database); one Playwright path (`e2e/phase1.spec.ts`: sign in, choose branch and year, create a party and an item, set up a number series and an approval rule; `npm run test:ui`, also in CI); the Swagger export `docs/openapi.json` (`npm run docs:openapi`, kept current by an e2e test); the demo on sample data (`docs/DEMO_PHASE1.md`).

**Phase 1 is closed.** Moved on: Sales' own-party scope goes to Phase 2 with Quotation and Order Entry (the documents it limits); godown storage locations (tree) come with Stores in Phase 3; BOM import with BOM in Phase 2.

## Order of work inside later phases

Phase 2 internal order: Quotation, Proforma (both built in slice 2a, with Sales scope and My work, first version), Order Entry with business terms and tax panel, Order Clearance, Stock Block (built in slice 2b; stock reads zero until the Phase 3 ledger), part codes, master BOM, order BOM, Planning and Production Order (built in slice 2c, with the hold, edit, approve-again path of an authorised order), Invoice Clearance and Invoice Entry (slice 2d-1: API, web pages, unit, e2e and Playwright tests; with the owner's addendum 01 #38 to #41: Support books orders, proforma from an order, payment-received marker, tax category), the e-invoice and e-way bill GSP jobs, Challan, serials (slice 2d-2: built with the GSP adapter, a FAKE test provider, BullMQ jobs, Dispatch Challan with the setting challanRequiredBeforeInvoice, the dispatch serial register, their pages, unit, e2e and Playwright tests; a real GSP adapter is still to be chosen and built), My work.

## Phase 2 close-out (2026-12-11, branch `feat/phase2-closeout`)

**Phase 2 is closed.** The "done when" holds: one order runs from quotation to invoice end to end. Checked against the code, step by step: quotation approved and accepted; `quotation.accepted` makes the draft order; booked, approved (order BOM copied), cleared at gate 1 (`order.confirmed` opens Invoice Clearance), moved to planning; production order approved and completed (`production.completed` marks the clearance request); released at gate 2 (payment marker or a logged override); challan with serial numbers, DC number; invoice from the challan, INV number per GSTIN, IRN and e-way bill through the GSP job; the order Executed. The browser path `e2e/phase1.spec.ts` runs that one order through every step, ending with Ctrl+K and Search finding its documents.

Phase-end checks: unit tests on the rules (including `phase2-events.spec`: every Phase 2 event has its handler with a test, or 04 says it has none yet); API tests on the flows (e2e, including `search`); the Playwright path; the Swagger export `docs/openapi.json` (193 paths); the demo `docs/DEMO_PHASE2.md`.

Moved on, not part of the "done when": a real GSP adapter (the FAKE test provider stands in; production refuses it) is the next task; stock on hand, stock leaving on the challan and material availability come with the Phase 3 stock ledger; receipts replace the payment marker and `invoice.issued` posts the open item in Phase 4; returnable challan return flow and warranty from serials in Phase 5; print of documents, sub-BOMs, BOM import and the production order types Sub Production and Production Stock are open items in `15_CURRENT_STATUS.md`.

## Phase 3 order of work

Phase 3 is built in slices, each with its unit, e2e and Playwright tests:

- **3a stock foundation (built 2026-12-11, branch `feat/phase3a-stock-foundation`)**: voucher types as data (`sys_voucher_type`, stock effect +1, 0, -1 or ADJ; seeded standard types), location types and the location tree in godowns (rejected-stock flag), Opening Stock (Approval Rules, OS series, Excel import with dry run), the append-only stock ledger with reversing rows, stock types FRESH, QC_HOLD and REJECTED (only fresh stock outside rejected locations is usable), valuation by the company setting (FIFO or WEIGHTED_AVG), `StockLedgerService` (post, reverse, usable, balances, allocate, dispatch), Order Stock Block against real stock, challan and invoice posting through their voucher type (refused beyond usable stock unless the setting `allowNegativeStock`), Stock Statement.
- **3a-2 godown and journal (built 2026-12-11, branch `feat/phase3a2-godown-journal`)**: godown and location on every challan and invoice line (default the branch's main godown; stock checked in that godown; older lines keep working), order blocks restored when a dispatch is cancelled, Stock Journal (AD voucher type, Approval Rules, numbering, posting by direction), Item Ledger drill-down from the Stock Statement. Done when: a dispatch takes stock from the godown chosen and is refused beyond it; a cancelled dispatch gives the order its blocks back; a journal approved by a second user posts its increases and decreases; the item ledger shows each movement with its balance.
- 3b next: shortage list and indent (manual and from shortage), with the minimum stock levels.
- 3c: purchase order; 3d: gate pass and GRN (stock in on QC hold); 3e: QC inward (accept to fresh, reject to the rejected location), rejection memo and return gate pass; 3f: issue to production and returns, stock journal (ADJ), the other stock reports (WIP, consumption, min and max). Then the Phase 3 close-out against the "done when".
