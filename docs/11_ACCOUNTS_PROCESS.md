# 11 Accounts process

How accounting works in the legacy system (read with the Accountant login) and what the new ERP does with it. Items marked [Inferred] were deduced, not seen. All figures in worked examples are invented.

## How accounts connects to the rest of the ERP

| From | Accounts screen | What carries over |
|---|---|---|
| Store: GRN (QC accepted) | Purchase Invoice, via the GRN button | PO No, GRN No, items, quantity per line [Seen] |
| Purchase: PO payment terms | Purchase Invoice: Payment Term and Pay Date | Due date for the payable [Seen] |
| Vendor / Customer master | Ledger Master | GSTIN, TDS, MSME, credit limit, payment term [Seen] |
| Purchase Invoice | Payment Entry | Posted to the vendor ledger; the Payment form shows no bill-matching block, so how it settles a bill needs confirming [Seen] |
| Dispatch / Sales Invoice | Receipt Entry, Debit Note, Credit Note | Bill reference, e-invoice and e-way bill numbers [Seen on notes] |
| Any voucher | Day Book, Ledger Report, Balance Sheet, P&L | Posted debit and credit lines [Seen as menu items] |

Entry By, then Checked By with a check date, then Auth By with an auth date. Status moves from Created to Authorised (also Close and Cancelled with a Cancel Remarks box). [Seen on Purchase Invoice and Debit Note; Payment, Receipt and Journal show Entry By, Auth By and Status only.]

## Account menu map

## 2. Account menu map

The Account menu holds 48 screens in five groups. Screens marked * are the ones this guide walks through.

| Group | Screens | Purpose |
|---|---|---|
| A/C Transaction | Purchase Invoice*, Payment Entry*, Receipt Entry*, Journal Entry*, Debit Note*, Credit Note*, Opening Balance Entry*, Voucher Entry (register), Payable Pending*, Cheque Book List, Stock Valuation Entry, FAS_Menu | Daily posting of bills, money in and out, adjustments |
| A/C Master | Ledger Group Master, Ledger Master (Admin / Customer / Vendor / Transporters), Tax Master, Tax Class Master, Cheque Book Config, Invoice Companies, Duty Calc 23D, Merge Group, Merge Ledger | Chart of accounts and posting rules |
| A/C Reports | Day Book, Ledger Report, Ledger View, Group Summary, Bill Wise Entry Report, Party Outstanding, Vendor Outstanding, Cash / Bank Book (old), Sales Register, Transaction Count, TDS Section Master, Ledger Entry With Problems | Daily checks and outstanding follow-up |
| A/c Statutory Reports | Form Issueable, Form Receivable (and lists), Pur. Details 2000, Sales Detail 2000, PUR. VAT RET 201B, Sales VAT RET 201A, TCS Applicable | Statutory and tax returns support |
| A/C Final Report | Balance Sheet, Profit & Loss A/c | Period-end statements |

This master drives every posting screen. It has 54 rows with these columns: ID, Voucher Name, Voucher Type, Short Name, Prefix, RestartNo, App Page, Entry By, Status. Active types include Sales, Purchase, CreditNote, Debit Note, Journal, Payment, Receipt, Purchase Return, Sales Return, Contra, Journal Pur, Sales Export, GST Sales, Repair and Service, Business Support Service, Adjustment and Challan. Stores types (GRN, Issue, Production) sit in the same master and are mostly marked inactive here. The App Page column ties a voucher type to its screen (for example FASPurchase, FASPayment, FASDebitNote, FASTransaction, FasSales).

Stock Valuation Entry (the search matched a Stores report with no rights), Cheque Book List, Tax Master, and the statutory returns. Payable Pending opens but shows a database error banner ("Invalid object name") instead of data.

## Workflows, screen by screen

## 3. Workflows, screen by screen

Each workflow lists the screen, what the user does, the information on the form, the document created and the next step.

### 3.1 Book a vendor bill (Purchase Invoice)

| Step | Screen | User action | Information on the form | Document | Next step |
|---|---|---|---|---|---|
| 1 | A/C Transaction > Purchase Invoice (list) | Filter by date and vendor, check the bill is not already booked, click NEW + | List columns: Number, FinYear, Month, Date, Voucher, Ref No, Vendor Name, StockLedger, Pay Date, Ref Date, Total Qty, Basic Amount, Invoice Total, Entry By, Update By, Auth By, Status [Seen] | None yet | Opens FAS Purchase Entry |
| 2 | FAS Purchase Entry, header | Pick Voucher Name, Tax Type, Purchase Ledger, vendor, Payment Term and Pay Date, enter the vendor's Ref No and Ref Date | Vendor GSTIN and State Code and Buyer GSTIN fill in; also Invoice By, Department, Godown, PO No, PO Date, Currency [Seen] | None yet | Item lines |
| 3 | FAS Purchase Entry, item grid | Click GRN to pull received lines, or type lines | Per line: Item, Part Code, HSN, Qty, UOM, List Rate, Disc %, Tax Type, Rate, Amount, Purchase Ledger, PO No, GRN No, CGST, SGST, IGST [Seen] | None yet | Charges and bill reference |
| 4 | Other Expenses, Bill Allocation, Invoice Tax / Discount | Add freight or other charges against a ledger; set the reference as New Ref; use Calc for tax and discount | Bill Allocation columns: Ref Type, Agst Ref No, Amount, CD (Dr/Cr) [Seen] | None yet | TDS block |
| 5 | TDS block | Choose TDS Section and Ledger, rate, tick On Basic Amt if tax is on the basic amount | TDS Section, TDS Ledger, TDS Per (%), TDS Amount, Total Qty, Total Amount, C Invoice Total, Invoice Total [Seen] | None yet | Save |
| 6 | Save, check and authorise | Save as Created; Checked By stamps a check date; a second user authorises | Entry By, Update By, Checked By, Check Date, Auth By, Auth Date, Handle By, Status, Journal No [Seen] | Purchase Invoice number (pattern {T}/P/2627/nnnn) and an accounting journal (Journal No field) | Vendor payable appears for payment |

Final result: the vendor's payable increases by the invoice total, purchase, GST input and TDS ledgers are posted, and the bill carries a due date from Payment Term. Posting rules are inferred from the Journal No field and the ledger columns [Inferred].

### 3.2 Pay a vendor (Payment Entry)

| Step | Screen | User action | Information on the form | Document | Next step |
|---|---|---|---|---|---|
| 1 | Payable Pending report | Check bills by due date | Columns: Pur.No, Date, Branch, Voucher, LedgerName, Group, PaymentTerm, RefNo, Inv.Total, Paid.Amt, Pend.Amt, DueDate, Due.Amt, DueDay, MktPerson. It showed a database error in this session [Seen] | None | Decide payments |
| 2 | Payment Entry (list) | Click NEW + | List columns: Number, Month, Date, Ref No, Voucher Name, Ledger Name, Ledger2, Amount, Entry By, Auth By [Seen] | None yet | Opens the form |
| 3 | Payment Entry form | Pick Bank/Cash (Cr) ledger; add a line with D, the vendor ledger and amount; set Bank Trans Type, Instrument No and Date, Instrument Cross, Bank Name, Print Name | Also Ref No and Date, Currency and rate, Godown, Branch, Pay Amount, Current Balance of both ledgers, Remarks, Cancel Remarks [Seen] | None yet | Save |
| 4 | Save and authorise | Save as Created; an authoriser approves | Entry By, Auth By, Status [Seen] | Payment voucher (prefix P in the Voucher Type master) | Print cheque or advice [Inferred] |

Final result: bank or cash is credited and the vendor ledger is debited. Because the form has no bill-matching block, settlement against a specific invoice is unconfirmed.

### 3.3 Reject at QC and recover from the vendor (Debit Note)

| Step | Screen | User action | Information on the form | Document | Next step |
|---|---|---|---|---|---|
| 1 | Store: QC rejection memo | Store records the rejection | Rejected quantity per GRN line (see the Store guide) | Rejection memo | Accounts is told which GRN line was rejected [Inferred] |
| 2 | A/C Transaction > Debit Note (list) | Click NEW + | List columns: Number, Month, Date, RefNo, VoucherName, Grade, LedgerName, Ledger2, Amount, IRN, Mkt By, Entry By, Auth By, eInvAckNo, Status [Seen] | None yet | Opens FAS Debit Note |
| 3 | FAS Debit Note form | Voucher Name Debit Note; pick Tax Type, IncomeEx Ledger, the vendor as Ledger Name; add items with Part Code, HSN, PM, Tax Type, Qty, UOM, Rate and Stock Type | GSTIN and State of both parties; Ref No and Date; Job Site; Bill Allocation using Agst Ref against the original bill; Tax / Discount details; DR Invoice Total [Seen] | None yet | E-Note and save |
| 4 | E-Note button | Generate the e-invoice number if the note needs one | ElnvoiceNo and EWayBillNo show "Not Generated" until created [Seen] | E-invoice IRN | Check and authorise |
| 5 | Check and authorise | Checked By, then Auth By | Checked By, Check Date, Auth By, Auth Date, Closing Remarks, Status [Seen] | Debit Note (prefix D) | Reduces what is payable to the vendor |

Final result: the payable for the rejected billed quantity falls by the note value, matching the rule that the supplier is paid for accepted quantity only. Whether the note moves stock out is controlled by the Stock Type column [Inferred].

### 3.4 Collect from a customer (Receipt Entry)

| Step | Screen | User action | Information on the form | Document | Next step |
|---|---|---|---|---|---|
| 1 | Party Outstanding / Bill Wise Entry Report | Find what each customer owes and the age | Report names [Seen]; columns not opened | None | Follow up with Sales or the customer |
| 2 | Receipt Entry (list), then NEW + | Open the receipt form | Same list pattern as Payment [Seen] | None yet | Form |
| 3 | Receipt Entry form | Pick Bank/Cash (Dr); add a line with C, the customer ledger and amount; enter instrument details | Rec Amount, Current Balance, Ref No, Currency, Godown, Branch, instrument fields [Seen] | None yet | Save |
| 4 | Save and authorise | Entry By and Auth By | Status Created, then Authorised [Seen] | Receipt voucher | Dispatch clearance can read the customer balance [Inferred] |

Final result: bank or cash is debited and the customer's balance falls. The payment-clearance hard stop on invoices (Admin override only) depends on this receipt being posted.

### 3.5 Customer credit or debit note

| Step | Screen | User action | Information on the form | Document | Next step |
|---|---|---|---|---|---|
| 1 | Credit Note (list), NEW + | Open FAS Credit Note | Same form as Debit Note with Voucher Name CreditNote [Seen] | None yet | Fill |
| 2 | FAS Credit Note form | Pick the party, items, tax, bill reference (Agst Ref) | Item lines with HSN, PM, Stock Type, Qty, Rate; GSTIN of both sides; EWayBillNo status [Seen] | Credit Note (prefix C) | Check and authorise |

Final result: the party's balance is adjusted against the referenced bill.

### 3.6 Adjustments (Journal Entry)

| Step | Screen | User action | Information on the form | Document | Next step |
|---|---|---|---|---|---|
| 1 | Journal Entry (list), NEW + | Opens Accounting Transaction form with Voucher Type Journal | List columns: Number, Date, RefNo, VoucherName, LedgerName, Ledger2, Remarks, Amount, Entry By, Auth By, Status [Seen] | None yet | Lines |
| 2 | Ledger tab | Enter D and C lines with ledgers and amounts; the form starts with one D and one C line | Current Balance per ledger, line remarks, Currency, Godown, Branch, Copy button [Seen] | Journal voucher (prefix J) | Authorise |
| 3 | Item Details tab | Optional item-level detail for stock-linked journals | Tab exists; not opened [Seen as a tab only] |  |  |

Final result: debits equal credits and the ledgers move. Typical uses are provisions, corrections and non-cash adjustments [Inferred].

### 3.7 Set up a party (Ledger Master)

Ledger Master has separate screens for Admin, Customer, Vendor and Transporters. The vendor form is called Business Partner / Party Master [Seen].

Ledger Name, Ledger Code, Alias, Print Name, Industry Type, Region, Category, Group Name, GST Nature, Maintain Billwise tick, Grade.

a grid of company branches, each with an Active tick.

Address, City, District, State, Country, Pin Code, Distance, Contact Person, Designation, Mobile, WhatsApp, Email, Web Site, Phone.

Bank Name, Bank Ac, IFS Code, SWIFT Code.

GST No with a GST Search button, GST Date, State Code, GST Per, GST Sup Type, Is RCM, Ineligible ITC, Commission Rate, PAN, TAN.

MSME No, Date, Type.

TDS Applicable tick, TDS Section, TDS Per (%).

Payment Term, Mkt By, Credit Limit, Status (Active), Entry By.

TIN, CST, SSI, Service Tax No, ECC (legacy).

### 3.8 Year start (Opening Balance Entry)

The list shows Date, Branch, Group Name, Ledger Name, Dr and Cr, grouped by month, dated 31 March of the system's first year of use. It has NEW + and a Refresh button, and holds about 430 ledger rows [Seen]. Entering opening balances party by party carries closing balances into the new financial year [Inferred].

## Worked example: 100 bearings, 20 rejected at QC

## 4. Worked example: 100 bearings, 20 rejected at QC

All figures are invented for illustration. Intra-state purchase at 18% GST, no TDS. The ledger postings are the standard accounting result [Inferred]; the ERP's own posting rules were not visible to this login.

| Step | Voucher | Debit | Credit | Vendor balance after |
|---|---|---|---|---|
| Store receives 100 and QC accepts 80, rejects 20 | GRN and QC (Store) | none | none | 0 |
| Accountant books the bill for 100 at Rs 500 | Purchase Invoice | Purchase 50,000; CGST input 4,500; SGST input 4,500 | Vendor 59,000 | 59,000 payable |
| Accountant recovers the 20 rejected pieces | Debit Note | Vendor 11,800 | Purchase return 10,000; CGST input 900; SGST input 900 | 47,200 payable |
| Payment on accepted quantity only (80 at Rs 500 plus 18% GST) | Payment Entry | Vendor 47,200 | Bank 47,200 | 0 |

If the buyer reopens the PO for the 20 rejected pieces, the replacement arrives as a fresh GRN and a fresh bill. The Debit Note stays as booked.

A customer invoice of Rs 1,18,000 on 90-day terms stays open in Party Outstanding. When Rs 1,18,000 arrives, Receipt Entry debits Bank and credits the customer, and the balance returns to 0. Because clearance is a hard stop, a dispatch invoice for the next order stays blocked while the earlier bill is overdue, unless Admin overrides it with a reason.

## Rules for the new ERP and points to confirm

## 5. Rules for the new ERP and points to confirm

One voucher-type master decides prefix, restart number, screen and status for every posting document (Purchase, Payment, Receipt, Journal, Debit and Credit Note, Sales variants).

Three-step control on bills and notes: Entry By, Checked By, Auth By, each with a date. Payment, Receipt and Journal show Entry By and Auth By.

Purchase Invoice is built from GRN lines (PO No and GRN No per line), so a bill cannot exceed what Store received and accepted.

Payment Term on the party master fills Pay Date on the bill; Payable Pending reports Due Date, Due Day and pending amount.

TDS is set per party (Applicable, Section, rate) and applied on the bill, with a tick for On Basic Amt.

Debit and Credit Notes carry GSTIN, e-invoice (IRN) and e-way bill status, with an E-Note button.

Bill Allocation (New Ref or Agst Ref) ties a note or invoice to a bill reference.

Party master holds GST, MSME, TDS, bank, credit limit and branch-wise active flags.

Financial year and branch scope every list and number (for example 2627).

How is a payment matched to a bill? The Payment form shows no bill-matching block.

Who does the check step and who authorises, and does it differ for Payment and Receipt?

Where is the Sales Invoice posted from? It is not in the Account menu (Sales Register is a report only).

What does Stock Valuation Entry do, and how often is it posted?

Does a Debit Note move stock out, or only value? Stock Type on the note suggests it can.

Is Payable Pending used today? It showed a database error in this session.

Which bank reconciliation and cheque printing steps are done here? Cheque Book List and Cheque Book Config were not opened.

Which statutory returns are still filed from this ERP (VAT forms look legacy) and which from a GST portal?

Month-end steps in order: provisions, depreciation, TDS payment, closing, Balance Sheet and P&L.

Cash / Bank Book, Day Book, Ledger Report and the other reports were not opened, and neither were Tax Master, Tax Class Master, Ledger Group Master, Merge Group and Merge Ledger. Screenshots of those, with no live data, would complete the guide.


## Payment matching (the owner asked for the best guideline)

The legacy Payment and Receipt forms show no bill-matching block, so matching was unclear. The new ERP uses open items:

1. Issuing a sales invoice or booking a vendor bill writes an `acc_open_item` (party, document, amount, settled amount, due date).
2. A receipt or payment is entered with allocations to one or more open items (`acc_allocation`). The default allocation is oldest first; the user can change it.
3. Part payments leave the open item with a remaining balance. An amount that matches nothing stays on the party as an advance and can be allocated later.
4. Debit notes (from a QC rejection) and credit notes (from a sales return) are also settled through open items.
5. Payment of a vendor bill is blocked until the **three-way match** passes (PO, accepted GRN quantity, bill) and covers accepted quantity only.
6. The order's payment status (advance received, balance due) is updated from `receipt.allocated` events, and Invoice Clearance reads it.
7. Receivables and payables ageing are computed from open items and refreshed by a nightly job.
