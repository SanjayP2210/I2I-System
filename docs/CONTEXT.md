# Build status and next steps

This file holds only where the build stands and what comes next. Decisions are in DECISIONS.md, stack and conventions in ARCHITECTURE.md, tables in DATABASE.md, flows in FLOWS.md, pages in PAGES.md, screen rules in UX_GUIDELINES.md, phases in BUILD_PLAN.md. Setup steps are in the root README.md.

## Status (2026-12-08)

**Phase 0: done.** `npm run build` and `npm test` pass; API starts; /docs opens.

**Phase 1: built, except the items under Next.**
- API: auth (login, refresh, logout, me), roles (grid, approval limits, hidden fields), users, settings, numbering, audit log (write and list), masters (party, item, ledger; deactivate, never delete), Excel import (parties, items), ApprovalService (maker-checker and role limits, for Phase 2 documents to call).
- Web (`apps/web`): all 10 Phase 1 pages: login, home, Role Master, users, settings, audit log, data import, party, item and ledger masters.
- Migrations: `init`, `std_columns_and_perm_keys`, `auth_sessions`.

**Branding: done.** Product name I2I ERP System. Logo files are in `brand/` (source) and `apps/web/public/brand/` (served copies). The web app has favicons, tab titles "<Page name> | I2I ERP System", a `<Logo>` component (full and mark) on the login page and in the sidebar header, a collapse toggle that shrinks the sidebar to a rail showing the mark, and Space Grotesk (self-hosted, `@fontsource/space-grotesk`) for the wordmark and headings. Swagger title: I2I ERP System API.

**Access control.** The access token lives 15 minutes and carries identity only. AuthGuard reloads the user's active flag, roles and permissions from the database on every request, scoped by tenant, so deactivation, a removed role or a changed role is refused on the very next request. Refresh tokens are opaque, stored as hashes in `sys_user_device`, rotate on every use, and are revoked on sign-out, deactivation and password reset. The web app refreshes once on a 401 and signs out if that fails.

**Tests.**
- Unit: API 19 (Jest), web 29 (vitest). `npm test`.
- E2E: 51 (Jest + Supertest) against a separate `erp_e2e` database that is created, migrated and emptied on each run. `npm run test:e2e` (needs `npm run db:up`). Covers tenant isolation for parties, items, ledgers, users, roles, audit log and settings; 401 and 403 on every route, found automatically from the app; hidden fields on read, write and audit; approval limits and maker-checker; per-request refusal after deactivation, role removal or permission change; refresh rotation and sign-out. Seven deliberately re-introduced bugs were each caught by these tests.
- Browser: 32 checks in headless Edge, run by hand (driver kept outside the repo).

**Known limitations.**
- AuthGuard does two small database reads per request (user with roles, tenant). Add a short cache only if load requires it.
- A refresh token reused after rotation is refused, but the session is not closed as stolen (no reuse detection yet).
- Tokens are kept in sessionStorage, per browser tab: a new tab needs a new sign-in.
- On a 409 the form offers a reload, which drops the user's unsaved edits.
- Approval limits are tested on ApprovalService; no document has an approve endpoint until Phase 2.
- The collapsed sidebar shows only the mark, not the menu: menu items have no icons yet. Ctrl+K still reaches every page.
- Not built yet from UX_GUIDELINES: the 5-open-items limit, saved filters, column chooser, export, record timeline, document search in Ctrl+K (pages only for now).

**Local dev database (invented data, not in the repo or the seed; safe to delete).** Tenants DEMO, TESTB and UI<hex> (browser checks); in DEMO, role Clerk, users clerk1 / clerk<digits>, parties SMOKE1 / SMK<digits>, items SMOKE-I1 / IMP<digits>A.

**Repository.** `origin` is github.com/SanjayP2210/I2I-System, branch `main`. Pushed 2026-12-08: the initial commit, then one commit with per-request auth and refresh tokens, the e2e suite, the web fixes and the I2I branding. `.env` is ignored and untracked; the only env file tracked is `.env.example`, which holds no secrets.

## Next
1. Rest of Phase 1: ledger import, branch and financial year endpoints and pages.
2. Phase 1 "done when" in BUILD_PLAN.md: walk it through once in the browser and record the result here.
3. Phase 2: quotation, proforma, order entry, order clearance, stock block, planning, approvals through ApprovalService, My work inbox. Each approve endpoint gets e2e tests for limits and maker-checker over HTTP.
