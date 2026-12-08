# CLAUDE.md - project memory (read automatically every session)

This is I2I ERP System, a sellable, multi-tenant manufacturing ERP (React + NestJS + PostgreSQL). Read the files in `docs/` before changing anything. They are the source of truth.

## Read order
1. docs/DECISIONS.md - choices already made by the owner. Do not re-ask them.
2. docs/ARCHITECTURE.md - stack, repo layout, conventions
3. docs/DATABASE.md - tables, columns, rules
4. docs/MODULES.md - NestJS modules and events
5. docs/ROLES_PERMISSIONS.md - roles, permission keys, approvals
6. docs/FLOWS.md - business flows, gates, numbering, status codes
7. docs/PAGES.md - React pages and routes by phase
8. docs/UX_GUIDELINES.md - screen rules
9. docs/BUILD_PLAN.md - phases and the "done when" test for each
10. docs/CONTEXT.md - current build status (update it after each work session)

## Working rules
- Do not ask the owner to repeat decisions in docs/DECISIONS.md. Ask only about something genuinely new.
- Every table has tenant_id. Every query filters by the logged-in user's tenant. Never trust a tenant id from the request body.
- Permissions use the key format module.resource.action and are checked on the server, not only in the UI.
- No money limits, rates or business rules hardcoded: they are tenant settings or role settings.
- Every create, update, delete, approve and override writes to the audit log.
- Maker-checker: the approver must be a different user from the entry user.
- No live client names or amounts in code, tests, seeds or docs. Use invented sample data.
- Secrets come from environment variables. Never commit .env.
- Work in small steps. After each step: build, run tests, fix errors, then update docs/CONTEXT.md (what is done, what is next).
- Add a Jest test for every business rule (numbering, approval limits, gates, tenant isolation, permission guards).
- Keep pages full-page (no pop-up forms) and follow docs/UX_GUIDELINES.md.
