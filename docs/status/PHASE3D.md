# Phase 3d status: gate pass and GRN (branch `feat/phase3d-gate-pass-grn`)

Written here instead of `15_CURRENT_STATUS.md` while the Phase 4 (accounts) session is open. Fold it into 15 (status, pages coverage, next steps) when that session closes, then delete this file.

## Done (2026-12-11)

- **Gate Pass** `/stores/gate-passes`: returnable (RGP) and non-returnable (NGP), each its voucher type with its own number series; party, godown, purpose, expected return date (RGP), item lines with HSN, quantity and unit from the item; maker-checker approval through the Approval Rules (amount: value at purchase rates); the last approval posts the goods out of usable stock through the voucher type; returns tracked from return gate pass GRNs (the pass closes when all is back); reject and cancel with a reason (cancel reverses the stock, refused once goods came back).
- **Goods Receipt Note** `/stores/grn`: numbered `{T}/{B}/GR/{FY}/nnnnn` (the GR default changed; unused series took the new pattern in the migration); voucher types GRN, REP (new) and GRG (new), all +1 sharing the GR series; header and lines as asked; Pending PO items and Pending gate pass; GRN without a PO needs a reason; over-receipt refused unless the new company setting `grnOverReceiptPct` allows it; approval posts on QC hold (a check constraint keeps GRN lines on QC_HOLD), updates `grn_qty` and closes a fully received PO, raises `grn.posted` after the commit; cancel refused once QC acted, billed or the stock is gone.
- **GRN and Pending Views** `/stores/grn-pending`: pending PO items by vendor, GRNs waiting for QC (with age), GRNs not yet billed; filters, totals, export; rates hidden from roles that hide the purchase rate.
- **My work**: gate passes and GRNs waiting for me.
- **Grants**: no new keys (sto.gate_pass.* and sto.grn.* were in the catalog); migration `phase3d_gate_pass_grn` re-asserts them for Admin, gives Stores the working actions plus view of parties, currencies and POs, and Quality view of GRNs.
- **Tests**: unit `apps/api/src/stores/grn.spec.ts` (received quantity, tolerance, QC hold, PO close, returns, statuses, numbering, grants) and `apps/web/src/pages/stores/grnForm.test.ts`; e2e `apps/api/test/grn.e2e-spec.ts`; Playwright step "Phase 3d" in `e2e/phase1.spec.ts` (PO to GRN).
- **Docs**: 03, 04 (events and the Phase 3d section), 07, `docs/openapi.json`.

## Choices made in this slice (say if any should change)

1. "Only Stores raises a GRN" is the permission `sto.grn.create`, seeded only on Stores (and Admin, which holds every key); a company may grant it elsewhere in Role Master.
2. Rejected quantity on the GRN is refused at the gate (not taken in, not counted as received on the PO). QC rejection is the next slice.
3. Draft and submitted GRNs hold PO quantity against over-receipt (like 3c's indents); `grn_qty` counts authorised GRNs only.
4. A GRN against a PO takes the PO line's net rate and currency; returned gate pass goods come back at the pass's rate, also on QC hold.
5. GRNs not yet billed: goods receipt GRN lines whose quantity not rejected by QC is not all billed (`billed_qty`, for Phase 4 to fill).
6. Gate pass value for the Approval Rules: quantity at the item's purchase rate.

## Checks run locally

API and web type checks; unit tests for the changed areas (API stores, numbering, roles, purchase, events: pass; web stores and nav: pass); OpenAPI export. The migration, the e2e spec and Playwright were not run locally (no Docker): CI runs them.

## What remains

- CI result for the migration, the new e2e spec and the Playwright step.
- Next slice: QC Inward (moves QC hold to fresh or rejected, fills `qc_accepted_qty` and `qc_rejected_qty`, listens to `grn.posted`), rejection memo and return to vendor.
- Later: gate pass and GRN print (PDF), gate pass list export, serial numbers on GRN lines, Phase 4 vendor bill filling `billed_qty`.
- Fold this file into `15_CURRENT_STATUS.md` (pages coverage: Gate Pass, Goods Receipt Note, GRN and Pending Views built).
