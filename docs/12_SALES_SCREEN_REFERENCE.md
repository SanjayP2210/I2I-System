# 12 Sales and order screen reference (legacy, field level)

Field-level detail of the legacy sales, order, after-sales and dispatch screens. Use it when building the new forms so no field is lost; change names but keep the content. Legacy client names are removed and no live data is recorded.

# Part 1: Order entry

### 1. Summary

Order Entry is where a customer purchase order becomes a booked sales order. It sits in Marketing > Marketing Transaction > Order Entry and is the start of the chain Order > Production Order > Job Card > Requisition > Indent > PO > GRN > Issue > Dispatch. This review was read with the Support login (Ushma Shah) on 7 Dec 2026. The form was opened blank and not saved, and no customer names, order numbers or amounts from the live list are recorded here.

= read on screen.  = deduced from a column or button name.

The order header captures the customer, delivery and invoice parties, the customer's PO number and date, order type (14 types), division, product group, payment term and delivery date. [Seen]

Each order line has item, part code, list rate, discount %, rate, quantity, UOM, tax rate and amount. Payment, delivery and bank terms are held in a separate Business Term grid. [Seen]

One order passes through nine statuses: Booked, Authorised, Hold, Part Execute, Executed, Finish, Cancel, DeActive and Old Booked Order. [Seen]

Action buttons: Save, Copy, Print Pdf and Gen ProInvoice at the top; Cancel and Finish at the bottom. Gen ProInvoice creates a proforma invoice from the order, which supports the advance-payment customers. [Inferred]

Related Marketing screens sit beside it: Customer Quotation Entry, Inquiry Entry, Order Clearance Entry, Order Stock Block, Proforma Invoice, Invoice Clearance and Free Repalcement Req. [Seen as menu cards]

Weak points to design out in the new ERP: no credit-limit or outstanding check on the form, a tax panel that showed an error on a blank form, loose free-text fields for machine details and terms, and order status values that mix approval, production and cancellation states. Details are in section 5.

### 2. Order list page (Order Booking Entry)

The Order Entry card opens a popup list titled Order Booking Entry. NEW + opens the form in a separate browser tab. [Seen]

Month, OrderNo, Date, Party, Buyer, Po No, PO Date, Order Type, Region, Division, Category, Item, plus an expander for more.

NEW +, Refresh, Adv tick, Export (menu), Reports (menu). Top right: star, column chooser, settings gear, close.

date range (default: current month to today), Group by (default Month), a second grouping dropdown, a D selector with Summary tick, branch chip, page picker and rows per page (100).

each month has a header and a subtotal row for quantity, sub total, total, confirmed and invoiced amounts, followed by a PageTotal row.

{T}/OB/nnnnn/..., where OB stands for order booking. [Seen, number truncated on screen]

| Column | Meaning |
|---|---|
| OrderNo, Date | Order number and booking date |
| Party, Buyer | Customer who orders, and the buyer or invoice party |
| Po No, PO Date | Customer's purchase order reference |
| Order Type | Code such as PR_STD (see section 4) |
| Region, Division, Category | Sales region, company division, and customer category (for example OEM or End User) |
| Item | First or main item on the order |
| Machine | Machine or project name where the order is for a machine |
| Qty | Total quantity |
| SubTotal, Total | Amount before tax, and amount with tax |
| Conf. amount | Value already confirmed or executed; stays 0.00 while an order is only Booked [Inferred] |
| Invoice amount | Value already invoiced [Inferred] |
| Prd O. | Production order raised for this sales order [Inferred] |
| Prd Pl. | Production plan reference [Inferred] |
| St | Status letter: B for Booked, E for Executed in the rows seen |
| Del Date | Delivery date, shaded yellow |
| Inv no, Inv Date | Invoice number and date once invoiced |
| Mkt (two columns) | The marketing person and the second marketing person (Order By and Order By 2) [Inferred] |
| Ent. | Entry by |
| A. | Count of attachments |

The list ties order to production order and invoice in one row, so Support can follow an order from booking to billing without leaving the page. Executed orders show an invoice number and date; Booked orders show none.

### 3. Order Entry form, field by field

The form opens in its own browser tab at an address of the form APP/index.html?OrderHdr/0/..., titled Order Entry. Yellow-shaded fields look required; grey fields are read-only. [Seen]

Save, Copy (duplicate an existing order), Print Pdf (order acknowledgement), Gen ProInvoice (create the proforma invoice), star, help (?) and close X. At the bottom: Cancel (red) and Finish.

#### 3.1 Header

| Field | Type and notes |
|---|---|
| Order No | Auto, read-only |
| Date | Defaults to today, required |
| Del Date | Delivery date, required |
| On Ac | Dropdown of the invoicing company |
| Branch Name | Dropdown, defaults to the logged-in branch |
| Principal | Dropdown; used when the order is placed on a principal company (see Business Terms) |
| Currency and rate | Dropdown and rate, rate 1.00 for INR, required |
| Tax Type | Lookup, required |
| Sales Ledger | Lookup of the accounting ledger for the sale |
| FRNo | Lookup of a Free Replacement request number, used on free-replacement orders |
| Party Name | Lookup of the customer, required |
| Del Address | Delivery address, filled from the party, with Party Address2 boxes for state, country and PIN |
| Invoice To | Lookup of the billing party, required |
| Invoice Address | Billing address, with Inv To Address2 boxes for state, country and PIN |
| Po/Ref No, Po/Ref Date | Customer's purchase order number and date, both required |
| Dispatch Remarks | Free text for the dispatch team |
| Machine Details | Free text naming the machine or project |
| Order Type | Dropdown of 14 types, required |
| Product Group | Lookup, required |
| Payment Term | Lookup, required; matches the per-client terms (advance, 90 days or custom) |
| Quotation No | Read-only; filled when the order comes from a quotation |
| Division | Dropdown, defaults to Own Products |

#### 3.2 Order Item grid

One row per item, with a second line for remarks.

| Field | Notes |
|---|---|
| Seq No | Line number |
| Item Name | Lookup, required |
| PartCode | Fills from the item |
| List Rate | Price-list rate, required |
| Discount Per | Discount percent |
| Rate | Net rate after discount, required |
| Qty | Required |
| Uom | Dropdown of 20 units |
| TaxType | GST rate dropdown, required |
| Amount | Read-only, quantity times rate [Inferred] |
| Remarks | Per-line note |

Buttons: X (remove row), + (add row), and a three-bar button for extra row options. [Inferred]

#### 3.3 Order Business Term grid

Each row has a Seq No, a Business Term dropdown, a Data box with a lookup for standard wording, and X and + buttons. A blank order starts with three rows: Payment Terms, Delivery and Bank Details. The dropdown has 30 term types (listed in section 4). These terms print on the order acknowledgement and the invoice. [Inferred]

#### 3.4 Order Tax panel

Columns: Title, Tax(%), Amount, with Calc and + buttons. On the blank form the panel displayed the text "Cannot find column 0." instead of an empty grid, which looks like a legacy bug.

#### 3.5 Totals and control block

| Field | Notes |
|---|---|
| Single Value | Tick to treat the order as one lump value [Inferred] |
| Remarks | Free text |
| Total Qty, Sub Total, C Total Amount, Total Amount | Read-only totals; C Total Amount is the converted-currency total [Inferred] |
| Order By | Lookup, defaults to the logged-in user |
| Order By 2 | Lookup, required; the second sales person |
| Status | Dropdown, starts at Booked |
| Entry By, Auth By | Entry By fills automatically; Auth By fills on approval |
| App Update | Tick, likely marks an order updated from the mobile app [Inferred] |
| Monitoring | Tick, flags the order for follow-up [Inferred] |
| Cancel Date, Cancel Remarks | Read-only until the order is cancelled |

### 4. Dropdown values

All values below were read from the dropdowns on the blank form. [Seen]

| Code | Name | Group |
|---|---|---|
| PR_STD | Product Standard | Product |
| PR_CUST | Product Customized | Product |
| PR_ADD | Product Additional Items | Product |
| PR_FR | Product Free Replacement Items | Product |
| PR_DEV | Development | Product |
| PR_SPARES | Order for Spares | Product |
| PR_RE | Project Own Product | Project |
| PR_OTH | Project Other | Project |
| PR_WEB | Project Web Transport | Project |
| PR_WEB_ADD | Project Web Transport Additional Items | Project |
| PR_WEB_FR | Project Web Transport Free Replacement Items | Project |
| PR_WEB_S SUPPLY | Project Web Transport Short Supply Item | Project |
| PR_WEB_SPARES | Project Web Transport Spares | Project |
| BUS_SUP | Business Support | Service |

| Code | Status | Likely meaning |
|---|---|---|
| B | Booked | Entered, awaiting approval or clearance |
| A | Authorised | Approved by the authoriser |
| H | Hold | Paused, for example by payment clearance [Inferred] |
| PE | Part Execute | Partly produced or dispatched |
| E | Executed | Fully dispatched and invoiced |
| F | Finish | Closed by the Finish button |
| X | Cancel | Cancelled with date and remarks |
| D | DeActive | Hidden or retired |
| OB | Old Booked Order | Orders carried from the earlier system or year [Inferred] |

Group Products, Other, Projects, Own Products (default).

0.00, 0.1, 0.25, 3.00, 5.00, 12.00, 18.00, 28.00.

Nos., mtr, Unit, Grams, No., Liters, Nil, Kg, Set, Pair, mm, Pkts, Box, Roll, Sq. Foot, COIL, FOOT, Centimeter, Ltr., SQ. INCH.

Bank Details, Bank Details - SGL, Consignment Details, Currency Fluctuation, Custom Tariff Number, Delivery, Destination, Discount, Excise, Freight, General, GST, Guarantee, Installtion and commissioning Charges, Insurance, Order to be placed on our Principal, Packing, Packing and Forwarding, Payment Terms, Price, Qty Discount, Sales Tax, Sales Tax - VAT, Sales Tax - W/o Form "C", Scope Of Supply, Service Section, Shipping, Type Of Service, Validity, Warranty.

Several values are duplicated or legacy: UOM has both Nos. and No., and the terms list still holds Excise, VAT and Form C entries from before GST.

### 5. Analysis

#### 5.1 What works and should be kept

Header, items, business terms and totals are on one screen, with a printable acknowledgement and a proforma invoice button.

Standard, customised, additional, spares, free replacement, project and service orders each have a code, so reports and production can treat them differently.

PO number and date are required, which gives a clean audit trail from customer document to order.

Payment, delivery, bank and warranty terms sit in a repeatable grid rather than one text box.

It shows production order, invoice number and date, confirmed and invoiced amounts beside each order.

Quotation No and FRNo link an order to its source.

#### 5.2 Gaps and risks, with what the new ERP should do

| # | Observed | Why it matters | New ERP design |
|---|---|---|---|
| 1 | No credit limit, outstanding or clearance indicator on the form. Clearance lives on separate screens (Order Clearance Entry, Invoice Clearance). | Orders can be booked and produced for a customer who is blocked at invoice time. | Show customer outstanding and clearance state on the order. Keep invoice clearance as a hard stop, with Admin-only override and a logged reason. |
| 2 | One status list mixes approval (Authorised), hold, execution (Part Execute, Executed, Finish), cancel, DeActive and Old Booked Order. | One field cannot say "approved, on hold for payment, half dispatched" at once. | Split into approval status, clearance status and execution status. Derive execution from line quantities. |
| 3 | Status is set at order level only. | Split deliveries and part production cannot be tracked per item. | Track per line: ordered, in production, produced, dispatched, invoiced, pending. |
| 4 | No visible split action. | Your rule: 10 items may become two orders. | Add Split Order: creates linked child orders with a Parent Order field, keeping the customer PO number on both. |
| 5 | Machine Details, Dispatch Remarks and business term Data are free text. | Search, reports and packing lists depend on typing discipline. | Machine or project becomes a master; term Data comes from reusable templates per customer. |
| 6 | Rate, List Rate and Discount Per are separate and Rate is editable. | A salesperson can quote below policy without approval. | Discount limits by role and an approval step when the discount exceeds the limit. |
| 7 | Tax is a GST % on each line and also an Order Tax panel; the panel showed an error on a blank form. | Two sources of tax can disagree. | Compute GST from the item's HSN and the place of supply (state codes of seller and customer). One tax result, no manual panel. |
| 8 | Customised items need a part code and BOM from Design, but the order has only a PartCode box. | Customised orders can reach production without a BOM. | Mark a line as Needs Design. Design creates the part code and BOM, and the order line unlocks for production only after that. |
| 9 | Two sales people (Order By, Order By 2, the second required). | Commission and reports need a clear primary owner. | Keep two fields, label them Owner and Support, and report on both. |
| 10 | Legacy values: Excise, VAT, Form C terms; both Nos. and No. as units; DeActive and Old Booked Order statuses. | Clutter and wrong choices. | Start the new masters clean, and migrate old orders into a read-only archive state. |
| 11 | Order type, product group and division overlap (for example Project Web Transport variants). | Duplicate classification. | Two fields: order class (product, project, service, spares, free replacement) and a project or product line master. |

#### 5.3 Flow the order must support

Booked, then Authorised by the approver, then cleared for production (payment term check), then Production Order raised, then material indent where needed, then production and QC, then Dispatch and Invoice. With advance-payment customers, Gen ProInvoice sends the proforma first and clearance follows receipt. [Inferred from the screens and the rules you confirmed]

### 6. Questions and pages still to review

Who moves an order from Booked to Authorised, and does Support or Sales do the booking?

When is Hold used, and who releases it?

What does Order Clearance Entry do that Order Entry does not? Does it create the clearance for production, or for invoicing?

What does the three-bar button under the item grid do?

When is Gen ProInvoice used: only for advance-payment customers, or for every order?

How is a split order handled today when 10 items must become two orders?

What do Finish and Cancel do to the production order and to stock already issued?

What does Monitoring do, and who sees the flagged orders?

What do the Conf. and Prd Pl. columns hold on the list?

Which of the 14 order types are still used?

| Page | Why it matters |
|---|---|
| Customer Quotation Entry | Source of Quotation No on the order |
| Inquiry Entry, Visit Entry, Daily Diary, Minutes of Meeting | Pre-order sales activity |
| Order Clearance Entry, Invoice Clearance | The clearance hard stop |
| Order Stock Block | Reserving stock against an order |
| Proforma Invoice | Output of Gen ProInvoice |
| Free Repalcement Req | Source of FRNo |
| Service Request, Customer Setup | Service and customer master |


# Part 2: Pre-sales, quotation, order control, after-sales, marketing, dispatch, masters

### 2. Pre-sales pages

All four pages follow the standard list-then-form pattern. Forms were opened blank and never saved, and no live party names or numbers are recorded.  = read on screen.  = deduced. Values inside dropdowns could not be read on forms that open as a popup, so those are marked as not captured.

#### 2.1 Inquiry Entry

Filters: Month, Date, ReportNo, Region, PartyName, VisitType, Exhibition, Person, Products, Visit.By, Status. Columns are the same. Default range: current month. The list was empty for 1 to 7 Dec 2026.

| Section | Fields |
|---|---|
| Header | Inquiry ID (auto), Date, On Ac ID (company), Branch Name, Party Name (lookup), Inquiry Type (dropdown, values not captured), Exhibition (lookup, links an inquiry to a trade show), Address, Contact Person, Intro Remarks |
| Team grid | Team (lookup), X and + buttons |
| Report Product grid | SR NO, Products (lookup), Remarks, Quotation Required (tick), Quotation No., Service Required (tick), Request No. |
| Inquiry Report Other grid | Seq No, Description (lookup), Remarks |
| Closing | Conclusion Remarks, Remarks, Close Remarks, Visit By (lookup), Status (Active), Entry By |

Ticking Quotation Required or Service Required on a product line hands the inquiry to the quotation or service desk, and the quotation number is stored back on the line. [Inferred]

#### 2.2 Visit Entry

Filters: Month, Date, ReportNo, Branch, Visit Type, Party, Contact, Products Details, Visit By, Status, Visit. Default range is the whole financial year (1 Apr 2026 to 31 Mar 2027), grouped by Month, and held 1,832 rows. Columns: Date, ReportNo, Visit Type, Party, Contact (the city or contact), Products Details (count), Visit By, Status, Visit (count). Buttons: NEW +, Refresh, Reports (menu).

{T}/VR/nnnn/2627.

Sales, Service, Travelling, Others, To Attend Conference, To Vendor/Supplier for quality inspection.

Active, Close.

sales and service staff, plus internal visits to the company's own branches and sister company. [Seen]

| Section | Fields |
|---|---|
| Buttons | Save, Visit Excel (export) |
| Header | Report No (auto), Date, On Ac ID, Branch Name, Party Name (lookup), Visit Type (dropdown, values not captured), Contact Person, Address, Intro Remarks |
| Visit Report Team | Service Team (lookup), Team button |
| Products grid | Sr, Products (lookup), Remarks, Quotation Required (tick), Quotation (lookup), Service Required (tick), Request (lookup); Products button |
| Visit Report Others grid | Seq No, Head (lookup), Remarks; Description button |
| Closing | Conclusion Remarks (with a lookup for standard text), Remarks, Visit By (lookup), Status (Active), Entry By |

#### 2.3 Daily Diary

Filters and columns: Month, Date, WorkLocation, ActivityType, PartyName, Contact Person, Contact No, Activity, NextDate, Entry By. Default range: current month; empty for 1 to 7 Dec.

ActivityID (auto), Date, Work Location (lookup), Activity Type (lookup), PartyName (lookup), ContactPerson, ContactNo, Email, Activity (free text), Next Followup Dt, Duration Mins, EntryBy, EntryTime (system timestamp). Only a Save button. It records calls and small activities that are not full visits.

#### 2.4 Minutes of Meeting

Filters: Members, Date, Subject, Conclusion, Action By. Group by Members. Columns: Date, Subject, Details, Conclusion, Action By. Empty for 1 to 7 Dec.

Buttons: New, Save, Print, Delete, Link. Fields: Date, Subject, Details (rich-text editor with formatting, tables, images and a Source view), Members (multi-select), Conclusion, Remarks, Action By, Entry By. This page uses a different form style from the others, with a blue toolbar and a toast message ("Add New Record to Save"), which suggests it was built separately from the main forms.

### 3. Customer Quotation Entry

The NEW + button did not open a blank form for this login in two attempts. The form was reached by double-clicking an existing quotation, and it was only viewed, never saved. Customer names and amounts are not recorded here. [Seen]

#### 3.1 List page (Quotation Reports)

Month, No, Date, Party, City, Contact Person, Contact Number, Region, Ref.No., Product, Amount, FollowDt, plus an expander.

NEW +, Refresh, Adv tick, Export (menu),  (item-level report).

date range (default: current month), Group by Month, Summary tick, branch chip, rows per page. It showed 22 rows for 1 to 7 Dec 2026.

No, Date, Party, Region, Ref.No., Product, Amount, FollowDt, Quote By, Auth By, Status, Entry By. The group footer shows the month's total amount.

{T}/QT/nnnnn/2627.

WEST INDIA 1, 2 and 3, NORTH INDIA, SOUTH INDIA, EAST INDIA.

Email Inquiry, Mail Inquiry, Verbal Discussion, Verbal Inquiry. This column holds how the inquiry arrived, not a number.

Created (C). Entry By is the support user; Quote By is the sales person who owns the quote.

#### 3.2 Form: Quotation Entry

Save,  (authorise the quotation), Copy, Print, star, help, close.

| Section | Fields |
|---|---|
| Header | Quotation No (auto), Date, InvoiceBy (company), Branch Name |
|  | Quotation Type (dropdown; options not captured), Principal (dropdown), Inquiry No (lookup to Inquiry Entry) |
|  | Party Name (lookup), Address, Party Address2 (city, state, country, PIN) |
|  | Ref No (how the inquiry came) and Ref Date |
|  | Product Group (lookup), Payment Term (lookup), Currency and rate, Industry (lookup) |
| Quotation Items grid, row 1 | Seq No, Item Name (lookup), PartCode, List Rate, Disc Per, Rate (read-only, calculated), Qty, UOM, TaxType, Amount (read-only) |
| Quotation Items grid, row 2 | Del Days (delivery days per item), Description, Remarks |
| Quotation Business Terms grid | Seq, Business Term (dropdown), Data (with lookup for standard wording), X and + |
| Totals | Sub Amount, Total Amount, Total Qty, Total Amount |
| Control | Remarks, Closing Remarks (dropdown), Closing Reason (lookup), Quote By (dropdown), Entry By, Auth By, Status (Created (C)) |
| Attachments | Attach New File, Refresh, Image Gallery |

Price, Packing, GST, Delivery, Payment Terms, Freight, Insurance, Installation and commissioning Charges, Order to be placed on our Principal, Validity. Example wording seen: ex-factory price, packing 2% extra, GST at 18% as applicable at dispatch, delivery in one week, payment against proforma invoice, freight at actual, validity 30 days. The same term types appear on the Order Entry form, so terms are expected to flow from quotation to order. [Inferred]

#### 3.3 How it connects

Inquiry Entry and Visit Entry carry a Quotation Required tick and a Quotation No on each product line; the quotation holds the Inquiry No.

Order Entry has a read-only Quotation No, so an order can be raised from a quotation. Quotation Open and Quotation Close are the matching reports.

Entry By and Quote By are different people, Auth By is a third step, and Closing Reason records why a quote was lost or closed.

list rate and discount produce the net rate. The quotation and the order share the same pricing columns, so a price agreed in the quote should carry over unchanged. [Inferred]

### 4. Order control pages

These four pages sit between booking an order and billing it. Forms were opened blank and not saved; no party names or amounts are recorded. [Seen] unless marked.

#### 4.1 Order Clearance Entry (OrderConfirm Details)

The page that confirms a booked order for production. One order can carry several confirmations, numbered by Confirm No. [Inferred from the Confirm No column and the form fields]

Filters: Date, Order No, Confirm No, Party Name, EntryBy, AuthBy, Status. Columns are the same. Default range is the current month; it held 9 rows against 21 booked orders in the same week, so only some orders were confirmed. Status showed B (Booked) and AuthBy showed 0 on every row, so none was authorised yet.

| Section | Fields |
|---|---|
| Header | Order No (two boxes: order and confirm number), Date, Del Date, Currency and rate, Branchid, PrincipleID, Tax Type, OnAc |
|  | Party Name and Buyer Name (lookups), DelAddress, InvoiceAddress, Dispatch Remarks |
|  | Single Value (tick),  (tick) |
| Item Details grid | Seq No, Description, Item Name, Uom, Taxtype, List Rate, Discount Per, Rate, Qty, Amount, , , , Remarks;  button |
| Order Tax | Title, Tax(%), Amount |
| Totals | Remarks, Total Qty, Sub Total, C Total Amount, Total Amount |
| Control | Order By, Entry By, Auth By, Status (Booked) |

The extra columns compared with Order Entry are Prod Qty (quantity to produce), Mat Rate and Mat Amount (material cost), the Make Invoice tick and the Stock Block button. This is where Support or Marketing fixes how much of each line goes to production and how much comes from stock. [Inferred]

#### 4.2 Order Stock Block

Reserve existing stock against an order so it cannot be issued elsewhere.

Filters and columns: Month, Order No, Date, Item Name, Partcode, Serial No, Remarks, Order Qty, Blockd Qty, UnBlockd Qty, Pending Qty, Entry By. Group by Month. Empty for 1 to 7 Dec.

| Section | Fields |
|---|---|
| Header | Date (read-only), Order (lookup), Party Name (lookup) |
| Order Stock Block Item grid | Seq, Item Name (lookup), Part Code, UOM, Order Qty (read-only), Blocked Qty, UnBlocked Qty, Pend Qty (read-only) |
| Footer | Serial No (multi-line, for serialised items), Remarks, Entry By, Auth By |

Blocked, unblocked and pending quantities give a running reservation balance per order line. [Inferred]

#### 4.3 Proforma Invoice

Filters: Month, ProInvoiceNo, Date, Inv.Type, Region, Party, Buyer, PONo, Pay.Term, Product, Curr, SubTotal. Buttons: NEW +, Refresh, Adv, . It held 14 rows for 1 to 7 Dec.

ProInvoiceNo, Date, Inv.Type, Region, Party, Buyer, PONo, Pay.Term, Product, Curr, SubTotal, Pro.Total, Order No, Mkt By, Auth By, Status.

{T}/PRO/nnnn/2627.

GST OGS INVOICE, GST TAX INVOICE, GST Export Invoice, GST SERVICE INVOICE.

INR and US dollars.

most rows carry an Order No, but some have none, so a proforma can be raised before the order is booked. PONo sometimes holds text such as a verbal or mail confirmation instead of a number.

A (authorised) on every row.

| Section | Fields |
|---|---|
| Header | Pro Invoice No (auto), Date, Branch Name, Currency and rate |
|  | Type (dropdown), InvoiceType (dropdown), QuotationNo (lookup), Order No (lookup) |
|  | Party Name, Buyer Name, Del Address, Inv Address, Party Address2, Inv To Address2 |
|  | PO No, PO Date, Payment Term, Pay Date, Product Group |
| Item Details grid | Seq, Item Name, UOM, Taxtype, Qty, Rate, Amount, Description, Remarks |
| Business Terms grid | Six default rows: Freight, Insurance, Delivery, Installation and commissioning Charges, Payment Terms, Bank Details; each with a Data box |
| Proforma Invoice Tax | Title, Tax Per(%), Amount, Calc; showed "Cannot find column 0." on the blank form |
| Totals | C Invoice Total, SubTotal, Total Amount, Invoice Total, TotalQty |
| Legacy tax boxes | PLST, PCST, PECC No, BLST, BCST, BECC No (pre-GST tax fields, no longer needed) |
| Control | Mkt. By, Entry By, Auth By, Status (A) |

A proforma links to both QuotationNo and Order No, which closes the chain quotation, proforma, order. Advance-payment customers pay against it before clearance. [Inferred]

#### 4.4 Invoice Clearance (Pending Clearance for Invoice)

A worklist of order lines that are waiting to be cleared for invoicing, not an entry form. There is no NEW button. [Seen]

Order No, CF No, Date, Customer, Disp Remarks, Item, PartCode, Qty, Mkt By, Del Date.

by PartyName, with a quantity subtotal under each customer. It held 39 rows.

Order No, CF No (confirm number), Date, Customer, Disp Remarks, Item, PartCode, Qty, Mkt By, Del Date.

red for overdue dates, yellow for dates close to today. [Inferred]

holds the dispatch instruction per order, such as who bears freight and by which courier. [Seen]

One row at the top had a 2012 date and no customer, which looks like leftover test or legacy data.

This list is the practical form of the clearance hard stop: lines appear here until cleared, and the Admin override sits on top. [Inferred]

### 5. After-sales and setup pages

Forms were opened blank and not saved; no customer details are recorded. [Seen] unless marked.

#### 5.1 Free Replacement Req (Free Replacement Request)

Filters: Month, FR No, Date, InvoiceNo, Buyer Name, Item Type, Remarks, FR Type, New Order No, Req By, Auth By. Columns: FR No, Date, InvoiceNo, Buyer Name, Item Type, Remarks, FR Type, Req By, Auth By. Default range: current month; 2 rows.

is a plain running number, not a prefixed document number.

carries the original sales invoice (patterns of the form REG/2627/nnnn and REGS/2627/nnnn), so every request points back to a billed item.

As Such - Purchase Cost, Manufactured Item.

Under Warrantee Fault, Additional Supply Free of Cost.

describe the fault or repair in free text.

| Section | Fields |
|---|---|
| Header | FRNO (auto), Date, Branch Name,  button |
|  | Type (dropdown), Item Type (dropdown), DispatchType (dropdown); options not captured |
|  | Buyer Name, Party Name (lookups), Invoice No (lookup, required), Del Address, New OrderNo (lookup), GatePassNo (lookup) |
| Free Replacement Requested Item grid | Seq No, Item Name, PartCode, Sr No (serial number), Qty, UOMID, Rate, Amount, Description |
| Footer | Customer Remarks, Remarks, Req By (lookup), Auth By, Entry By |

The  button turns an approved request into a free-replacement order (order types PR_FR or PR_WEB_FR), and  and  record the order and the dispatch pass that resulted. FRNo on Order Entry points back here. [Inferred]

#### 5.2 Service Request

Filters: Month, Req. No, Date, Party Name, Service Type, Inv. No, Product, Complain By, Mobile No, Request By, Service By, Close Date. Columns: Req. No, Date, Party Name, Service Type, Inv. No, Product, Complain By, Request By, Service By, Close Date, Status. 3 rows for 1 to 7 Dec.

{T}/SR/nnnnn/2627.

Chargeable W/O Service (chargeable), Non-Chargeable, Online.

Finish (shown green) and Assigned (default on a new form).

| Section | Fields |
|---|---|
| Header | Request No (auto), Date, On Ac, Branch Name, Party Name (lookup), Principal, Currency and rate, Address |
|  | Service Type (dropdown, required), Type Of Service (dropdown, required), Service By (lookup, required), To Fro (travel), Boarding, Invoice No (lookup) |
|  | Complain By and Mobile No (read-only, filled from the party), Complain (free text, required), Product (lookup, required), Per Day Charges, Lump Sum |
| Services grid | Sr, From Date, To Date, Remarks, Status (default Assigned) |
| Team grid | Service Team (lookup) |
| Footer | Remarks, Closing Remarks, Closing Date, Request By (lookup, required), Entry By, Status (Assigned) |

Charging is built in: per-day charges, lump sum, travel and boarding are captured on the request, and the Inv. No column ties a chargeable visit to the invoice raised for it. [Inferred]

#### 5.3 Customer Setup (Machinery Details)

Columns: Customer, Remarks, Entry By; filters on the same three. It held 88 rows. Remarks hold free-text notes on the customer's own machines, including competitor equipment, such as machine counts and makes. This makes the page a customer intelligence record, not a transaction.

This page uses an older form style, with a toolbar of New, Save, Delete, Print, Auth and UnAuth, and a green "Add New Record to Save" message.

| Section | Fields |
|---|---|
| Header | CSTID, Customer (lookup), Remarks, Entry By (dropdown) |
| Customer Setup Mach grid | Sr, Machine Type (dropdown), Machine Make (dropdown), Qty, Age, then product-line count columns WTC, WGS, WVS, AES, IC5, IC6, IC7, IC8 |

The eight code columns look like counts of the company's own product lines fitted on each machine (for example WTC and WGS are likely tension-control and web-guiding products). Meanings were not confirmed. [Inferred]

Setup records feed sales planning: they show where a customer already runs the company's products, and where competitors are installed.

### 6. Marketing Master and Marketing Reports

All pages below were opened in the Support login. Figures seen on screen are not copied here; only structure is recorded.

#### 6.1 Marketing Master (2 pages)

List page with filters Date, Party, Destination, ApplicableIndustry, Entry By; columns Date, Party, Destination, ApplicableIndustry, Entry By. NEW +, Refresh, Adv, Export present. The list was empty for the default date range (1 Dec to 7 Dec). Purpose looks like a record of where a client's application (the industry use of the machine) is documented. The NEW form was not opened. Design note: link it to Party, Order and Item so applications become searchable product knowledge.

List of about 4,900 bills of material. Filters: ID, ItemID, ItemName, For Qty, UOM, Formula Name, Date, OrderID, OrderNo, Party, Remarks, Formula By. Columns: ID, ItemName, For Qty, UOM, Formula Name, Date, OrderNo, Party, Remarks, Formula By, Status (A = Active). A header note says clicking the Formula Name opens the item's Bill of Material report. Observations: a BOM may be linked to an order and party (order-specific BOM) or be generic (item-level BOM); Formula By is blank on many rows; remarks carry free-text references such as proposal and BOM numbers. This confirms the hybrid BOM rule. Design note: keep BOM versions, a link to the order or quotation they were costed for, and an approver.

#### 6.2 Marketing Reports (12 pages)

| Page | What it shows | Access / status |
|---|---|---|
| Exhibition Entry | Exhibition register. Columns: Month, Exhibition Name, From/To Date, Total Days, Exhibition Place, Participation Type (Bare space, Shell Scheme, To Visit, Only Visit), Participation By (the company, Group, etc.), Booth Size, City, State, Country, Entry By, Status. NEW + exists. About 34 rows. | Opened, readable |
| Item Consumption | Pivot report (Row, Column, Value selectors, Report, Graph 1, Graph 2 tabs). Default rows: CategoryName, PartCode, ItemName; value: Qty. | Opened, empty for default dates |
| Management View | Report page. | No rights message |
| Order Booking Report | Grouped list (Group by Month and others). Columns: Order No, Date, Party, Buyer, PO No, PO Date, Order Type, Item, Machine Details, Qty, SubTotal, Total Amount, Conf Amount, Invoice Amount, Prod Order, Status, Delivery Date, Production Plan date, Invoice No, Invoice Date, Marketing By, Entry By. Subtotals per month and a page total. | Opened, readable |
| Order In Hand Report | Pending orders in hand. | No rights message |
| Order Region Report | Order Booking Summary grouped by Region (West India 1 and 2, South India, North India), then Month, Status, Party, Item. Shows Qty, SubTotal, TotalAmount, Conf Amount and Invoice Amount with region subtotals. | Opened, readable |
| Order Stock Report | Order Confirm (Invoice Pending) list. Filters: Month, Date, Order No, Party Name, Item Name, Part Code, Qty, Stock Qty, Order Qty. Group by Month. NEW + available. | Opened, empty for default dates |
| Party Balance | The first attempt froze the browser tab. A retry loaded a blank grey page after 10 seconds, so the layout was not captured. | Opened, blank page |
| Pending Order Summary | Report page. | No rights message |
| Quotation Close | Report page. | No rights message |
| Quotation Open | Report page. | No rights message |
| Visit Report | Visit register grouped by month. Columns: Date, Report No ({T}/VR/nnnn/2627), Visit By, Party Name, Visit Type, Industry, Region, State, City, Contact Person, Products, Conclusion, Remarks, Visit count. Monthly counts at group level. About 45 rows for the financial year. | Opened, readable |

#### 6.3 What the reports tell us about the data model

Orders carry a Region (via the party master) which drives sales reports; a Region master is needed.

The Order Booking Report joins order, production order, invoice and marketing person on one line. The new ERP should expose the same order-to-cash trace on the order itself.

Three amounts per order exist: Total, Confirmed (after Order Clearance) and Invoiced. Keep all three.

Five of the 12 reports return a no-rights message in this login, so their layouts are unknown. Ask the client for a login with report rights, or a list of columns for each.

### 6B. Dispatch menu (10 pages)

The Dispatch menu has two groups: Dispatch Report (5) and Dispatch Transaction (5). Invoices are raised here, after Order Clearance and Invoice Clearance.

| Page | Group | What it is | Status in this login |
|---|---|---|---|
| Dispatch Details | Report | Dispatch detail report | No rights message |
| Dispatch Sr. No. | Report | Serial-number-wise dispatch list. Columns: Month, Date, Invoice No, Party, Item Name, Part Code, Sr No (serial numbers and notes typed per line), Qty, User Name. Month grouping with monthly qty total. | Opened, readable (28 rows in Dec) |
| Invoicewise Industry Report | Report | Invoice sales by industry | No rights message |
| Invoice Region Summary | Report | Region-wise invoice summary | No rights message |
| Invoice Report | Report | Item-level invoice report. Columns: Date, No, Type, Party Name, City, State, Region, Order Type, Item Group Name, Category, Industry, Qty, Sub Total, Invoice Total, Marketing person. Grouped by month with totals. About 1,600 rows for the year. | Opened, readable |
| Dispatch Challan | Transaction | Delivery challan list | No rights message |
| FAS Sales Invoice | Transaction | Invoice list with NEW +. Filters: Date, Type, Invoice No, Month, Party, City, Order No, Region, Industry, Category, Item, Type. Group by Type. Same screen family as Invoice Entry. | Opened, list loads slowly |
| Invoice Entry | Transaction | Same list as FAS Sales Invoice, grouped by invoice type. Columns: Date, Type, Invoice No, Party, City, Order No, Region, Category, Item, Division, Order Type, Sub Total, Qty, Invoice Total, TCS, Auth By, IRN No, Transporter, e-Way Bill, Status. NEW + opens the FAS Sales Invoice form. | Opened, readable (28 rows in Dec) |
| Invoice Pending Orders | Transaction | Orders waiting for an invoice | No rights message |
| Production Invoice Item | Transaction | Links production orders to invoices. Columns: Production Order No, SP No, Date, Type (for example Return), Invoice No, Trans Date, Item Name, Part Code, Qty. About 570 rows. Refresh only, no NEW. | Opened, readable |

#### Invoice types seen

The Invoice Entry list groups by type: GST Tax Invoice, GST Service Invoice, GST OGS Invoice (other-state supply, likely IGST), and Free Replacement invoices (series REFOC). Number series seen: REG/2627/nnnn for regular goods invoices, RES/2627/nnnn for service invoices, REFOC/2627/nnnn for free replacement. The new ERP needs an invoice-series master by type and financial year.

#### FAS Sales Invoice form (blank, not saved)

Number (auto), Date, Invoice By (company), Branch Name, Voucher Name, Tax Type, Sales Ledger, Currency Code with rate, Issue Dt, Removal Dt, RG1 Type (excise legacy), Order No, GSTIN and State Code for both Buyer and Party (bill-to and ship-to), Buyer Name and Address (4 address lines), Party Name and Address, Payment Term with Pay Date, Item Group, Ref / PO No and Ref / PO Date.

Shows Generated and EWayBillNo status. IRN number, ack and e-way bill number are stored on the invoice and shown in the list.

Seq No, Item Name (lookup with extra button), Part Code, HSN Code, Qty, UOM, List Rate, Disc %, Disc Amt, Tax Type, Rate, Amount; second row per item: Sales Ledger, Batch No, Order No, Description, Remarks. Add and delete row buttons.

Business Term (term head and text, same as quotation and order), Bill Allocation (Ref Type New Ref, Agst Ref No, Amount, CD Dr/Cr; Agst Ref button), Invoice Tax / Discount Details (title, tax %, amount, Calc button).

Other Exp Head, Other Exp, Marine Insurance, Total Qty, Total Amount, C Invoice Total, Invoice Total, Remarks, Cancel Remarks, Checked By and date, Auth By and date, Mkt By, Entry By, Update By, Status (default Created).

From Station, Transaction Nature, Transaction Type, Transaction Mode (default Road), Supply Type (default OutWard), Sub Supply Type, Sub Supply Desc, Doc Type (default INVOICE), Delivery Type, Freight Type, legacy PCST/PLST/BCST/BLST, Transporter Name and Address, Local Transporter, Transporter GSTIN, Vehicle Type, LR No and Date, Vehicle No, Driver Name, Driver Licence No, Driver Address. A More Details section sits below.

#### Observations for the new ERP

The sales invoice is both a sales document and an accounting voucher: it has Sales Ledger, Bill Allocation and a Voucher Name. Posting to ledgers happens on this one form, so the Accounts guide (receipts matched to invoices) connects here.

Transport and e-way bill fields live on the invoice itself. A new design should keep them on the invoice but let the dispatch step fill them.

Dispatch Sr. No. shows serial numbers entered as free text per invoice line. A proper serial register linked to the item and the production order is a gap and a selling point (warranty and service history).

Dispatch Challan exists as a page but its rights are off in this login, so the sequence challan-before-invoice versus invoice-only is unconfirmed. Ask the client.

### 6C. Master menu (10 pages)

Two groups: Contact Master (5) and Master (5). All opened. Nothing was saved.

| Page | What it holds | Notes |
|---|---|---|
| CITY | City master with State, Country, Code, STD code. About 2,600 rows. NEW + available. | Data is messy: blank city names, a city under the wrong country, "Abc" entries. The new ERP should use a clean geography master (country, state, city) with validation. |
| Contact Search | Search across all contacts: Party ID, Party Name, Category, Group, Industry, Region, Address (2 lines), Designation, City, State, Country, Contact Person, Mobile, Email, Marketing User, Status, Website. About 13,700 rows. | One row per contact per address; the same party repeats. Read-only search page with Reports button. |
| Customer Industrywise List | Customer list grouped by Category and Industry. Columns: Customer Name, Category, Industry, Region, Address, Pincode, Designation, City, State, Marketing User, Status, Contact Person, Email, Mobile, Party ID, Website. About 13,700 rows. | Several rows have blank category and industry; status shows non-active for many. |
| Customer Master | The party master list, about 9,200 parties. Filters: Group, Code, Party Name, Short Name, Category, Industry, Region, City, State, Country, Marketing User, Invoice No. Columns also show counts of Quotations, Orders, Proforma Invoices, POs and Visits per party, and status (A, D). Buttons: Refresh, MASS GST UPDATE, Group by. Groups seen: Sundry Creditor and others. | A single party table serves customers, vendors and others. The per-party activity counts are a good feature to copy. MASS GST UPDATE is a bulk tool for GST fields. |
| Principal Master | Foreign and Indian principals (suppliers whose products the company sells) with PartyID, Name, Category (Vendor, OEM), Group, Industry, Region (EXPORT), Type (Principal), Marketing User, invoice, quotation, order and PO counts. 12 rows. NEW + opens the Party Master form. | Principal is a party type, not a separate table. |
| Email Bulk Entry | Log of bulk email campaigns. Columns: Date, Email Type, Subject, Created By. 54 rows, mostly 2018 to 2020 (product news, festival greetings). NEW + exists. | Shows a marketing mailer feature used a few times a year. |
| Screen Marquee | Scrolling messages for the home screen. Columns: Seq, Type, Data, Active, Entry By. 7 rows (company welcome line, motivational quotes, one inactive). | Minor feature. |
| SMS BULK ENTRY | Bulk SMS log: Date, Template Name, Ctrl, Entry By. | Empty for the default range. |
| SMS_TEMPLATE | SMS templates: Date, Name, Template, Active, Entry By. | Empty. |
| Suggestion Box | Internal suggestions with assignment: Month, Date, ID, Suggestion, Assigned By, Assigned To, Completion Remarks, Finish Date, Status. | Empty for Dec; a light task tracker. |

#### Party Master form (blank, opened from Principal Master)

Toolbar: New, Save, Delete, Print, Auth, UnAuth, previous and next arrows. Header: Party ID, Code, Party Name, Short Name, Group (Import/Export or Local), Type radio (ALL, Customer, Group Companies, Principal, Service Supplier, Supplier, Transporter), Category, Industry, Region, User (the marketing person). Tabs: Address (New Address link, many addresses per party), Tax Details, History. Footer: Vendor Code, Status (Active), Remarks. Clicking New Address raised a browser alert box, so the Address, Tax Details and History tabs were not captured; the form was closed without saving.

#### Design notes

One Party table with roles (customer, supplier, principal, transporter, group company) is the right pattern; keep it. Add address and contact as child tables with GSTIN per address.

Region and Industry are masters the client relies on for every sales report. Provide them with clean seed values.

Add duplicate detection on party name and GSTIN. The lists show many near-duplicate names and blank categories.

Party Master has Auth and UnAuth, so master data also uses maker-checker.

### 6D. Material menu (3 pages) and Production menu (6 pages)

#### Material Planning (3 pages)

| Page | What it shows | Status |
|---|---|---|
| Material Shortage List | Filters: Part Code, Item Name, Category, Item Type, Item Group, Min Qty, Stock Qty, Pending Order Qty, Short Qty, Pending PO Qty, New PO Qty, LRate. Group by Seq No. This is the material requirement planning (MRP-style) output: need from orders against stock and open POs. | Opened, list empty or still loading on first view |
| Order BOM PO | Order-wise BOM status. Columns: Order No, Order Type, Date, Party, Region, Customer PO Date, Item, BOM Qty (a coloured cell: red when no BOM exists, amber when BOM qty is 1 or 2), Machine Details, Production Order No, Status, Delivery Date, Production Plan date. Grouped by Order Type. | Opened, readable. Shows which orders still lack a BOM, so purchasing can start. |
| Pending Order Item List | Order lines pending delivery, grouped by Party with party subtotals. Columns: Order No, Sr, Party, Date, Region, PO No, Order Type, Division, Category, Machine, Item Name, Part Code, Qty, Delivery Date, Status, SubTotal. About 1,370 rows. | Opened, readable. Includes very old orders still open (status OB = old booked). |

#### Production (6 pages)

| Page | What it shows | Status |
|---|---|---|
| Bills of Material | List of about 4,670 BOMs (same data as the Marketing BOM Cost List). NEW + opens the BOM master. Reports button. | Opened |
| DAILY INSPECTION | Inspection register with about 2,300 rows. Columns: Inspection No, Material Date, Inspection date, Part No, Qty, Supplier Name, Address, Project Name, Own parts or vendor parts, Accepted Qty, Conditionally Accepted Qty, Rework Qty, Reject Qty, Deviation (measurement notes), Location, Part Code Description, Remarks, Entry By. NEW + and Export available. | Opened, readable. This is incoming and job-work quality inspection of machined parts, with accept, conditional accept, rework and reject quantities. |
| Pending Orders [Clearance] | Confirmed orders waiting for a production order. Columns: Order No, Month, Date, Confirm No, Del Date, Party, Sr, Item, Remarks, Qty, Order By, Order By 2, Status, Print link. A banner says clicking Print opens the Order Confirm PDF (Production Pending). Only 6 rows for the current period. | Opened, readable |
| Prod. Order List | Production Entry list. Columns: Production No ({T}/PROD/nnnnn/2627), Date, Type (S.O. Production, Sub Production, Production Stock), Parent Production Order No, Party, Order No, Order Type, Machine Details, Product Name, BOM No, Qty, Completed Qty (CQty), Item Qty status cell (green when material is available, red when short), Order Status, Entry By, Auth By, Invoice No. NEW + opens the production order form. | Opened, readable |
| Production Planning | Order Planning And Scheduling. Filters: Month, Order No, Date, Party, Product, Order Type, Machine Details, Region, Delivery Date, Design Start/End Date, Start Date. Buttons: Refresh, Export, Executed Date. A note says clicking the expected date columns changes the Mid Dispatch date and the Production Planning date. | Opened, but the grid showed a database error: Invalid column name 'Month'. A legacy page that is broken for this login. |
| Production Planning NEW | Orders pending for planning, 385 rows, grouped by Order Type. Columns: Order No, Order Type, Date, Party, Product, Machine Details, Region, Delivery Date (red when overdue, green when on time), Design Start/End, Purchase Start/End, Production Start/End, Marketing By, Production Month, Amount, Status. | Opened, readable. The page is the planning board: design, purchase and production dates for each order. |

#### Bills of Material Master (blank form, not saved)

Header: BOM ID (auto), BOM Name, Date, On Ac (company), Item Name (lookup), UOM, For Qty, a Copy From BOM button. Save and Excel buttons at the top.  Seq No, Item Name, Part Code, Drawing Revision, Item Type, Source Type (make or buy), UOM, Qty, Description, For Issue (flag for stores issue), Group Name, Item BOM Name (a sub-BOM, so BOMs nest), Vendor.  Seq No, Order No, Date, Party Name, Item Group Name, Machine Details, Lock (a checkbox). Footer: Remarks, Auth By, Entry By, Status (A).

#### What this tells us

A BOM can be linked to many orders (Order List grid) and can nest through Item BOM Name. The new ERP needs a multi-level BOM with an optional order link and a copy-from-BOM function. Lock stops later edits.

Source Type on each BOM line (make or buy) is what turns a BOM into purchase requirements and a production plan. Order BOM PO and Material Shortage List are the reports that depend on it.

Three production order types exist: S.O. Production (against a sales order), Sub Production (a child order for a sub-assembly) and Production Stock (build to stock). Sub Production carries a Parent Production Order No.

The red and green Item Qty cell on the production order list is a material availability check at the order level. Keep that visible signal.

Planning has three date pairs per order: Design, Purchase and Production. This matches the stated rule that Design creates the part code and BOM first.

Daily Inspection is a quality module by itself (inspection no, deviation notes, accepted, rework, reject). It lives under Production here, though it works on supplier parts; the new ERP should link it to GRN and QC hold.

Two reports in this group depend on legacy views and fail or load empty. Build clean replacements.
