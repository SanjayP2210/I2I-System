# 16 Open questions

Ask the owner only when a build step truly needs the answer. Record answers in `01_DECISIONS.md`.

## From the Technical Design
#### Open decisions (before phase 1 starts)

UI library: Tailwind with shadcn/ui as proposed, or MUI or Ant Design for faster data grids. **Decided:** Tailwind with shadcn-style components (01 #21).

Hosting and database: managed PostgreSQL on which cloud, and where the client's data must reside. **Partly decided:** Docker for now (01 #22); cloud provider and data residency still open.

Tenancy: one shared database with tenant_id and row-level security (proposed), or a database per client. **Decided:** one shared database with tenant_id (01 #6).

GST provider for e-invoice and e-way bill, and who owns the credentials. **Decided:** through a GSP; each client enters its own credentials in Settings (01 #10).

WhatsApp and SMS provider.

Data migration: clean and import the existing items, parties and ledgers, or start fresh with only the masters in use. **Decided:** Excel import with validation and dry run, clean rows only (01 #11).

Approval amount limits per role and document. **Decided:** set per role in Role Master, never in code (01 #7); the amounts are each company's own.

Whether a delivery challan is raised before every invoice, and how stock valuation is done. **Decided:** both are tenant settings (01 #8, #9).

Product name, which sets the repository, package and domain names. **Decided:** I2I ERP System (01 #1).

## From the flow review

### Build order and open questions

The phase table below is from the flow review and is superseded by `14_BUILD_PLAN.md` (for example, BOM is Phase 2 there).

Build the masters first, then the order-to-cash chain, then purchase and stores, then accounts and reports.

| Phase | Build | Why first |
|---|---|---|
| 1 | Party, item, BOM, ledger, user and role, geography, payment terms, numbering series | Every other screen reads them |
| 2 | Quotation, order, order confirmation, production order, invoice with e-invoice and e-way bill | The revenue chain the client uses daily |
| 3 | Indent, PO, gate pass, GRN, QC, stock ledger | Feeds production and fixes the stock reports |
| 4 | Accounts: vendor bill, payment, receipt, bill allocation, notes, journal | Closes the loop on cash |
| 5 | After-sales, CRM activity, communication, staff expense | Lower risk, can follow |
| 6 | Reports and the owner dashboard | Built on the data from phases 1 to 5 |

Open questions for the client:

What do Management View, Dispatch Challan, Sales Return and Role Master do? They are locked in this login.

Is a delivery challan raised before an invoice, or only a gate pass?

Which report do the owners read each week?

How are stock valuation and the stock ledger produced today, since the stock statement page fails?

How are role rights set, and who maintains them? (In the new ERP: Admin maintains every role in Role Master, 01 #26.)

Which mailer, SMS and expense pages are still used?

## From the order-entry review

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

## From the pre-sales and stores review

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


## Assumed by the build, accepted for now (01 #42)

The code already answers these open questions (audit of 2026-12-11, code on main at PR #9). The owner accepted them for now on 2026-12-11 (01 #42); a different answer later means a code change. Two rows were replaced by owner decisions: who books orders (01 #38) and when a proforma is raised (01 #39).

| Open question | Assumed answer in the build | Implemented in |
|---|---|---|
| Who moves an order from Booked to Authorised, and does Support or Sales do the booking? (6) | **Resolved (01 #38):** Support books and edits orders, Sales views them; an approver with ord.order.approve, never the maker, authorises it through ApprovalService and the Approval Rules | `apps/api/src/orders/orders.service.ts`, `packages/shared/src/orders.ts`, `apps/api/src/workflow/approval.service.ts` |
| When is Hold used, and who releases it? (6) | Hold an order to change it or stop it, with a reason; any user with ord.order.edit releases it; an order held before authorisation is authorised by approval instead | `packages/shared/src/orders.ts` (ORDER_REASON_ACTIONS, ORDER_ACTION_TARGET), `apps/api/src/orders/orders.service.ts` |
| Does Order Clearance create the clearance for production or for invoicing? (6) | For production: planning and production orders are refused until the order is cleared (gate 1). Invoice clearance is a separate step, not built yet | `apps/api/src/orders/orders.service.ts`, `apps/api/src/production/prod-order.service.ts` (GATE_REFUSED) |
| How is a split order handled when 10 items must become two orders? (6) | Split makes linked child orders numbered `<parent>-n`, each with the lines moved to it | `apps/api/src/orders/orders.service.ts` (split, `childOrderNo`) |
| What do Finish and Cancel do to the production order? (6) | Cancel only before anything is produced (with a reason); after progress it is refused. Stock already issued: not built (no stock ledger until Phase 3) | `packages/shared/src/production.ts` (production order action rules) |
| Which of the 14 order types are still used? (6) | All 14 are kept | `packages/shared/src/orders.ts` (ORDER_TYPES) |
| When is Gen ProInvoice used? (6) | **Resolved (01 #39):** from an accepted quotation, or from an order of an advance-payment customer; same numbering and approval | `apps/api/src/sales/sales-docs.service.ts` (QUOTATION_NOT_ACCEPTED) |
| Part code naming rule (group, type, year, serial?) (Still unconfirmed) | Default `{G}{T}{YY}{N:4}`, a company setting; an empty pattern means Design types every code | `packages/shared/src/production.ts` (DEFAULT_PART_CODE_PATTERN), `packages/shared/src/settings.ts` |
| Are Design and Production separate people? (Still unconfirmed) | Two separate seeded roles, Design and BOM, and Production | `packages/shared/src/roles.ts` |
| Order By and Order By 2 on the order (5.2 #9) | Both kept: Order By and a second sales or support person | `apps/api/prisma/schema.prisma` (`ord_order.order_by2_id`) |

## Still unconfirmed (assumptions to verify)

- Locked legacy pages: Management View, Dispatch Challan, Sales Return, Role Master (designs are proposals).
- Whether Design and Production are separate people; whether Owner is view-only (the seeded owner role starts with reports and the audit log only). Approval amounts are each company's settings (01 #7).
- Part code naming rule (group, type, year, serial?).
- Whether the excise registers RG1 and RG23 are needed (probably retired, do not build).
- Cloud provider, data residency, WhatsApp and SMS provider, languages.
- Bill-wise settlement detail in Accounts (the legacy forms do not show it; the open-items design in `11_ACCOUNTS_PROCESS.md` is the proposal).

## Resolved on 2026-12-10 (recorded in 01_DECISIONS.md)

- GST slabs seeded per company (0, 0.25, 3, 5, 18, 40; 12 and 28 inactive), who maintains them, and old documents keeping old rates: standard slabs vendor-maintained and locked, companies deactivate or add their own; dated HSN rates (01 #37).

## Resolved on 2026-12-11 (recorded in 01_DECISIONS.md)

- Who books orders: Support books and edits, Sales views, approval by another user (01 #38).
- Proforma from an accepted quotation, or from an order of an advance-payment customer, same numbering and approval (01 #39).
- Invoice Clearance reads the payment status marked on the order until Phase 4 receipts (01 #40).
- Tax category: on the HSN code with an item override, used by the invoice (0% GST, reported apart), shown on the forms (01 #41).
- The "Assumed by the build" answers are accepted for now (01 #42).

## Later work (owner, 2026-12-11)

- Discount limits per role, with an approval step when a line's discount is above the role's limit (order-entry review 5.2 #6). Not built; the limits will be role settings, never hardcoded.
- Question for the owners: which report do they read each week? (also asked in the flow and pre-sales reviews above). It decides what the Phase 6 owner dashboard shows first.
  - 6e (2026-12-17): the Management View was built with default tiles (04 ReportingModule). Confirm or change them, and say whether top customers, order book by region and red flags (10) are wanted.

## Still open on GST (Phase 2)

- How the tax categories map to the GSTR-1 and GSTR-3B tables (01 #41 stores them per invoice line; the returns are Phase 5 and 6).
- Reverse charge (RCM) on SAC codes for purchase bills, and whether any client needs compensation cess (tobacco only since 22 September 2025): to confirm with a client's CA.

## Resolved on 2026-12-09 (recorded in 01_DECISIONS.md)

- "At least two Admins" (10, proposal): replaced by never zero active Admins (01 #27).
- Who owns which permission key: the module that owns the data, per 05 (01 #24).
- Invoice and gate-pass number patterns (06 shows a legacy company prefix): tenant settings with a neutral default (01 #31).
- Invoice numbers across branches of one GSTIN: one invoice series per GSTIN registration and financial year, shared by its branches; other documents keep a series per branch (01 #36).

## Year-end closing and opening-stock carry-forward (recorded 2026-12-11, slice 3a-2)

Must be designed and built before a company starts its second financial year. Today every stock document and the stock ledger carry fy_code, but balances are worked out from all rows of the branch, whatever the year; the Item Ledger starts each year from the balance before its first date. Open points:
- Does year-end closing post an opening entry for the new year (an OS voucher per branch, godown, location and stock type, at the closing value), or do balances keep running across years with no closing entry?
- Who closes a year (sys.fy close is a flag today), and what is refused in a closed year (stock journals, reversals of an old year's documents, cancellations)?
- Valuation across the year boundary: does the new year start from the closing FIFO layers or weighted-average rate of the old one?
- How are pending documents handled at year-end (drafts and submitted journals, blocks of open orders, challans not yet invoiced)?
- The accounting side (Phase 4) closes the books at the same time: the stock value must agree with the closing stock in the accounts.
- Design written (slice 4c-2, 2026-12-12): docs/17_YEAR_END_CLOSING.md. Its questions for the owner:
  1. Stock at the boundary: balances keep running with a frozen snapshot (proposed), or an OS opening voucher per godown and item? **Decided 2026-12-17 (owner):** balances derived, never typed: the stock ledger keeps running, with the closing quantity and value frozen per branch, godown, location and stock type.
  2. Where the year's profit goes: a Profit and loss account ledger, a reserves ledger, or partners' capital by ratio (a setting)? **Decided (owner):** to reserves, by a closing journal in the old year. The ledger is chosen on the Ledger Mapping page (standard ledger RESERVES). A split to partners by ratio is a manual journal (default taken).
  3. Valuation: continue the old FIFO layers and weighted-average rate (proposed), or restart from the closing value? **Decided (owner):** the FIFO layers are kept (and the weighted-average rate carries on).
  4. Closing stock journal at year end (and reversed on the first day) posted by the system, or by the clients' CAs? **Decided (owner, 2026-12-17):** the soft close proposes it per branch from the Stock Valuation, Accounts approve it, and it is reversed on the first day of the next year. To confirm: a write-down below cost is a separate journal (the proposed amount is always the valuation), and the opening stock a company brings in at go-live goes to the profit and loss stock ledger.
  5. Who closes and re-opens a year: Admin only (proposed), or an Accounts head with its own key? **Decided (owner):** the hard close and the re-open are Admin only, each with a reason. The soft close is done by Accounts (default taken).
  6. Pending old-year documents: refuse the close until they are posted or cancelled (proposed), or move them to the new year? **Decided (owner):** orders, POs, indents and similar stay valid across years. Documents that post or take a number (bills, receipts, GRNs, challans, ...) must be posted or cancelled before the close (default taken); goods on QC hold are a warning to confirm and carry forward on hold (default taken).
  7. One close per company (proposed), or per branch? **Not covered: default taken.** One close per company, every branch together, with one closing journal per branch.
- Decided (owner, 2026-12-17): a cheque that bounces after its year is closed is reversed by a cheque return of the current year. Still to confirm (6a): an invoice of a closed year is corrected by a credit note in the new year, not cancelled.
- Region and industry on the Party Master are masters to pick from (answered 2026-12-17), seeded with the Indian states and a neutral industry list; the Admin edits them. A customer without them is counted under its state and under Not set.

## Found in 6f hardening and not fixed (2026-12-18)

| Severity | Item |
|---|---|
| Medium | Document saves read each line's item and tax rate one query at a time (orders, POs, BOMs, indents, requisitions): about 3 queries per line. Fine up to a few hundred lines. |
| Low | The browser path opens the job card list and form but does not run issue to job card in the browser (no authorised production order is left in its data; still open after 6f2, see 15); the API e2e `phase3-closeout` runs it end to end. The year-end close runs on its own database in `year-end.e2e-spec.ts`; the browser path only opens the page and its checks. |
| Low | Query plans and the restore check ran only in CI: Docker would not start on the build machine. |

## Fixed in pre-go-live polish (2026-12-18), moved out of the lists above

- Rate limits and the sign-in address lock count in Redis when `REDIS_URL` is set: more than one API container may run (DEPLOYMENT.md section 8).
- The Excel reader refuses a file over the size, unpacked-size and row limits before reading its rows, and never loads a whole workbook.
- Issue to job card runs in the browser path (seeded authorised production order in HO).
- The opening balances import has a web page (`/accounts/opening-balances/import`).

## Role matrix check (pre-go-live, 2026-12-18): gaps for the owner to decide

Each step of FULL_TEST_GUIDE.md section 4 that names a role was checked against the seeded role grants and the server's permission keys (lookups behind pick lists included). Gaps clearly meant for the role were granted (05). These were not, because the docs give the right to another role or the step can be done another way. "Blocking": the step cannot be finished as written; "soft": only an optional or prefilled pick list is empty.

| Guide step | Role (user) | Missing key | What the step does | Why not granted |
|---|---|---|---|---|
| 4.2 #8 | Order control (ctrl1) | `ord.invoice_clearance.override` (blocking) | Override and release at Invoice Clearance | 05 gives the override to Admin by default |
| 4.2 #9 | Order control (ctrl1) | `ord.payment_status.edit` (blocking) | Mark payment received on the clearance | The manual marker is Accounts' (01 #40, 05 4a) |
| 4.3 #10 | Quality (qc1) | `mst.party.view`, `mst.item.view` (soft) | List filters on QC Pending | Not needed for the step |
| 4.4 #4 | Production (prod1) | `prd.bom.view` (soft) | Optional BOM pick on a new job card | Optional (default: the order BOM); BOMs are Design's |
| 4.5 #6 | Service (service1) | `sto.grn.create` (blocking) | Receive goods (draft GRN) on a sales return | 05 (5d): Stores receives a sales return; the guide may mean stores1 |
| 4.6 #10, #12 | Accounts (accts1) | `sto.stock.view`, `sto.stock_report.view` | Stock agreement checks | owner1 can do them ("accts1 or owner1") |
| 4.6 #11 | Accounts (accts1) | `rpt.order.view`, `rpt.invoice.view` | Order and Invoice Reports | owner1 can do them |
| 4.6 (all) | Accounts (accts1) | branches WK and PN | "then all branches" | accts1 works in HO only; owner1 has every branch |
| 4.6 #5, #6, #8 | Owner (owner1) | `acc.day_book.view`, `acc.ledger_entry.view`, `acc.cash_bank_book.view` | Day Book, Ledger View, Cash and Bank Book | accts1 can do them; the Owner role lists TB, P&L, BS, GST and the books check only |
| 4.7 #1 | every non-Accounts role (sales2) | `mst.ledger.view` (blocking) | Expense head pick (`/masters/ledgers`) on a staff cash voucher | Every role has staff expenses but only Accounts sees ledgers: grant ledger view widely, or add an expense-head list under `exp.*.create`? |

## Fixed in 6f2 (2026-12-18), moved out of the list above

- 140 by-id queries: every one now carries the company (and branch and year for the document re-reads); a lint test fails on a new one. A Prisma extension was not used: the explicit condition shows in each query and in review.
- A reused refresh token now ends its session (grace 10 s for two tabs refreshing together). Only tokens kept for the refresh window are remembered.
- The readiness check includes Redis when `REDIS_URL` is set.

## Full test guide (6h, 2026-12-18)

- The steps listed in FULL_TEST_GUIDE.md section 8 are written from the code, not run by the browser tests: the first manual pass confirms or corrects them.
- (Checked in pre-go-live polish: see the role matrix table above.) Role permissions for the guide's makers (for example whether Production may submit a job card, or Service a repair job card) were not checked one by one; the guide tells the tester to note a missing button and go on as admin.

## Go-live (6g, 2026-12-18)

- Production host and who owns it; the GitHub reviewers of the `production` environment; where off-server backups go.
- GSP provider, e-mail service and SMS provider with DLT registration (the checklist section E): not chosen. Only the test providers exist.

## Staging site (2026-12-18, docs/STAGING.md)

- Who hosts staging and owns the Oracle Cloud account and the DuckDNS name (or a paid domain), and who gets the site password?
- Site access: basic auth only, or also an IP allowlist of the testers' offices?
- Which branch does staging run: main only, or also branches under review?
- Backups stay on the same server (14 nightly dumps). Should they also be copied off the server, and where?
- How long do testers keep their data before a reset to fresh sample data (weekly, or on request)?

## Accounts reports (slice 4c-2, 2026-12-12)

- Opening balances and earlier years: the reports treat the OPB voucher as the year's opening, and income and expense ledgers start each year at zero with earlier years' profit on one "not closed" line until year-end closing exists (17). Confirm.
- GST summary is read from the GST ledgers of the Ledger Mapping (agrees with the books), not the invoice tax lines; it shows tax only, no taxable value. Is taxable value by rate needed before the GSTR returns (Phase 5)?
- The Owner role starts with the Trial Balance, Profit and Loss, Balance Sheet, GST summary and the books check (not the Day Book or the Cash and Bank Book). Confirm.

## After-sales and support (Phase 5, 2026-12-17)

- Email and SMS provider (and WhatsApp): which, and with what sender, templates registered with the operator (DLT) and bounce handling? Only the FAKE test providers exist; production refuses them, so nothing is sent until an adapter is built (5g).
  - 6c (2026-12-17): email can go through the company's own mail server (SMTP) once its account is entered. Still open: which GSP (its API document and sandbox are needed), which SMS provider, and whether bounced mails must be tracked.
- Scheduled jobs (6d): the hours, days and people of each job are defaults taken by the build (04 JobsModule); confirm them. Should customers get overdue and warranty reminders too, and from when?
- The legacy dropdowns not captured in 12: Type Of Service, how an inquiry came, Visit Type, FR Type, Item Type and Dispatch Type of a free replacement request. The build uses a neutral first list for each (5a, 5f); confirm or send the real options.
- Staff expenses (5h): is "approved by the reporting head, or by any approver when there is none" right? Should an employee have a link to their vendor account instead of choosing it on each claim? Is a petrol rate per km a company setting? Should the legacy "Events" entry be built?
- Free replacement (5b): is input GST on goods given free to be reversed? Should a request for goods out of warranty be allowed with an override instead of being refused?
- Repair (5c): is an inspection fee charged when a machine cannot be repaired? May a machine go back before a chargeable repair is paid (today only the close waits for the invoice)?
- Sales return (5d): is a customer credited for goods QC rejects (the build credits everything inspected)? Is credit allowed on an invoice of another branch?
- Challan returns (5e): is a sample the customer keeps billed, and how does that close the challan line?
- Sales activity (5f): are Daily Diary, Minutes of Meeting and the exhibition register still used (12 Sales 2.3, 2.4, 6)?
