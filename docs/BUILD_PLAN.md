# Build plan

Rule: finish a phase only when its "done when" test passes, build and tests are green, and docs/CONTEXT.md is updated.

| Phase | Scope | Done when |
|-------|-------|-----------|
| 0 | Repo, Docker, Prisma, CI basics | `npm run build` and `npm test` pass; API starts and /docs opens |
| 1 | Auth, tenant/branch/FY, roles and permissions, users, settings, numbering, audit, masters (party, item, ledger), Excel import, React shell + Phase 1 pages | Admin signs in, creates a role with a limited grid, creates a user in it, that user sees only allowed pages, purchase rate hidden for the role, import previews errors and loads clean rows, tenant A cannot read tenant B |
| 2 | Quotation, proforma, order entry, order clearance, stock block, planning, approvals (maker-checker, limits), My work | An order goes from quotation to cleared order; approver differs from entry user; amount above role limit routes to a higher role |
| 3 | Shortage, indent, PO, gate pass, GRN, QC, vendor bill with three-way match, stock ledger, valuation (FIFO / weighted avg) | Purchase chain runs end to end; payment only for accepted quantity; valuation matches a hand-calculated example for both methods |
| 4 | Production order, BOM, completion, dispatch challan, serials, sales return | Cleared order > production > challan > serial dispatch; return auto-fills from invoice |
| 5 | Invoice clearance, invoice, GSP e-invoice and e-way bill, receipts and bill-wise allocation, vouchers, ledgers, ageing | Invoice gets IRN through a GSP sandbox; receipts allocate bill-wise; hard stop works and Admin override is audited |
| 6 | Service, expense, communication, reports, Management View | Owner dashboard shows live figures from earlier modules |

## Testing requirements
- Unit tests for every business rule.
- E2E tests (Supertest): tenant isolation, permission guards, approval limits, gates.
- Seed data uses invented names only.

## Immediate next steps (Phase 1)
1. DONE 2026-12-08: install, build, migrate, seed, run the API; review fixes (tenant check on role ids, hidden fields on save, optimistic locking, standard columns, permission keys by data owner). Phase 0 "done when" now passes.
2. Write missing backend: ledger import, branch and FY endpoints. (Audit log list, refresh tokens and sessions DONE.)
3. DONE 2026-12-08: apps/web with the 10 Phase 1 pages; root build and tests green; checked in a browser.
4. DONE 2026-12-08: e2e tests (51) for tenant isolation, 401/403 on every route, hidden fields, approval limits, per-request refusal after deactivation or role change.
