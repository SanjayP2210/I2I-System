# Phase 2 demo guide (sample data)

A 30-minute walk through what Phase 2 delivers: **one order runs from quotation to invoice end to end** (14_BUILD_PLAN), with both gates, the BOM, production, a challan with serial numbers and the e-invoice. Every name, code and amount below is invented (`npm run seed:demo`). Do not demo on a client's data.

## 1. Set up (once)

```
npm install
npm run db:up                          # Postgres and Redis in Docker
npm run db:migrate                     # apps/api/.env holds DATABASE_URL, JWT_SECRET, GSP_CREDENTIALS_KEY
DEMO_PASSWORD='<choose one, 10+ characters, not common>' npm run seed:demo
npm run dev:api                        # http://localhost:3000, API description at /docs
npm run dev:web                        # http://localhost:5173
```

Company code `DMO`, branch `HO`, the current year. Every demo user has the password you chose. Use a private window per extra user (tokens are per tab). Redis is optional: without `REDIS_URL` the e-invoice job runs in-process.

## 2. Turn on the dispatch settings (admin)

**Settings**: tick "Delivery challan required before invoice"; GSP provider **FAKE (test)**, username `sample-gsp-user`, tick "Generate e-invoices through the GSP"; Save settings. Then type a GSP password and Save credentials: the field empties and shows "Saved (hidden)". The password is stored encrypted and never shown, logged or audited.

## 3. The order, start to finish

| # | User | Where | Do | Show |
|---|---|---|---|---|
| 1 | sales1 | Quotations, New | Customer C-AGRO; PMP-5HP qty 2; Save draft; Submit | `DMO/HO/QT/<n>/<FY>`, CGST and SGST (same state); no cost or margin for Sales |
| 2 | ctrl1 | My work | Open the quotation; Approve | Authorised; sales1 could not approve their own |
| 3 | sales1 | The quotation | Customer accepted | `quotation.accepted`: a draft order appears under Orders |
| 4 | ctrl1 | Orders, the draft | Customer PO `PO-DEMO-01`, delivery date; Save; Book order | `DMO/HO/OP/<n>/<FY>`, Booked |
| 5 | owner1 | My work | Approve the order | Authorised; the order BOM is copied from the PMP-5HP master (green) |
| 6 | ctrl1 | Order Clearance | Payment terms confirmed, full advance; Clear order; Move to planning | Gate 1 passed; `order.confirmed` opens the Invoice Clearance request |
| 7 | prod1 | Production orders, New | The order, PMP-5HP qty 2; Save; Submit. ctrl1 approves | `DMO/HO/PROD/<n>/<FY>` |
| 8 | prod1 | The production order | Record progress 2 | Completed; the order is Part Execute; `production.completed` marks production complete on the Invoice Clearance request |
| 9 | ctrl1 | Invoice Clearance | Release for invoicing | Refused: the advance is not confirmed as received (hard stop) |
| 10 | accts1 | Same record | Mark payment: Payment received, "Sample cheque 000123" | Then ctrl1 releases: Released. (An Admin may instead Override with a reason: it shows under Audit Log, Overrides.) |
| 11 | billing1 | Invoices, New | Pick the order | Refused: a challan is required first (the setting) |
| 12 | billing1 | Dispatch Challans | Ready to dispatch: Make challan; serial numbers for the pump line, one per line: `DMO-SN-0001`, `DMO-SN-0002`; Save serial numbers; Submit | Draft with everything left to dispatch; a serial already live for the item is refused |
| 13 | owner1 | The challan | Approve and issue; Make invoice | `DMO/DC/<n>/<FY>`; one click to the draft invoice with the same lines and serials |
| 14 | billing1, owner1 | The invoice | Submit; owner1 Approve and issue | `INV/<FY>/<n>` from the GSTIN's series (no branch code). E-invoice panel: Queued, then **IRN generated** with IRN, acknowledgement and e-way bill. The order is **Executed** |
| 15 | billing1 | Dispatch Serial Numbers | Search `DMO-SN` | The serials with their challan and invoice |

## 4. Find anything (any user)

- **Ctrl+K** anywhere: type `C-AGRO` or the invoice number. Pages first, then records (quotation, order, production order, challan, invoice, party); Enter opens it. The last row, "See all results", opens **Search** (`/search?q=...`).
- Search lists only what the user may view, in the chosen branch and year: sign in as `qc1` and search the order number (nothing); as `sales2` search C-AGRO (nothing: sales1's party).

## 5. What to say is not in Phase 2

- The e-invoice runs through the FAKE test provider; the real GSP adapter is to be chosen and built (production refuses FAKE).
- Stock: Order Stock Block reads zero stock and the challan does not move stock until the Phase 3 stock ledger.
- Payment status is the marker set by Accounts until Phase 4 receipts; `invoice.issued` posts no receivable until Phase 4.
- No print of quotation, order, challan or invoice yet.

The same path runs in the browser test `e2e/phase1.spec.ts` (Phase 2a to 2d-2 steps, ending with Ctrl+K and Search) on every CI run.
