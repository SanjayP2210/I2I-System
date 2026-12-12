# Phase 3f-1 status (issue to production and job card)

Branch `feat/phase3f1-issue-jobcard`, 2026-12-12. Written here instead of docs/15_CURRENT_STATUS.md while the Phase 4
session is open; fold it into 15 when the branches meet.

## Done
- Migration `20261225090000_phase3f1_issue_jobcard`: prd_jobcard, prd_jobcard_material, prd_jobcard_process,
  sto_issue_return (+ line); sto_issue and sto_issue_line extended (voucher type, job card, production order, order,
  issue to, serial IDs, totals, approval and cancel columns; location, stock type FRESH only, stock qty, cost, returned);
  sto_requisition.job_card_id. Checks for statuses, kinds, purposes, quantities and maker-checker. Voucher types IR
  and PR name the screen sto.issue_return. Grants: prd.jobcard.*, sto.issue_return.*, sto.issue.* to Admin;
  Production and Stores working actions (approve and cancel stay in Role Master).
- API: Job Card (`/production/job-cards`), Issue (`/stores/issues`, Pending Requisition), Issue and Production Return
  (`/stores/issue-returns`, `/produce`), Stock in WIP (`/stores/wip` + export). Requisition takes `jobCardId`; its
  Issue button makes a numbered draft issue. Costing: issues post at the company's valuation method (FIFO or weighted
  average) at issue time; job card material cost from the ledger; finished goods come in at the job card's cost per
  unit. A production return of the finished item records progress on the production order through
  `ProdOrderService.recordProgress` (refactored out of `progress`), so `production.completed` and the Invoice Clearance
  listener work as before. My work lists issues, returns and job cards.
- Web: Job Cards list and page (process times while authorised, New requisition, Issue, Produce item), Issue to
  Production list and page, Issue and Production Returns list and page, Stock in WIP; requisition page links its job
  card and issues; sidebar entries.
- Tests: `apps/api/src/stores/shop-floor.spec.ts` (quantities, usable stock, WIP, FIFO and weighted-average cost,
  process cost, statuses, numbering, grants); `apps/api/test/shop-floor.e2e-spec.ts` (job card, requisition to issue,
  QC hold and rejected refused, FIFO cost, issue return, production return to completion and production.completed,
  maker-checker, stale rowVersion, cancel reversing stock, My work, hidden rates, branch and year scope, tenant
  isolation); `purchase.e2e-spec.ts` updated (the requisition's draft issue is now numbered); web unit tests for the
  issue, return and job card forms; Playwright step "Phase 3f-1: requisition to issue".
- Fixed on this branch: main's `e2e/phase1.spec.ts` lost the end of the 3e test and the start of the 4a comment in the
  3e/4a merge and did not parse; restored.
- Docs 03, 04, 07 and openapi.json updated. Stock in WIP route is `/stores/wip` (07 had `/stores/stock/wip`).

## Checked locally
API and web type checks; API unit specs touching the changed shared constants (265 pass); web unit tests for the new
forms (18 pass). The API e2e and Playwright run in CI only.

## Known limits (by design for this slice)
- A posted production return of the finished item cannot be cancelled (it is on the production order's progress,
  whose entries are never changed); correct it with a stock journal.
- Process times changed after a production return do not revalue finished goods already posted.
- Scrap returns bring the scrap item in at the rate given; they do not reduce a material line's WIP.
- Serial IDs on an issue are free text until the serial register.

## Next
- 3f-2: Item Consumption and Min/Max reports; "Issue Return All" on the job card; then the Phase 3 close-out.
