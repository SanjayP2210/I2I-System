# I2I ERP System

A multi-tenant manufacturing ERP. Every record is scoped to a tenant (company), permissions are checked on the server, and every change is written to an audit log.

## Brand

The logo is an isometric cube. The source files (SVG mark, full logo, favicons and PNG exports) are in [brand/](brand/). The web app serves copies from [apps/web/public/brand/](apps/web/public/brand/) and draws the logo with the `<Logo>` component (`apps/web/src/components/Logo.tsx`): the cube is the brand SVG, the "I2I ERP System" wordmark is real text in Space Grotesk. Brand colours are Tailwind `brand-*` classes (`apps/web/tailwind.config.js`). If you replace a file in `brand/`, copy it to `apps/web/public/brand/` too.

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

## Tests

```bash
npm test           # unit tests: API (Jest) and web (vitest)
npm run test:e2e   # API end-to-end tests; needs `npm run db:up`. Uses its own erp_e2e database and empties it each run.
```

Sign in with company code `DEMO`, username `admin` and the password you seeded.

CI (`.github/workflows/ci.yml`) runs the build, `npm test` and `npm run test:e2e` on every push and pull request.

## Where to read next

- [CLAUDE.md](CLAUDE.md): working rules for this project (tenant isolation, permissions, audit, maker-checker)
- [docs/](docs/): the source of truth. Start with `00_OVERVIEW.md` (document map), `01_DECISIONS.md` and `02_ARCHITECTURE.md`. `15_CURRENT_STATUS.md` has the current build status and the pages coverage.
