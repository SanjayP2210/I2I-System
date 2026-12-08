# 12 Accounts screen reference (legacy, field level)

# legacy ERP - Accounts Screen Reference (every page reviewed)

2026-12-07 · Sanjay

## 1. Pages reviewed

This reference records what each Accountant page shows: layout, list columns, form fields and buttons. It was read with the Accountant login on 7 Dec 2026, branch Main Branch, financial year 2627. Forms were opened blank and never saved. No live figures, party names or document numbers are recorded, apart from the number pattern.

| # | Page | Menu path | What was seen |
|---|---|---|---|
| 1 | Account menu page | Account | Card page of all screens in five groups |
| 2 | Voucher Entry (Journal Register) | A/C Transaction | Monthly register with voucher filter |
| 3 | Payment Entry | A/C Transaction | List and blank form |
| 4 | Receipt Entry | A/C Transaction | Blank form |
| 5 | Journal Entry | A/C Transaction | List and blank form (Accounting Transaction) |
| 6 | Purchase Invoice | A/C Transaction | List and blank form (FAS Purchase Entry) |
| 7 | Debit Note | A/C Transaction | List and blank form (FAS Debit Note) |
| 8 | Credit Note | A/C Transaction | Blank form (FAS Credit Note) |
| 9 | Payable Pending | A/C Transaction | Report header and column names; database error |
| 10 | Item Stock Valuation | Stores > Stores Report | No rights message |
| 11 | Ledger Master (Vendor) | A/C Master | Blank form (Business Partner / Party Master) |
| 12 | Opening Balance Entry | A/C Transaction | List with columns |
| 13 | Voucher Type master | A/C Master | List with columns and voucher types |

filter boxes above the columns, a date range, a Group-by selector with a Summary tick, a branch chip, a rows-per-page selector (100), and the buttons NEW +, Refresh, Export. Lists open in a tab inside the workspace; forms open as a modal over the list with Save and a close X.

= read on screen.  = deduced, not shown.

## 2. Account menu page and Voucher Entry register

### 2.1 Account menu page [Seen]

Clicking Account in the sidebar opens a tab named Account. It lists every screen as a card, in five bands.

Table / List view toggle, and Default / Bookmark / Usage view switch.

a star to bookmark it, a coloured round icon with initials, the screen name, sometimes the underlying page path in small text, a list icon at the bottom left (opens the list), and on some cards a second icon: a clock (Profit & Loss A/c, Ledger Group Master) or a plus (Opening Balance Entry, which opens a new entry directly).

| Band | Cards |
|---|---|
| A/C Final Report (2) | Balance Sheet; Profit & Loss A/c |
| A/C Master (13) | Cheque Book Config; Duty Calc 23D; Invoice Companies; Ledger Group Master; Ledger Master (Admin); Ledger Master (Customer); Ledger Master (Transporters); Ledger Master (Vendor); Merge Group; Merge Ledger; Tax Class Master; Tax Master; Voucher Type |
| A/C Reports (12) | Bill Wise Entry Report; Cash / Bank Book (old); Day Book; Group Summary; Ledger Entry With Problems; Ledger Report; Ledger View; Party Outstanding; Sales Register; TDS Section Master; Transaction Count; Vendor Outstanding |
| A/c Statutory Reports (9) | Form Issueable; Form Issueable List; Form Receivable; Form Receivable List; Pur. Details 2000; PUR. VAT RET 201B; Sales Detail 2000; Sales VAT RET 201A; TCS Applicable |
| A/C Transaction (12) | Purchase Invoice; 1) Opening Balance Entry; Cheque Book List; Credit Note; Debit Note; FAS_Menu; Journal Entry; Payable Pending; Payment Entry; Receipt Entry; Stock Valuation Entry; Voucher Entry |

Cards that show a page path: Cheque Book Config, Merge Group, Merge Ledger, Tax Class Master, Tax Master, Voucher Type, Day Book, Sales Register, Transaction Count and Cheque Book List. Several of these use a generic list-report page with a report id, which suggests one report engine serves many cards [Inferred].

### 2.2 Voucher Entry register [Seen]

The Voucher Entry card opens a register titled Journal Register (the Journal voucher type was preselected).

Period, Entries, DR, CR.

New, Search, Print, Export, and a rows selector (100). The New button did not open a form in this session.

Voucher Name (dropdown), Summary (Monthly), Normal / Abstract toggle, From Date 01-Apr-2026 and To Date 31-Mar-2027 (the financial year), and a branch chip.

Period, Entries (count), Dr Amount, Cr Amount, Balance, and a tick box per row.

one per month from April to the current month.

Total, Closing Balance, and a small bar chart of the monthly values.

the register summarises by month and is meant to drill into the entries of a month [Inferred]. Pressing Escape on this page raised a browser alert box that froze the page until it was dismissed, so avoid that key in the new ERP's design.

## 3. Payment Entry and Receipt Entry

Yellow-shaded fields on every form look like required fields [Inferred]. Grey fields are read-only.

### 3.1 Payment Entry, list page [Seen]

Number, Month, Date, Ref No, Voucher Name, Ledger Name, Ledger2, Amount, Entry By, Auth By.

NEW +, Refresh, an Adv tick for advanced filters, Export. Top right: star (bookmark), column chooser, settings gear, close.

From and To date (default: the current month to today), Group by (default Voucher Name), a D / summary-level selector with a Summary tick, branch chip, rows per page (100) and page picker.

Number, Date, Voucher Name, Ledger Name, Ledger2, Amount, Entry By, Auth By.

a highlighted PageTotal row with the amount total.

### 3.2 Payment Entry, form [Seen]

| Section | Field | Notes |
|---|---|---|
| Header | Number | Auto-generated, read-only |
|  | Date | Defaults to today |
|  | Voucher Type | Dropdown, preset to Payment |
|  | Branch Name | Dropdown, defaults to the logged-in branch |
|  | Ref No, Ref Date | Free entry for the external reference |
|  | Currency Code and rate | Dropdown plus rate box (1.0000 for INR) |
|  | Godown | Dropdown, a default store is preselected |
|  | Bank/Cash (Cr) | Ledger lookup with a list icon and a quick-view icon |
|  | Pay Amount | Read-only total of the lines below |
|  | Current Balance | Read-only balance of the chosen bank or cash ledger, shown as Cr or Dr |
| Transaction Details grid | Line number | Auto |
|  | D / C selector | Starts as D for a payment line |
|  | Ledger Name | Lookup of the party or expense ledger |
|  | Current Balance | Read-only balance of that ledger |
|  | DR amount | Amount paid on this line |
|  | Remarks | Per-line note |
|  | X and + buttons | Remove a line, add a line |
| Bank block | Bank Trans Type | Dropdown (cheque, transfer and similar) |
|  | Instrument No, Instrument Date | Instrument No has a calendar icon |
|  | Instrument Cross | Crossing text for a cheque |
|  | Two small read-only numbers | Totals, both 0 on a blank form |
|  | Print Name | Name printed on the cheque |
|  | Bank Name, Bank Date | Bank and clearing date |
| Footer | Remarks | Free text |
|  | Cancel Remarks | Read-only until a voucher is cancelled |
|  | Entry By | Current user, read-only |
|  | Auth By | Filled when authorised, read-only |
|  | Status | Dropdown, starts at Created |

NEW (clear the form), Save, star, help (?), close X.

there is no bill-allocation block, no TDS block and no Checked By field, unlike the Purchase Invoice. How a payment settles a bill is therefore not visible here.

### 3.3 Receipt Entry, form [Seen]

The Receipt form mirrors Payment with the signs reversed.

replaces Bank/Cash (Cr), and  replaces Pay Amount.

The grid line defaults to  with a  amount column, for the customer or income ledger.

Voucher Type is preset to Receipt. Header, bank block and footer fields are the same, with Auth By shown to the left of Entry By.

The Receipt list page was not opened; it is expected to match the Payment list [Inferred].

## 4. Journal Entry

### 4.1 List page [Seen]

Number, Month, Date, RefNo, VoucherName, LedgerName, Ledger2, Amount, Entry By, Auth By, Status.

date range, Group by (default VoucherName), a second grouping dropdown, a D selector with Summary tick, branch chip, rows per page.

Number, Date, RefNo, VoucherName, LedgerName, Ledger2, Remarks, Amount, Entry By, Auth By, Status.

PageTotal row.

Compared with Payment, this list adds Remarks and Status columns.

### 4.2 Form: Accounting Transaction [Seen]

| Section | Field | Notes |
|---|---|---|
| Buttons | Save, Copy | Copy duplicates an existing voucher for repeat entries [Inferred] |
| Header | Number | Auto, read-only |
|  | Date | Defaults to today |
|  | Voucher Type | Dropdown, preset to Journal |
|  | Branch Name | Dropdown |
|  | Ref No, Ref Date | External reference |
|  | Currency Code and rate | Rate 1.0000 |
|  | Godown | Dropdown, optional here |
| Tabs | Ledger | Selected by default; holds the debit and credit lines |
|  | Item Details | Second tab for item-level detail; not opened |
| Ledger tab grid | Line 1 | D selector, Ledger Name lookup, Current Balance, DR amount, Remarks |
|  | Line 2 | C selector, Ledger Name lookup, Current Balance, CR amount, Remarks |
|  | X and + | Remove a line, add a line; the form starts with one D line and one C line |
| Bank block | Bank Trans Type, Instrument No, Instrument Date, Instrument Cross | Used when a journal represents a bank movement |
|  | Two small read-only numbers | Totals |
| Footer | Remarks, Cancel Remarks | Cancel Remarks read-only |
|  | Entry By, Auth By, Status | Status starts at Created |

The form title is Accounting Transaction (not Journal Entry), which shows the same form is shared across several voucher types, driven by the Voucher Type master's App Page value FASTransaction [Inferred].

## 5. Purchase Invoice (FAS Purchase Entry)

### 5.1 List page [Seen]

FAS Purchase Invoice.  NEW +, Refresh, Adv tick, Export (menu), Reports (menu).

Number, FinYear, Month, Date, Voucher, Ref No, Vendor Name, StockLedger, Pay Date, Ref Date, Total Qty, Basic Amount, plus an expander for more.

date range, Group by (default FinYear), second grouping, Summary tick, branch chip, rows per page.

Number, Date, Voucher, Ref No, Vendor Name, StockLedger, Pay Date, Total Qty, Basic Amount, Invoice Total, CInvoiceTotal, Entry By, Update By, Auth By, Grade, Status, a line-count column and an attachment-count column (Att).

grouped under the year, with a year subtotal and a PageTotal row for quantity, basic amount, invoice total and CInvoiceTotal.

{T}/P/2627/nnnn (company, voucher prefix P, financial year, running number).  shows Purchase.  shows the GST ledger class used (local GST in the rows seen).  shows Authorised once approved. Pay Date is the due date for payment.

### 5.2 Form [Seen]

| Field | Notes |
|---|---|
| Number | Auto, read-only |
| Voucher Name | Dropdown of purchase voucher types |
| GSTIN, State Code | Fill from the vendor, read-only |
| Vendor Name | Lookup with a list icon and a quick-view icon |
| Vendor Address, Vendor Address2 | Filled from the vendor; Address2 is four boxes |
| Payment Term | Lookup; sets the due date |
| Ref No, Ref Date | The vendor's own invoice number and date |

| Field | Notes |
|---|---|
| Date | Defaults to today |
| Tax Type | Lookup |
| State Code | Read-only |
| Pay Date | Due date |

| Field | Notes |
|---|---|
| Invoice By | Company dropdown |
| Branch Name | Dropdown |
| Purchase Ledger | Lookup, default ledger for the whole invoice |
| Currency Code and rate | Rate 1.00 |
| GSTIN, State Code | Buyer side, filled from the branch |
| Buyer Name, Buyer Address, Buyer Address2 | Branch address pre-filled |
| Department | Dropdown |
| Godown | Dropdown |
| PO No, PO Date | Header-level purchase order reference |

Each item takes two rows.

| Row | Fields |
|---|---|
| Row 1 | Seq No, Item Name (lookup), Part Code, HSN Code, Qty, UOM, List Rate, Disc (%), Disc Amt, Tax Type, Rate, Amount |
| Row 2 | Purchase Ledger, PO No, GRN No, CGST, SGST, IGST, Extra Amt, Remarks, L ListRate, LRate, LAmount (local-currency rates and amount) |

Buttons under the grid:  (pull received lines in),  (add item),  (remove item).

| Panel | Columns and buttons |
|---|---|
| Other Expenses | Seq No, Ledger Name (lookup), Title, Amount; + and X |
| Bill Allocation | Ref Type (New Ref by default), Agst Ref No, Amount, CD (C or D); buttons Agst Ref..., + and X |
| Invoice Tax / Discount Details | Title, Tax Per (%), Amount; Calc button |

| Field | Notes |
|---|---|
| Other Exp Head, Total Other Exp | Charges summary |
| Total Qty, Total Amount | Item totals |
| C Invoice Total, Invoice Total | Invoice totals (C = converted or customs-style total; meaning not confirmed) |
| TDS Section, TDS Ledger (lookups) | Pre-filled when the vendor is TDS applicable [Inferred] |
| TDS Per (%), TDS Amount | Rate and deduction |
| On Basic Amt | Tick, on by default: TDS on basic amount |

| Field | Notes |
|---|---|
| Remarks, Close Remarks | Free text; close remarks for closing the bill |
| Checked By, Check Date | Second step of control |
| Auth By, Auth Date | Final approval |
| Handle By | Lookup of the person handling the bill |
| Entry By, Update By | Users who created and last changed it |
| Status | Dropdown, starts at Created |
| Journal No | Number of the accounting journal produced on save |

## 6. Debit Note and Credit Note

### 6.1 Debit Note, list page [Seen]

Debit Note Entry.  NEW +, Refresh, Adv tick, Export.

Number, MONTH, Date, RefNo, VoucherName, Grade, LedgerName, Ledger2, Amount, IRN, Mkt By, Entry By.

Number, Date, RefNo, VoucherName, LedgerName, Ledger2, Amount, Remarks, Mkt By, Entry By, Auth By, eInvAckNo, Status.

date range, Group by VoucherName, second grouping, Summary tick, branch chip. Footer: PageTotal.

The IRN filter and eInvAckNo column show that e-invoice acknowledgement is stored against each note.

### 6.2 Debit Note, form (FAS Debit Note) [Seen]

| Section | Field | Notes |
|---|---|---|
| Buttons | Save, E-Note | E-Note generates the e-invoice for the note |
| Header | Number, Date | Number auto; date defaults to today |
|  | Invoice By, Branch Name | Company and branch dropdowns |
|  | Voucher Name | Dropdown, preset to Debit Note |
|  | Tax Type | Lookup |
|  | IncomeEx Ledger | Lookup of the income or expense ledger the note posts to |
|  | Currency Code and rate | Rate 1.00 |
| Party | Ledger Name | Lookup of the account debited |
|  | Ledger Address, GSTIN, State Code | Filled from the ledger |
|  | Party Name, Party Address, GSTIN, State Code | The other party on the document |
|  | Ref No, Ref Date, Job Site | References |
| E Invoice and E Way Bill Details | Collapsible panel | Shows ElnvoiceNo and EWayBillNo, each "Not Generated" until created |
| Invoice Items grid, row 1 | Seq No, Item Name (lookup), Part Code, HSN Code, PM (dropdown), Tax Type (dropdown), Qty, UOM, Rate, Amount | PM is a purchase-or-material mode selector; exact meaning not confirmed |
| Invoice Items grid, row 2 | Item Ledger (lookup), Remarks, Stock Type (dropdown), GAM No | Stock Type decides whether stock moves [Inferred] |
| Bill Allocation | Ref Type, Agst Ref No, Amount, CD; button Agst Ref... | Links the note to the original bill |
| Tax / Discount Details | Title, Tax Per (%), Amount; Calc button | Tax lines |
| Totals | Marine Insurance, Total Qty, Total Amount, C Invoice Total, DR Invoice Total |  |
| Approval block | Remarks, Closing Remarks | Free text |
|  | Checked By, Check Date, Auth By, Auth Date | Control steps |
|  | Mkt By (lookup), Entry By, Update By, Status | Status starts at Created |
| More Details | Collapsible panel | Not opened |

### 6.3 Credit Note, form (FAS Credit Note) [Seen]

The Credit Note form was opened at the top only. It matches the Debit Note form with these differences.

Voucher Name is preset to CreditNote.

Only a Save button shows; there is no E-Note button, and the e-way panel shows only EWayBillNo, "Not Generated".

The item grid is titled Item Details instead of Invoice Items, with the same columns (Part Code, HSN Code, PM, Tax Type, Qty, UOM, Rate, Amount, Item Ledger, Remarks).

Bill Allocation (Agst Ref...) and Tax / Discount Details panels are present.

The lower approval block and the Credit Note list page were not opened; they are expected to match the Debit Note [Inferred].

## 7. Payable Pending report and screens with no access

### 7.1 Payable Pending [Seen]

The report opens as a register page titled Payable Pending Report, with the same toolbar as the Voucher Entry register: New, Search, Print, Export, rows selector (100).

Pur.No, Date, Branch, Voucher, LedgerName, Group, PaymentTerm, RefNo, Inv.Total, Paid.Amt, Pend.Amt, DueDate, Due.Amt, DueDay, MktPerson.

a red error banner read "Invalid object name 'ViewPaymentPending'" and no rows loaded. The report's database view is missing or unavailable in this system, so the payable-ageing view could not be checked.

the report reads from purchase bills (Pur.No), shows what was paid and what is pending, and measures days against the due date. It is the right place for payment planning, if the view is restored.

### 7.2 Item Stock Valuation [Seen, no access]

Searching for Stock Valuation matched Stores > Stores Report > Item Stock Valuation. It opened a tab with the message that the user has no rights to this report and should contact the admin. The Account menu card called Stock Valuation Entry was not opened.

### 7.3 Pages not opened

| Page | Why |
|---|---|
| Stock Valuation Entry (Account) | Not reached; search matched a Stores report first |
| Cheque Book List, Cheque Book Config | Not opened |
| Tax Master, Tax Class Master, TDS Section Master | Not opened |
| Ledger Group Master, Merge Group, Merge Ledger, Ledger Master (Admin, Customer, Transporters) | Not opened |
| Day Book, Ledger Report, Ledger View, Group Summary, Cash / Bank Book (old), Bill Wise Entry Report, Party Outstanding, Vendor Outstanding, Sales Register, Transaction Count, Ledger Entry With Problems | Report cards listed only |
| Statutory reports (Form Issueable and Receivable, Pur. Details 2000, Sales Detail 2000, VAT returns, TCS Applicable) | Cards listed only |
| Balance Sheet, Profit & Loss A/c | Cards listed only |
| FAS_Menu, Invoice Companies, Duty Calc 23D | Cards listed only |
| Receipt Entry and Credit Note lists, Voucher Entry New button | Form seen, list not opened, or button gave no form |

## 8. Masters: Ledger Master (Vendor), Voucher Type, Opening Balance

### 8.1 Ledger Master (Vendor): Business Partner / Party Master [Seen]

The card opens a list of vendors behind a form. The form header has  and  (opens that party's ledger) buttons.

| Section | Fields |
|---|---|
| Identity | Ledger Name, Ledger Code, Grade (read-only), Alias, Print Name, Industry Type, Region, Category, Group Name (lookup), GST Nature (lookup), Maintain Billwise tick |
| Branch grid | One row per company branch (factory and each regional or project office), each with an Active tick and an X button; a + button adds a row |
| Contact | Address, City, District, State (read-only), Country (India), Pin Code, Distance, Contact Person, Designation, Mobile, WhatsApp Number, Email, Web Site, Phone |
| Bank Details | Bank Name, Bank Ac, Bank Ac No, IFS Code, SWIFT Code |
| GST Details | GST No with a GST Search button, GST Date, GST State Code, GST Per, GST Sup Type, Is RCM tick, Ineligible ITC tick, Commisione Rate, Division, Range, PAN NO, TAN NO |
| MSME Details | MSME No, MSME Date, MSME Type |
| TDS Details | TDS Applicable tick, TDS Section (lookup), TDS Per (%) |
| Old Tax Details | TIN No, TIN Date, CST, CST Date, SSI NO, Service Tax No, ECC No (legacy taxes) |
| Marketing Details | Payment Term (lookup), Mkt By (lookup), Credit Limit |
| Footer | Remarks, Entry By, Entry Date, Status (Active) |

Group Name decides where the ledger sits in the Balance Sheet (for example Sundry Creditors). Maintain Billwise switches on bill-by-bill tracking for the party [Inferred].

### 8.2 Voucher Type master [Seen]

ID, Type, Voucher Name, Voucher Type, Short Name, Prefix, RestartNo, App Page, Entry By, Status.  NEW +, Refresh, Adv.

ID, Voucher Name, Voucher Type, Short Name, Prefix, RestartNo, App Page, Entry By, Status. It has 54 rows; the first 29 were read.

| Voucher Name | Prefix | App Page | Status |
|---|---|---|---|
| Opening Balance | OB | none | Active |
| Sales | S | FasSales | Active |
| Purchase | P | FASPurchase | Active |
| CreditNote | C | none | Active |
| Debit Note | D | FASDebitNote | Active |
| Journal | J | FASTransaction | Active |
| Payment | P | FASPayment | Active |
| Receipt | R | none | Active |
| Purchase Return | PR | none | Active |
| Sales Return | SR | none | Active |
| Contra | Co | none | Active |
| Branch Transfer | BTS | none | Inactive |
| Journal Pur | JVP | FASPurchase | Active |
| InterStateSales | IS | none | Inactive |
| Credit Note PI and Debit Note (item forms) | CP, S | FASPurchase, FASDebitNote | Inactive |
| Issue | IS | StoresIssue | Inactive |
| Issue Return 2 | {T}/ISR | StoresIssueReturn | Active |
| Production | PRO | none | Inactive |
| GatePass | REGP | none | Inactive |
| Challan | DC | none | Active |
| Opening Stock | OS | none | Active |
| GRN | GR | none | Inactive |
| Adjustment | RSAD | StoresAdjustment | Active |
| Sales Commercial, Business Support Service, Sales Export, Repair and Service, GST Sales | S, REGS, REGEX, S, REG | FasSales on three of them | Active |
| Excise Purchase | PI | none | Active |

Things worth noting for the new ERP: every row is created by Admin; the same short prefix (P, S) is shared by several types, so the real document number is built from company and year as well ({T}/P/2627/nnnn); Purchase Return carries the base type Sales and Sales Return carries Purchase, which looks like a deliberate mapping for stock direction [Inferred]. This table was read from a small screenshot, so confirm exact prefixes with the Accountant.

### 8.3 Opening Balance Entry [Seen]

Opening Balance Entry.  NEW +, Refresh, Adv tick. The menu card also carries a + icon.

Month, Date, Branch, Group Name, LedgerName, Dr, Cr.

Group by (default Month), a summary-level selector, Summary tick, branch chip, rows per page and page picker; the list held about 430 rows.

Date, Branch, Group Name, LedgerName, Dr, Cr.

grouped under a month header; the opening date in these rows is 31 March of the system's first year of use, not of the latest year.

Sundry Debtors, Sundry Creditor, Sundry Creditors for Goods, Sundry Creditors - Expences, Provisions, Plant & Machinery, Office Equipments, Deposits (Asset), Advance Income Tax & TDS Receivable.
