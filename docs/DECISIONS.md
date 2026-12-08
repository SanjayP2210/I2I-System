# Decisions already made (do not re-ask)

| # | Topic | Decision |
|---|-------|----------|
| 1 | Frontend | React 18 + TypeScript + Vite |
| 2 | Backend | NestJS 10 on Node 20 (chosen over plain Node/Express for modules, guards, validation, testability) |
| 3 | Database | PostgreSQL 16 with Prisma |
| 4 | Tenancy | One shared database, tenant_id on every table. Row-level security can be added later |
| 5 | Approval limits | Never hardcoded. Set per role in Role Master (sys_role_permission.approval_limit). Null = unlimited |
| 6 | Challan before invoice | Tenant setting challanRequiredBeforeInvoice (on/off) |
| 7 | Stock valuation | Tenant setting stockValuation: FIFO or WEIGHTED_AVG |
| 8 | GST e-invoice and e-way bill | Through a GSP (ClearTax, Masters India or similar). Each client enters its own credentials in Settings |
| 9 | Data migration | No raw import of old data. Excel import with validation, dry-run preview, clean rows only |
| 10 | UI library | Tailwind + shadcn-style components (owner did not choose; this is the working proposal) |
| 11 | Hosting | Docker (working proposal; cloud provider not chosen) |
| 12 | Product name | I2I ERP System. Decided 2026-12-08 |
| 13 | Build order | Multi-tenant DB + Role Master + Masters first, then Quotation-to-Invoice with GST, then Accounts, Management View last |
| 14 | Data privacy | No live client data stored anywhere in the project |
| 15 | Permission key ownership | The module part of a permission key is the module that owns the data (its table prefix): `ord.order`, `acc.invoice`, `dis.challan`, `dis.return`, `sal.quotation`. Decided 2026-12-08 |
| 16 | Logo and brand | Isometric cube logo; files in `brand/` (served copies in `apps/web/public/brand/`). Wordmark "I2I ERP System" in Space Grotesk. Brand colours: navy #0F2A43, teal #14B8A6, teal light #2DD4BF, slate #3E4C59, mist #F4F7FA (Tailwind `brand-*`). Decided 2026-12-08 |

## Still open (ask the owner only when needed)
Cloud provider and data residency, WhatsApp/SMS provider, languages.
