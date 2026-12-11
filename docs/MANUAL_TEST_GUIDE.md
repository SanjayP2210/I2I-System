# Manual test guide (demo data)

A step-by-step walk through every screen built so far, in the order of the business flow. It uses only the invented data loaded by `npm run seed:demo`. Do not test on a client's data.

**Build state** (from `15_CURRENT_STATUS.md`, 2026-12-11, Phase 2 close-out): **Built** = works as described; **Partly** = the page exists but a listed part is missing; **Not built** = skip the step. All of Phase 2 is built: quotation to invoice, with challan, dispatch serials, e-invoice through the test GSP (FAKE; no real GSP yet), global search and Ctrl+K. The demo of the whole path on this data is `DEMO_PHASE2.md`.

## 0. Set up

```
npm install
npm run db:up                          # Postgres and Redis in Docker
npm run db:migrate                     # apps/api/.env holds DATABASE_URL and JWT_SECRET
DEMO_PASSWORD='<choose one, 10+ characters, not common>' npm run seed:demo
npm run dev:api                        # http://localhost:3000, API description at /docs
npm run dev:web                        # http://localhost:5173
```

PowerShell: `$env:DEMO_PASSWORD='<...>'; npm run seed:demo`. The password is used for every demo user and printed only in your console. It is never stored in a file. Running the seed again changes nothing.

**What the seed loads (company code `DMO`, "Demo Precision Pumps", the current financial year, e.g. 2627)**

| Data | Values |
|---|---|
| Branches | `HO` Demo Head Office (Ahmedabad) and `WK` Demo Works (Vadodara), both on GSTIN 24AAACD1111A1Z5, so they share the invoice series; `PN` Demo Pune Depot on 27AAACD1111A1Z3 |
| Users (role) | `admin` (Admin), `owner1` (Owner), `sales1` (Sales), `sales2` (Sales, reports to sales1), `ctrl1` (Order control), `design1` (Design), `prod1` (Production), `purch1` (Purchase), `stores1` (Stores), `qc1` (Quality), `billing1` (Dispatch and billing), `accts1` (Accounts), `service1` (Service) |
| Customers | C-AGRO (Rajkot, sales1), C-CITY (Ahmedabad, sales2), C-DECCAN (Mumbai, sales1), C-GARDEN (Bengaluru, sales2), C-MARINA (Chennai, sales1), C-PINK (Jaipur, sales1) |
| Vendors | V-CAST (Rajkot), V-MOTOR (Pune), V-BEAR (Vadodara) |
| Items | 20, including the products PMP-5HP (48,000) and PMP-10HP (86,000), parts such as CAS-5, IMP-150, MTR-5 with purchase rates, PIPE-50 (MTR, 5% GST), PNT-BLU (LTR), SRV-INST (service, SAC 998719) |
| Masters | Payment terms ADV100, ADV30, CR30, CR90; HSN 8413, 8483, 8481, 7318, 4016, 8432, SAC 998719; godowns HO-MAIN, WK-RM, WK-FG, PN-DEP; machines PMP-5HP, PMP-10HP; 5 ledgers (CASH, BANK-1, SALES-GJ, SALES-IS, PURCHASE) |
| Hidden fields | Sales: purchase rate, cost price, margin. Stores: purchase rate |
| Approval limits | Order control approves quotations, proformas and orders up to 5,00,000; Owner has no limit. Owner approves parties, items and ledgers |
| Approval rules | Quotation, proforma, order: 0 to 5,00,000 Order control, above it Owner. Party, item, ledger: Owner. BOM: Admin. Production order: Order control |
| Number series | QT, PRO, OP per branch; INV per GSTIN |
| Master BOMs | PMP-5HP and PMP-10HP, 9 lines each, authorised |
| Second company | `DMO2`, user `admin`, customer OTHER-C1 (for the isolation check) |

Use a private browser window for each extra user you sign in as at the same time (tokens are per tab).

## (a) Sign-in, branch and year, device approval

| # | Sign in as | Page / route | Do | Expected | State |
|---|---|---|---|---|---|
| a1 | admin | Login `/login` | Company code `dmo`, user `admin`, the demo password | Code is upper-cased. You reach Choose branch and year `/context` (3 branches) | Built |
| a2 | admin | `/context` | Pick `WK` and the current year, Continue | Home opens; the sidebar footer shows WK and the year, with a Change link | Built |
| a3 | admin | Login | Company `DMO`, user `admin`, wrong password | "Company code, username or password is incorrect." | Built |
| a4 | admin | Settings `/admin/settings` | Turn on device approval, Save | Saved; Audit Log shows the change | Built |
| a5 | sales2 | Login, in a new private window | Sign in | Held: the device waits for approval | Built |
| a6 | admin | Registered Devices `/admin/devices` | Find sales2's device (Requested), Approve | Status Approved | Built |
| a7 | sales2 | Login | Sign in again | Signed in; with one branch (HO) and a current year, the branch screen is skipped | Built |
| a8 | admin | `/admin/devices` | Block sales2's device | sales2's next click is refused and they are signed out. Approve it again, then turn device approval off in Settings | Built |

## (b) System set-up

| # | Sign in as | Page / route | Do | Expected | State |
|---|---|---|---|---|---|
| b1 | admin | Settings `/admin/settings` | Read the sections: challan before invoice, invoice and gate-pass patterns, device and master approval, password and sign-in lock | All fields load and save; a pattern without a running number is refused | Built |
| b2 | admin | Role Master `/admin/roles` | Open the list | 12 roles with user counts (Admin 1, Sales 2, others 1) | Partly (no Users tab, no copy rights) |
| b3 | admin | Role Master, Sales | Look at hidden fields and the grid | Purchase rate, cost price and margin hidden; "own parties only" ticked; ticking any action ticks View | Built |
| b4 | admin | Role Master, Order control and planning | Look at the Approve cells of Quotation, Proforma, Order | Limit 5,00,000 on each | Built |
| b5 | admin | Role Master, Admin | Try to clear Role Master: Edit, Save | Refused: Admin keeps Role Master and Users Edit | Built |
| b6 | admin | Users `/admin/users` | Open sales2 | Role Sales, branch HO, Reports to sales1 | Partly (no mobile, department) |
| b7 | admin | Users, New | User `demo.temp`, role Stores, branch WK, password `Password123` | Refused as too common; a long uncommon password is accepted | Built |
| b8 | admin | Users | Deactivate `admin` (yourself, the only Admin) | Refused: never zero active Admins | Built |
| b9 | admin | Branches `/admin/branches` | Open HO, WK, PN | HO and WK show 24AAACD1111A1Z5, PN 27AAACD1111A1Z3; a GSTIN whose state differs from the chosen state is refused | Built |
| b10 | admin | Financial Years `/admin/financial-years` | Open the current year | 1 April to 31 March, current and open | Built |
| b11 | admin | Number Series `/admin/numbering` | Branch HO, Quotation | Pattern `{T}/{B}/QT/{N:5}/{FY}`, preview `DMO/HO/QT/00001/2627` (your year). Invoice (INV) is listed once for 24AAACD1111A1Z5 with HO and WK, and once for PN | Built |
| b12 | admin | Number Series | Change QT padding for PN to 4 | Preview updates. After a quotation is saved in a series, its pattern is locked (`SERIES_IN_USE`) | Built |
| b13 | admin | Approval Rules `/admin/approvals` | Open Quotation, then "Who approves?" for 1,00,000 and for 6,00,000 | Order control for the first, Owner for the second | Built |
| b14 | admin | Approval Rules | Add a band 4,00,000 to 7,00,000 for Quotation step 1 | Refused: bands of one step must not overlap | Built |

## (c) Masters and Data Import

| # | Sign in as | Page / route | Do | Expected | State |
|---|---|---|---|---|---|
| c1 | admin | Party Master `/masters/parties` | Open C-AGRO | Rajkot, Gujarat, GSTIN 24AAGCS2101A1Z2, terms ADV30, marketing user sales1 | Partly (no addresses, contacts, category) |
| c2 | admin | Party Master, New | Code `C-TEST`, Customer, GSTIN `27AAGCS2199Z1Z1`, city Rajkot | Refused: the GSTIN state (27) does not match Gujarat | Built |
| c3 | admin | Item Master `/masters/items` | Open MTR-5 | Unit NOS, HSN 8413, GST 18%, sales 21,000, purchase 15,500 | Partly (no group, source, serial flag) |
| c4 | stores1 | Item Master | Open the list and MTR-5 | No purchase rate column or field | Built |
| c5 | admin | Ledger Master `/masters/ledgers` | Filter group Asset | CASH and BANK-1 with opening balances | Partly (no account groups) |
| c6 | admin | Geography `/masters/geography/states`, `/cities`, `/countries` | Open each tab | 37 states with GST codes; the 8 demo cities; India | Built |
| c7 | admin | Currency `/masters/currencies` | Open INR, then USD | INR rate 1 (fixed); USD rate empty until you enter one | Built |
| c8 | admin | Payment Terms `/masters/payment-terms` | Open ADV30; try advance 30, balance 60 | 30/70 on dispatch; 30 + 60 refused (must add to 100) | Built |
| c9 | admin | Units `/masters/uoms` | Look up NOS, MTR, LTR | 18 GST units | Built |
| c10 | admin | GST Rates `/masters/tax-rates` | Open GST18; try to change its rate | Standard slab: only Active can change. GST12 and GST28 inactive | Built |
| c11 | admin | HSN/SAC `/masters/hsn` | Open 8432, then 998719 | 8432 at 5%, 998719 a service code at 18%; rate history from 22-09-2025 | Built |
| c12 | admin | Godowns `/masters/godowns` | Filter by branch WK | WK-RM and WK-FG | Built (locations in Phase 3) |
| c13 | admin | Machines `/masters/machines` | Open PMP-10HP | Warranty 18 months | Built |
| c14 | admin | Data Import `/admin/import` | Items sheet, header `code, name, uom, salesrate, purchaserate`, rows `IMP-300, Sample Impeller 300 mm, NOS, 5200, 3400` / `BAD-1, Wrong Unit, BOX, 10, 5` / `MTR-5, Duplicate, NOS, 1, 1`. Preview (dry run) | 1 clean row, 1 error (BAD-1: unknown unit), 1 duplicate (MTR-5). Nothing saved yet | Built |
| c15 | admin | Data Import | Import | Only IMP-300 is saved; Audit Log has an IMPORT entry | Built |
| c16 | admin | Party, Item, Ledger lists | Export | An .xlsx of the filtered list; Audit Log has EXPORT | Built |

## (d) Master approval

| # | Sign in as | Page / route | Do | Expected | State |
|---|---|---|---|---|---|
| d1 | admin | Settings | Turn on "Approve new and changed masters" | Saved | Built |
| d2 | admin | Party Master, New | `C-NEW1`, "Sample New Traders", Customer, GSTIN `24AAGCS2107G1Z9`, city Ahmedabad, terms CR30 | Status Waiting for approval (Submitted) | Built |
| d3 | admin | Pending Approvals `/masters/approvals` | Try to approve C-NEW1 | Refused: the maker cannot approve their own entry | Built |
| d4 | admin | Party Master, New | `C-NEW2`, "Sample Wrong Entry", Customer, city Pune | Submitted | Built |
| d5 | owner1 | Pending Approvals | Reject C-NEW2 with reason "Duplicate of C-DECCAN" | Status Rejected; reason shown on the party | Built |
| d6 | owner1 | Pending Approvals | Approve C-NEW1 | Approved; it can now be picked on a quotation | Built |
| d7 | admin | Party Master | Edit C-NEW1's phone, Save | Submitted again; until approved it cannot be used on new documents | Built |
| d8 | admin | Settings | Turn master approval off again (keeps later steps short) | Saved | Built |

## (e) Quotation and proforma

| # | Sign in as | Page / route | Do | Expected | State |
|---|---|---|---|---|---|
| e1 | sales1 | Quotations `/sales/quotations`, New | Branch HO. Customer C-AGRO; line PMP-5HP qty 2, rate 48,000; line SRV-INST qty 2. Save draft | Number `DMO/HO/QT/00001/<FY>`, status Draft; CGST 9% + SGST 9% (same state); no cost or margin columns for Sales | Built |
| e2 | sales1 | Quotations, New | Customer C-DECCAN (Maharashtra), PMP-10HP qty 1 | IGST 18% | Built |
| e3 | sales2 | Quotations | Open the list, then New | C-AGRO's quotation (sales1's party) is not listed; the customer picker offers only C-CITY and C-GARDEN. sales1 sees all six customers (sales2 reports to them) | Built |
| e4 | sales1 | e1's quotation | Revise | Revision R1, same number, back to draft; the earlier version kept | Built |
| e5 | sales1 | e1's quotation | Submit for approval | Status Submitted | Built |
| e6 | sales1 | e1's quotation | Look for Approve | Not offered (Sales holds no approve right; the server refuses the maker anyway) | Built |
| e7 | ctrl1 | My work `/my-work` | Open the quotation from the list, Approve | Status Authorised | Built |
| e8 | sales1 | New quotation | C-MARINA, PMP-10HP qty 6; Submit | Over 5,00,000: ctrl1 does not see it in My work; owner1 does and approves it | Built |
| e9 | ctrl1 | A submitted quotation | Reject with reason "Price too low" | Status Rejected with the reason | Built |
| e10 | sales1 | e1's quotation | Customer accepted | Status Accepted; a draft order is made from it (see f1) | Built |
| e11 | sales1 | e1's quotation | Create proforma | Proforma `DMO/HO/PRO/0001/<FY>` with the same lines and terms, GST at the proforma date | Built |
| e12 | sales1, then ctrl1 | The proforma | Submit; ctrl1 approves | Authorised | Built (no print yet) |

## (f) Orders, clearance, stock block, hold and cancel

Support (order control, ctrl1) books and edits orders; Sales only views them; the Owner approves them (01 #38).

| # | Sign in as | Page / route | Do | Expected | State |
|---|---|---|---|---|---|
| f0 | sales1 | Orders `/orders` | Open the list, then look for New | Orders of sales1's parties are listed; no New button, and the order record has no Save or Book | Built |
| f1 | ctrl1 | Orders `/orders` | Open the draft order from e10 | Customer, lines and terms copied from the quotation | Built |
| f2 | ctrl1 | The order | Enter customer PO `PO-SAMPLE-01` and a delivery date; Book order | Number `DMO/HO/OP/00001/<FY>`, status Booked | Built |
| f3 | owner1 | My work | Approve the order | Authorised (ctrl1 booked it, so ctrl1 cannot approve it) | Built |
| f4 | ctrl1 | Orders, New | Direct entry: C-PINK, PMP-5HP qty 4, PO and delivery date; Save and send for approval | Booked; owner1 approves it | Built |
| f5 | ctrl1 | f4's order | Split order: move 2 of 4 to a child | Child order `<parent>-1` with the same customer, PO and terms | Built |
| f6 | ctrl1 | Order Clearance `/orders/clearance` | Open f1's order, Clear order with advance received below the ADV30 advance | Refused: the advance received must cover the order advance | Built |
| f7 | ctrl1 | Same | Enter the full advance; Clear order | Cleared with amount, user and time; Split is no longer offered | Built |
| f8 | ctrl1 | The order, Stock block `/orders/stock-block` | Block stock on a line | Refused: no free stock. Stock is zero until the Phase 3 stock ledger exists | Partly |
| f9 | ctrl1 | f4's child order | Put on hold with reason "Customer asked to wait" | Status Hold; Release hold brings it back | Built |
| f10 | ctrl1 | f4's child order | Cancel order with reason "Customer dropped the extra pumps" | Status Cancelled; a cancel without a reason is refused | Built |
| f11 | ctrl1 | f1's order | Move to planning | Allowed only after clearance (f7) | Built |
| f12 | sales1 | f4's order (advance customer C-PINK) | Raise proforma | Draft proforma `DMO/HO/PRO/<n>/<FY>` with the order's lines and PO; same approval as one from a quotation (01 #39). Not offered for a credit order with no advance | Built |

## (g) BOM, planning and production

Merged to `main` (PR #9). Run `npm run db:migrate` before the seed so the two master BOMs load; if you seeded before migrating, run `npm run seed:demo` again.

| # | Sign in as | Page / route | Do | Expected | State |
|---|---|---|---|---|---|
| g1 | design1 | Bill of Material `/production/boms` | Open PMP-5HP | 9 lines (casing, impeller, shaft, 2 bearings, seal, motor, bolts, gaskets 5% scrap, paint), Authorised | Built |
| g2 | design1 | Same | Revise: add VLV-50 qty 1; Submit | Revision 1 submitted; admin approves from My work | Built |
| g3 | design1 | Order BOMs `/production/order-boms` | Open f1's order | Copied from the master when the order was authorised; BOM status green | Built |
| g4 | design1 | Order BOM | Add PIPE-50 qty 10 for this order only | Order BOM changed; master BOM unchanged | Built |
| g5 | ctrl1 | Planning `/orders/planning` | Enter design, purchase, production start and end dates | Saved on the order | Built |
| g6 | prod1 | Production orders `/production/orders`, New | From f1's order, PMP-5HP qty 2 | Number `DMO/HO/PROD/00001/<FY>`; ctrl1 approves | Built |
| g7 | prod1 | The production order | Add progress 1, then 1 more | First entry: order goes to Part Execute; last: production order Closed | Built |

## (h) Invoice clearance, invoice, challan, e-invoice

| # | Sign in as | Page / route | Do | Expected | State |
|---|---|---|---|---|---|
| h1 | ctrl1 | Invoice Clearance `/orders/invoice-clearance` | Open f1's order; Release for invoicing | Refused while the payment is pending: "Advance client: the payment is not confirmed as received" | Built |
| h2 | accts1 | The same record | Mark payment: Payment received, remarks "Sample cheque 000123"; Save | Payment status Payment received, with time and remarks (01 #40: the source until Phase 4 receipts) | Built |
| h3 | ctrl1 | The same record | Release for invoicing | Released | Built |
| h4 | admin | Invoice Clearance, f4's order | Override with reason "Owner approved against a cheque" | Released by override; listed under Audit Log, Overrides | Built |
| h5 | billing1 | Invoices `/dispatch/invoices`, New | Pick f1's order; type GST Tax Invoice; quantity 1 of the 2 PMP-5HP (the other goes on the challan at h11); Save draft; Submit for approval | Draft without a number, then Submitted; lines show the tax category | Built |
| h6 | owner1 | The invoice | Approve and issue | Number `INV/<FY>/0001` from the GSTIN's series; order stays Part Execute (one pump left) | Built |
| h7 | billing1 | Invoices, New, from WK | Invoice f4's order | Next number of the same INV series (HO and WK share 24AAACD1111A1Z5) | Built |
| h8 | admin | HSN `/masters/hsn` and Item Master | Set an HSN code to Exempt, or an item's tax category to Nil rated; invoice it | The line carries 0% GST and its value shows apart from the taxable value (01 #41) | Built |
| h9 | admin | Settings `/admin/settings` | Tick "Delivery challan required before invoice"; GSP provider FAKE (test), GSP username `sample-gsp-user`, tick "Generate e-invoices through the GSP"; Save settings. Then GSP password `Sample-Gsp-Pass-1`, Save credentials | Settings saved; the password field empties and shows "Saved (hidden)"; the password is never shown or written to the audit log | Built |
| h10 | billing1 | Invoices, New | Pick f1's order (one pump left) without a challan; Save draft | Refused: a challan is required before the invoice (the setting at h9) | Built |
| h11 | billing1 | Dispatch Challans `/dispatch/challans` | In "Ready to dispatch", Make challan for f1's order | A draft challan with everything not yet invoiced or on a live challan; no number yet | Built |
| h12 | billing1 | The challan | Serial numbers for line 1: `DMO-SN-0001`; Save serial numbers; Submit for approval | The serial shows in capitals; the same serial on another live challan of the same item is refused; status Submitted | Built |
| h13 | owner1 | The challan | Approve and issue; then Make invoice | Number `DMO/DC/00001/<FY>`; one click makes the draft invoice with the challan's lines and serials | Built |
| h14 | billing1, then owner1 | The invoice | Submit; owner1 Approve and issue | `INV/<FY>/<n>`; the E-invoice panel shows the job, then "IRN generated" with IRN, acknowledgement and e-way bill (FAKE provider; no Redis needed: the job runs in-process); the order is Executed once every line is invoiced | Built (test GSP only) |
| h15 | admin | Settings, then a new invoice | GSP provider FAKE_FAIL; issue an invoice | The job retries, then fails; the invoice stays issued and is listed in Pending IRN `/dispatch/einvoice/pending`, with Retry | Built |
| h16 | billing1 | Dispatch Serial Numbers `/dispatch/serials` | Search `DMO-SN` | The serial with its challan and invoice; cancelling the challan before its invoice releases it | Built |

## (i) Work lists, audit, filters and export

| # | Sign in as | Page / route | Do | Expected | State |
|---|---|---|---|---|---|
| i1 | ctrl1 | My work `/my-work` | Open | Waiting items grouped by type, oldest first, with age | Partly (no escalation) |
| i2 | owner1 | Pending Approvals `/masters/approvals` | Open | Only the master lists owner1 may approve | Built |
| i3 | admin | Audit Log `/admin/audit` | Filter by user sales1, then by entity order | Creates, edits, submits, approvals, refused status changes (STATUS_REFUSED), with who and when | Partly (override log under the Overrides tab; no reason column) |
| i4 | admin | Party Master | Filter Type Customer, Active; Save filter "Active customers"; clear; pick it from Saved filters | The filter comes back | Built |
| i5 | admin | Orders `/orders` | Filter status Authorised; Export | .xlsx of the filtered orders | Built |
| i6 | admin, branch HO | Any page: Ctrl+K | Type `C-AGRO`, then the invoice number from h14 | Pages first, then records: the party, its quotations, orders, challans and invoices of HO and this year (3 per type); Enter on a record opens it; the last row "See all results" opens `/search` | Built |
| i7 | admin | Search `/search?q=Agro` | Read the groups; then change the branch to WK (sidebar footer) and search again | Grouped by type with number, party, date and status; HO documents are not listed under WK (branch and year scope) | Built |
| i8 | sales2 | Search `/search?q=C-AGRO` | | Nothing: C-AGRO is sales1's party (Sales scope). `/search?q=C-CITY` lists C-CITY and its documents | Built |
| i9 | qc1 | Ctrl+K, type a DMO order number | | No record: QC has no view right on orders; only pages it may open | Built |

## Tenant isolation

| # | Sign in as | Do | Expected | State |
|---|---|---|---|---|
| t1 | `admin` of company `DMO2` | Open Party Master, Item Master, Users, Orders | Only OTHER-C1 and the DMO2 admin; none of DMO's parties, items, users or documents | Built |
| t2 | `admin` of `DMO` | Search parties for OTHER-C1 | Not found | Built |
| t3 | `admin` of `DMO2` | Open a DMO order by pasting its address `/orders/<id>` | Not found | Built |
| t4 | `admin` of `DMO2` | Search `/search?q=C-AGRO` and a DMO invoice number | Nothing found | Built |

## Permission checks

| # | Sign in as | Do | Expected | State |
|---|---|---|---|---|
| p1 | qc1 | Look at the sidebar | No Sales, Orders, System or Masters pages they hold no rights on | Built |
| p2 | qc1 | Type `/orders` and `/admin/roles` in the address bar | "No access" page | Built |
| p3 | qc1 | Call the API directly: `curl -s -X POST localhost:3000/api/v1/auth/login -H "Content-Type: application/json" -d '{"tenant":"DMO","username":"qc1","password":"<demo password>"}'`, then `curl -s localhost:3000/api/v1/orders -H "Authorization: Bearer <accessToken>" -H "X-Branch: WK" -H "X-FY: 2627"` | 403 with code and message | Built |
| p4 | sales1 | Open a quotation of C-AGRO and look for Approve | Not offered; Approve is refused by the server for Sales | Built |

## Hidden fields

| # | Sign in as | Do | Expected | State |
|---|---|---|---|---|
| hf1 | stores1 | Item Master list and MTR-5 form | No purchase rate | Built |
| hf2 | stores1 | Item Master, Export | The file has no purchase rate column | Built |
| hf3 | sales1 | A quotation | No cost price or margin | Built |
| hf4 | admin | Role Master, Admin: hide purchase rate; Data Import items with a purchaserate column; then unhide | Imported items get purchase rate 0; the column is ignored | Built |

## Checklist

| Step | Area | State | Pass / Fail | Notes |
|---|---|---|---|---|
| a1 to a3 | Sign-in, branch and year | Built | | |
| a4 to a8 | Device approval | Built | | |
| b1 | Settings | Built | | |
| b2 to b5 | Role Master | Partly | | |
| b6 to b8 | Users | Partly | | |
| b9, b10 | Branches, Financial Years | Built | | |
| b11, b12 | Number Series | Built | | |
| b13, b14 | Approval Rules | Built | | |
| c1, c2 | Party Master | Partly | | |
| c3, c4 | Item Master, hidden purchase rate | Partly | | |
| c5 | Ledger Master | Partly | | |
| c6 to c13 | Geography, Currency, Payment Terms, Units, GST Rates, HSN/SAC, Godowns, Machines | Built | | |
| c14 to c16 | Data Import dry run, import, export | Built | | |
| d1 to d8 | Master approval | Built | | |
| e1 to e3 | Quotation, GST split, Sales scope | Built | | |
| e4 to e10 | Revision, submit, maker-checker, limits, reject, accept | Built | | |
| e11, e12 | Proforma | Built | | |
| f1 to f4 | Order entry, booking, approval | Built | | |
| f5 | Split | Built | | |
| f6, f7, f11 | Order clearance (gate 1), planning gate | Built | | |
| f8 | Stock block | Partly | | |
| f9, f10 | Hold and cancel with reason | Built | | |
| g1 to g7 | BOM, order BOM, planning, production order | Built | | |
| h1 to h8 | Invoice clearance, override, invoice, tax category | Built | | |
| h9 to h16 | Challan, serials, e-invoice (test GSP), Pending IRN | Built (no real GSP) | | |
| i1 to i5 | My work, Pending Approvals, Audit Log, saved filters, export | Built / Partly | | |
| i6 to i9 | Ctrl+K and global search, scoped | Built | | |
| t1 to t4 | Tenant isolation | Built | | |
| p1 to p4 | Permission checks | Built | | |
| hf1 to hf4 | Hidden fields | Built | | |
