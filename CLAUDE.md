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

## Token-saving rules (follow these to keep usage low)
- Read only the files a task needs. Start from the docs named in the prompt; open the large references (docs/09, 12_*, 16) only when the task touches that area. Never read the whole repo to "get oriented".
- Search before reading: use grep or file search to find the right file and lines, then read just that part.
- While working, run only the tests that cover the files you changed. Run the full suite once before each commit and once before reporting.
- Show only failing test output (the failing lines), not the whole log.
- Keep replies short: a summary of at most 10 lines, then the commands the owner must run. No recaps of steps already taken.
- Use small, focused commits. Do not re-verify work that tests already prove.
- When the context meter passes about 50%, finish the current step, update docs/15_CURRENT_STATUS.md and tell the owner to start a fresh session.
- Do not start background loops, watchers or repeated test runs. Never leave a process running after the task.
- Prefer the smaller model for mechanical work (renames, docs edits, small fixes) when the owner allows it.
