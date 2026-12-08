# ERP project context (read this first)

A sellable, multi-tenant manufacturing ERP modelled on the workflow of an existing system (DevERP 4.0), with the unused pages removed and the flow tightened. No live client data is stored in this project.

## Stack (see docs/DECISIONS.md for what is decided and what is only a working proposal)
- Decided: NestJS 10 on Node 20, TypeScript, Prisma, PostgreSQL 16 (Redis later for queues); React 18 + TypeScript + Vite.
- Working proposals (owner has not chosen): Tailwind with shadcn-style components, Docker hosting (cloud provider open), product name `erp`.
- Also used: React Router, TanStack Table/Query, React Hook Form + Zod.
- Monorepo (npm workspaces): `apps/api`, `apps/web`, `packages/shared`, `infra`, `docs`

## Decisions made by the owner
1. Approval limits: never hardcoded. Configured per role in Role Master (`sys_role_permission.approval_limit`).
2. Delivery Challan before Invoice: a tenant setting (`challanRequiredBeforeInvoice`).
3. Stock valuation: FIFO or Weighted Average, a tenant setting (`stockValuation`).
4. GST e-invoice / e-way bill: through a GSP (ClearTax, Masters India, etc.). Each client enters their own credentials in Settings. Not built yet.
5. Data migration: do not import raw old data. Excel import tool validates, previews (dry run) and imports only clean rows.
6. Tenancy: one shared database, `tenant_id` on every table, every query filtered by the logged-in user's tenant.

## Conventions
- Permission key: `module.resource.action`, e.g. `ord.order.approve`. The module is the one that owns the data (same as its table prefix). Catalog lives in `packages/shared/src/index.ts`.
- Table prefixes: sys_, mst_, sal_, ord_, pur_, sto_, qc_, prd_, dis_, acc_, ser_, exp_, com_, int_
- Document numbers: `{T}/QT/{N:5}/{FY}` style, gap-free, from `NumberingService`.
- Maker-checker: the approver must differ from the entry user.
- Every create/update/delete writes to `sys_audit_log`.
- Role-based field hiding (e.g. `purchase_rate`) is enforced on the server.

## Order flow (target)
Inquiry/Visit > Quotation > Proforma > Order Entry > Order Clearance (gate) > Stock Block > Planning > Production Order > Invoice Clearance (hard stop) > Invoice (IRN, e-way bill) > Dispatch > Receipt.
Purchase: Shortage > Indent > PO > GRN (QC hold) > QC (gate) > vendor bill with three-way match > payment (accepted qty only), debit note on rejection.

## Build status
Phase 0/1 backend compiles, migrates, seeds and runs. Migrations: `init`, `std_columns_and_perm_keys`.
- Auth (login with tenant code + JWT), Roles (grid + approval limits + hidden fields), Users, Settings, Numbering, Audit, Masters (party, item, ledger), Excel import (parties, items), seed script, Docker compose.
- Unit tests (17): numbering, approval limit, import validation, hidden-field stripping, optimistic locking.
- 2026-12-08 review fixes, verified live against the API:
  - User edit only accepts role ids from the caller's tenant (was: any tenant's role, including another tenant's Admin).
  - Hidden fields are stripped from item create/update responses too, for every field in the role's hidden list (`common/hidden-fields.ts`).
  - Optimistic locking is enforced: PUT bodies for party, item, ledger, role and user must carry `rowVersion`; a stale one returns 409 (`common/versioning.ts`).
  - Standard columns `created_by`, `updated_at`, `updated_by`, `row_version` added to every entity table and filled by the services.
  - Permission keys moved to their data owner: `sal.order` > `ord.order`, `sal.invoice` > `acc.invoice`, `sal.challan` / `sal.return` > `dis.challan` / `dis.return` (existing role rows renamed by the migration).
- Known limitations: permissions are copied into the 12h JWT, so role changes and deactivation take effect at next login (fix with refresh tokens or a per-request check). Audit log `before`/`after` JSON still contains hidden fields; the audit viewer must strip them. Root `npm run build` fails until `apps/web` exists.
- Local dev data (invented, safe to delete): tenants DEMO and TESTB, role Clerk and user clerk1 in DEMO, party SMOKE1, item SMOKE-I1.

## Next
1. DONE. Setup: `npm install`, `npm run build -w packages/shared`, `npm run db:up` (Postgres on host port **5433**, to avoid a local Postgres on 5432), copy `apps/api/.env.example` to `.env` and set `JWT_SECRET` (min 32 chars; the API refuses to start without it, `src/env.ts` loads `.env`), `npx prisma migrate dev` in `apps/api`, seed with `SEED_ADMIN_PASSWORD`, `npm run dev:api`. Login body: `{ tenant, username, password }`. Swagger at `/docs`.
2. Create `apps/web` (Vite React): login, layout with grouped sidebar, Role Master grid (modules x View/Create/Edit/Delete/Approve/Export/Print + hidden fields + approval limits), users, settings, masters, import page.
3. Phase 2: Sales (quotation, proforma, order entry, order clearance), then Stores/Purchase, Production, Dispatch (challan), Invoice with GSP, Accounts, Management View last.
4. Add Jest e2e tests for tenant isolation (user from tenant A must never read tenant B rows) and permission guards.

## Screens planned (UX rules)
Grouped sidebar, Ctrl+K search, at most 5 open items, full-page forms (no pop-ups), record view with side panel and timeline, "My work" inbox, saved filters, mobile and barcode later.

## Phase 1 scope (system + masters)

### Pages (React, apps/web, not built yet)
1. Login: tenant code, username, password
2. App shell: grouped sidebar, simple home screen (My work inbox comes later)
3. Role Master: grid of screens x View/Create/Edit/Delete/Approve/Export/Print, hidden fields (e.g. purchase_rate), approval limit per role
4. Users: list, add, edit, assign roles, activate/deactivate, reset password
5. Settings: challan before invoice (on/off), stock valuation (FIFO / weighted average), GSP details
6. Party Master: customers and vendors, GSTIN validation
7. Item Master: HSN, GST rate, rates; purchase rate hidden for roles that should not see it
8. Ledger Master: accounts with opening balances
9. Data Import: upload Excel, dry-run preview with row errors, import clean rows only (parties, items)
10. Audit Log viewer: who changed what

### Backend status for Phase 1
- Written, compiled and running: auth, roles, users, settings, party/item/ledger masters, Excel import (parties, items), numbering, audit writing.
- Still to write: ledger import, audit log list endpoint (for page 10), refresh tokens and device registration, branch and financial year endpoints.

### Not in Phase 1
Quotation, Order Entry, Purchase, Stores, Production, Dispatch Challan, Invoice with GST, Accounts, Management View.
