# 14 Build plan

Source: Technical Design phases, aligned with what the owner decided (Role Master and masters first, then quotation to invoice with GST, then accounts, Management View last). The earlier v1 plan used a different split; this one replaces it.

| Phase | Build | Done when |
|---|---|---|
| 0 | Repository, Docker, CI, database, Prisma, login, tenant and branch, shared types | A user can log in and see an empty shell |
| 1 | Roles and permissions, users, devices, numbering, audit; masters (party, geography, item, UOM, HSN and tax, currency, payment terms, godown, machine, ledger); Excel import tools | Masters can be created, approved and imported; permissions hide screens |
| 2 | Quotation, proforma, order, order clearance, stock block, planning, BOM (master and order BOM), production order, invoice clearance, invoice with e-invoice and e-way bill, challan, dispatch serials, My work | One order runs from quotation to invoice end to end |
| 3 | Shortage, indent, PO, gate pass, GRN, QC, stock ledger and stock reports | Shortage becomes a PO, goods are received, QC releases stock |
| 4 | Vendor bill with three-way match, payment, receipt with allocation, journal, debit and credit notes, ledgers, receivables | An invoice can be collected and a bill paid with allocation |
| 5 | Service, free replacement, repair job card, sales return, sales activity, communication, staff expense | After-sales and support modules work |
| 6 | Reports, Management View, ageing and escalation jobs | Owners see the five reports |

Each phase ends with: unit tests on the rules, API tests on the flow, one Playwright path, a Swagger export and a demo on sample data. Tenant isolation tests (a user of tenant A can never read tenant B) and permission guard tests are mandatory from Phase 1.

## Phase 1 pages so far

Login, choose branch and year, app shell and home, Profile, Role Master, Users, Branches, Financial Years, Settings, Party Master, Item Master, Ledger Master, Geography, Currency, Payment Terms, Units of Measure, GST Rates, HSN and SAC, Godowns, Machines, Data Import, Audit Log. What each still lacks is in the Pages coverage table of `15_CURRENT_STATUS.md`.

## Phase 1 gaps

Closed, with tests: refresh tokens; per-request permission check; cross-tenant role check; e2e tests for tenant isolation and route guards; permission catalog by owning module; the 12 seeded roles with their keys, Admin editable, never zero active Admins; rowVersion on every edit including Settings; standard columns on every table; hidden fields removed on every request and response (imports included); audit in the same transaction as the change; list envelope and error shape; CI; branch and financial year (masters, choice at login, X-Branch and X-FY, branch access from sys_user_branch, per-branch numbering); invoice series per GSTIN; reference masters (geography, currency, payment terms, UOM, GST rates, HSN and SAC, godown, machine) with generic standard data, linked to item, party and branch, with imports for cities and HSN; profile and own password change; Number Series page (series per type, branch or GSTIN and year; pattern, padding, restart rule, next-number preview; pattern fixed once numbers are issued); Approval Rules page with WorkflowModule (rules by document type, step and amount band; ApprovalService decides the next approver, maker-checker, audited); Registered Devices (approval of new devices as a company setting, Admins and the first sign-in exempt; a blocked device refused on its next request); maker-checker on parties, items and ledgers (company setting, through ApprovalService; only approved masters usable on documents).

Still open: ledger import, Sales' own-party scope, godown storage locations (tree, with Stores in Phase 3).

## Order of work inside later phases

Phase 2 internal order: Quotation, Proforma, Order Entry with business terms and tax panel, Order Clearance, Stock Block, BOM, Planning and Production Order, Invoice Clearance, Invoice with GSP jobs, Challan, serials, My work.
