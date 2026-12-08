# 02 Architecture

Source: Technical Design, overview and architecture sections, plus the clone blueprint.

## Overview and technology stack

This document fixes the names and structure for the build: modules, database tables, pages and routes, roles, numbering and APIs. It follows the functional documents (Flow by Cluster, Page-by-page guide). Names are proposals; change them here before code starts, because code, tables and routes will copy them.

| Layer | Choice | Reason |
|---|---|---|
| Frontend | React 18 with TypeScript, Vite, React Router | Fast single-page app; side panels and an open-items strip instead of browser tabs |
| UI | Tailwind CSS with shadcn/ui, TanStack Table, React Hook Form with Zod | Dense lists, saved filters, full-page forms with inline checks |
| Server state | TanStack Query | Caching, paging and refresh for every list |
| Backend | NestJS 10 on Node.js 20, TypeScript | One module per business area; guards for permissions; validation on every request |
| Database | PostgreSQL 16 | Transactions, constraints, row-level security for tenants |
| ORM and migrations | Prisma | Typed queries and versioned migrations |
| Cache and jobs | Redis with BullMQ | E-invoice calls, notifications, scheduled ageing and escalation |
| Files | S3-compatible storage | Attachments, PDFs, drawings |
| Auth | JWT access token with refresh token; device registration | Matches Computer Registration |
| API docs and tests | Swagger (OpenAPI), Jest, Supertest, Playwright | Contract, unit, API and end-to-end tests |
| Delivery | Docker, GitHub Actions | Same build for every client |

### Principles

One record per subject (one party table, one item table); roles decide which columns and actions a user sees.

Documents move only through allowed status steps; every change is logged.

Every table carries a tenant, so the product can serve many companies from one install.

A document never stores a copied party or item name that matters legally; it stores the id plus a snapshot of the print fields (address, GSTIN, HSN, rate) at the time of issue.

## Repository layout and architecture

One repository (monorepo) with three packages, so the server and the screens share the same types.

| Path | Contents |
|---|---|
| apps/api | NestJS server: one folder per module under src/modules, plus src/common (guards, filters, interceptors) and prisma/ (schema and migrations) |
| apps/web | React app: src/pages (one folder per page), src/components, src/layout (sidebar, search, open-items strip), src/features (per module hooks and API calls) |
| packages/shared | Zod schemas, enums (statuses, document types), permission keys, shared types |
| infra | Docker files, compose for local database and Redis, deployment scripts |
| docs | This design, API contract exports, runbooks |

### Server layers

Controller: routes, validation, permission guard.

Service: business rules (status transitions, clearance checks, three-way match).

Repository (Prisma): queries, always scoped by tenant and branch.

Events: modules publish events (order confirmed, GRN accepted, invoice issued) that other modules react to, so the hand-offs are code, not manual steps.

### Request flow

Browser calls /api/v1 with a token. The server resolves tenant, branch, financial year and user permissions, checks the permission key, runs the rule in a database transaction, writes the audit log, then returns the record.


## Stack as implemented

| Layer | Choice |
|---|---|
| Web | React 18, TypeScript, Vite, React Router, TanStack Query and Table, React Hook Form with Zod, Tailwind with shadcn-style components |
| API | NestJS 10 on Node 20, REST with OpenAPI (Swagger), class-validator DTOs |
| Database | PostgreSQL 16 with Prisma, `@map` to snake_case table and column names |
| Queues and cache | Redis with BullMQ (from Phase 2, for e-invoice, e-way bill, notifications, report jobs) |
| Files | S3-compatible storage; PDFs through Puppeteer |
| Auth | JWT access token plus refresh token, device registration |
| Dev | Docker compose for Postgres (port 5433 on the host), npm workspaces |
| Tests | Jest unit tests for every business rule, API tests per flow, Playwright for one path per phase |

## Hard rules for the code

1. Tenant id comes from the verified token, never from the request body or query.
2. Every table has the common columns (tenant_id, id, created_at, created_by, updated_at, updated_by, row_version, is_active). Document headers also carry branch_id, fy_id, entry_by, auth_by, status.
3. Edits send `rowVersion`; the server returns 409 if it changed (optimistic locking).
4. Stock and accounting ledgers are append-only; corrections are new reversing rows.
5. Masters are deactivated, never deleted, once used.
6. Permissions are checked per request on the server from the database (a role change takes effect on the next request). The JWT carries identity, not the permission list.
7. Hidden fields are stripped by a response interceptor on the server.
8. Numbering runs inside the same transaction as the document (gap-free).
9. Slow or external work (GST, e-way bill, email, WhatsApp) runs in background jobs with a log table (`int_*`), never inside the user's request.
10. No client names, party names, amounts or credentials in code, seeds, tests or docs.
