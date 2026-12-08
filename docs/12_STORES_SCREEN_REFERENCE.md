# 12 Stores, purchase and production screen reference (legacy, field level)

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

### 6E. Stores menu (21 pages)

Three groups: Stores Master (5), Stores Report (9), Stores Transaction (7). All 21 were opened. No form was saved.

#### Stores Master: five views of one item table

Item Master (Admin), (Basic), (Sales), (Stores) and (Vendor) all show the same table of about 37,900 items, with different columns and rights per role. Only Admin has NEW + and the Item Vendor Price button. Columns: Item ID, Part Code, Item Name, Short Name, Item Type (Item/Component), Item Group, Category, Source (Mfg Outsource, Mfg Inhouse, Bought Out), UOM, Stock, Qty, Min and Max Qty, Location, Usage (NeverUse and others), Status, flags AO (Against Order only), FS (For Sale), FStk (For Stock). Part codes follow patterns: 03TP + yymmddnn for made parts (for example 03TP260893), 01RM for raw material, 02WT, 02ES, 01AC and similar prefixes for other groups.

Item No (auto), Item Name, Part Code, Short Name, UOM, HSN Code, Tax, flags Against Order Only, For Max Qty, For Sale, For Stock. Grouping: Item Type, Item Group, Item Category, Source Type. Buttons for Purchase Detail, Transaction and Bills of Material. Grids: Item Feature (Seq, Feature, Data, Detailed), Item Price (Currency, Rate, Active, Date, Entry By), Godown Location and Min Qty (Godown, Min, Max, Batch Qty), Godown Location Details (Location 1 to 3), Vendor (Vendor, Vendor Part Code, List Rate, Discount, Add Discount, Rate, Currency, Remarks, Supply Days, Selected), Related Item List. Footer fields: Rounding, Drawing No, Sr No Req (serial number tracking), Auto Gen with Prefix, Remarks, Description, Entry By, Entry Time, Status.

#### Stores Report (9 pages)

| Page | What it shows | Status |
|---|---|---|
| GAM Pending GRN | Goods receipts waiting for a Goods Acceptance Memo (GAM = QC acceptance). Columns: Month, GRN No, Date, Party, GRN Type (Repairing Mat., Return Gatepass, Goods Receipt Note), Ref No, Item, Part Code, Qty, UOM. About 112 pages of rows; includes old December 2024 receipts still pending. | Opened, readable |
| GRN Item Report | Item-wise GRN list. | Opened, empty for default dates |
| Indent Item List | Indent lines. Columns: No ({T}/IND/nnnnn/2627), Date, Dept, Prod Order No, Order No, Machine, Sr, Item, Part Code, Qty, PO Qty, Stock Qty, Min/Max/Batch, UOM, User, Auth By, Status. 40 rows. | Opened, readable |
| Item Master With Min/Max Qty | About 142 items with reorder levels. Columns: Item ID, Item Name, Part Code, Category, Type, Group, Source, UOM, Max Qty, Min Qty, Stock Qty, Order Qty, PI date, PI Rate, Stock value, Min value, Max value. Grouped by Category. | Opened, readable |
| Item Stock Statement Item Qty | Item Stock Ledger with filters (ServiceStock, Scrap, Damage, Repairing buttons). | Opened, database error: procedure USP_StoreStock expects parameter @ItemID, which was not supplied |
| JobCard Pending GRN | Store GRN item list for job cards: Month, Date, No, GRN Type (Repairing Mat.), Branch, Party, JobNo, Sr, Item, Part Code, Qty, UOM, User, Authority, Status. 3 rows. | Opened, readable |
| PO Item List | PO lines. Columns: Date, PO No ({T}/G/POI/2627/nnnn), Party, Remarks, Ref No, Item, Part Code, Source, UOM, Order No, Machine, PO Qty, GRN Qty, Pending Qty, Stock Qty, Supplier, Location, Rate, Amount, Delivery date, Status. 37 rows. | Opened, readable |
| Requisition Item List | Requisition lines. | No rights message |
| Stock in WIP | Stock sitting in work in progress. Filters: Month, Date, Prod Order No, Type, Party, SO No, SO Date, Delivery Date, Order Type, Machine Details, Item Name, Part Code. | Opened, empty for default dates |

#### Stores Transaction (7 pages)

| Page | What it shows | Status |
|---|---|---|
| GatePass (RGP&NGP) | Returnable and Non-Returnable Gate Pass item report. Columns: Date, Number (REG/RGP/2627/nnnnn style), Branch, Voucher Name, Vendor, Item Name, HSN Code, Qty, UOM, Authority, Entry By, Status (Authorised). 23 rows. | Opened, readable |
| Goods Receipt Note | Goods Receive Note Entry list. Columns: Date, GRN No ({T}/GR/2627/nnnnn), Voucher Name, Vendor, Ref No, Ref Date, Qty, Amount, Auth By, Entry By, Status. Voucher names: Goods Receipt Note, Return Gatepass, Repairing Mat. | Opened with form |
| Indent List | Item Indent list: No ({T}/IND/nnnnn/2627), Date, Dept (Purchase, Factory), Prod Order No, Order No, Machine Details, Total Qty, Total Amount, Entry By, Auth By, Status. | Opened with form |
| Purchase Order | Store PO list. Columns: PO No, PO Type (G = general), Date, Party, Remarks, Ref No (BY MAIL, VERBAL), Total Amount, Req Date (red when overdue), OC No and date, Order No, Machine, Delivery date, GRN date (green when received), QC Type (Own or Supplier), Entry By, Auth By, Status. 23 rows. | Opened with form |
| QC Inward | Goods Acceptance Memo list. Columns: Month, Date, GAM No ({T}/QC/nnnnn/2627), Godown (Main Godown), GRN No, Party, Ref No, Total Qty, Rej Qty, QC Qty. 43 rows. | Opened with form |
| Repair JobCard | Repairing Job Card list. Columns: Date, Job No ({T}/RJC/nnnnn/2627), Branch, Type (Chargeable), Party, Ref No, GRN No, Remarks, Warranty flag, Charges, Status, Auth By, Entry By. 6 rows. | Opened, list only |
| Sales Return | Sales return. | No rights message |

#### Goods Receive Note form (blank, not saved)

Header: Number (auto), Date, Voucher Type, Branch Name, Vendor Name, Currency and rate, Address, Ref No and Ref Date (the vendor's invoice or challan), Transporter, Gate Entry No, Gate Pass No, Driver Name, Vehicle No, LR No, LR Date, Godown, Department, Challan No, Royalty Pass No, PO No, GAM No with a lookup. Buttons: Rejection Memo, G.A.M. Item Details grid: Seq, Item Name, Part Code, Location, Stock Type (Fresh), Pkg Nos, Pkg Qty, Recv Qty, UOM, Rate, Amount; second row: Remarks, PO No, Gate Pass No, Invoice No, Rej Qty, Pending Qty. Buttons: Pending PO Items, Pending Gatepass (loads lines from an open PO or gate pass). Footer: Remarks, Total Qty, Total Amount, Entry By, Auth By, Status (Created).

#### Store Purchase Order form (blank, not saved)

Header: PO No, Date, On Ac (company), Branch, PO Type, Tax Type, Ref No and Date, Vendor Name, Req. Date, Del. Date, Party Address, QC Type, Currency and rate, GSTIN, Supplier OC No and Date, Sales Order No (link to the sales order the purchase serves), Party Name and Machine Details (the end customer and machine), BOM with a Rate button (pulls the BOM). Item grid: Seq, Item Name, Part Code, Location, Stock Qty, Pending Qty, Same GRN Qty, Qty, UOM, Rate, Tax Type, Disc %, Disc Amt, Delivery Days, Amount; second row Remarks, Indent No, Min/Max/Batch; Pending Indent button. Blocks: PO Business Terms (term head and text), PO TAX (title, tax %, amount; shows the error Cannot find column 0 on a blank form). Footer: Remarks, Total Qty, Sub Total, C Total Amount, Total Amount, Handle By, Auth By (two fields), Entry By, Status, Cancel flag with Cancel Reason, Cancel Remarks, Cancel By, Cancel Date, and an Up Remarks button.

#### Item Indent form (blank, not saved)

Indent No (auto), Date, Invoice By, Branch, Department Name, Prod Order No (lookup), Order No, Machine Details. Grid: Seq, Item Name, Part Code, UOM, Required Date, Qty, Stock Qty, Min/Max/Batch, Remarks, Requisition No; Requisition Items button loads lines from requisitions. Footer: Remarks, Total Qty, Total Amount, Entry By, Auth By, Status.

#### QC Inward form: GAM Header (blank, not saved)

Old-style form with toolbar (New, Save, Delete, Print, Auth, UnAuth). Header: GAM No, Date, Branch, OnAc, GRN No (lookup), Party, Godown. Tabs: Item Details (Sr, Item, Part Code, Stock Type, Qty with UOM, Reject Qty with reason dropdowns, GRN Qty, Location) and Sr. No. List (serial numbers). Footer: Ref No, Ref Date, Rej Qty, Total Qty, Remarks, QC By, Auth By, Status.

#### What the Stores pages confirm

The purchase chain is Requisition, Indent, Purchase Order, Gate Entry or Gate Pass, GRN, GAM (QC) and then stock. This matches the store-only GRN with QC hold rule from earlier work: GRN records receipt and the GAM releases accepted quantity.

The PO carries the sales order number, customer and machine, so purchases can be traced to the job. Keep this link in the new ERP.

PO QC Type (Own or Supplier) says who inspects. The GRN has a Rejection Memo button, which ties to the debit note flow in the Accounts guide.

Gate Pass covers returnable (RGP) and non-returnable (NGP) goods and also appears as GRN type Return Gatepass. Job-work and repair material move through gate passes.

Repair JobCard handles chargeable and warranty repairs of customer equipment, with a GRN for the received machine part. This is the after-sales repair flow and should be a first-class module.

Item master has a vendor price grid, godown min and max, serial number flag and auto-generated prefix. Keep all of these.

GAM Pending GRN has about 11,000 rows, some from 2024, so pending receipts are not being cleared. A new ERP should age and escalate them.

Two Stores reports fail with database errors or empty output (stock statement, GRN item report). Stock ledger is core and must be rebuilt cleanly.

### 6F. Config, Utility, Account and Other menus (21 pages)

#### Config (7 pages)

| Page | What it shows | Status |
|---|---|---|
| ADR | Menu link to an admin list file. | Server error, HTTP 404. Broken menu link. |
| Computer Registration | Machines allowed to use the ERP. Columns: App Key, Computer Name, OS, Company Code, Created Date, Registration Date, Login User, Status (ACTIVE or NEW), Registered By, a Deny button. About 233 rows. New machines show a Register button for an admin. | Opened, readable. Access is limited to approved computers. |
| Payment Terms List | Payment terms master. Columns: Payment Term ID, Payment Term (long free text such as advance percentage, balance against proforma, PDC days), Days, Status. About 70 rows. NEW + available. | Opened, readable |
| Email Type Master | Email templates for bulk mailers. Columns: ID, Template, Subject, Status, Entry By. 12 rows (exhibition thank-you, festival greetings, product news, Party Outstanding reminder). | Opened, readable |
| Change Password | Small form with old password, new password and confirm password, and an OK button. | Opened. Nothing was entered. |
| Role Master | Role definitions. | No rights message |
| User Master | User list as a reporting tree. Columns: User Name, Role Name, Mobile, Email, Report To, Status (Active). About 35 users. Roles seen: Design and Development, Design Junior, Production and Purchase, Activity and Utility, Management, Admin, Stores and Inventory Control, Regional Sales, Marketing, Advanced Customer Support, Production, Logistics, Administration and Finance, Premium Customer Support, Customer Support. | Opened, readable. Names, phone numbers and emails are not copied here. |

#### Utility (5 pages)

All five are list pages with NEW + and are empty for the default dates (travel and expense helpers): Cash Voucher (VC No, VC Date, On Ac, User, Remarks, Total Amount), Events (Event No, Intimate date, Event, Location, Status, Event User), Petrol Bill Entry (Start Date, Petrol No, Branch, Invoice By, End Date, Remarks, KMS, Amount, Status, Entry By), T.A. Bill Entry (TA Bill No, TA Bill Type, Travelled By, Travel Date, End Date, Branch, Days, Currency, Advance, Total Expense, Balance, Paid, Auth By, Entry By) and Tour Advance (Advance No, On Ac, Branch, Tour By, From Date, Days, Total Amount, Auth By). These are staff expense workflows: advance, bill, settlement.

#### Account (6 pages in this login)

| Page | What it shows | Status |
|---|---|---|
| Currency Master | INR, EURO, USD, RMB, AED, SHILLING with a conversion factor, country, update date. 6 rows. | Opened, readable |
| Ledger Master (Admin) | Accounting ledger master, about 10,700 rows grouped by account group (Vehicles, VAT and CST, Sundry Debtors and others). Buttons: New, Group, NEW BY GSTIN, GSTIN LIST. Columns: Ledger Name, Group, Industry, City, District, State, Country, Mobile, Email, PAN, GST No, GST Nature, Payment Terms, Vendor Type, Grade, Marketing user, Entry By, Status. Old VAT and CST ledgers remain from earlier years. | Opened, readable |
| Ledger Master (Customer) | Same ledger master filtered to customers, about 8,270 rows. Groups include Sundry Debtors Others and Sundry Debtors for Export. Shows GST Nature (URP, Unregistered, Regular, Composition) and region. | Opened, readable |
| Ledger Master (Transporters) | Transporter ledgers. | No rights message |
| Ledger View | Ledger List with opening balance, debit, credit and closing balance, grouped by Group. | Opened, empty for default dates |
| Form Receivable | Statutory form receivable report. | Opened, blank grey page |

#### Other (3 pages)

Help File: 404, file not found. Menu List: the full menu tree of the login (used earlier to list the 98 pages). Calculator: a floating calculator window over the page.

#### Observations

A ledger exists for each customer and vendor (the party master and the ledger master carry the same people, 9,200 parties against 8,270 customer ledgers). The new ERP should create the ledger automatically from the party, with the account group chosen by party type.

NEW BY GSTIN suggests ledgers can be created by looking up a GSTIN. Copy this idea.

Computer Registration is an extra security layer. Consider device approval as an option for the new ERP.

User Master is a reporting tree with roles. Role Master is hidden here, so the role-to-menu rights design is unconfirmed.

Payment Terms are free text with a day count. A structured version (advance %, balance %, trigger event, days) would feed the invoice clearance rule from the earlier decisions.


# Additional findings (clone blueprint passes 2 and 3)

### 14. Screen review (second pass)

This login opens about 20 screens fully; Production, Inquiry, Vendor Quotation and Service Request answer "no rights for this report". I did not try to get around that. Production specs below are inferred from the fields that link to it, and need an admin-level login or a vendor demo to confirm.

| Screen | Access | List columns / form fields seen |
|---|---|---|
| Item Master (Stores) | Open | ItemID, PartCode, ItemName, ShortName, ItemType (Item/Component), ItemGroup, Category, Source (Mfg Inhouse / Mfg Outsource / Bought Out), UOM, Stock type, Qty, Blocked, Actual, Min, Max, Re-order, three Locations, Status, Remarks, Attachment. About 37,900 items |
| Supplier Master | Open | PartyID, Name, Category (Vendor), Group (Sundry Creditors), Industry, Region, Type (Supplier), Marketing user, counts of Invoices, Quotes, Orders and POs, Status. About 910 parties. One party table serves customers and vendors |
| Requisition | Open | Form: Requisition No, Date, Branch, Godown, Dept, Required Date, Prod Order No, Order No, MFG JobCard No; buttons Issue and Indent; lines with Item, Part Code, Qty, UOM, Stock Qty, Issued Qty, Required Date, Cost Center, Reason, Locations 1-3; Status, Entry By, Auth By |
| Indent List | Open | No, Date, Dept, Branch, On Account, Prod Order No, Order No, Machine Details, Total Qty, Total Amount, Entry By, Auth By, Status |
| Purchase Order (and PO Pending Authorization) | Open | PO No, Date, Type, Vendor, Remarks, Ref No, Total, Req Date, OC No and Date, Order No, Machine, GRN Date (colour coded), QC Type, Entry By, Auth By, Status. Cancelled rows show red |
| Goods Receipt Note | Open | Form: Number, Date, Voucher Type, Branch, Vendor, Currency, Ref No and Date, Transporter, Gate Entry No, Gate Pass No, Driver, Vehicle, LR No and Date, Godown, Department, Challan No, Royalty Pass No, PO No, GAM No; lines with Item, Part Code, Location, Stock Type (Fresh), Package Nos, Package Qty, Received Qty, Rejected Qty, Pending Qty, UOM, Rate, Amount, PO No, Gate Pass No, Invoice No. Buttons: Pending PO Items, Pending Gatepass, Rejection Memo, G.A.M. Starts as status Created (C) |
| QC Inward | Open | Date, GAM No, Godown, GRN No, Party, Ref No, Total Qty, Rejected Qty, QC Qty |
| Issue Entry | Open | Issue No, Date, Branch, Godown, Issue To, Issue By, Status |
| Manufacturing JobCard | Open | JobCard No, Date, Type (in-house job card), Prod Order, Parent Prod Order, Order No, Machine, Item, Part Code, BOM, UOM, Qty, Completed Qty, Total Rate, Total Amount, Status |
| Repair JobCard | Open | Job No, Branch, Type (chargeable), Party, GRN No, Remarks, Is-repaired flag, Charges, Test By, Repair By, Auth By, Status |
| GatePass (RGP and NGP) | Open | Number, Branch, Voucher (Returnable or Non-Returnable), Vendor, Item, HSN Code, Qty, UOM, Entry By, Auth By, Status |
| Visit Entry | Open | Date, Report No, Visit Type (Sales, Service, Conference, Travelling, Vendor inspection, Others), Party, Contact, Product details, Visit By, Status |
| Order In Hand Report | Open | Order No, Date, Region, Party, Order Type (standard, customer, spares), Item Group, Qty, Sub Total, Total, Confirmed and Invoiced amounts, Pending amount, Delivery date, Drop remarks, Status, Marketing user |
| Invoice Entry (sales) | Open | Date, Type, Invoice No, Month, Party, City, Order No, Region, Industry, Category, Salesman |
| Dispatch Challan | Open | Challan ID and No, Type, Invoice No, Godown, Party, Address, Delivery No, Total Qty, Status |
| Cash Voucher | Open | Voucher No, Date, On Account, User, Remarks, Total |
| Godown Master | Open | Godown ID, Name, Branch, Address, Certificate, User, Status. One godown per branch here |
| Stock Reports hub | Open | Date range, branch and stock type pickers; five reports (valuation summary and detail, age summary and detail, non-moving), each as PDF or Excel |
| Material Shortage List | Open, empty | Part Code, Item, Category, Type, Group, Min Qty, Stock, Pending Order, Shortage, Pending PO, New PO Qty |
| Bills of Material, Production Entry, Prod Schedule, Inquiry, Vendor Quotation, Service Request | No rights | Not seen |

#### What the screens tell us about the design

Order No leads to Prod Order, then Manufacturing JobCard, Requisition, Indent, PO, GRN, QC, Issue. Every transaction carries Order No and Prod Order No where relevant, which is how order-wise costing and pending reports work. Copy this idea.

Created (C), Active, Authorised (A), Close, Cancelled. Keep them as one enum with allowed transitions.

, , , , , . All use prefix, sequence and financial year, in varying order.

GRN, then GAM (goods acceptance memo), then QC Inward with rejected quantity. Rejection Memo and Gate Pass hang off the GRN.

and source type (made in-house, made by outsourcing, bought out), which drives planning.

: filters, group-by, summary, export. Build it once.

exists per screen as a pop-up with step-by-step text. Plan your own help system.
### 18. Additional screen findings (third pass)

This pass opened the blank entry forms and the screens skipped before. Screens that answered "no rights" are listed at the end. Only layouts and configuration were noted, no business records.

#### Entry forms

| Form | Fields and behaviour |
|---|---|
| Item Indent | Indent No, Date, On Account, Branch, Department, Prod Order No, Order No, Machine Details. Lines: Item, Part Code, UOM, Required Date, Qty, Stock Qty, Min/Max/Batch, Remarks, Requisition No. Button: Requisition Items pulls open requisition lines in. Status starts as Created (C) |
| Issue Entry | Number, Date, Branch, Voucher Type (Issue for Production), Godown, Issue To, Department, Currency, Production No, Order No, MFG JobCard No, Invoice No, ID Numbers (serials). Lines: Item, UOM, Part Code, Requested Qty, Stock Qty, Qty, Stock Type (Fresh), Remarks, Return. Button: Pending Requisition |
| QC Inward (goods acceptance memo) | GAM No, Date, Branch, On Account, GRN No, Party, Godown. Tabs: Item Details and Serial No. List. Lines: Item, Part Code, Stock Type, Qty, Rejected Qty with a reason pick-list, GRN Qty, Location. Footer: Ref No and Date, Rejected Qty, Total Qty, Remarks, QC By, Auth By, Status. Toolbar: New, Save, Delete, Print, Auth, Un-Auth |
| Manufacturing JobCard | JobCard No, Date, Branch, On Account, Godown, Type, Prod Order, Parent Prod Order, Item, UOM, BOM No with a Get Item button, Order No, Qty, Completed Qty, Machine. Buttons: New Requisition, Requisition, Issue, Produce Item, Issue Return All. Material lines: Item, Part Code, UOM, Qty, Required Qty, Issued Qty, Cost Rate, Cost Amount. Process lines: Process, Start Time, End Time, Hours, Minutes, Cost, Amount. Totals for material, process and overall rate and amount, plus Production Return |
| Repairing Job Card | Job No, Date, Voucher Type, Ref No and Date, GRN No, Party, Address, Invoice No, Product Remarks, Physical Condition, Missing Parts, Fault, Is Repairable, Charges, Test Report, Special Remarks, Conclusion, Repaired By and date, Tested By and date, FR Auth By, Auth By, Status |
| Gate pass | The NEW button offers two choices: Returnable and Non-Returnable. Returnable passes track return of goods sent out for job work |
| Dispatch Challan | Challan No, Invoice No, Party, Address, Date, Challan Type (Ex Challan), Ref No and Date, On Account, Branch, Godown. Tabs: Item Details and Serial No. List. Lines: Description, Item, Qty, UOM, Rate, Amount, Returnable flag. Footer: Remarks, Entry By, Auth By, Status, Total Qty |
| Visit Report | Report No, Date, On Account, Branch, Party, Visit Type, Contact Person, Address, Intro Remarks. Three grids: visiting team, products discussed (each with a Quotation Required flag and quotation link, and a Service Required flag and service request link), and other heads. Conclusion, Visit By, Status. Button: Visit Excel |

#### Voucher type master (Stores Voucher)

A configuration table decides what each voucher does to stock. Columns: Type ID, Type, Transaction Name, Prefix, Stock Effect (+1, 0 or -1), Allow Print, Auto-print on save, Status. Read from a small screenshot, so confirm exact prefixes before relying on them.

| Transaction | Prefix | Stock effect |
|---|---|---|
| Receipt Note (GRN) | GR | Adds |
| Repairing Material inward | R | Adds |
| Return Gatepass (goods back from job work) | GRG | Adds |
| Opening Stock | OS | Adds |
| De-assembly | DAP | Adds |
| Issue Return and Production Return | IR, PR | Adds |
| Issue for Production | ISP | Reduces |
| Returnable Gatepass | JRG | Reduces |
| Non-Returnable Gatepass | GP | Reduces |
| Ex Challan (dispatch) | DC | Reduces |
| Stock JV (adjustment) | AD | Adjusts |
| Repair job card, chargeable or warranty | IUCC, IUCW | None |

Copy this idea: every voucher type is data, with its own number prefix and stock direction, not hard-coded logic.

#### Other masters and lists

Location ID, Godown, Location code, Location Type (bin, rack, pallet, open space and others), Bin flag, a , Parent Location, Status. Locations form a tree, and a rejected-stock location already exists, which supports the QC rejection design in section 17.

about 14,000 contacts with Party ID, Name, Category (OEM, end user, vendor), Group (sundry debtors or creditors), Industry, Region, two address lines, Designation, City, State, Country, Contact Person, Mobile, Email, Marketing User, Status, Website.

grouped by Order Type (several product-line and spares types), with Order No, Date, Party, Region, Customer PO date, Item, a colour-coded  (red when no BOM exists yet), Machine, Prod Order No, Status, Delivery Date and Production Plan Date. Pending orders carry over from earlier financial years.

Order No, a carry-forward number, Date, Customer, Dispatch Remarks, Item, Part Code, Qty, Marketing User. This is the "ready for invoice" list.

Date, Invoice No, Party, Item, Machine, Invoice Total, LR No and date, Way Bill No.

Return No, Date, Issue No, Branch, On Account, Godown, Cost Center, Return From, Total Qty, Entry By, Status.

Open ID, Open No, Branch, On Account, Total Qty, Entry By, Auth By, Status.

Category, Item, Part Code, Group, Type, Source, Opening, In, Out and Closing Qty for a date range.

Daily Diary lists Date, Work Location, Activity Type, Party, Contact, Activity and Next Date. Minutes of Meeting lists Date, Members, Subject, Details, Conclusion and Action By.

T.A. Bill has bill type, traveller, dates, days, currency, advance, total expense, balance and paid. Tour Advance has advance no, tour by, from date, days and amount. Both run on an April to March year.

a legacy excise register whose latest entries are from 2021, so it is effectively retired. Do not build it.

#### Screens that answered "no rights"

Bills of Material, Production Entry, Prod Schedule, Inquiry, Vendor Quotation Entry, Service Request, Pending Order Item List, Item Category, Item Group Master List, Item Type Master, Unit of Measurement, Vendor Price (Purchase).

#### What this changes in the design

Add a  with prefix and stock effect, as the core of the stock ledger.

Treat  with a rejected-stock flag.

A  carries both material and process cost lines, with start and end times, so order costing includes labour and machine time.

can spawn a quotation or a service request, which links sales activity to later documents.

attach to QC, issue and dispatch challan, so the product needs a serial-number register.

The  needs a BOM status indicator, so Design can see which orders still lack a BOM.


## Item master notes

Item types: Item or Component. Source: Mfg Inhouse, Mfg Outsource, Bought Out (drives planning). Stock fields: quantity, blocked, actual, min, max, re-order level, three locations. One party table serves customers and vendors (category, group, industry, region, marketing user). Part codes sometimes look like group, type, year and serial; confirm the naming rule with Design.
