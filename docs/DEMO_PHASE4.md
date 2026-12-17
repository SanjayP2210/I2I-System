# Phase 4 demo guide (sample data)

A 40-minute walk through what Phase 4 delivers: **an invoice is collected and a bill is paid with allocation** (14_BUILD_PLAN), and the books agree. Receivables, payables, an expense bill, a note's leftover applied to another bill, a credit note with its e-invoice, a TDS challan and the TDS return, the books of account and the books check. Every name, code and amount below is invented (`npm run seed:demo`). Do not demo on a client's data.

## 1. Set up (once)

As in `docs/DEMO_PHASE2.md` section 1 (`npm run db:up`, `npm run db:migrate`, `npm run seed:demo`, `npm run dev:api`, `npm run dev:web`). Company code `DMO`, branch **HO**, the current year. Every demo user has the password you chose; use a private window per extra user (tokens are per tab).

Before the walk (admin):
- **Settings**: GSP provider **FAKE (test)**, username `sample-gsp-user`, "Generate e-invoices through the GSP" ticked, a GSP password saved (as in the Phase 2 demo). Untick "Delivery challan required before invoice" to keep the walk short.
- **Ledger Master**: a ledger `FREIGHT-IN`, "Freight inward", group EXPENSE, approved (the expense head for step 12).
- **Ledger Mapping** (Accounts): note the bank ledger (`BANK`); every receipt and payment below uses it.
- **TDS Sections**: accts1 enters `194C`, "Sample contractors", 1 %, from the year's first day; admin approves it (accts1 cannot approve their own).

Maker-checker throughout: **accts1** (Accounts, HO) enters and submits; **admin** approves and posts. Try Approve as accts1 once: refused, "another user must approve it".

## 2. Receivables: quotation to receipt

| # | User | Where | Do | Show |
|---|---|---|---|---|
| 1 | sales1, ctrl1 | Quotations, Orders | As DEMO_PHASE2 rows 1 to 6, for customer **C-CITY** (credit 30 days), PMP-5HP qty 1 | Order authorised and cleared at gate 1 |
| 2 | ctrl1 | Invoice Clearance | Release for invoicing | Released at once: a credit client is decided by its open bills (none overdue, no credit limit), not the payment marker |
| 3 | billing1, admin | Invoices, New | The order, qty 1; Save; Submit; admin Approve and issue | `INV/<FY>/<n>`: 48,000 + CGST 4,320 + SGST 4,320 = **56,640**. E-invoice panel: IRN generated (FAKE GSP) |
| 4 | accts1 | Receivables | Open C-CITY | One open bill of 56,640, due 30 days after the invoice date; ageing buckets |
| 5 | accts1, admin | Receipts, New | C-CITY, BANK, 40,000, NEFT `UTR-DEMO-0001`; the allocation fills the invoice (oldest first); Save; Submit; admin Approve and post | `RCT` number; posted Dr BANK, Cr C-CITY. The bill now owes **16,640** |
| 6 | accts1 | Ledger View | BANK, then C-CITY | The receipt row and the running balance; C-CITY closes at 16,640 Dr |

## 3. Credit note with its e-invoice

| # | User | Where | Do | Show |
|---|---|---|---|---|
| 7 | accts1, admin | Notes, New | Kind Credit, reason Discount, C-CITY, the invoice of step 3; line qty 1, rate 1,000; Save; Submit; admin Approve and post | `CRN` number: 1,000 + CGST 90 + SGST 90 = 1,180, adjusted on the invoice (it now owes **15,460**). E-invoice panel on the note: **IRN generated** as a CRN that refers to the invoice; a failed job shows Retry |

## 4. Payables: indent to vendor payment

| # | User | Where | Do | Show |
|---|---|---|---|---|
| 8 | purch1 | Indents, Purchase Orders | Indent CAS-5 qty 10; approve (another user); Pending indents to a PO for **V-CAST** at 4,100; approve | PO authorised: 41,000 + GST |
| 9 | stores1, admin | GRN | Pending PO items, receive 10 into HO-MAIN; Submit; admin approves | On QC hold |
| 10 | admin | QC Pending | Inspect: accept 10; Submit; another user approves | Accepted to fresh stock; nothing waits for QC |
| 11 | accts1, admin | Vendor Bills, New | V-CAST, vendor invoice `VC-DEMO-101`, Pull lines (10 at 4,100), TDS section 194C; Save; the Three-way match card shows **Matched**; Submit; admin Approve and post | `PB` number: 41,000 + CGST 3,690 + SGST 3,690 = 48,380, TDS 410, **net payable 47,970** (the payable open item). Try a quantity of 11 first: Mismatch, and Submit is refused (only an Admin override with a reason passes it) |
| 12 | accts1, admin | Vendor Bills, New | **Expense bill**: V-CAST, vendor invoice `VC-DEMO-102`, no GRN; Expense and service lines: FREIGHT-IN, "Sample freight inward", SAC 998719, qty 1, rate 2,000; Save; Submit; admin approves | Kind Expense; 2,000 + CGST 180 + SGST 180 = **2,360** posted to FREIGHT-IN; payable open item 2,360 |
| 13 | accts1, admin | Vendor Payments, New | V-CAST, BANK, 45,000, cheque `CHQ-DEMO-0001`; allocate the whole 45,000 to `VC-DEMO-101`; Save; Submit; admin approves | `PMT` number; the goods bill now owes **2,970** |
| 14 | accts1, admin | Notes, New | Kind Debit, reason Short supply, V-CAST, bill `VC-DEMO-101`; line qty 1; Save; Submit; admin approves | `DN` number: 4,100 + 738 = 4,838. It settles the 2,970 the bill still owes; **1,868 stays unadjusted** on the note |
| 15 | accts1 | The debit note | **Apply to other bills**: the expense bill `VC-DEMO-102` is offered (oldest first), 1,868; Apply | The note is fully adjusted; the expense bill now owes **492**. Bill-wise Settlement lists both bills with what paid and what noted them |
| 16 | accts1 | Vendor Outstanding, Payables Ageing, Vendor Ledger | V-CAST | Outstanding 492; the ledger closes at 492 Cr |

## 5. TDS challan and return

| # | User | Where | Do | Show |
|---|---|---|---|---|
| 17 | accts1 | TDS Report | This year | 410 under 194C from bill `VC-DEMO-101` (base 41,000), with the vendor's PAN |
| 18 | accts1 | TDS Challans, New | Section 194C, the bill's month, challan no `DEMO-CH-0001`, BSR code `0000001`, paid on, TDS 410; Save | A record (no approval); deactivated only with a reason |
| 19 | accts1 | TDS Return | The quarter | The deduction matched to the challan; summary deducted 410, deposited 410, to deposit 0; Export gives one workbook (Deductions, Challans, Summary) |

## 6. Books of account and the books check

If the company had no other postings in the year, the figures are these:

| # | User | Where | Show |
|---|---|---|---|
| 20 | accts1 | Trial Balance | Every ledger with debit, credit and closing; the check line "Trial Balance: debits equal credits" **Agrees**. Click a ledger: its Ledger View |
| 21 | accts1 | Day Book; Cash and Bank Book | Every posting in order with totals; BANK: receipts 40,000, payments 45,000 |
| 22 | owner1 | Profit and Loss | Sales 48,000 less the credit note 1,000 = income 47,000; purchases 41,000 less the debit note 4,100 = 36,900 plus freight 2,000; net profit 8,100 |
| 23 | owner1 | Balance Sheet | Assets equal liabilities plus the year's profit; the check line Agrees |
| 24 | accts1 | GST Summary | The month and the branch GSTIN: output 8,640 less 180 = **8,460**; input 7,380 + 360 - 738 = **7,002**; net payable **1,458** |
| 25 | accts1 | Books Check | Three lines, each **Agrees**: Trial Balance balanced, Balance Sheet balanced, party ledgers equal their open items and money on account (C-CITY 15,460 Dr; V-CAST 492 Cr) |
| 26 | accts1 | Any report | Export (Excel); the export is in the Audit Log. A role that hides opening_balance sees no opening columns |

## 7. What to say is not in Phase 4

- Year-end closing is designed (`docs/17_YEAR_END_CLOSING.md`), not built: earlier years' profit shows on one line until then.
- The TDS return exports a workbook and, since the Phase 5 wrap-up, the Form 26Q text file (not yet checked with the FVU); TDS is in whole rupees from then on.
- Debit notes on expense lines (use a journal); a pending-IRN list for credit notes (each note shows its status).
- Print layouts for bills, payments, notes and reports; comparative (previous year) columns.
- The e-invoice runs through the FAKE test provider; the real GSP adapter is still to be chosen and built.

The same chain runs as one API test, `apps/api/test/phase4-closeout.e2e-spec.ts` (quotation to receipt, indent to payment with TDS and a debit note, every report and the books check against hand-worked figures), and in the browser in `e2e/phase4.spec.ts` (vendor bill, vendor payment, debit note, Trial Balance and Books Check, stock reports, Daily Inspection) on every CI run.
