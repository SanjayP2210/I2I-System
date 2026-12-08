# CLAUDE.md - project memory (read automatically every session)

This is I2I ERP System, a sellable, multi-tenant manufacturing ERP (React + NestJS + PostgreSQL). Read the files in `docs/` before changing anything. They are the source of truth.

## Read order
1. docs/00_OVERVIEW.md - what we are building, glossary, document map
2. docs/01_DECISIONS.md - choices already made by the owner. Do not re-ask them.
3. docs/02_ARCHITECTURE.md - stack, repo layout, hard rules
4. docs/03_DATABASE.md - tables, columns, rules
5. docs/04_MODULES_AND_EVENTS.md - NestJS modules, events, API conventions
6. docs/05_ROLES_PERMISSIONS.md - roles, permission keys, approvals
7. docs/06_FLOWS.md - business flows, gates, numbering, status codes
8. docs/07_PAGES_AND_ROUTES.md - React pages and routes by phase
9. docs/08_PAGE_GUIDE.md - how each page behaves
10. docs/13_UX_GUIDELINES.md - screen rules
11. docs/14_BUILD_PLAN.md - phases and the "done when" test for each
12. docs/15_CURRENT_STATUS.md - current build status, known issues, pages coverage (update it after each work session)
13. docs/16_OPEN_QUESTIONS.md - what still needs an answer

Reference when a page or flow needs field-level detail: 09_LEGACY_PAGE_MAP, 10_LOCKED_PAGES_DESIGN, 11_ACCOUNTS_PROCESS, 12_*_SCREEN_REFERENCE, design/ (mockups).

## Working rules
- Do not ask the owner to repeat decisions in docs/01_DECISIONS.md. Ask only about something genuinely new.
- Every table has tenant_id. Every query filters by the logged-in user's tenant. Never trust a tenant id from the request body.
- Permissions use the key format module.resource.action and are checked on the server, not only in the UI.
- No money limits, rates or business rules hardcoded: they are tenant settings or role settings.
- Every create, update, delete, approve and override writes to the audit log.
- Maker-checker: the approver must be a different user from the entry user.
- No live client names or amounts in code, tests, seeds or docs. Use invented sample data.
- Secrets come from environment variables. Never commit .env.
- Work in small steps. After each step: build, run tests, fix errors, then update docs/15_CURRENT_STATUS.md (what is done, what is next).
- Add a Jest test for every business rule (numbering, approval limits, gates, tenant isolation, permission guards).
- Keep pages full-page (no pop-up forms) and follow docs/13_UX_GUIDELINES.md.
