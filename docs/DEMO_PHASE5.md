# Phase 5 demo guide (sample data)

A 45-minute walk through what Phase 5 delivers: **the after-sales and support modules work** (14_BUILD_PLAN). A machine sold with serial numbers has its warranty, a customer's call becomes a service request, a free replacement or a repair, a sales return ends in a replacement, a repair or a credit note, goods come back on returnable challans, sales follows its leads, messages go out in the background, and staff claim expenses that Accounts pays. Every name, code and amount below is invented (`npm run seed:demo` makes the company).

## 1. Set up (once)

As in `docs/DEMO_PHASE2.md` section 1 (`npm run db:up`, `npm run db:migrate`, `npm run seed:demo`, `npm run dev:api`, `npm run dev:web`). Company code `DMO`, branch **HO**, the current year. Every demo user has the password you chose; use a private window per extra user (tokens are per tab).

Run the Phase 2 and 4 demos first, or at least Phase 2 rows 1 to 15 for customer **C-CITY**: it gives one issued invoice of 2 pumps `PMP-5HP` with the serial numbers `DMO-SN-0001` and `DMO-SN-0002`. This guide builds on that invoice.

Before the walk (admin):
- **Opening Stock** (stores1 enters, admin approves; godown HO-MAIN, branch HO, fresh stock): `PMP-5HP` 5, `GSK-150` 30, `SEAL-25` 5, `CAS-5` 10. The walk dispatches, repairs and returns these.
- **Settings**: the company default of 12 months of warranty stays; in Item Master give `PMP-5HP` 18 months (optional: shows the item's own months win). Email provider **FAKE (test)**, Send emails from `demo@example.com`; Save settings. The test provider sends nothing, and production refuses it.
- **Party Master**: an employee's account for staff claims: a vendor party `E-DEMO`, "Demo Employee account", Gujarat; approve it. Give `C-CITY` an email address. **Ledger Master**: `TRAVEL`, "Travel expense", group EXPENSE; approve it.
- **User Master**: give `service1` the reporting head `admin`, so the claim in section 8 goes to a head.
- **Role Master**: Service starts without any Approve right. The walk approves with `admin` (and `owner1` where it says so); no change is needed.
- A **second sale** for the return and the challan (sections 4 and 5): as `docs/DEMO_PHASE2.md` rows 1 to 14 for **C-CITY**, with `GSK-150` quantity 20 (no serial numbers), up to the issued invoice.

Maker-checker throughout: one user enters and submits, **another** approves. Try Approve as the maker once: refused, "another user must approve it". Approve also refuses a user who is not the claimant's reporting head (Staff Expenses).

## 2. Warranty and the service request

| # | User | Where | Do | Show |
|---|---|---|---|---|
| 1 | service1 | Warranty Register | Search `DMO-SN` | The two pumps with the invoice date, the end of warranty (invoice date plus the months, less a day) and **In warranty**. Change "Warranty on" to a date two years on: **Out of warranty** |
| 2 | service1 | Service Requests, New | Find the machine: serial `dmo-sn-0001`; Find machine; Use this machine | Product, customer, invoice and warranty on the date come from the serial register; earlier requests of the machine are listed |
| 3 | service1 | The form | Service type Non-chargeable, Breakdown, engineer `service1`, complaint "Pump trips after ten minutes", a visit tomorrow; Save draft; Submit | `SR` number; nothing to approve in charges, so it goes to the band that starts at 0 |
| 4 | admin | My work, the request | Approve and assign | Assigned. Try as service1: refused |
| 5 | service1 | The request | Mark the visit Done, Save visits; closing remarks; Close request | Closed. The machine's history shows it |

## 3. Free replacement and repair

| # | User | Where | Do | Show |
|---|---|---|---|---|
| 6 | service1 | The closed request | Request free replacement | The invoice and the machine are filled in; goods in warranty only: add `DMO-SN-0001`, the seal fault; Save draft; Submit |
| 7 | admin | Free Replacement Requests | Approve | Authorised, with the **free-replacement order** `OP/...` (every line at its rate less 100%, so it is worth 0). Order Entry shows the request it came from |
| 8 | ctrl1, admin | The order | Approve; Order Clearance: nothing to confirm on an order worth 0; Invoice Clearance releases it with **no payment step** | |
| 9 | billing1, admin | Invoices, New | The order, type **Free Replacement**, serial `DMO-SN-0101`; Save; Submit; approve | `FOC/<FY>/<n>`, total 0: no sales voucher and no open item. The new serial starts its own warranty. The request shows the serial sent |
| 10 | stores1, admin | GRN, New | Voucher type **Repairing material**, C-CITY, godown HO-MAIN, `PMP-5HP` 1 (the customer's other pump); Save; Submit; admin approves | On QC hold: it is the customer's machine, not usable stock |
| 11 | service1 | Repair Job Cards, New | The machine from the repair GRN; serial `DMO-SN-0002` (in warranty); type **Warranty**; fault "No flow"; parts: `SEAL-25` 1, labour `SRV-INST` (a service item with a SAC code) 1 at 500; Save; Submit; admin approves | `RJC` number; In repair. The approval amount is the parts and labour |
| 12 | service1 | The job card | Work done: Repaired, test report, repaired by and tested by; Save work done | The seal leaves stock. A warranty repair is **never billed** |
| 13 | service1, billing1, admin | The job card, Dispatch Challans | Make repair-return challan; open it; submit; admin Approve and issue; back on the job card Close | The machine leaves QC hold on the challan; the card is Closed with no invoice. A chargeable repair would show **Make service order** and close only after its service invoice |

## 4. Sales return and the credit note

| # | User | Where | Do | Show |
|---|---|---|---|---|
| 14 | sales1 | Sales Returns, New | The gasket invoice of C-CITY (the second sale); add the gasket line, quantity 4; reason Quality; decision **Credit note**; Save; Submit | Quantity stays within the invoice, less other live returns (5 more is refused). On the pump invoice a machine sold with serials must name which one comes back |
| 15 | admin | The return | Approve | Authorised, waiting for the goods |
| 16 | stores1, admin | The return, GRN | Receive goods (godown HO-MAIN): a draft GRN; admin approves it | The goods are on **QC hold at the cost they left at** |
| 17 | qc1, admin | QC Pending | Accept some, reject the rest with a reason | Accepted to fresh stock; rejected to the rejected location. No rejection memo: the customer is no vendor |
| 18 | sales1 | The return | Make credit note (or change the decision to a free replacement order: allowed after QC; a repair is chosen before the goods come in) | Settled. A **draft credit note** against the invoice lines |
| 19 | accts1, admin | Notes | Approve and post | `CRN` number: the receivable and the GST are reversed, the invoice's open item is settled up to the note; the e-invoice of the note queues as in Phase 4 |

## 5. Returnable and sample challans

| # | User | Where | Do | Show |
|---|---|---|---|---|
| 20 | billing1, admin | Dispatch Challans, New | Type **Returnable**, C-CITY, `CAS-5` 10, expected back a week ago; Submit; admin approves | A returnable challan needs its return date |
| 21 | stores1 | Challan Returns | State Overdue | The line, 10 out, **Overdue** with the days late |
| 22 | stores1, admin | The challan | Receive goods back: 6, godown HO-MAIN; Make return GRN; admin approves it; QC accepts | Still out 4; the goods are on QC hold until QC acts, never straight into fresh stock. Cancelling the challan is refused while goods came back |

## 6. Sales activity

| # | User | Where | Do | Show |
|---|---|---|---|---|
| 23 | sales1 | Inquiries, New | A prospect (tick "Not in Party Master yet"), "Demo Prospect Mills"; source Email; products `PMP-10HP` with Quotation required and `SEAL-35` with Service required; next action tomorrow | `INQ` number, active. **My work** lists the follow-up when due and the hand-offs that wait |
| 24 | sales1 | The inquiry | Make quotation | Refused for a prospect: add it to Party Master and choose it here first (the duplicate check names the party). Then **Make quotation**: one draft quotation with the line, and the number stored on the line |
| 25 | service1 | My work, the inquiry | Make service request (engineer, type, complaint) | A draft service request for the line; the inquiry closes once nothing waits |
| 26 | sales1 | Visit Reports, New | Report a visit from the inquiry; visit type Sales | `VR` number linked to the inquiry |

## 7. Communication

| # | User | Where | Do | Show |
|---|---|---|---|---|
| 27 | admin | Communication, Templates | New: `GREET`, email, subject "Hello {{party_name}}", body "Dear {{party_name}}, ... {{company}}" | Only the known fields are accepted |
| 28 | sales1 | Message log | Template GREET, party C-CITY; Send message | Queued, then **Sent** by the test provider within a moment (a background job; the reference starts `TEST-`). Nothing leaves the machine. Try the party with no email: refused |
| 29 | sales1, admin | Bulk Messages, New | Template GREET, customers in Gujarat; Preview | Who gets it, who is left out and why (no address, asked for no promotions), the text for the first one. Save; Submit; admin approves |
| 30 | sales1 | The bulk message, Message log | Open the progress | One message per recipient, Sent. Mark a party **No promotional messages** in Party Master: a promotional template skips it |

## 8. Staff expenses

| # | User | Where | Do | Show |
|---|---|---|---|---|
| 31 | service1 | Staff Expenses, Cash vouchers, New | Paid to `E-DEMO`; purpose "Customer visit"; a line: taxi, head `TRAVEL`, 1,000; Save draft; Submit | `EXP` number; waiting for the **reporting head** |
| 32 | owner1 | Staff Expenses, For me to approve | Try Approve | Refused: only service1's reporting head approves. Service1 cannot approve either |
| 33 | admin (the head) | The claim | Approve | Approved and booked: Dr TRAVEL 1,000, Cr the employee's account; **Accounts: Not paid, 0 of 1,000** |
| 34 | accts1, admin | Vendor Payments, New | `E-DEMO`, BANK, 1,000; the allocation offers the claim; Save; Submit; admin approves | The claim shows **Paid**. Cancel is now refused: "Accounts has paid part of this claim" |
| 35 | service1 | Petrol bills, New | Vehicle `GJ01AB1234`, 100 km at 8.5 | Total 850: kilometres times the rate |
| 36 | service1, admin | Tour advances, T.A. bills | A tour advance for next week, 5,000, approved by the head; a T.A. bill naming the advance | The advance books nothing; Accounts pays it as an advance and allocates it to the bill |

## 9. What to say is not in Phase 5

- Printed documents (free replacement, job card, return, claim), photos and attachments on job cards and claims.
- A real email and SMS provider: the owner has not chosen one. The FAKE test provider stands in; production refuses it, so production sends nothing until an adapter is built.
- Billing of a sample the customer keeps, Daily Diary, Minutes of Meeting and the exhibition register (12 Sales 2.3, 2.4, 6), the legacy "Events" of staff expenses, and a link between a user and their employee account.
- Reversal of input GST on goods given free, and an inspection fee for a repair that fails.
- The Phase 6 reports and Management View.

The same chain runs as one API test, `apps/api/test/phase5-closeout.e2e-spec.ts` (sale with serials, warranty, service request, free replacement, sales return with QC and credit note, staff claim paid; stock, ledgers and open items agree with hand-worked figures), and in the browser in `e2e/phase5.spec.ts`.
