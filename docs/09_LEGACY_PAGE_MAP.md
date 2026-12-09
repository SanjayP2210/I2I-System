# 09 Legacy page map: what was reviewed and what each page becomes

The legacy system (DevERP 4.0) showed 98 pages in the Support login, in 9 clusters. Every page was opened and read. About a third were duplicates, broken, empty or unused. The new ERP needs about 50 screens (about 70 routes including masters and admin pages).

No form was saved during the review and no live party names, amounts or document numbers are recorded in this project.

## Clusters and page counts

### Summary

The ERP runs one chain: a customer inquiry becomes a quotation, an order, a production order, an invoice and a payment, with purchasing, stores and quality feeding production in the middle. It has 98 pages in the Support login, which fall into 9 clusters. About a third of the pages are duplicates, broken, empty or unused, and the main flow has manual hand-offs that the new ERP can automate.

| # | Cluster | Pages | Job |
|---|---|---|---|
| A | Sales and Pre-sales | 13 | Inquiry, visit, quotation, proforma, order entry |
| B | Order Control and Planning | 15 | Order clearance, stock block, invoice clearance, planning, order reports |
| C | Purchase | 6 | Shortage, indent, purchase order |
| D | Stores and Quality | 17 | Gate pass, GRN, QC (GAM), stock, item master, inspection |
| E | Production | 3 | BOM, production order |
| F | Dispatch and Invoice | 10 | Invoice, e-invoice, e-way bill, serial numbers |
| G | Accounts | 7 | Ledgers, currency, payment terms, statutory report |
| H | After-sales | 3 | Service request, free replacement, repair job card |
| I | Admin and Masters | 24 | Party, city, users, devices, mailers, staff expense helpers |

The three biggest changes for the new ERP: one status-driven order record that carries the whole chain, one master per thing instead of several role views, and automatic hand-offs (confirmed order creates the BOM check, shortage creates the indent, accepted goods release stock, cleared order creates the invoice draft).

### The 9 clusters and how they connect

Order control (B) is the hub: a confirmed order sends a shortage to Purchase (C), a production order to Production (E), and later releases the invoice in Dispatch (F). Purchased goods pass Stores and QC (D) before they reach Production or Accounts (G). Admin and Masters (I) supply the shared data to all of them.

### Cluster-by-cluster flow

Each cluster lists its steps in order, the document each step creates, and who checks it. Document numbers follow the old pattern ({T}/OB/nnnnn/2627 for orders and so on).

## Decision for every page

### Pages to keep, merge, fix or remove

All 98 pages have a decision. The new ERP needs about 50 screens instead of 98, because 53 pages are views of the same data that one page with filters and grouping can replace.

| Decision | Pages | Which pages | What the new ERP does |
|---|---|---|---|
| Keep as core screen | 26 | Inquiry Entry, Visit Entry, Customer Quotation Entry, Proforma Invoice, Order Entry, Customer Setup, Order Clearance Entry, Order Stock Block, Invoice Clearance, Prod. Order List, Daily Inspection, Indent List, Purchase Order, Goods Receipt Note, QC Inward, Gate Pass, Invoice Entry, Dispatch Sr. No., Service Request, Free Replacement Req, Repair JobCard, Computer Registration, User Master, Currency Master, Payment Terms List, CITY | Rebuild cleanly with the same job. CITY becomes a country, state and city master with validation. |
| Merge into one page | 53 | See the merge table below | One page per subject with filters, grouping and role-based columns. |
| Fix or rebuild | 8 | Item Stock Statement, Stock in WIP, Item Consumption, Item Master With Min/Max Qty, Material Shortage List, Ledger View, Party Balance, Form Receivable | Core reports that fail, load blank or return nothing. Rebuild on clean data. |
| Remove or move | 7 | ADR, Help File, Screen Marquee, Suggestion Box, Calculator, Change Password, Menu List | Dead links and low-value pages; password goes to the profile menu; menu search replaces Menu List. |
| Decide with the client | 4 | Management View, Dispatch Challan, Sales Return, Role Master | Locked in this login, so the purpose is unconfirmed. |

#### The 53 merged pages

| New single page | Replaces | Pages |
|---|---|---|
| Item master | Item Master (Admin), (Basic), (Sales), (Stores), (Vendor) | 5 |
| Ledger master | Ledger Master (Admin), (Customer), (Transporters) | 3 |
| Party master | Customer Master, Principal Master, Contact Search, Customer Industrywise List | 4 |
| Bill of material | Bills of Material, BOM Cost List | 2 |
| Production planning | Production Planning NEW, Production Planning | 2 |
| Sales invoice | FAS Sales Invoice (same form as Invoice Entry) | 1 |
| Purchase lines view | Indent Item List, PO Item List, Requisition Item List | 3 |
| GRN and pending views | GAM Pending GRN, GRN Item Report, JobCard Pending GRN | 3 |
| Quotation list filters | Quotation Open, Quotation Close | 2 |
| Order report | Order Booking Report, Order Region Report, Order In Hand Report, Pending Order Summary, Order Stock Report, Order BOM PO, Pending Order Item List, Pending Orders [Clearance] | 8 |
| Invoice report | Invoice Report, Invoicewise Industry, Invoice Region Summary, Dispatch Details, Invoice Pending Orders, Production Invoice Item | 6 |
| Communication module | Email Type Master, Email Bulk Entry, SMS Bulk Entry, SMS Template | 4 |
| Staff expense module | Cash Voucher, Events, Petrol Bill Entry, T.A. Bill Entry, Tour Advance | 5 |
| Sales activity (CRM) | Daily Diary, Minutes of Meeting, Application Update Form, Exhibition Entry, Visit Report | 5 |

#### Pages removed and why

| Page | Reason |
|---|---|
| ADR | Menu link returns 404. |
| Help File | Link returns 404; use in-app help. |
| Screen Marquee | Scrolling home-screen quotes; no business use. |
| Suggestion Box | Empty; use the task module or comments. |
| Calculator | A floating calculator the browser already offers. |
| Change Password | Move to the user profile menu. |
| Menu List | Menu search already does this. |

## Which new page serves which flow

### Pages by flow

The pages that serve each flow in the new ERP, with the old DevERP pages they replace in brackets.

#### Order to cash

| Step | Page |
|---|---|
| Lead | Inquiry Entry, Visit Entry |
| Sales activity | Sales Activity [Daily Diary, Minutes of Meeting, Application Update Form, Exhibition Entry, Visit Report] |
| Price | Customer Quotation Entry [Quotation Open, Quotation Close as filters], Proforma Invoice |
| Book | Order Entry, Customer Setup |
| Confirm | Order Clearance Entry |
| Reserve and plan | Order Stock Block, Production Planning [Production Planning NEW, Production Planning] |
| Order tracking | Order Report [Order Booking, Order Region, Order In Hand, Pending Order Summary, Order Stock, Order BOM PO, Pending Order Item List, Pending Orders (Clearance)] |
| Make | Bill of Material [Bills of Material, BOM Cost List], Prod. Order List |
| Release | Invoice Clearance |
| Invoice and dispatch | Invoice Entry [Invoice Entry, FAS Sales Invoice], Dispatch Sr. No., Dispatch Challan |
| Invoice reports | Invoice Report [Invoice Report, Invoicewise Industry, Invoice Region Summary, Dispatch Details, Invoice Pending Orders, Production Invoice Item] |
| Collect | Receipt, Ledger View, Party Balance, Form Receivable |

#### Purchase to pay

| Step | Page |
|---|---|
| Need | Material Shortage List |
| Request | Indent List |
| Order | Purchase Order |
| Lines view | Purchase Lines View [Indent Item List, PO Item List, Requisition Item List] |
| Arrive | Gate Pass, Goods Receipt Note |
| Pending views | GRN and Pending Views [GAM Pending GRN, GRN Item Report, JobCard Pending GRN] |
| Inspect | QC Inward, Daily Inspection |
| Stock | Item Stock Statement, Stock in WIP, Item Consumption, Item Master With Min/Max Qty |
| Bill and pay | Vendor Bill, Payment, Debit Note |

#### After-sales and masters

After-sales: Service Request, Free Replacement Req, Repair JobCard, Sales Return.

Party: Party Master [Customer Master, Principal Master, Contact Search, Customer Industrywise List], CITY.

Item: Item Master [Admin, Basic, Sales, Stores and Vendor views].

Accounts masters: Ledger Master [Admin, Customer, Transporters], Currency Master, Payment Terms List.

Security: User Master, Role Master, Computer Registration.

Communication Module [Email Type Master, Email Bulk Entry, SMS Bulk Entry, SMS Template]; Staff Expense Module [Cash Voucher, Events, Petrol Bill Entry, T.A. Bill Entry, Tour Advance].

Removed: ADR, Help File, Screen Marquee, Suggestion Box, Calculator, Change Password (moves to the profile menu), Menu List (menu search replaces it).

## What the 98-page review found (patterns to keep, weak spots to design out)

### 7. Cross-page analysis and design implications

#### 7.1 The end-to-end flow now seen on screen

Inquiry or Visit, Quotation, Proforma, Order Entry, Order Clearance (confirm, BOM, production qty), BOM and Production Order, Indent, Purchase Order, Gate Entry, GRN, GAM (QC), Production and Daily Inspection, Invoice Clearance, FAS Sales Invoice (with e-invoice, e-way bill, bill allocation), Dispatch serial numbers, and then receipt matching in Accounts. After-sales runs beside this: Free Replacement, Service Request and Repair JobCard.

#### 7.2 Patterns worth keeping

List-first screens with filters, grouping, summary and export on every list.

Maker-checker (Entry By, Auth By) on almost every document, including masters.

One party table with roles; per-party activity counts in the list.

Order-to-cash trace on one line (order, production order, invoice, marketing person).

Colour signals on lists: red or green for overdue and material availability.

Purchase order that carries the sales order, customer and machine.

Multi-level BOM with an order link and copy-from-BOM.

Item master with vendor prices, godown min and max, serial number flag.

Computer registration as device control.

#### 7.3 Weak spots to design out

Several screens fail with raw database errors (invalid column, missing procedure parameter, invalid object) and some menu links give 404. The new ERP needs error handling that never shows internal messages.

The same data sits in many near-identical pages (five item master views, three ledger master views, two production planning pages). Use one page with role-based columns and permissions.

Free-text where structure is needed: payment terms, business terms, machine details, serial numbers, remarks that hold references. Structured fields make reports and rules possible.

Legacy fields remain (PLST, PCST, PECC, RG1 type, VAT and CST ledgers). Do not carry them over.

Old pending items are never closed (GAM Pending GRN has about 11,000 rows, Pending Order Item List shows orders from 2015). Add ageing, closure and escalation.

Master data quality: blank categories, duplicate parties, mis-keyed cities. Add validation and duplicate checks on GSTIN and name.

Access control is page by page with a generic no-rights message. A role matrix with view, create, edit, approve and export rights per page is clearer.

#### 7.4 Gaps and questions for the client

Provide a login that can open the 14 no-rights pages, or describe them: Management View, Order In Hand, Pending Order Summary, Quotation Open and Close, Dispatch Details, Invoicewise Industry, Invoice Region Summary, Dispatch Challan, Invoice Pending Orders, Requisition Item List, Sales Return, Role Master, Ledger Master (Transporters).

Is a delivery challan raised before the invoice, or only a gate pass?

Which of the reports in this login is the management dashboard the owners actually use?

Role-to-menu rights: how are they set today and who maintains them?

How are stock valuation and the stock ledger produced, since the stock statement page fails?

Party Balance, Form Receivable and Production Planning did not load. Are they in use?

What do ADR and Help File point to? Both links are dead.

Which Master pages (Email Bulk, SMS, Suggestion Box, Screen Marquee) are still used?

#### 7.5 Suggested next step

Turn sections 6 to 6F into a module list for the new ERP (Sales, Purchase, Stores and QC, Production, Dispatch and Invoice, Accounts, After-sales, Admin) and write the database tables for each. I can start with the master tables (party, item, BOM, ledger, user and role) if you confirm.

## Menu index of the review

### 1. Index of every page reviewed

The Support login shows 98 pages in 9 menus. Every one was opened. The review used screenshots, so lists and blank forms were read as they appear; no form was saved and no live record is copied here.

| Menu | Pages | Where in this document | Readable | No rights | Broken or blank |
|---|---|---|---|---|---|
| Marketing (Transaction 13, Master 2, Reports 12) | 27 | Sections 2 to 6 | 20 | 5 (Management View, Order In Hand, Pending Order Summary, Quotation Close, Quotation Open) | 2 (Party Balance blank; one report empty) |
| Dispatch | 10 | 6B | 5 | 5 (Dispatch Details, Invoicewise Industry, Invoice Region Summary, Dispatch Challan, Invoice Pending Orders) | 0 |
| Master | 10 | 6C | 10 | 0 | 0 |
| Material | 3 | 6D | 3 | 0 | 0 (Material Shortage List loaded empty) |
| Production | 6 | 6D | 5 | 0 | 1 (Production Planning: database column error) |
| Stores | 21 | 6E | 18 | 2 (Requisition Item List, Sales Return) | 1 (Item Stock Statement: procedure error) |
| Config | 7 | 6F | 5 | 1 (Role Master) | 1 (ADR: 404) |
| Account | 6 | 6F | 4 | 1 (Ledger Master Transporters) | 1 (Form Receivable blank) |
| Utility | 5 | 6F | 5 | 0 | 0 |
| Other | 3 | 6F | 1 | 0 | 1 (Help File: 404) |

The counts are approximate where a page opened but showed no rows for the default dates. Account pages seen in the other login are covered in the two Accounts documents.

Pages with no rights or a fault could not be read. They are listed in section 7 as open questions for the client.
