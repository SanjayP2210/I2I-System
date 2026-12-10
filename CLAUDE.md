CLAUDE.md - project memory (read automatically every session)

This is I2I ERP System, a sellable, multi-tenant manufacturing ERP (React + NestJS + PostgreSQL). Read the files in docs/ before changing anything. They are the source of truth.

Read order
docs/00_OVERVIEW.md - what we are building, glossary, document map
docs/01_DECISIONS.md - choices already made by the owner. Do not re-ask them.
docs/02_ARCHITECTURE.md - stack, repo layout, hard rules
docs/03_DATABASE.md - tables, columns, rules
docs/04_MODULES_AND_EVENTS.md - NestJS modules, events, API conventions
docs/05_ROLES_PERMISSIONS.md - roles, permission keys, approvals
docs/06_FLOWS.md - business flows, gates, numbering, status codes
docs/07_PAGES_AND_ROUTES.md - React pages and routes by phase
docs/08_PAGE_GUIDE.md - how each page behaves
docs/13_UX_GUIDELINES.md - screen rules
docs/14_BUILD_PLAN.md - phases and the "done when" test for each
docs/15_CURRENT_STATUS.md - current build status, known issues, pages coverage (update it after each work session)
docs/16_OPEN_QUESTIONS.md - what still needs an answer

Reference when a page or flow needs field-level detail: 09_LEGACY_PAGE_MAP, 10_LOCKED_PAGES_DESIGN, 11_ACCOUNTS_PROCESS, 12_*_SCREEN_REFERENCE, design/ (mockups).

Working rules
Do not ask the owner to repeat decisions in docs/01_DECISIONS.md. Ask only about something genuinely new.
Every table has tenant_id. Every query filters by the logged-in user's tenant. Never trust a tenant id from the request body.
Permissions use the key format module.resource.action and are checked on the server, not only in the UI.
No money limits, rates or business rules hardcoded: they are tenant settings or role settings.
Every create, update, delete, approve and override writes to the audit log.
Maker-checker: the approver must be a different user from the entry user.
No live client names or amounts in code, tests, seeds or docs. Use invented sample data.
Secrets come from environment variables. Never commit .env.
Work in small steps. After each step: run the build or type check and the tests for the files you changed (see Testing policy), fix errors, then update docs/15_CURRENT_STATUS.md (what is done, what is next).
Add a test for every business rule (numbering, approval limits, gates, tenant isolation, permission guards). Write the tests; CI runs them.
Grant every new permission key to the Admin role by migration, and keep the test that every key has a grant.
Keep pages full-page (no pop-up forms) and follow docs/13_UX_GUIDELINES.md.
Never merge to main. Work on a branch, push it, and give the owner the PR link.
Testing policy (CI does the full testing)
Locally, run only the build or type check and the tests for the files you changed. Do not run the full e2e suite or Playwright locally unless the owner asks, or CI is failing and the logs are not enough to find the cause.
The full suite (API unit, web unit, e2e, Playwright) runs in CI on every push and on every pull request. Do not repeat it locally.
After pushing, stop. Do not wait for or poll CI. Tell the owner the branch name and the PR link, and that CI is running. If the owner reports a CI failure, fix it from the failing lines.
Keep the CI workflow fast: cache dependencies and the Playwright browser, and use a separate database per run.
Token-saving rules (follow these to keep usage low)
Read only the files a task needs. Start from the docs named in the prompt; open the large references (docs/09, 12_*, 16) only when the task touches that area. Never read the whole repo to "get oriented".
Search before reading: use grep or file search to find the right file and lines, then read just that part.
Show only failing test output (the failing lines), not the whole log.
Keep replies short: a summary of at most 10 lines, then the commands the owner must run. No recaps of steps already taken.
Use small, focused commits. Do not re-verify work that tests already prove.
Keep each task to one slice. When the context meter passes about 50%, finish the current step, update docs/15_CURRENT_STATUS.md and tell the owner to start a fresh session.
Do not start background loops, watchers or repeated test runs. Never leave a process running after the task.
Prefer the smaller model for mechanical work (renames, docs edits, small fixes) when the owner allows it.