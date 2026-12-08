# I2I System - Manufacturing ERP

A multi-tenant manufacturing ERP. Every record is scoped to a tenant (company), permissions are checked on the server, and every change is written to an audit log.

## Stack

- **Web:** React 18, Vite, TypeScript, Tailwind CSS, TanStack Query and Table, React Hook Form with Zod
- **API:** NestJS 10, Prisma 5, JWT auth, Swagger
- **Database:** PostgreSQL 16 and Redis 7 (via Docker Compose)
- **Monorepo:** npm workspaces: `apps/api`, `apps/web`, `packages/shared`

## Run it locally

Needs Node.js 22+ and Docker.

```bash
# 1. Install dependencies and build the shared package
npm install
npm run build -w packages/shared

# 2. Start Postgres (host port 5433) and Redis
npm run db:up

# 3. Create the API env file, then set JWT_SECRET (at least 32 characters)
cp apps/api/.env.example apps/api/.env

# 4. Apply migrations
npm run db:migrate

# 5. Seed a demo tenant and admin user (pick your own password)
SEED_ADMIN_PASSWORD='choose-a-password' npm run db:seed
#    PowerShell: $env:SEED_ADMIN_PASSWORD='choose-a-password'; npm run db:seed

# 6. Start the API (http://localhost:3000, Swagger at /docs) and the web app (http://localhost:5173)
npm run dev:api
npm run dev:web
```

Sign in with company code `DEMO`, username `admin` and the password you seeded.

Tests: `npm test` (API, Jest) and `npm test -w apps/web` (web, Vitest).

## Where to read next

- [CLAUDE.md](CLAUDE.md): working rules for this project (tenant isolation, permissions, audit, maker-checker)
- [docs/](docs/): the source of truth. Start with `DECISIONS.md` and `ARCHITECTURE.md`. `CONTEXT.md` has the current build status.
