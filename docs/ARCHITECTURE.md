# Architecture

## Stack
- Frontend: React 18, TypeScript, Vite, React Router, Tailwind + shadcn-style components, TanStack Table and Query, React Hook Form + Zod
- Backend: NestJS 10, Node 20, TypeScript, class-validator, Swagger at /docs
- Data: PostgreSQL 16 + Prisma. Redis + BullMQ for background jobs (nightly ageing, notifications) from a later phase
- Files: S3-compatible object storage (attachments), later phase
- Auth: JWT access token (12h now; refresh tokens and device registration to add)
- Tests: Jest + Supertest (API), Playwright (web, later)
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
- Workflow/approval: maker-checker with role approval limits (to build in the sales phase)
- Notifications and attachments: later phases

## Events between modules (planned)
quotation.accepted, order.confirmed, order.cleared, grn.posted, qc.accepted, qc.rejected, production.completed, invoice.cleared, invoice.issued, receipt.allocated. Modules react to events instead of calling each other's tables directly.
