# 06 Business flows, gates, numbering and statuses

## End-to-end flow

Two chains run in parallel and meet in production: order to cash (the customer side) and purchase to pay (the supplier side).

### Order to cash

| Step | Cluster | Screen | Document | Check | Order status after |
|---|---|---|---|---|---|
| 1 Lead | A | Inquiry Entry, Visit Entry | Inquiry, {T}/VR | none | none yet |
| 2 Price | A | Customer Quotation Entry | {T}/QT | Auth | none yet |
| 3 Advance | A | Proforma Invoice | {T}/PRO | Auth | none yet |
| 4 Book | A | Order Entry | {T}/OP | Entry, Auth | Booked, then Authorised |
| 5 Confirm | B | Order Clearance Entry | Confirm No | Auth | Authorised with confirmed amount |
| 6 Reserve | B | Order Stock Block | Block | none | same |
| 7 Plan | B | Production Planning NEW | Dates | none | same |
| 8 Build | E | Prod. Order List | {T}/PROD | Auth | Part Execute |
| 9 Clear | B | Invoice Clearance | Release | Admin override only | Part Execute or Executed |
| 10 Invoice | F | Invoice Entry | REG, RES or REFOC | Auth, e-invoice | Executed |
| 11 Dispatch | F | Dispatch Sr. No., transporter fields | Serial list, e-way bill | none | Executed |
| 12 Collect | G | Receipt (Accountant login) | Receipt voucher, bill allocation | Auth | Finish |

### Purchase to pay

| Step | Cluster | Screen | Document | Check | Result |
|---|---|---|---|---|---|
| 1 Need | C | Material Shortage List, Order BOM PO | none | none | Shortage seen |
| 2 Request | C | Indent List | {T}/IND | Auth | Indent approved |
| 3 Order | C | Purchase Order | {T}/G/POI | Auth | PO sent |
| 4 Arrive | D | Gate Pass, Goods Receipt Note | {T}/GR | Auth | Stock on receipt, QC pending |
| 5 Inspect | D | QC Inward (GAM) | {T}/QC | QC By, Auth | Accepted stock released; rejected quantity returned |
| 6 Bill | G | FAS Purchase Entry (Accountant login) | {T}/P | Checked, Auth | Payable raised for accepted quantity |
| 7 Reject | D, G | Rejection Memo, Debit Note | Debit note | Auth | Payable reduced |
| 8 Pay | G | Payment (Accountant login) | Payment voucher | Auth | Bill settled |

### Branches that leave the main line

Hold or Cancel at any step before invoice: order status H or X; stock block released.

Split order: linked child orders, each with its own production order.

Free replacement: Free Replacement Req creates a free-replacement order and a REFOC invoice with no payment step.

Repair: Repair JobCard with GRN in, then chargeable invoice or warranty closure.

Service Request: a call that may end in a visit, a repair or a replacement.

## Document numbering and status codes

### Number series

The patterns come from DevERP. {T} is the tenant's short code (for example ACME), {FY} is the financial year code (2627), and nnnnn is the running number. The series is stored in sys_number_series, so a new client sets its own prefix and padding.

| Document | Table | Pattern |
|---|---|---|
| Visit report | sal_visit | {T}/VR/nnnn/{FY} |
| Quotation | sal_quotation | {T}/QT/nnnnn/{FY} |
| Proforma invoice | sal_proforma | {T}/PRO/nnnn/{FY} |
| Order | ord_order | {T}/OP/nnnnn/{FY} |
| Production order | prd_order | {T}/PROD/nnnnn/{FY} |
| Indent | pur_indent | {T}/IND/nnnnn/{FY} |
| Purchase order | pur_po | {T}/G/POI/{FY}/nnnn |
| Goods receipt note | sto_grn | {T}/GR/{FY}/nnnnn |
| Goods acceptance memo (QC) | qc_inward | {T}/QC/nnnnn/{FY} |
| Gate pass | sto_gate_pass | REG/RGP/{FY}/nnnnn (returnable); non-returnable has its own series |
| Repair job card | ser_repair_jobcard | {T}/RJC/nnnnn/{FY} |
| Service request | ser_service_request | {T}/SR/nnnnn/{FY} |
| Goods invoice | dis_invoice (gst_tax, gst_ogs) | REG/{FY}/nnnn |
| Service invoice | dis_invoice (gst_service) | RES/{FY}/nnnn |
| Free replacement invoice | dis_invoice (free_replacement) | REFOC/{FY}/nnnn |
| Dispatch challan | dis_challan | {T}/DC/nnnnn/{FY} (new series) |
| Sales return | ser_sales_return | {T}/SRT/nnnnn/{FY} (new series) |

Rules: numbers are assigned on save, never reused, gap-free per series, and issued inside the same database transaction as the document.

### Status codes

Orders keep the DevERP codes so the old reports can be mapped. Other documents use the common set.

| Code | Order status | Meaning |
|---|---|---|
| B | Booked | Entered, not yet authorised |
| A | Authorised | Auth By done |
| H | Hold | Paused; stock block released |
| PE | Part Execute | Production or invoicing partly done |
| E | Executed | All items invoiced |
| F | Finish | Executed and fully paid |
| X | Cancelled | Cancelled; stock block released |
| D | Deactivated | Hidden from lists |
| OB | Old Booked | Imported legacy order |

| Code | Other documents | Meaning |
|---|---|---|
| DR | Draft | Created by an automatic hand-off or saved without submitting |
| SB | Submitted | Entered, waiting for checker or approver |
| CK | Checked | Checker done (vendor bill, QC) |
| AU | Authorised | Approved and posted |
| RJ | Rejected | Approver returned it with a reason |
| CL | Closed | Fully received, paid or settled |
| CN | Cancelled | Cancelled with a reason |

### Allowed order transitions

B to A, B to H, B to X; A to H, A to PE, A to X; H to A, H to X; PE to E, PE to H; E to F. Any other change is refused by the server and logged.


Note on the order status `OB`: it is a legacy "Old Booked" status. Do not confuse it with the prefix `OB` in the order number. In the new system the new-order number prefix is `OP` (decision taken after the review), and `OB` remains only as the status of imported legacy orders. The number prefixes above come from the legacy pattern; confirm each series with the tenant at setup, because the tenant sets its own prefix and padding. For the goods receipt note the financial-year code deliberately comes before the serial (`{T}/GR/{FY}/nnnnn`), as in the legacy system.

Built (01_DECISIONS #31): the default patterns are `DEFAULT_SERIES` in `packages/shared/src/numbering.ts`. The invoice and gate-pass rows above show a legacy company's prefix, so those five series (goods, service and free-replacement invoice; returnable and non-returnable gate pass) are company settings with neutral defaults: `INV/{FY}/nnnn`, `SINV/{FY}/nnnn`, `FOC/{FY}/nnnn`, `RGP/{FY}/nnnnn`, `NGP/{FY}/nnnnn`. Each company may set its own in Settings. A pattern must hold one running number and `{FY}`, and an invoice number may have at most 16 characters (GST). The Number Series page (/admin/numbering) sets each series' own pattern, padding and restart rule; a Settings pattern only starts series not yet used, and a series that has issued a number keeps its pattern for the rest of the year (gap-free).

Which series a number comes from (01_DECISIONS #36): invoices (goods INV, service SINV, free replacement FOC) run one series per GSTIN registration and financial year. Branches that share a GSTIN share the series, so two of them can never issue the same invoice number. A branch on a different GSTIN has its own, and a branch without a GSTIN cannot issue invoices (`GSTIN_REQUIRED`). Because the series is shared, an invoice pattern cannot contain the branch code `{B}`. Every other document has a series per branch and financial year; `{B}` may be used to tell branches apart.

## Confirmed business rules (from the product owner)

1. Only Stores raises a GRN. Stock stays under QC hold until a separate QC step accepts it. Rejections go back to the vendor on a return gate pass.
2. Indents: Production raises them by hand for customised parts only. The system also raises them automatically from order shortage (required minus stock minus open POs) and from minimum stock levels.
3. Payment terms: advance (pay, then dispatch) or credit of 90 days or a client-specific number of days.
4. Invoice Clearance is a hard stop before invoicing. For advance clients it means payment received; for credit clients it means credit terms are met. Only Admin can override, with a logged reason.
5. Maker-checker: every voucher has an Entered By and an Authorised By user; the approver is configurable per voucher type and branch.
6. Split orders: an order is split into linked child orders (for example one for items in stock, one for items to buy). Each child has its own production order, requisition or indent, clearance and invoice, and all keep the parent order number.
7. Design creates the part code first, then the BOM.
8. Other flows: outsourced manufacturing, repair job cards, returnable and non-returnable gate passes, return to vendor.

### Hybrid BOM model

- A master BOM exists per standard product model, with revision numbers. Only Design creates or revises it.
- When an order is booked the system copies the master BOM into an order BOM.
- Design may add, remove or change parts on the order BOM for that customer only. The master is unchanged.
- Shortage, indents, POs and job cards read the order BOM.
- Standard parts come from stock. Customised parts trigger a manual indent and a new part code if none exists.
- A fully custom machine starts from an empty order BOM.

### QC rejection handling

| Step | Event | Effect on usable stock |
|---|---|---|
| 1 | GRN received by Stores | Goods go to QC hold, no change |
| 2 | QC accepts some and rejects some | Accepted quantity is added |
| 3 | Rejection memo created with a reason | No change |
| 4 | Return gate pass sends rejected goods to the vendor | Rejected balance cleared |

- Rejected quantity never becomes usable stock and stays on record until returned.
- The buyer decides each time whether the rejected quantity reopens on the PO for replacement; never automatic.
- The vendor bill covers accepted quantity only; a debit note covers rejected quantity already billed.
- A rejection that leaves an order short shows again on the shortage list.
- Every rejection is stored against the supplier for reporting.

### Stock effect is data

Each voucher type has a stock effect (+1 adds, 0 none, -1 reduces, or adjusts) kept in `sys_voucher_type`. GRN, opening stock, issue return, production return, de-assembly and return from job work add. Issue for production, returnable and non-returnable gate pass and dispatch challan reduce. Stock journal adjusts. Repair job card has none. Never hard-code stock direction.

## Improvements the new ERP makes over the legacy flow

### Flow improvements

The flow works, but each step is a separate page that a person must open, and the link between steps is a number typed or picked by hand. The new ERP should keep the same steps and connect them.

#### Hand-offs to automate

| Hand-off | Today | New ERP |
|---|---|---|
| Quotation to order | Order Entry is keyed again | Convert the accepted quotation into an order with one click; copy items, terms and prices |
| Order to confirmation | Order Clearance Entry is a separate page | Confirm on the order record; status moves to Authorised |
| Confirmation to BOM check | Order BOM PO report shows red cells to look at | Confirmation checks the BOM and raises a task for Design if it is missing |
| BOM to shortage | Material Shortage List is run by hand | Shortage is calculated on confirmation and creates a draft indent |
| Indent to PO | Pending Indent button on the PO form | Approved indents group by vendor into draft POs |
| PO to GRN | Pending PO Items button on the GRN form | GRN opens from the PO with quantities pre-filled |
| GRN to QC | QC Inward is a separate list; GAM Pending GRN is about 11,000 rows | Every GRN line starts on QC hold and appears in a QC inbox with age; accepted quantity releases stock |
| Rejection to debit note | Rejection Memo, then a manual debit note in Accounts | Rejected quantity creates the debit note draft and reduces the payable |
| Production complete to invoice | Invoice Clearance worklist, then Invoice Entry | A cleared order creates the invoice draft with e-invoice and e-way bill steps in line |
| Invoice to receivable | Bill allocation typed in the invoice and again on receipt | Invoice posts an open item; receipts allocate against it (see the Accounts guide) |

#### Controls to add or tighten

One order record shows the whole chain (quotation, order, production order, invoice, receipt) in a timeline, with the three amounts: ordered, confirmed, invoiced.

Status changes only through allowed steps, and each is logged with user and time.

Stock reserved to an order is released automatically on hold, cancel or split.

Invoice Clearance stays as a hard stop; the override reason and the approver are logged and reported.

A three-way match (PO, GRN accepted quantity, vendor bill) before payment is released.

A serial number register linked to item, production order, invoice and warranty, replacing the free-text serial field.

Ageing and auto-escalation of anything pending: GAM, indents, POs, orders (old orders from 2015 still show as open).

A role matrix per screen with view, create, edit, approve, export and print, visible to the administrator.

Maker-checker everywhere, including masters, with the same Entry By and Auth By pattern.

#### Data and screen quality

| Problem seen | Improvement |
|---|---|
| Raw database errors on screen (invalid column, missing parameter, invalid object) and 404 menu links | Friendly error page, logged for support; menu links tested on release |
| Five item views, three ledger views, two planning pages | One page each; columns and actions change by role |
| Free text for payment terms, business terms, machine details, serials, remarks that carry references | Structured fields: payment term as advance %, balance %, trigger and days; machine as a master; references as links |
| Legacy boxes (PLST, PCST, PECC, BLST, BCST, BECC, RG1 type, VAT and CST ledgers) | Leave out of the new schema |
| Duplicate parties, blank category and industry, wrong cities | Mandatory category, region and industry; duplicate check on GSTIN and name; GSTIN lookup to fill details |
| Pages that freeze the browser or load blank (Party Balance, Form Receivable) | Paged queries and indexed reports; no report loads more than a screen of rows by default |
| Forms open as pop-ups that raised browser alert boxes and cannot be read by tools | Full-page forms with inline validation messages |
| Reports locked behind a generic no-rights message | Show the report to anyone allowed to see its subject; hide the menu item from everyone else |

#### Reports the owners need

Order book by month, region and customer, with confirmed and invoiced amounts (replaces eight order pages).

Order-to-cash age: days from quotation to order, order to invoice, invoice to receipt.

Pending list by owner: QC, indents, POs, clearances, invoices.

Stock, WIP and shortage in one view per item.

Receivables and payables ageing by party.

## Legacy versus new ERP

### DevERP today versus the new ERP

The business rules stay: document numbering, maker-checker, the Invoice Clearance hard stop, store-only GRN with QC hold, and the e-invoice and e-way bill steps. The new ERP changes how the steps are connected and shown.

| Area | DevERP today | New ERP |
|---|---|---|
| Navigation | Every page opens in its own tab; about 98 pages in the menu | Grouped sidebar by cluster, search on Ctrl K, at most 5 open items, about 50 screens |
| Pages | Several pages per subject: 5 item views, 3 ledger views, 8 order reports, 6 invoice reports | One page per subject with filters and role-based columns |
| Broken pages | 404 links, database errors, blank pages | Rebuilt or removed; menu links tested each release; plain error messages |
| Order flow | Order Entry, Clearance, Stock Block, Planning and Invoice Clearance are separate screens | One order record with a timeline and four amounts |
| Hand-offs | Documents linked by typing or picking numbers | Confirmed order checks the BOM, shortage creates a draft indent, indent becomes a draft PO, cleared order creates the invoice draft |
| Forms | Pop-ups that raise alert boxes and froze the browser | Full-page forms or side drawers, checks as the user types, automatic drafts |
| Approvals | Open each document to press Auth | My work inbox with age and one-click approve |
| Quality control | About 11,000 GRNs pending QC, no ageing or owner | Every GRN starts on QC hold; QC inbox with age; only accepted quantity releases stock |
| Payments | Bill allocation typed twice; payment terms in free text | Invoice posts an open item, receipts allocate against it; structured payment terms |
| Supplier side | Manual debit note after rejection; nothing blocks paying a bill | Rejection creates the debit note draft; payment waits for the three-way match |
| Master data | Duplicate parties, blank categories, wrong cities, legacy ledger boxes | Mandatory fields, duplicate check on GSTIN and name, GSTIN lookup, legacy boxes dropped |
| Reports | Slow and locked; 14 pages say no rights | Paged, indexed reports; the menu hides what a role cannot see; five owner reports |
| Roles | Role Master locked; rights hard to see | 12 roles with approval limits, branch scope and hidden fields |
| Serial numbers | Free-text field | Serial register linked to item, production order, invoice and warranty |
| Pending items | Orders from 2015 still open | Ageing and escalation on every pending document |
| Access | Desktop only as far as seen | Phone and tablet for visits, approvals and QC; barcode scanning in stores |
| Audit | Entry By and Auth By; Admin override allowed | Same, plus change history, comments and an override report |
