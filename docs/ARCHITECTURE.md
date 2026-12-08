# Architecture

## Stack
- Frontend: React 18, TypeScript, Vite, React Router, Tailwind + shadcn-style components, TanStack Table and Query, React Hook Form + Zod
- Backend: NestJS 10, Node 20, TypeScript, class-validator, Swagger at /docs
- Data: PostgreSQL 16 + Prisma. Redis + BullMQ for background jobs (nightly ageing, notifications) from a later phase
- Files: S3-compatible object storage (attachments), later phase
- Auth: 15-minute JWT access token with identity only (`sub`, `tid`, `typ`); AuthGuard reloads the active flag, roles and permissions from the database on every request. Opaque refresh tokens (30 days, sliding), stored hashed in sys_user_device, rotated on each use, revoked on sign-out, deactivation and password reset. Lifetimes: `ACCESS_TOKEN_TTL`, `REFRESH_TOKEN_DAYS`.
- Tests: Jest unit (API), vitest (web), Jest + Supertest e2e against the `erp_e2e` database (`npm run test:e2e`; `test/global-setup.ts` creates, migrates and empties it; name must end in `_e2e`). The route-guard e2e test discovers every route, so a new route without `@RequirePerm` fails the suite.
- Infra: Docker, docker-compose (postgres, redis), GitHub Actions later

## Local setup
- Postgres runs on host port **5433** (5432 is often taken by a locally installed Postgres). `DATABASE_URL=postgresql://erp:erp@localhost:5433/erp`.
- `apps/api/.env` is loaded by `apps/api/src/env.ts` (first import in main.ts). In Docker/production the variables come from the environment.
- `JWT_SECRET` is required, at least 32 characters; the API refuses to start without it. There is no fallback secret.
- Seed: `SEED_ADMIN_PASSWORD` (required), optional `SEED_TENANT_CODE`, `SEED_TENANT_NAME`, `SEED_ADMIN_USER`.

## Repository layout (npm workspaces)
```
apps/api            NestJS API (src/<module>/..., prisma/schema.prisma, prisma/seed.ts)
apps/web            React app
packages/shared     Types and constants shared by both (permission catalog, settings types)
infra               docker-compose.yml
docs                These documents
CLAUDE.md           Project memory
```

## Web app conventions (apps/web)
- Vite dev server on 5173 proxies `/api` to the API on 3000, so the browser only talks to one origin. Production should serve the web build and the API under the same host.
- `@erp/shared` is compiled from source through a Vite alias (its dist is CommonJS for the API).
- Pages live in `src/pages/<cluster>/`. The sidebar, Ctrl+K and route guards all read `src/lib/nav.ts`; add a page there with its permission key.
- Lists: `useServerList` + `DataTable` (server paging, search in the URL so Back keeps the page). Forms: full page, React Hook Form + Zod, `useSave` (sends `rowVersion` on update, shows the 409 message). Blank text inputs are sent as null so clearing a field saves.
- Hidden fields: the server strips them; the UI also drops the column or field using `hiddenFields` from `/auth/me`.
- Pure rules (grid toggles, landing page, formatting) sit in plain `.ts` files with vitest tests.

## API conventions
- Prefix /api/v1. JSON only. DTOs validated with class-validator (whitelist: true).
- Lists: ?q=&page=&pageSize= and return { rows, total }. Max pageSize 100.
- Errors: use Nest HttpExceptions (400 validation, 401 not signed in, 403 missing permission, 404 not found, 409 conflict).
- Every protected route declares @RequirePerm('module.resource.action'). Public routes use @Public().
- Handlers get the signed-in user with @CurrentUser() and must scope every query with user.tenantId.
- Optimistic locking: every GET returns `rowVersion`; every PUT body must send it back. The update runs as `updateMany({ where: { id, tenantId, rowVersion } })` and a 0 count returns 409 Conflict (helpers in `apps/api/src/common/versioning.ts`). Child rows (role permissions, user roles) are replaced inside the same transaction, after the version check.
- Creates set `createdBy` and `updatedBy`; updates set `updatedBy` and bump `rowVersion` (`versionBump(user)`).
- Hidden fields: responses go through `stripHidden(row, await hiddenFields.forUser(user))` (`apps/api/src/common/hidden-fields.ts`) on list, create and update.
- Ids taken from a request body (role ids, party ids, item ids...) must be checked against the caller's tenant before use.
- Money: Decimal(15,2). Quantities: Decimal(15,3). Dates: date or timestamptz.

## Cross-cutting services
- AuditService: writes sys_audit_log (action, entity, before/after JSON)
- NumberingService: gap-free document numbers from sys_number_series inside a transaction
- Settings: per-tenant JSON (challan rule, valuation method, GSP) read via SettingsService
- ApprovalService (`apps/api/src/workflow`): `assertCanApprove(user, permission, amount, entryUserId)` enforces maker-checker and the role approval limit from the database. Sales-phase documents call it before approving.
- Notifications and attachments: later phases

## Events between modules (planned)
Modules react to events instead of calling each other's tables directly. The event names are listed in docs/MODULES.md only.
