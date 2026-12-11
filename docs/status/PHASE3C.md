# Phase 3c status: purchase order (branch `feat/phase3c-purchase-order`)

Written here instead of `15_CURRENT_STATUS.md` while the Phase 4 (accounts) session is open. Fold it into 15 (status, pages coverage, next steps) when that session closes, then delete this file.

## Done (2026-12-11)

- **Vendor Price Master** `/masters/vendor-prices` (new keys `mst.vendor_price.*`): vendor, item (the item's unit), currency, rate, from quantity, valid from and to, vendor part code; maker-checker approval through ApprovalService; no overlapping prices; rates hidden from roles that hide `purchase_rate` (they cannot save a price). Approved prices are a PO line's default rate (`vendorPriceOn`).
- **Purchase Orders** `/purchase/orders` (list, form, record): numbered `{T}/{B}/G/POI/{FY}/nnnn` on saving; header and lines as asked (vendor, address and GSTIN, branch, PO type, tax type, ref, required and delivery dates, QC type, currency and rate, payment terms, sales order and machine; lines with item, part code, unit, indent reference, quantity, rate, discount, delivery days, GST from the HSN rate on the PO date through the shared `lineTax`, amount, remarks); terms grid, tax summary and totals.
- **Pending indents**: a panel on the PO form and the page `/purchase/orders/from-indents` (draft POs grouped by vendor from the price master or as chosen). Partial quantities; one indent over several POs and one PO over several indents.
- **Approval**: Approval Rules with amount bands (`baseTotal`, the grand total in INR), maker-checker, next step above the approver's limit, PO Pending Authorisation (`/purchase/orders/pending`), reject and cancel with a reason, `po.approved` after the commit.
- **Indent quantities**: `pur_indent_line.po_qty` (on live POs) and new `po_auth_qty` (on authorised POs), kept in step in the PO transaction; an indent fully on authorised POs closes (CL) and reopens (AU) when such a PO is cancelled. Cancelling a PO gives its quantity back to the indent, Pending indents and the shortage list.
- **Shortage list**: `openPurchaseOrders()` now reads authorised PO lines not yet received (`openPoSupply`); open indents subtract only authorised PO quantity.
- **Purchase Lines View** `/purchase/po-lines`: ordered, received, pending, rate, delivery date and overdue; filters and export.
- **My work**: submitted indents, purchase orders and vendor prices.
- **Grants**: migration `phase3c_purchase_order` gives the new keys to Admin and the working actions to the seeded Purchase role (plus view of parties and orders for the pickers).
- **Tests**: unit `apps/api/src/purchase/purchase-order.spec.ts` (PO totals and tax, indent-to-PO quantity, open PO quantity, vendor prices, statuses, numbering, grants) and `apps/web/src/pages/purchase/poForm.test.ts`; e2e `apps/api/test/purchase-orders.e2e-spec.ts` (tenant isolation, branch and year scope, stale rowVersion, maker-checker with amount bands, partial quantities, cancel path, hidden rates, Lines View, My work); Playwright step "Phase 3c" in `e2e/phase1.spec.ts` (vendor price, Pending indents to PO, approved).
- **Docs**: 03, 04 (events table and the Phase 3c section), 07, `docs/openapi.json`.

## Choices made in this slice (say if any should change)

1. Vendor prices always need another user's approval, whatever the company setting `masterApprovalRequired` (a purchase rate is a commercial commitment).
2. A draft or submitted PO keeps its quantity "on indent" in the shortage list; it moves to "on order" only once authorised. It still holds the indent line against a second PO (no duplicate).
3. Pending indents shows authorised indents of the branch from any year (an indent approved late in a year is bought in the next).
4. Tax type has two values: GST (by the vendor's state) and No GST (import or outside GST).
5. No listener on `indent.approved`: Purchase makes the draft POs from Pending indents.
6. The Purchase Lines View route is `/purchase/po-lines` (07 had `/purchase/lines`).

## Checks run locally

API and web type checks; unit tests for the changed files (API purchase, numbering, roles, events: pass; web purchase and nav: pass); OpenAPI export. The e2e spec and Playwright were not run locally (the test database's Docker was not running): CI runs them.

## What remains

- CI result for the new e2e spec and the Playwright step.
- Later slices: PO print (PDF), PO amendment after authorisation, GRN against the PO (fills `grn_qty`, closes the PO), Stores' view of POs for receiving, export of the PO list itself.
- Fold this file into `15_CURRENT_STATUS.md` (pages coverage: Purchase Order, PO Pending Authorisation, Pending Indents, Purchase Lines View, Vendor Price Master built).
