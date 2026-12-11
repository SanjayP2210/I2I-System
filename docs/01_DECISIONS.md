# 01 Decisions already made (do not re-ask the owner)

| # | Topic | Decision |
|---|---|---|
| 1 | Product name | I2I ERP System (the name "I2I System" was taken). Logo: isometric cube |
| 2 | Business model | Sellable multi-tenant SaaS for Indian discrete manufacturers |
| 3 | Frontend | React 18 + TypeScript + Vite |
| 4 | Backend | NestJS 10 on Node 20 |
| 5 | Database | PostgreSQL 16 with Prisma |
| 6 | Tenancy | One shared database, tenant_id on every table. Row-level security can be added later |
| 7 | Approval limits | Never hardcoded. Set per role in Role Master (`sys_role_permission.approval_limit`, null = unlimited) |
| 8 | Challan before invoice | Tenant setting `challanRequiredBeforeInvoice` |
| 9 | Stock valuation | Tenant setting `stockValuation`: FIFO or WEIGHTED_AVG |
| 10 | GST e-invoice and e-way bill | Through a GSP. Each client enters its own credentials in Settings. Runs as background jobs with `int_einvoice_log` |
| 11 | Data migration | No raw import of old data. Excel import with validation, dry-run preview and clean rows only |
| 12 | Build order | Multi-tenant DB + Role Master + Masters first; then Quotation-to-Invoice with GST; then Accounts; Management View last |
| 13 | Role Master | First thing built because security depends on it |
| 14 | Dispatch Challan and Sales Return | Included, as flows around invoice (see `10_LOCKED_PAGES_DESIGN.md`) |
| 15 | Order number prefix | New orders use `OP`; `OB` is only the status of imported legacy orders |
| 16 | Permission key format | `<short module>.<resource>.<action>` using the short prefix (sal, ord, pur, sto, qc, prd, dis, acc, ser, exp, mst, sys, rpt) |
| 17 | Roles | The 12 role keys in `05_ROLES_PERMISSIONS.md` |
| 18 | Hybrid BOM | Master BOM per model; per-order copy that Design may change |
| 19 | QC | Separate QC step; rejected quantity never becomes usable stock |
| 20 | Payment matching | Open items with allocation; vendor bill covers accepted quantity only |
| 21 | UI library | Tailwind + shadcn-style components (working proposal; owner did not object) |
| 22 | Hosting | Docker for now; cloud provider and data residency not chosen |
| 23 | Data privacy | No live client names, amounts or credentials anywhere in the project |
| 24 | Permission catalog | Keys follow `05_ROLES_PERMISSIONS.md`: invoice is `dis.invoice`, sales return is `ser.sales_return`, resources are singular (`sys.role`, `sys.user`, `sys.setting`), all 13 module groups are in the catalog, documents have a `cancel` action and invoice clearance has `ord.invoice_clearance.override`. Decided 2026-12-09 |
| 25 | Seeded roles | `sys_role.key` holds the role key. The 12 role keys are created for every company. Admin is detected by the key `admin`, never by the role's name. Decided 2026-12-09 |
| 26 | Admin role rights | Admin can edit every role, the Admin role included, except the Admin role's own `sys.role.edit` and `sys.user.edit`. So Admin's rights, limits and hidden fields come from its role like any other role's. Decided 2026-12-09 |
| 27 | Admin count | Never zero active Admins (replaces the "at least two Admins" proposal) |
| 28 | Table names | Keep `sys_fy` and `mst_ledger` |
| 29 | Column rules | Every table has all the standard columns. Money is numeric(18,2), rates numeric(18,4). `sys_number_series.branch_id` is nullable |
| 30 | Saving edits | Updates use PUT with `rowVersion`; a stale `rowVersion` gets 409. Settings included |
| 31 | Numbering and statuses | New orders use the `OP` series. Default series also cover `POI` (PO) and `RJC` (repair job card). Invoice and gate-pass patterns are tenant settings with a neutral default. Order status codes and allowed transitions live in `packages/shared` |
| 32 | Hidden fields and audit | Hidden fields are removed by a server interceptor on every request and response (file imports apply the same rule). The audit row is written in the same transaction as the change |
| 33 | API shapes | Lists return `{ items, total, page, pageSize }`. Errors return `code`, `message`, field errors and a correlation id. Keep the `pageSize` parameter and `/auth/me` |
| 34 | Admin pages | Admin pages live under `/admin/*`, including Settings and Data Import |
| 35 | CI | GitHub Actions builds and runs the unit and e2e tests on every push and pull request |
| 36 | Branch and financial year | Chosen after sign-in from the user's branches (sys_user_branch) and the company's years; sent as the X-Branch and X-FY headers (codes) and checked on every request; branch-owned data and numbering are scoped by them. Number series: invoices (goods, service, free replacement) run one series per GSTIN registration and financial year, shared by every branch on that GSTIN (a different GSTIN has its own; a branch without a GSTIN cannot issue invoices); every other document keeps a series per branch. Decided 2026-12-09 |
| 37 | GST slabs and HSN rates | Standard slabs seeded per company: 0 (named "Nil rated" for now), 0.25, 3, 5, 18 and 40%, in force since 22 September 2025; 12% and 28% kept inactive and reactivatable by a company (28% still applies to some tobacco goods). Other special rates can exist (for example concessional or notified rates): a company adds them as its own slabs. Standard slabs are maintained by the vendor through migrations and locked for companies, which may only deactivate or reactivate them. Slabs carry effective-from and effective-to dates, and each HSN/SAC code keeps dated rates (mst_hsn_rate), so a document takes the rate in force on its own date and old documents keep their old rates. Phase 2 adds a tax category on the item or HSN code: nil rated, exempt, non-GST, zero-rated. Decided 2026-12-10 |
| 38 | Who books orders | Support (role key `order_control`) books and edits orders (`ord.order.create`, `.edit`); Sales has `ord.order.view` only. Approval stays with another user holding `ord.order.approve` (maker-checker). New companies get this from the seeded roles; existing companies get it by migration `phase2d1_addendum`, only on seeded Sales and Support roles never saved in Role Master (row_version 1), so a customised role keeps its rights. Decided 2026-12-11 |
| 39 | Proforma source | A proforma is raised from a quotation the customer has accepted, or from an order of an advance-payment customer (no credit days, or a payment term with an advance; the order booked, authorised or part executed). Same PRO numbering and the same approval either way. Decided 2026-12-11 |
| 40 | Payment received until Phase 4 | The payment status marked on the order (`ord.payment_status.edit`: Payment received, Credit terms met, Pending) is what Invoice Clearance reads until Phase 4 brings receipts. Built in slice 2d-1. Decided 2026-12-11 |
| 41 | GST tax category | Tax category (Taxable, Nil rated, Exempt, Non-GST, Zero-rated) sits on the HSN/SAC code, with an optional override on the item. The invoice uses it: a line that is not Taxable carries 0% GST and its value is totalled apart from the taxable value (`non_taxable_total`) for GST reporting. It shows on the HSN, Item and Invoice forms. Zero-rated is treated as supply under LUT (no IGST). Decided 2026-12-11 |
| 42 | Build assumptions accepted | The answers listed in `16_OPEN_QUESTIONS.md` "Assumed by the build" are accepted for now (hold and release, clearance for production at gate 1, split numbering, cancel rules, all 14 order types, the part code rule, Design and Production as separate roles, Order By and Order By 2). The proforma and order-booking rows there are replaced by #38 and #39. Accepted 2026-12-11 |

Still open: see `16_OPEN_QUESTIONS.md`.
