# Full test guide (staging)

For a tester who is not a developer and wants to try the whole application by hand on the **staging site**. Work
top to bottom: each flow uses what the earlier ones made. Every page name below is the name in the left menu, every
address is what the browser shows after the site name (for example `https://<staging-site>/orders`), and every button
name is written as it appears on the screen.

The data is invented sample data. Do not type real customer names, GSTINs, phone numbers or amounts.

How to read a step: **User** (who signs in), **Page** (menu name and address), **Do** (what to click and type),
**Expect** (what must happen). If the result differs, write down the step number, what you saw, the time, and the
reference shown in the error message (`X-Correlation-Id`), and go on.

## 1. Before you start

1. The person who runs staging (the operator) resets the site and loads the sample data with the staging seed
   (docs/STAGING.md, sections 9 and 12). The seed **prints every user's password once** on the operator's screen. It is
   not saved anywhere. The operator gives each tester the passwords they need, privately. This guide never contains a
   password.
2. The site asks for a site password first (basic auth): the operator gives it to you.
3. Ask the operator to **take a backup** before you start flow 4.10 (year-end), and to restore it afterwards.
4. Use a desktop browser. Open a second browser (or a private window) to be signed in as two users at once: most
   documents need a second person to approve them.

### Sample company

| What | Value |
|---|---|
| Company code (type at sign-in) | `ABC` (ABC Traders (sample)) |
| Second company, for isolation checks | `XYZ` (XYZ Industries (sample)), user `admin` only |
| Branches | `HO` Demo Head Office (Gujarat), `WK` Demo Works (Gujarat, same GSTIN as HO), `PN` Demo Pune Depot (Maharashtra) |
| Financial year | the current one, for example `2627` (1 April 2026 to 31 March 2027) |
| Godowns | `HO-MAIN` (HO), `WK-RM` and `WK-FG` (WK), `PN-DEP` (PN). Locations: `R1` Rack 1 in WK-RM; `REJ` Rejected bay in WK-RM and in HO-MAIN |
| Customers | `C-AGRO` Sample Agro Farms Pvt Ltd (Gujarat), `C-CITY` Sample City Water Works (Gujarat), `C-DECCAN` Sample Deccan Builders (Maharashtra), `C-GARDEN`, `C-MARINA`, `C-PINK` |
| Vendors | `V-CAST` Sample Castings Foundry, `V-MOTOR` Sample Motors Ltd, `V-BEAR` Sample Bearings Co |
| Products | `PMP-5HP` Demo Monoblock Pump 5 HP (sales rate 48,000), `PMP-10HP` (86,000), each with an authorised master BOM |
| Parts | `CAS-5`, `IMP-150`, `SFT-25`, `BRG-6205` (Ball bearing 6205, purchase rate 260), `SEAL-25`, `MTR-5`, `BLT-M12`, `GSK-150`, `PNT-BLU`, and others |
| Ledgers | `CASH`, `BANK-1`, `SALES-GJ`, `SALES-IS`, `PURCHASE`, `TRAVEL` (staff travel), plus the standard ledgers (for example `BANK · Bank account`) |
| Payment terms | `ADV100`, `ADV30`, `CR30`, `CR90` |
| Outside services | test providers only: e-invoice (IRN) and e-way bill, email and SMS are simulated; nothing leaves the server |

The seed also leaves three quotations (draft, waiting for approval, approved) and one draft requisition.

### Sign in

1. Open the site. Page **Sign in** (`/login`): type **Company code** `ABC`, **Username**, **Password**, click **Sign in**.
2. Page `/context`: choose **Branch** and **Financial year**, click **Continue**. Unless a step says otherwise, choose
   branch **HO** and the current year.
3. You land on the home page. The left menu shows only the pages your role may open. **My work** (the icon at the top
   of the menu, `/my-work`) lists what waits for you. Your name at the top right opens **Profile** (`/profile`:
   password, devices). The branch and year at the top open `/context` again (**Change**).

### Demo users

| User | Full name | Role | Branches |
|---|---|---|---|
| `admin` | Demo Admin | Admin (every permission) | HO, WK, PN |
| `owner1` | Demo Owner | Owner / Management | HO, WK, PN |
| `sales1` | Demo Sales Head | Sales | HO, PN |
| `sales2` | Demo Sales Executive (reports to sales1) | Sales | HO |
| `ctrl1` | Demo Order Control | Order control and planning | HO, WK |
| `design1` | Demo Designer | Design and BOM | HO, WK |
| `prod1` | Demo Production | Production | HO, WK |
| `purch1` | Demo Purchase | Purchase | HO |
| `stores1` | Demo Stores | Stores | HO, WK |
| `qc1` | Demo Quality | Quality | WK (flow 4.1 adds HO) |
| `billing1` | Demo Billing | Dispatch and billing | HO, PN |
| `accts1` | Demo Accounts | Accounts | HO |
| `service1` | Demo Service | Service | HO |

Approval rules loaded by the seed: quotations and proformas up to ₹5,00,000 are approved by **Order control**
(`ctrl1`), above that by the **Owner**; orders, invoices and new parties, items and ledgers by the **Owner** (`owner1`);
BOMs by **Admin**; production orders by **Order control**. Other documents are approved by any other user who holds the
approve permission (in this guide: `admin`). Sales users do not see purchase rates, cost or margin; Stores users do not
see purchase rates.

If a step's button is missing for the user named, the role lacks that permission: note it as a finding, then do the
step as `admin` (never approve your own entry: see section 5).

## 2. Menu map

One line per page in the left menu, in menu order.

**Management**

- **Management View** `/dashboard/management`: Owner's view: sales, collections, production, stock, receivables and payables at a glance.

**Sales**

- **Inquiries** `/sales/inquiries`: Inquiries from customers or prospects, with the next action and its date.
- **Visit Reports** `/sales/visits`: Visit reports of sales and service people.
- **Quotations** `/sales/quotations`: Quotations: enter, submit, approve, customer accepted, proforma.
- **Proforma Invoices** `/sales/proformas`: Proforma invoices made from accepted quotations.

**Orders**

- **Orders** `/orders`: Sales orders: book, approve, clear, plan, hold, cancel.
- **Order Clearance** `/orders/clearance`: Orders waiting for clearance (payment terms and advance confirmed).
- **Order Stock Block** `/orders/stock-block`: Stock blocked for orders, and released blocks.
- **Production Planning** `/orders/planning`: Cleared orders in planning: design, purchase and production dates.
- **Invoice Clearance** `/orders/invoice-clearance`: The stop before an invoice: release, payment marker, override with a reason.
- **Order Report** `/reports/orders`: Order Report with filters, Excel and PDF.

**Purchase**

- **Material Shortage List** `/purchase/shortage`: Material needed by orders and minimum stock levels that stock does not cover; raise indents.
- **Indents** `/purchase/indents`: Purchase indents (requests to buy).
- **Minimum Stock Levels** `/purchase/stock-levels`: Minimum and maximum stock per item and godown.
- **Purchase Orders** `/purchase/orders`: Purchase orders.
- **PO Pending Authorisation** `/purchase/orders/pending`: Purchase orders waiting for authorisation (the PO list filtered).
- **Pending Indents** `/purchase/orders/from-indents`: Approved indents not yet on a PO; make draft POs per vendor.
- **Purchase Lines View** `/purchase/po-lines`: Every PO line: ordered, received, pending, overdue.

**Stores**

- **Stock Statement** `/stores/stock-statement`: Stock on hand by item, godown, location and stock type, with value.
- **Item Ledger** `/stores/item-ledger`: Every stock movement of one item, with the running balance.
- **Stock Journal** `/stores/stock-journal`: Stock adjustments (increase or decrease) with a reason.
- **Opening Stock** `/stores/opening-stock`: Opening stock of a branch (typed or imported).
- **Gate Pass** `/stores/gate-passes`: Returnable and non-returnable gate passes (goods going out).
- **Goods Receipt Note** `/stores/grn`: Goods receipt notes against POs or gate passes.
- **GRN and Pending Views** `/stores/grn-pending`: Pending PO items, goods waiting for QC, GRNs not billed.
- **Requisitions** `/stores/requisitions`: Material requisitions from production to Stores.
- **Issue to Production** `/stores/issues`: Issue of material to production (production order or job card).
- **Issue and Production Returns** `/stores/issue-returns`: Unused material back from production, and finished goods produced (production returns).
- **Stock in WIP** `/stores/wip`: Material issued to production and not yet consumed or returned.
- **Stock Valuation** `/stores/stock/valuation`: Stock value on a date, by the valuation method.
- **Stock Ageing** `/stores/stock/ageing`: Stock by age buckets.
- **Non-moving Stock** `/stores/stock/non-moving`: Items with no movement for a number of days.
- **Item Consumption** `/stores/stock/consumption`: Material issued to production in a period.
- **Min and Max Report** `/stores/stock/min-max`: Items below the minimum or above the maximum level.

**Quality**

- **QC Inward** `/quality/inward`: QC inward (goods acceptance memo, GAM): accept or reject goods from a GRN.
- **QC Pending** `/quality/pending`: GRN lines waiting for QC.
- **Rejection Memos** `/quality/rejection-memos`: Rejected goods: return to the vendor, reopen on the PO.
- **Daily Inspection** `/quality/daily-inspection`: Shop-floor inspections with parameters, pass or fail.
- **Supplier Rejections** `/quality/supplier-rejections`: Rejections by supplier, item and reason.
- **Rejection Reasons** `/quality/rejection-reasons`: Rejection reason master.

**Production**

- **Bill of Material** `/production/boms`: Master bills of material of products.
- **Order BOMs** `/production/order-boms`: Each order's own BOM (copied from the master, changed if needed).
- **Production Orders** `/production/orders`: Production orders and their progress.
- **Job Cards** `/production/job-cards`: Manufacturing job cards: material, process time, cost, produce item.

**Dispatch**

- **Invoices** `/dispatch/invoices`: Sales invoices (GST, e-invoice, e-way bill, serial numbers).
- **Dispatch Challans** `/dispatch/challans`: Delivery challans (before the invoice when the setting asks).
- **Challan Returns** `/dispatch/challan-returns`: Returnable challans: goods still out and goods back.
- **Dispatch Serial Numbers** `/dispatch/serials`: Serial numbers of dispatched machines.
- **Pending IRN** `/dispatch/einvoice/pending`: Invoices whose IRN is pending or failed; retry.
- **Invoice Report** `/reports/invoices`: Invoice Report with filters, Excel and PDF.

**Accounts**

- **Receipts** `/accounts/receipts`: Money received from customers, allocated to open invoices.
- **Cheque Returns** `/accounts/cheque-returns`: A received cheque that the bank sent back: reverses the receipt.
- **Journals** `/accounts/journals`: Journal vouchers.
- **Receivables** `/accounts/receivables`: Open customer bills and their ageing.
- **Party Balance** `/accounts/party-balance`: Balance of each party (debit or credit).
- **Ledger View** `/accounts/ledger`: Statement of one ledger with running balance.
- **Ledger Mapping** `/accounts/ledger-mapping`: Which ledger each automatic posting uses.
- **Vendor Bills** `/accounts/vendor-bills`: Purchase bills from vendors, matched to PO and GRN.
- **Vendor Payments** `/accounts/vendor-payments`: Payments to vendors, allocated to bills.
- **Debit and Credit Notes** `/accounts/notes`: Debit and credit notes.
- **Opening Balances** `/accounts/opening-balances`: Opening balances of a branch and year (ledgers and open bills).
- **TDS Sections** `/accounts/tds-sections`: TDS sections and rates.
- **Vendor Outstanding** `/accounts/vendor-outstanding`: What is owed to each vendor.
- **Payables Ageing** `/accounts/payables-ageing`: Vendor dues by age.
- **Vendor Ledger** `/accounts/vendor-ledger`: Statement of one vendor.
- **Bill-wise Settlement** `/accounts/bill-settlement`: Each vendor bill with what settled it.
- **TDS Report** `/accounts/tds-report`: TDS deducted, by section.
- **TDS Challans** `/accounts/tds-challans`: TDS paid to the government.
- **TDS Return** `/accounts/tds-return`: TDS return (26Q) file.
- **Trial Balance** `/accounts/trial-balance`: Trial Balance: every ledger, debit and credit totals.
- **Day Book** `/accounts/day-book`: Every voucher of a period.
- **Cash and Bank Book** `/accounts/cash-bank-book`: Cash and bank receipts, payments and balance.
- **Profit and Loss** `/accounts/profit-loss`: Profit and Loss statement.
- **Balance Sheet** `/accounts/balance-sheet`: Balance Sheet.
- **GST Summary** `/accounts/gst-summary`: GST output, input and net by month.
- **Books Check** `/accounts/books-check`: Checks that the books agree with themselves.
- **Year-end Closing** `/accounts/year-end`: Year-end closing: checks, soft close, hard close, re-open.
- **Ledger Master** `/masters/ledgers`: Ledger master (also under Accounts).
- **Currency Master** `/masters/currencies`: Currencies and rates.
- **Payment Terms** `/masters/payment-terms`: Payment terms (advance, credit days).

**After-sales**

- **Service Requests** `/service/requests`: Service requests from customers, assigned and closed.
- **Free Replacement Requests** `/service/free-replacements`: Free replacement of goods in warranty (makes a free order).
- **Repair Job Cards** `/service/repairs`: Repair job cards of machines.
- **Sales Returns** `/service/returns`: Sales returns: goods back, then credit note, repair or replacement.
- **Warranty Register** `/service/warranty`: Warranty of each sold machine by serial number.

**Staff Expenses**

- **Staff Expenses** `/expenses`: Staff expense claims: cash vouchers, petrol, T.A. bills, tour advances.

**Masters**

- **Pending Approvals** `/masters/approvals`: Parties, items and ledgers waiting for master approval.
- **Party Master** `/masters/parties`: Customers and vendors.
- **Item Master** `/masters/items`: Items (products, parts, services).
- **Vendor Price Master** `/masters/vendor-prices`: Agreed purchase prices per vendor and item.
- **Geography** `/masters/geography/states`: Countries, states (GST state codes) and cities.
- **Regions** `/masters/regions`: Sales regions.
- **Industries** `/masters/industries`: Industries of customers.
- **Units of Measure** `/masters/uoms`: Units of measure.
- **HSN and SAC Codes** `/masters/hsn`: HSN and SAC codes with their GST rate.
- **GST Rates** `/masters/tax-rates`: GST rate slabs.
- **Godowns** `/masters/godowns`: Godowns (stores) of each branch.
- **Godown Locations** `/masters/locations`: Locations inside godowns (bins, racks, rejected bay).
- **Location Types** `/masters/location-types`: Kinds of location.
- **Voucher Types** `/masters/voucher-types`: Voucher types of stock documents.
- **Machines** `/masters/machines`: Machine models and their warranty.

**System**

- **Role Master** `/admin/roles`: Roles: permissions, approval limits, hidden fields.
- **Users** `/admin/users`: Users, their roles and branches.
- **Branches** `/admin/branches`: Branches and their GSTINs.
- **Financial Years** `/admin/financial-years`: Financial years.
- **Number Series** `/admin/numbering`: Number series of each document.
- **Approval Rules** `/admin/approvals`: Approval rules: document, step, amount band, approving role.
- **Registered Devices** `/admin/devices`: Devices allowed to sign in.
- **Settings** `/admin/settings`: Company settings, connections, print layout.
- **Scheduled Jobs** `/admin/scheduled-jobs`: Reminders and digests that run on a schedule; run now.
- **Communication** `/admin/communication`: Message log, bulk messages and message templates.
- **Data Import** `/admin/import`: Load masters from Excel or CSV (all or nothing).
- **Audit Log** `/admin/audit`: Who changed what and when; overrides.

Pages opened from inside other pages (not in the menu) are listed in section 7.

## 3. Rules of every document

- **Save draft** keeps it without a number. **Submit for approval** (or **Submit**) sends it to the approver. The approve
  button says what happens: **Approve**, **Approve and post** (accounts and stock), **Approve and issue** (invoices and
  challans), **Approve and assign** (service requests), **Approve (Auth By)** (QC). The number is given when the last
  approval is done.
- **Reject** and **Cancel** ask for a reason first, on the same page.
- The person who entered a document cannot approve or reject it.

## 4. Flows

### 4.1 Setup

| # | User | Page and address | Do | Expect |
|---|---|---|---|---|
| 1 | admin | Users `/admin/users` | Open `qc1`, add branch **HO**, save | qc1 now works in WK and HO |
| 2 | admin | Settings `/admin/settings` | Look at the settings; leave **Delivery challan required before invoice** off; check the GSP provider is the test one (`FAKE`) | Saved settings show; **Email and GSP connections** and **Print layout** open their pages |
| 3 | admin | Print layout `/admin/settings/print` (from Settings) | Type a sample address and bank name, **Save** | Saved |
| 4 | admin | Number Series `/admin/numbering` | Open the quotation series of HO; look at **Pattern** and **Padding** | The pattern shows; do not change it |
| 5 | admin | Approval Rules `/admin/approvals` | Read the rules listed in section 1 | They match |
| 6 | stores1 | Opening Stock `/stores/opening-stock` | Click **New**. **Date**: the year's first day. Lines (godown `HO-MAIN`): `PMP-5HP` 5, `CAS-5` 2, `IMP-150` 2, `SFT-25` 2, `BRG-6205` 10, `SEAL-25` 2, `MTR-5` 2, `BLT-M12` 10, `GSK-150` 10, `PNT-BLU` 5 (rate blank: the purchase rate). **Save draft**, **Submit for approval** | Status Submitted |
| 7 | admin | the same entry (My work) | **Approve and post** | Status Posted, numbered |
| 8 | stores1 | Stock Statement `/stores/stock-statement` | Filter usable stock | The ten items in HO-MAIN with those quantities; a value shows (stores1 may not see rates) |

### 4.2 Sale: inquiry to invoice PDF and receipt (branch HO)

| # | User | Page and address | Do | Expect |
|---|---|---|---|---|
| 1 | sales1 | Inquiries `/sales/inquiries/new` (**New inquiry**) | Tick **Not in Party Master yet**, prospect `Sample Prospect Mills`, contact `Sample Buyer Head`, next action `Call back about the pump` today. **Save inquiry** | Status Active; **Report a visit** link shows |
| 2 | sales1 | Quotations `/sales/quotations/new` | **Party** `Sample Agro Farms Pvt Ltd`; line 1 item `PMP-5HP`, qty `3`, discount `5`. **Save draft**, then **Submit for approval** | Status Submitted. Taxable 1,36,800 (3 × 48,000 less 5%); same state, so CGST + SGST |
| 3 | ctrl1 | My work `/my-work` | Open the quotation, **Approve** | Authorised, numbered from the QT series |
| 4 | sales1 | Quotations `/sales/quotations` | Open it, **Customer accepted**, then **Create proforma** | A proforma opens (Proforma Invoices `/sales/proformas`); a draft order is made |
| 5 | ctrl1 | Orders `/orders?draft=true` | Open the draft order. **PO no** `PO-SAMPLE-01`, **PO date** today, **Delivery date** a month ahead. **Save changes**, then **Book order** | Status Booked |
| 6 | owner1 | My work | Open the order, **Approve** | Authorised |
| 7 | ctrl1 | Order Clearance `/orders/clearance` | Open the order, **Clear order** (payment terms confirmed); then on the order **Move to planning** | Cleared; listed in Production Planning `/orders/planning` |
| 8 | ctrl1 | Invoice Clearance `/orders/invoice-clearance` | The order is stopped here (production not complete). Click **Override**, reason `Sample: two pumps go from stock now`, **Override and release** | Released; Audit Log `/admin/audit?view=overrides` lists the override with the reason |
| 9 | ctrl1 | the same clearance | **Mark payment** Received, remarks `Sample cheque 000123`, **Save payment status** | Payment marked |
| 10 | billing1 | Invoices `/dispatch/invoices/new` | Pick the released order. **Quantity for line 1** `2`, transporter `Sample Roadways`. **Save draft**. In the serial numbers box of line 1 type `ABC-SN-0001, ABC-SN-0002`, **Save serial numbers**. **Submit for approval** | Submitted |
| 11 | owner1 | My work | Open the invoice, **Approve and issue** | Issued, numbered from the INV series; the order shows **Part Execute**; within a minute the IRN and e-way bill (test provider) appear |
| 12 | billing1 | the invoice | **Print** | A PDF downloads with the company, customer, GSTINs, lines, tax and total |
| 13 | accts1 | Receivables `/accounts/receivables` | Find Sample Agro Farms | The invoice is open for its full total |
| 14 | accts1 | Receipts `/accounts/receipts/new` | **Party** Sample Agro Farms; **ledger** `BANK · Bank account`; **Amount (₹)** `50000`; **Instrument number** `UTR-SAMPLE-0001`. **Save draft**, **Submit for approval** | Submitted, allocated to the oldest bill |
| 15 | admin | the receipt | **Approve and post** | Posted (RCT series). Receivables shows the bill open for total less 50,000 |

### 4.3 Purchase: indent to vendor payment (branch HO)

| # | User | Page and address | Do | Expect |
|---|---|---|---|---|
| 1 | purch1 | Minimum Stock Levels `/purchase/stock-levels` | Item `BRG-6205`, godown `HO-MAIN`, minimum `30`, maximum `60`, **Add level** | Listed |
| 2 | purch1 | Material Shortage List `/purchase/shortage` | **Need**: minimum stock; on the bearing line **Raise indent** | A draft indent opens (Indents `/purchase/indents`); **Submit for approval** |
| 3 | admin | the indent | **Approve** | Authorised; the bearing leaves the shortage list |
| 4 | purch1 | Vendor Price Master `/masters/vendor-prices/new` | Vendor `Sample Bearings Co`, item `BRG-6205`, rate `255`, **Save and submit for approval** | Waiting for approval |
| 5 | admin | the vendor price | **Approve** | Approved |
| 6 | purch1 | Pending Indents `/purchase/orders/from-indents` | The line suggests Sample Bearings Co; **Make draft POs** | A draft PO (Purchase Orders `/purchase/orders`); open it, **Submit for approval** |
| 7 | admin | PO Pending Authorisation `/purchase/orders/pending` | Open the PO, **Approve** | Authorised; Purchase Lines View `/purchase/po-lines` shows the line pending |
| 8 | stores1 | Goods Receipt Note `/stores/grn/new` | **Vendor** Sample Bearings Co, **godown** `HO-MAIN`, ref no `SAMPLE-BILL-101`; **Pending PO items**, **Add**; **Save draft**, **Submit for approval** | Pending authorisation |
| 9 | admin | the GRN | **Approve** | Received (QC hold); GRN and Pending Views `/stores/grn-pending` lists it under QC |
| 10 | qc1 | QC Pending `/quality/pending` | **Inspect (new GAM)**; accepted = received less 2, rejected `2`, reason `DIM · Dimension out of tolerance`; **Save draft**, **Submit for approval (QC By)** | Pending authorisation |
| 11 | admin | the GAM | **Approve (Auth By)** | Authorised; accepted bearings are usable stock; the 2 rejected are in the rejected bay; a Rejection Memo `/quality/rejection-memos` exists |
| 12 | accts1 | Vendor Bills `/accounts/vendor-bills/new` | Vendor Sample Bearings Co, bill no `SAMPLE-BILL-101`, **Pull lines**, **Save draft** | **Matched** (PO, GRN and bill agree); **Submit for approval** |
| 13 | admin | the bill | **Approve and post** | Posted (PB series); Vendor Outstanding `/accounts/vendor-outstanding` shows it |
| 14 | accts1 | Debit and Credit Notes `/accounts/notes/new` | Debit note, reason short supply or rejection, vendor Sample Bearings Co, the bill, quantity `2` on the bearing line. Save as draft, **Submit for approval** | Submitted |
| 15 | admin | the note | **Approve and post** | Posted; the bill's balance drops by the note |
| 16 | accts1 | Vendor Payments `/accounts/vendor-payments/new` | Vendor Sample Bearings Co, ledger `BANK · Bank account`, amount `1000`, instrument `UTR-SAMPLE-0002`; **Save draft**, **Submit for approval** | Submitted |
| 17 | admin | the payment | **Approve and post** | Posted (PMT series); Bill-wise Settlement `/accounts/bill-settlement` shows the note and the payment against the bill |

### 4.4 Production: issue, job card, returns and WIP (branch HO)

The order of flow 4.2 still has one pump to make. If flow 4.2 was not run, the staging seed already has an authorised production order of 2 `PMP-5HP` in HO with nothing made and its parts on opening stock in `HO-MAIN` (printed by the seed as "Production order ready for a job card"): pick it at step 4.

| # | User | Page and address | Do | Expect |
|---|---|---|---|---|
| 1 | design1 | Order BOMs `/production/order-boms?missing=true` | Open the order, **Copy from master BOMs** | BOM ready |
| 2 | prod1 | Production Orders `/production/orders/new` | Order: the order of 4.2; product `PMP-5HP`; quantity `1`; **Save draft**, **Submit for approval** | Submitted |
| 3 | ctrl1 | My work | **Approve** | Authorised |
| 4 | prod1 | Job Cards `/production/job-cards/new` | **Production order**: the one above; **Type** In-house; **Godown** `HO-MAIN`; **Quantity** `1`; process line `Assembly`, hours `2`, cost per hour `300`. **Save draft** | Job card numbered; the materials of the order BOM listed with Required |
| 5 | prod1 | the job card | **Submit for approval**; then admin **Approve** | Authorised; buttons **New requisition**, **Issue**, **Produce item** show |
| 6 | stores1 | the job card, **Issue** (`/stores/issues/new?jobCardId=...`) | From godown `HO-MAIN`; issue each material its required quantity, but `BLT-M12` **3** (one more than needed). **Save draft**, **Submit for approval** | Submitted |
| 7 | admin | the issue | **Approve and post** | Posted; the job card shows Issued; Stock in WIP `/stores/wip` lists the material |
| 8 | stores1 | the issue, **Return unused material** | Return `1` of `BLT-M12` into `HO-MAIN`; **Save draft**, **Submit for approval**; admin **Approve** | Issue return posted; the job card shows Returned 1 |
| 9 | prod1 | the job card | **Produce item (up to 1)** `1`, **Produce item** | A production return draft opens (Issue and Production Returns `/stores/issue-returns`); **Submit for approval**; admin approves |
| 10 | prod1 | Production Orders, the order | Progress quantity `1`, **Record progress** | Completed |
| 11 | stores1 | Stock in WIP `/stores/wip` | Look for the job card | Nothing left in WIP for it |
| 12 | stores1 | Stock Statement | PMP-5HP in HO-MAIN | 5 − 2 sold + 1 made = 4 |
| 13 | admin | Item Consumption `/stores/stock/consumption` | This month | The parts issued, net of the return |
| 14 | qc1 | Daily Inspection `/quality/daily-inspection/new` | Item `PMP-5HP`, the production order, qty `1`, parameter `Delivery head` spec `30 m` value `30.4 m`; **Add parameter** `Seal leakage` result FAIL; **Save draft**, **Submit**; admin **Approve** | Authorised; the job card lists the failed inspection |

### 4.5 After-sales (branch HO)

| # | User | Page and address | Do | Expect |
|---|---|---|---|---|
| 1 | service1 | Warranty Register `/service/warranty` | Find `ABC-SN-0001` | In warranty, Sample Agro Farms |
| 2 | service1 | Service Requests `/service/requests/new` | **Serial no** `abc-sn-0001`, **Find machine**, **Use this machine**; service by `Demo Service`; **Complaint** `Sample pump trips after ten minutes`; **Complaint by** `Sample Plant Head`; **Save draft**, **Submit** | Pending authorisation |
| 3 | admin | the request | **Approve and assign**; then **Closing remarks** `Overload relay reset`, **Close request** | Assigned, then Closed |
| 4 | service1 | Free Replacement Requests `/service/free-replacements/new` | Pick the invoice, click the `ABC-SN-0002` line; **Save draft**, **Submit** | Pending authorisation; admin **Approve**: Authorised, with a link to its free-replacement order |
| 5 | service1 | Repair Job Cards `/service/repairs/new` | **Serial no** `ABC-SN-0001`, **Find machine**, **Use this machine**; type Warranty; fault `Sample noisy bearing`; **Add part or labour** `BRG-6205` qty 1; save and submit; admin approves; **Save work done**, then **Close job card** with remarks | Closed |
| 6 | service1 | Sales Returns `/service/returns/new` | Pick the invoice of 4.2, the serial `ABC-SN-0002`, reason `Sample: wrong model`; **Save draft**, **Submit**; admin **Approve** | Authorised; **Receive goods (draft GRN)** makes the return GRN |
| 7 | service1 | the return | After the GRN is approved, decision credit note: **Make credit note** | A credit note in Debit and Credit Notes; accts1 submits it, admin **Approve and post**; Receivables drops by it |
| 8 | billing1 | Dispatch Challans `/dispatch/challans` | New returnable (sample) challan to Sample City Water Works with `VLV-50` qty 1 from `HO-MAIN`; **Save draft**, **Submit for approval**; admin **Approve and issue** | Issued (DC number); Challan Returns `/dispatch/challan-returns` lists it as out |
| 9 | stores1 | Challan Returns | On the challan, **Back now** `1`, godown `HO-MAIN`, **Make return GRN (draft)**; submit; admin approves | The challan shows returned; nothing out |

### 4.6 Accounts and stock reports: totals that must agree

User `accts1` (or `owner1`) at HO, then all branches where the page allows.

| # | Page and address | Check |
|---|---|---|
| 1 | Trial Balance `/accounts/trial-balance` | Total debit = total credit, to the paisa |
| 2 | Books Check `/accounts/books-check` | Every check says it agrees (trial balance, balance sheet, party open items against party ledgers, stock) |
| 3 | Balance Sheet `/accounts/balance-sheet` | Assets = liabilities + capital (with this year's profit or loss) |
| 4 | Profit and Loss `/accounts/profit-loss` | Sales include the invoice of 4.2 less the credit note of 4.5; the profit equals the figure carried to the Balance Sheet |
| 5 | Day Book `/accounts/day-book` | Every posted document of flows 4.1 to 4.5 is there once |
| 6 | Receivables `/accounts/receivables` and Party Balance `/accounts/party-balance` | Sample Agro Farms: invoice total − receipt − credit note, the same on both pages and on Ledger View `/accounts/ledger` of the party |
| 7 | Vendor Outstanding, Payables Ageing, Vendor Ledger | Sample Bearings Co: bill − debit note − payment, the same on all three |
| 8 | Cash and Bank Book `/accounts/cash-bank-book` | The bank shows the receipt in and the payment out; the balance = opening + 50,000 − 1,000 |
| 9 | GST Summary `/accounts/gst-summary` | This month's output GST = the GST on the invoice less the credit note; input GST = the vendor bill's GST less the debit note |
| 10 | Stock Statement, Stock Valuation `/stores/stock/valuation`, Item Ledger `/stores/item-ledger` | For BRG-6205 in HO-MAIN: the same quantity on all three; Stock Valuation's total = the Stock Statement's total value for the branch |
| 11 | Order Report `/reports/orders`, Invoice Report `/reports/invoices` | The order and the invoice are there; **Export** downloads Excel, **PDF** downloads a PDF |
| 12 | Stock Ageing, Non-moving Stock, Min and Max Report | Open with figures; the bearing is no longer below its minimum |

### 4.7 Staff expenses and communication

| # | User | Page and address | Do | Expect |
|---|---|---|---|---|
| 1 | sales2 | Staff Expenses `/expenses` | **New cash voucher** (`/expenses/cash-vouchers/new`); purpose `Sample customer visit`; **Add line** `Taxi to the customer`, head `TRAVEL`, amount `750`; **Save draft**, **Submit** | With the reporting head |
| 2 | sales1 | My work | **Approve** | Approved; booked to TRAVEL and owed to sales2 |
| 3 | sales1 | Communication `/admin/communication`, tab **Templates** | New template: code `GREET`, name `Sample greeting`, subject `Hello {{party_name}}`, body `Dear {{party_name}}, thank you. {{company}}`; **Save template** | Listed |
| 4 | sales1 | Communication, **Send message** | Send the template to Sample City Water Works | The Message log shows it sent (test provider) |
| 5 | sales1 | tab **Bulk messages** | New bulk message with the template to the customers of a region; **Save draft**, **Submit** | Waiting for approval |
| 6 | admin | the bulk message | **Approve and send** | Sending, then sent; the log lists one message per customer |
| 7 | admin | Scheduled Jobs `/admin/scheduled-jobs` | **Run now** on a reminder job | A run is listed and finishes |

### 4.8 Management View

| # | User | Page and address | Expect |
|---|---|---|---|
| 1 | owner1 | Management View `/dashboard/management` | Sales and collections include the invoice and the receipt; receivables and payables match 4.6; **Show table** and **Show chart** switch views |
| 2 | sales1 | try `/dashboard/management` | No access (Sales lacks the permission) |

### 4.9 Data import

| # | User | Page and address | Do | Expect |
|---|---|---|---|---|
| 1 | admin | Data Import `/admin/import` | **What are you importing?** Customers; **Download Excel template** | A workbook with sheets Template, Columns and Allowed values (states, regions, industries, payment terms of ABC) |
| 2 | admin | the same | Fill two rows: `IMP-C1`, `Sample Import One`, state `Gujarat`, region `Gujarat`; `IMP-C2`, `Sample Import Two`, region `Atlantis`. Save as CSV or Excel, choose it, **Preview** | 1 clean row, 1 row with an error naming the allowed regions; the import button is disabled; **Download the error list (CSV)** downloads it |
| 3 | admin | the same | Correct row 2 to region `Maharashtra`, **Preview**, then **Import 2 rows** | Imported 2; with master approval on they wait in Pending Approvals `/masters/approvals` for owner1 |
| 4 | admin | the same | Upload the same file again, **Preview** | Both rows are errors (already exist); nothing can be imported |
| 5 | admin | Opening Stock, **Import** (`/stores/opening-stock/import`) | Template columns item, godown, location, stocktype, qty, rate; one row with an unknown item | Preview shows the error; nothing is saved until every row is clean |

### 4.10 Year-end on a copy (do last; operator backup first)

The operator takes a backup before this flow and restores it afterwards (docs/STAGING.md, Backups and restore).

| # | User | Page and address | Do | Expect |
|---|---|---|---|---|
| 1 | admin | Financial Years `/admin/financial-years` | If the next year does not exist, create it (code like `2728`) | Listed |
| 2 | accts1 | Year-end Closing `/accounts/year-end` | Choose the current year, **Check and close** | Step 1. Pre-close checks list what blocks the close (drafts, unposted documents, goods on QC hold); fix or cancel each, **Check again** |
| 3 | accts1 | the same, Step 2. Soft close | Remarks `Sample close`, **Soft close** the year | The close record opens (**View**): closing stock, one journal per branch at the Stock Valuation, and the closing journal moving the profit or loss to reserves |
| 4 | admin | the closing journals (Journals `/accounts/journals`) | **Approve and post** each | Posted; the closing stock equals the Stock Valuation of each branch on the last day |
| 5 | admin | the close record (`/accounts/year-end/:id`) | **Hard close and lock the year**, reason `Sample hard close` | Hard closed; a new entry dated in that year is refused |
| 6 | accts1 | `/context` | Choose the **next** year | The opening balances carry forward (Trial Balance of the new year opens with the closing balances) |
| 7 | accts1 | Cheque Returns `/accounts/cheque-returns` (or the receipt's **Enter a cheque return** link) | New cheque return for the receipt of 4.2 (an earlier, closed year), reason `Sample: insufficient funds`; save, submit; admin **Approve and post** | Posted in the new year; the invoice is open again in Receivables; the closed year is not changed |
| 8 | admin | the close record | **Re-open the year**, reason `Sample re-open` | Re-opened; the year accepts entries again |

## 5. Rules to try

Tick each when the result is as written.

- [ ] **Maker-checker, approve**: the user who submitted a document opens it: there is no approve button, or approving is refused with a message that the entry user cannot approve it.
- [ ] **Maker-checker, reject**: the entry user cannot **Reject** their own document either. Another user rejects with a reason; the document returns to the entry user with the reason shown.
- [ ] **Reject needs a reason**: Reject with the reason empty: refused.
- [ ] **Stale edit**: open the same draft in two browsers as two users; save in the first, then save in the second: the second is told the document changed and must reopen it. Nothing is overwritten.
- [ ] **Hidden rates**: sales1 opens Item Master and a quotation: no purchase rate, cost or margin anywhere, also not in **Export** files or prints. stores1 sees no purchase rate on the Stock Statement, opening stock or GRN.
- [ ] **Branch scope**: sales2 (HO only) cannot choose branch WK at `/context`; documents of PN are not listed for a user working in HO.
- [ ] **Year scope**: a document of the current year does not show when the context is another year.
- [ ] **Tenant isolation**: sign in to company `XYZ` as `admin` (password from the operator): none of ABC's parties, items, orders or invoices are listed or found by Search (`/search`) or Ctrl+K. Paste the address of an ABC invoice (copied from ABC) into the XYZ session: not found.
- [ ] **Permissions on the server**: as sales1, type `/accounts/trial-balance` in the address bar: no access.
- [ ] **Cancel and reversal**: cancel a posted receipt (Cancel, reason): it is reversed in the Day Book and the bill is open again; cancel a posted stock journal: the stock goes back.
- [ ] **Override needs a reason and is logged**: Invoice Clearance override without a reason is refused; with one, it shows in Audit Log, view overrides.
- [ ] **Approval limits**: a quotation above ₹5,00,000 (for example 12 × PMP-5HP) is not approved by ctrl1; it waits for owner1.
- [ ] **Session**: sign out and use the browser Back button: the pages ask for sign-in again.
- [ ] **Audit**: Audit Log `/admin/audit` shows who created, approved, rejected and cancelled each document of the flows.

## 6. Every page

Tick each page once it has opened without an error for a user who should see it.

| Done | Address | Menu |
|---|---|---|
| [ ] | `/login` | (the sign-in page) |
| [ ] | `/context` | (after sign-in; the branch and year at the top, **Change**) |
| [ ] | `/masters/parties` | Party Master |
| [ ] | `/masters/parties/:id` | Party Master (open a row) |
| [ ] | `/masters/items` | Item Master |
| [ ] | `/masters/items/:id` | Item Master (open a row) |
| [ ] | `/masters/ledgers` | Ledger Master |
| [ ] | `/masters/ledgers/:id` | Ledger Master (open a row) |
| [ ] | `/admin/roles` | Role Master |
| [ ] | `/admin/roles/:id` | Role Master (open a row) |
| [ ] | `/admin/users` | Users |
| [ ] | `/admin/users/:id` | Users (open a row) |
| [ ] | `/admin/settings` | Settings |
| [ ] | `/admin/scheduled-jobs` | Scheduled Jobs |
| [ ] | `/admin/settings/connections` | (Settings, **Email and GSP connections**) |
| [ ] | `/admin/settings/print` | (Settings, **Print layout**) |
| [ ] | `/admin/import` | Data Import |
| [ ] | `/admin/audit` | Audit Log |
| [ ] | `/profile` | (your name at the top right) |
| [ ] | `/dashboard/management` | Management View |
| [ ] | `/reports/orders` | Order Report |
| [ ] | `/reports/invoices` | Invoice Report |
| [ ] | `/my-work` | (the **My work** icon at the top of the menu) |
| [ ] | `/search` | (Ctrl+K, then search all; or the address) |
| [ ] | `/admin/communication` | Communication |
| [ ] | `/admin/communication/templates` | (Communication, tab **Templates**) |
| [ ] | `/admin/communication/templates/new` | (Communication, tab Templates, new) |
| [ ] | `/admin/communication/templates/:id` | (Communication, tab Templates, a row) |
| [ ] | `/admin/communication/bulk` | (Communication, tab **Bulk messages**) |
| [ ] | `/admin/communication/bulk/new` | (Communication, tab Bulk messages, new) |
| [ ] | `/admin/communication/bulk/:id` | (Communication, tab Bulk messages, a row) |
| [ ] | `/expenses` | Staff Expenses |
| [ ] | `/expenses/:type/new` | Staff Expenses (New) |
| [ ] | `/expenses/:type/:id` | Staff Expenses (open a row) |
| [ ] | `/sales/inquiries` | Inquiries |
| [ ] | `/sales/inquiries/new` | Inquiries (New) |
| [ ] | `/sales/inquiries/:id` | Inquiries (open a row) |
| [ ] | `/sales/visits` | Visit Reports |
| [ ] | `/sales/visits/new` | Visit Reports (New) |
| [ ] | `/sales/visits/:id` | Visit Reports (open a row) |
| [ ] | `/sales/quotations` | Quotations |
| [ ] | `/sales/quotations/:id` | Quotations (open a row) |
| [ ] | `/sales/proformas` | Proforma Invoices |
| [ ] | `/sales/proformas/:id` | Proforma Invoices (open a row) |
| [ ] | `/orders` | Orders |
| [ ] | `/orders/clearance` | Order Clearance |
| [ ] | `/orders/stock-block` | Order Stock Block |
| [ ] | `/orders/planning` | Production Planning |
| [ ] | `/orders/invoice-clearance` | Invoice Clearance |
| [ ] | `/orders/invoice-clearance/:id` | Invoice Clearance (open a row) |
| [ ] | `/orders/:id` | Orders (open a row) |
| [ ] | `/production/boms` | Bill of Material |
| [ ] | `/production/boms/:id` | Bill of Material (open a row) |
| [ ] | `/production/order-boms` | Order BOMs |
| [ ] | `/production/order-boms/:id` | Order BOMs (open a row) |
| [ ] | `/production/orders` | Production Orders |
| [ ] | `/production/orders/:id` | Production Orders (open a row) |
| [ ] | `/production/job-cards` | Job Cards |
| [ ] | `/production/job-cards/:id` | Job Cards (open a row) |
| [ ] | `/dispatch/invoices` | Invoices |
| [ ] | `/dispatch/invoices/:id` | Invoices (open a row) |
| [ ] | `/dispatch/challans` | Dispatch Challans |
| [ ] | `/dispatch/challans/:id` | Dispatch Challans (open a row) |
| [ ] | `/dispatch/challan-returns` | Challan Returns |
| [ ] | `/dispatch/serials` | Dispatch Serial Numbers |
| [ ] | `/dispatch/einvoice/pending` | Pending IRN |
| [ ] | `/stores/opening-stock` | Opening Stock |
| [ ] | `/stores/opening-stock/import` | (Opening Stock, **Import**) |
| [ ] | `/stores/opening-stock/:id` | Opening Stock (open a row) |
| [ ] | `/stores/stock-statement` | Stock Statement |
| [ ] | `/stores/item-ledger` | Item Ledger |
| [ ] | `/stores/stock-journal` | Stock Journal |
| [ ] | `/stores/stock-journal/:id` | Stock Journal (open a row) |
| [ ] | `/stores/requisitions` | Requisitions |
| [ ] | `/stores/requisitions/:id` | Requisitions (open a row) |
| [ ] | `/stores/issues` | Issue to Production |
| [ ] | `/stores/issues/:id` | Issue to Production (open a row) |
| [ ] | `/stores/issue-returns` | Issue and Production Returns |
| [ ] | `/stores/issue-returns/:id` | Issue and Production Returns (open a row) |
| [ ] | `/stores/wip` | Stock in WIP |
| [ ] | `/stores/stock/valuation` | Stock Valuation |
| [ ] | `/stores/stock/ageing` | Stock Ageing |
| [ ] | `/stores/stock/non-moving` | Non-moving Stock |
| [ ] | `/stores/stock/consumption` | Item Consumption |
| [ ] | `/stores/stock/min-max` | Min and Max Report |
| [ ] | `/stores/gate-passes` | Gate Pass |
| [ ] | `/stores/gate-passes/:id` | Gate Pass (open a row) |
| [ ] | `/stores/grn` | Goods Receipt Note |
| [ ] | `/stores/grn/:id` | Goods Receipt Note (open a row) |
| [ ] | `/stores/grn-pending` | GRN and Pending Views |
| [ ] | `/quality/inward` | QC Inward |
| [ ] | `/quality/daily-inspection` | Daily Inspection |
| [ ] | `/quality/daily-inspection/new` | Daily Inspection (New) |
| [ ] | `/quality/daily-inspection/:id` | Daily Inspection (open a row) |
| [ ] | `/service/requests` | Service Requests |
| [ ] | `/service/requests/new` | Service Requests (New) |
| [ ] | `/service/requests/:id` | Service Requests (open a row) |
| [ ] | `/service/free-replacements` | Free Replacement Requests |
| [ ] | `/service/free-replacements/new` | Free Replacement Requests (New) |
| [ ] | `/service/free-replacements/:id` | Free Replacement Requests (open a row) |
| [ ] | `/service/repairs` | Repair Job Cards |
| [ ] | `/service/repairs/new` | Repair Job Cards (New) |
| [ ] | `/service/repairs/:id` | Repair Job Cards (open a row) |
| [ ] | `/service/returns` | Sales Returns |
| [ ] | `/service/returns/new` | Sales Returns (New) |
| [ ] | `/service/returns/:id` | Sales Returns (open a row) |
| [ ] | `/service/warranty` | Warranty Register |
| [ ] | `/quality/inward/:id` | QC Inward (open a row) |
| [ ] | `/quality/pending` | QC Pending |
| [ ] | `/quality/rejection-memos` | Rejection Memos |
| [ ] | `/quality/rejection-memos/:id` | Rejection Memos (open a row) |
| [ ] | `/quality/supplier-rejections` | Supplier Rejections |
| [ ] | `/quality/rejection-reasons` | Rejection Reasons |
| [ ] | `/quality/rejection-reasons/:id` | Rejection Reasons (open a row) |
| [ ] | `/purchase/shortage` | Material Shortage List |
| [ ] | `/purchase/indents` | Indents |
| [ ] | `/purchase/indents/:id` | Indents (open a row) |
| [ ] | `/purchase/stock-levels` | Minimum Stock Levels |
| [ ] | `/accounts/receipts` | Receipts |
| [ ] | `/accounts/receipts/:id` | Receipts (open a row) |
| [ ] | `/accounts/cheque-returns` | Cheque Returns |
| [ ] | `/accounts/cheque-returns/:id` | Cheque Returns (open a row) |
| [ ] | `/accounts/journals` | Journals |
| [ ] | `/accounts/journals/:id` | Journals (open a row) |
| [ ] | `/accounts/receivables` | Receivables |
| [ ] | `/accounts/party-balance` | Party Balance |
| [ ] | `/accounts/ledger` | Ledger View |
| [ ] | `/accounts/ledger-mapping` | Ledger Mapping |
| [ ] | `/accounts/vendor-bills` | Vendor Bills |
| [ ] | `/accounts/vendor-bills/:id` | Vendor Bills (open a row) |
| [ ] | `/accounts/vendor-payments` | Vendor Payments |
| [ ] | `/accounts/vendor-payments/:id` | Vendor Payments (open a row) |
| [ ] | `/accounts/notes` | Debit and Credit Notes |
| [ ] | `/accounts/notes/:id` | Debit and Credit Notes (open a row) |
| [ ] | `/accounts/opening-balances` | Opening Balances |
| [ ] | `/accounts/opening-balances/:id` | Opening Balances (open a row) |
| [ ] | `/accounts/opening-balances/import` | Opening Balances, **Import from Excel** (template, check, confirm) |
| [ ] | `/accounts/tds-sections` | TDS Sections |
| [ ] | `/accounts/tds-sections/:id` | TDS Sections (open a row) |
| [ ] | `/accounts/vendor-outstanding` | Vendor Outstanding |
| [ ] | `/accounts/payables-ageing` | Payables Ageing |
| [ ] | `/accounts/vendor-ledger` | Vendor Ledger |
| [ ] | `/accounts/bill-settlement` | Bill-wise Settlement |
| [ ] | `/accounts/tds-report` | TDS Report |
| [ ] | `/accounts/tds-challans` | TDS Challans |
| [ ] | `/accounts/tds-challans/:id` | TDS Challans (open a row) |
| [ ] | `/accounts/tds-return` | TDS Return |
| [ ] | `/accounts/trial-balance` | Trial Balance |
| [ ] | `/accounts/day-book` | Day Book |
| [ ] | `/accounts/cash-bank-book` | Cash and Bank Book |
| [ ] | `/accounts/profit-loss` | Profit and Loss |
| [ ] | `/accounts/balance-sheet` | Balance Sheet |
| [ ] | `/accounts/gst-summary` | GST Summary |
| [ ] | `/accounts/books-check` | Books Check |
| [ ] | `/accounts/year-end` | Year-end Closing |
| [ ] | `/accounts/year-end/:id` | Year-end Closing (open a row) |
| [ ] | `/purchase/orders` | Purchase Orders |
| [ ] | `/purchase/orders/pending` | PO Pending Authorisation |
| [ ] | `/purchase/orders/from-indents` | Pending Indents |
| [ ] | `/purchase/orders/:id` | Purchase Orders (open a row) |
| [ ] | `/purchase/po-lines` | Purchase Lines View |
| [ ] | `/masters/vendor-prices` | Vendor Price Master |
| [ ] | `/masters/vendor-prices/:id` | Vendor Price Master (open a row) |
| [ ] | `/masters/geography` | Geography (opens the States tab) |
| [ ] | `/admin/branches` | Branches |
| [ ] | `/admin/branches/:id` | Branches (open a row) |
| [ ] | `/admin/financial-years` | Financial Years |
| [ ] | `/admin/financial-years/:id` | Financial Years (open a row) |
| [ ] | `/admin/numbering` | Number Series |
| [ ] | `/admin/numbering/:id` | Number Series (open a row) |
| [ ] | `/admin/approvals` | Approval Rules |
| [ ] | `/admin/approvals/:id` | Approval Rules (open a row) |
| [ ] | `/admin/devices` | Registered Devices |
| [ ] | `/masters/approvals` | Pending Approvals |
| [ ] | `/admin/devices/:id` | Registered Devices (open a row) |
| [ ] | `/masters/geography/states` | Geography |
| [ ] | `/masters/geography/states/:id` | Geography (open a row) |
| [ ] | `/masters/geography/cities` | Geography, tab Cities |
| [ ] | `/masters/geography/cities/:id` | Geography, tab Cities (open a row) |
| [ ] | `/masters/geography/countries` | Geography, tab Countries |
| [ ] | `/masters/geography/countries/:id` | Geography, tab Countries (open a row) |
| [ ] | `/masters/regions` | Regions |
| [ ] | `/masters/regions/:id` | Regions (open a row) |
| [ ] | `/masters/industries` | Industries |
| [ ] | `/masters/industries/:id` | Industries (open a row) |
| [ ] | `/masters/currencies` | Currency Master |
| [ ] | `/masters/currencies/:id` | Currency Master (open a row) |
| [ ] | `/masters/payment-terms` | Payment Terms |
| [ ] | `/masters/payment-terms/:id` | Payment Terms (open a row) |
| [ ] | `/masters/uoms` | Units of Measure |
| [ ] | `/masters/uoms/:id` | Units of Measure (open a row) |
| [ ] | `/masters/tax-rates` | GST Rates |
| [ ] | `/masters/tax-rates/:id` | GST Rates (open a row) |
| [ ] | `/masters/hsn` | HSN and SAC Codes |
| [ ] | `/masters/hsn/:id` | HSN and SAC Codes (open a row) |
| [ ] | `/masters/godowns` | Godowns |
| [ ] | `/masters/godowns/:id` | Godowns (open a row) |
| [ ] | `/masters/machines` | Machines |
| [ ] | `/masters/machines/:id` | Machines (open a row) |
| [ ] | `/masters/voucher-types` | Voucher Types |
| [ ] | `/masters/voucher-types/:id` | Voucher Types (open a row) |
| [ ] | `/masters/location-types` | Location Types |
| [ ] | `/masters/location-types/:id` | Location Types (open a row) |
| [ ] | `/masters/locations` | Godown Locations |
| [ ] | `/masters/locations/:id` | Godown Locations (open a row) |

## 7. Pages not reachable from the menu

These routes exist in the application but have no menu entry. Each is opened from another page (shown in brackets) or
by address.

- `/login` (the sign-in page)
- `/context` (after sign-in; the branch and year at the top, **Change**)
- `/admin/settings/connections` (Settings, **Email and GSP connections**)
- `/admin/settings/print` (Settings, **Print layout**)
- `/profile` (your name at the top right)
- `/my-work` (the **My work** icon at the top of the menu)
- `/search` (Ctrl+K, then search all; or the address)
- `/admin/communication/templates` (Communication, tab **Templates**)
- `/admin/communication/templates/new` (Communication, tab Templates, new)
- `/admin/communication/templates/:id` (Communication, tab Templates, a row)
- `/admin/communication/bulk` (Communication, tab **Bulk messages**)
- `/admin/communication/bulk/new` (Communication, tab Bulk messages, new)
- `/admin/communication/bulk/:id` (Communication, tab Bulk messages, a row)
- `/stores/opening-stock/import` (Opening Stock, **Import**)

Detail pages (`/:id`, `/new`) of the listed pages open from their lists and are in the table of section 6.

## 8. What this guide could not verify

The routes, menu names and the button names in quotation marks above were taken from the code and from the automated
browser tests. The following were written from the screens' code only and have not been run by the automated browser
tests; if a label differs on screen, note it as a finding:

- The inquiry's **Make quotation** button (shown when the inquiry has products) is not used: the quotation is made
  directly in 4.2 step 2.
- The serial number box on the **invoice** page (4.2 step 10): the browser tests enter serial numbers on a challan.
- Job card **Submit for approval** and **Approve** (4.4 step 5), the issue from the job card with an extra quantity, the
  **Return unused material** issue return, the production return from **Produce item** and **Record progress** on a
  production order that has a job card (4.4 steps 5 to 10). The automated browser path does not run issue to job card
  (docs/16); the API tests do.
- Repair job card steps after **Use this machine**, the sales return's credit note, the returnable challan and its
  return (4.5 steps 5 to 9).
- Bulk message approval and **Run now** (4.7 steps 5 to 7).
- The whole year-end flow (4.10): the browser tests only open the page; the close runs in the API tests. The exact
  place where the closing journals are approved, and whether the next year must exist before the hard close, are to be
  confirmed on screen.
- The figures in 4.6 are the rules the books must follow; exact amounts depend on the rounding and the opening
  balances of the seed and are not listed.
