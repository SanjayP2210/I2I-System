# Phase 5 slice 5a: warranty and service request (branch `feat/phase5a-service-warranty`, 2026-12-14)

Status notes for this slice, kept apart from `15_CURRENT_STATUS.md` while the Accounts work was on its own branch. Fold them into 15 when this branch is merged, then delete this file.

## Phase 5 slices, in dependency order

| Slice | Build | Needs |
|---|---|---|
| **5a (this)** | Warranty from the dispatch serial register (invoice.issued listener), Warranty Register, Service Request (serial lookup, warranty on the date, charges, visits, team, approval, close) | Phase 2 serials and invoices |
| 5b | Free Replacement Request: warranty check from the serial, approval, free-replacement order (order type FR) and FOC invoice with no payment step; the replaced serial and the new one linked | 5a |
| 5c | Repair Job Card (RJC): machine received on a REP GRN, chargeable or warranty, parts issued, chargeable ones invoiced on the SINV series, warranty ones closed without one; return on a repair-return challan | 5a, Phase 3 GRN and issue |
| 5d | Sales Return (SRT): against an invoice with its serials, customer-return GRN, QC, decision replace (order), repair (5c job card) or credit (Phase 4 credit note) | 5b, 5c, Phase 4 notes |
| 5e | Returnable and sample challan return: goods back into stock against the challan, overdue list | Phase 2d-2 challan, Phase 3 stock |
| 5f | Sales Activity: Inquiry and Visit Report; a product line hands off to a quotation or a service request | 5a |
| 5g | Communication: email and SMS templates, message log, bulk messages | none |
| 5h | Staff Expenses: cash voucher, petrol bill, T.A. bill, tour advance, event; reporting-head approval; payment through Accounts | Phase 4 payments |
| Close-out | Phase 5 "done when" check, Playwright path, demo, Swagger export | all |

5a needs nothing from Accounts 4b, so it was built first.

## Done in 5a

- **Warranty** on `dis_dispatch_serial` (warranty_start, warranty_end): from the issued invoice's date for the item's warranty months (new `mst_item.warranty_months`) or the company setting `defaultWarrantyMonths` (new, default 12; 0 = none); end = start + months - 1 day. Stamped by `WarrantyService.onInvoiceIssued` (invoice.issued; failure audited WARRANTY_FAILED, never undoes the issue) and when serials are added to an issued invoice; cleared when the invoice is cancelled; backfilled by the migration.
- **Warranty Register** `/service/warranty` (new keys `ser.warranty.view|export|print`): branch's machines on issued invoices, any year; warranty on a chosen date, ending between, search, export.
- **Serial lookup** for the service desk: exact serial across the company (another branch may have sold it), with warranty and earlier requests; never another company's.
- **Service Request** `/service/requests` (`ser.service_request.*`): SR numbering in the save's transaction; approved customer and product; serial must be the customer's and on an issued invoice; warranty on the request date kept; service type, type of service, complaint, engineer and team (active users of the branch), charges (none when non-chargeable), visits; submit, approve through Approval Rules on the estimated charges (bands), maker-checker, reject and cancel with a reason; visits while Assigned; close with remarks when every visit is done. Branch and year scope, rowVersion, audit in the same transaction, refusals audited.
- **Web**: Service Requests list and page, Warranty Register, Item Master warranty months, Settings default warranty, After-sales sidebar group.
- **Grants** (migration `20261230090000_phase5a_service_warranty`): new and re-asserted keys to Admin (admin-grant block); Service and Sales seeded roles never saved in Role Master.
- **Tests**: unit `service.spec` (warranty dates incl. month ends and leap year, statuses, charges, visits, close, keys and grants, listener); events spec updated; e2e `service.e2e-spec` (warranty on issue and on later serials, register filters and branch scope, lookup, numbering without gaps, refusals, maker-checker, Approval Rules bands, visits and close, stale rowVersion, branch and year scope, permissions, tenant isolation); web `serviceForm.test`, nav test; Playwright step "Phase 5a".
- **Docs**: 03, 04, 07 updated.
- **Merge**: main (Phase 4 merged) merged in; migration renamed to 20261230090000 to follow 4c-2's 20261229090000. The migration's DDL was checked against `prisma migrate diff` from main's schema (identical).

## Choices made (not in 01; confirm or change)

1. Type of service options are a neutral first list (Breakdown, Installation and commissioning, Preventive maintenance, Training, Other): the legacy options were not captured in 12 Sales 5.2.
2. Warranty runs from the invoice date (not the dispatch or installation date) and lasts the item's months, else the company default of 12.
3. The Warranty Register is branch-scoped (machines sold from the branch), any year; the serial lookup on the request form is company-wide so any branch can service any machine.
4. The approval amount of a service request is its estimated charges (per day x days on site + lump sum + travel + boarding); a non-chargeable request has 0 and goes to the band that starts at 0.
5. Status names: Assigned for an approved request, Closed for the legacy "Finish".

## What remains

- `docs/openapi.json` and `docs/15_CURRENT_STATUS.md` were not touched on this branch (as instructed). The e2e check "docs/openapi.json is current" in `phase1-closeout.e2e-spec` will fail in CI until `npm run docs:openapi` is run and committed (new routes under /service and the settings field); do it on this branch once allowed, or right after merging.
- Fold these notes into 15 (Phase 5 row, pages coverage rows Service Request and Warranty Register built) and delete this file.
- Not in 5a: service requests in My work; a service invoice (SINV) for a chargeable visit; warranty from serials added to a challan after its invoice was made (those serials do not reach the invoice today); 05 and 08 doc rows for the new screen keys.
- Next slice: 5b Free Replacement Request.
