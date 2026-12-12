# Phase 3e status: QC inward and rejection (branch `feat/phase3e-qc-rejection`)

Written here instead of `15_CURRENT_STATUS.md` while the Phase 4 (accounts) session is open. Fold it into 15 (status, pages coverage, next steps) when that session closes, then delete this file.

## Done (2026-12-12)

- **QC Inward (GAM)** `/quality/inward`: list, form from a GRN waiting for QC, record. Numbered `{T}/{B}/QC/nnnnn/{FY}`. Header: date, branch, GRN, vendor, godown, ref, remarks, rejected-stock location. Lines: item, stock type, GRN quantity, accepted, rejected with a reason, location. Accepted + rejected = inspected; partial inspection leaves the rest on QC hold. QC By (the submitter) and Auth By must differ (Approval Rules, plus a check constraint). Reject and cancel with a reason.
- **Stock on approval** (voucher type QC, adjusts): out of QC hold; accepted to fresh stock, rejected to rejected stock in a rejected-stock location, at the same cost. Rejected goods are never usable. GRN lines get `qc_accepted_qty` and `qc_rejected_qty`. `qc.accepted` and `qc.rejected` are raised after the commit.
- **Rejection Reasons** `/quality/rejection-reasons`: new keys `qc.rejection_reason.*` for Admin and Quality. Five generic reasons are seeded.
- **Rejection Memos** `/quality/rejection-memos`: one draft memo per rejected line, made by the GAM's approval (`{T}/{B}/RJM/nnnnn/{FY}`), with its own approval. A memo stays on record until the goods are returned. **Supplier Rejections** `/quality/supplier-rejections` shows counts and quantities by vendor, item and reason, with export.
- **Return gate pass**: made from a memo (Stores). It is an NGP gate pass with the new voucher type RTV (NGP series). Its approval posts the rejected stock out and clears the balance; the memo closes (CL) when everything is back.
- **Reopen on PO**: the buyer's decision only (`pur.po.edit`), with a reason, once per memo. It sets `pur_po_line.reopened_qty`; the PO opens again and the quantity shows on Pending PO items and as on order in the shortage list.
- **Shortage list**: goods waiting for QC count as on order. A rejection that leaves an order short shows again.
- **Phase 4 groundwork**: GRN lines expose `qcAcceptedQty`, `qcRejectedQty` and `billableQty`. **QC Pending** `/quality/pending` shrinks as QC is done.
- **My work**: GAMs and rejection memos waiting for me.
- **Grants**: migration `phase3e_qc_rejection` gives every qc key to Admin. Quality gets the working actions; Stores and Purchase can view GAMs and memos.
- **Tests**: unit `apps/api/src/quality/quality.spec.ts` and `apps/web/src/pages/quality/qcForm.test.ts`; e2e `apps/api/test/quality.e2e-spec.ts`; Playwright step "Phase 3e" (GRN to QC).
- **Docs**: 03, 04 (events and the QualityModule section), 07, `docs/openapi.json`.

## Choices made in this slice (say if any should change)

1. Goods waiting for QC count as on order in the shortage list, so they do not raise a second indent. A rejection takes them off.
2. A rejected quantity needs a rejected-stock location (a location marked "rejected" in the GRN's godown), chosen once per GAM. The accepted quantity stays in the GRN line's location.
3. Each rejected line gets its own rejection memo, made automatically as a draft. Only the reason and remarks can be changed on the memo. A memo is cancelled only with its GAM.
4. An approved GAM cannot be cancelled once its rejected goods are on a return gate pass or reopened on the PO.
5. Reopen is allowed once per memo, for all or part of the rejected quantity. The right used is `pur.po.edit`; no new key.
6. A return gate pass is not edited: to change it, cancel it and make it again from the memo.

## Checks run locally

API and web type checks; unit tests for the changed areas (API quality, roles, numbering, stores, purchase, masters, events: pass; web quality, stores and nav: pass); OpenAPI export. The e2e spec typechecks. The migration, the e2e spec and Playwright were not run locally because Docker is not available here; CI runs them.

## What remains

- CI result for the migration, the e2e spec and the Playwright step.
- Phase 4: debit note draft from `qc.rejected` for rejected goods already billed; the vendor bill filling `billed_qty` from `billableQty`.
- Later: GAM and memo print (PDF), serial numbers on GAM lines (Sr. No. List tab), Daily Inspection `/quality/inspection`, ageing and escalation of QC pending.
- Fold this file into `15_CURRENT_STATUS.md` (pages coverage: QC Inward, QC Pending, Rejection Memos, Supplier Rejections, Rejection Reasons built).
