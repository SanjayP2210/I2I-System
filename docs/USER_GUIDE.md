# User guide by role

One short section for each of the 12 seeded roles: what the person does and where. Menu names are the ones in the sidebar
(an Admin can change what a role sees on the Roles page, so a person may see slightly more or less). Rules that apply to
everyone come first.

## For everyone

- **Sign in** with the company code, your user name and password, then choose the **branch** and the **financial year**.
  You work in one branch and one year at a time; change them from the header.
- **My work** (menu) lists the documents waiting for you to approve.
- **Maker and checker**: you can never approve or reject a document you entered. Another person does it.
- A document goes: **Draft, Submit, Approve** (it gets its number when the last approval is given). A rejected document
  comes back to you with the reason; change it and submit again. If someone else saved it while you were editing, the page
  says so: open it again and redo your change.
- You may not see some amounts (for example purchase rates) if your role hides them. That is intended.
- Search anything with **Ctrl+K**. Lists have filters, and **Export** (Excel or PDF) where your role allows.
- Cancel a posted document only with a reason; the system posts the reversal.

## Admin
Company setup and people. **Users** and **Roles** (who can do and see what), **Approval Rules**, **Settings** (number
patterns, security, print profile), **Number Series**, **Ledger Mapping**, **Registered Devices**, **Audit** (every change),
**Scheduled Jobs**, **Data Import** (first load of masters), **Year-end Closing** (with Accounts). Keep a second Admin so a
lost password can be reset.

## Owner / Management
Looks, approves large amounts. **Management View** (sales, production, stock, receivables and payables at a glance),
**Trial Balance, Profit and Loss, Balance Sheet, GST summary, Books Check**, the order and invoice reports, **Audit**. Approves
documents above the limits set in the Approval Rules.

## Sales
**Inquiries** and **Visits** of prospects (with a next action), **Quotations**, **Proformas**, the order view and the party
view, **Messages** (templates and bulk messages, approved by another user). Creates customers on the Party Master.

## Order control and planning
Books the **Order** (checks it, approves, then **clears** it: payment terms confirmed and advance), blocks stock for it,
releases it to planning, and handles **Invoice Clearance** (the stop before an invoice; an override needs a reason and a
second person).

## Design and BOM
**Part codes** (items), the master **Bill of materials** (BOM) and each order's BOM (copied from the master). Submit a BOM;
another user approves it.

## Production
**Production orders** (only for a cleared order whose BOM is ready), progress entries, **Job cards** (issue of material,
process times, produce item), the **Daily inspection**, and requisitions for material.

## Purchase
**Shortage** list and **Indents**, **Pending indents** to **Purchase orders**, vendor prices, vendors. A PO is approved by
another user and can be printed.

## Stores
**Gate pass**, **GRN** (goods received against a PO, on QC hold until Quality accepts), **Requisitions** and **Issues** to
production, **Issue returns**, **Stock Statement**, **Item Ledger**, stock journals, **Opening Stock**. Stock reports show
only usable stock unless you choose otherwise.

## Quality
**QC inward** (accept or reject goods from a GRN; rejected goods go to the rejected bay and a **rejection memo** is raised),
**Daily inspection**. A failed inspection shows on the job card.

## Dispatch and billing
**Invoices** from released orders (GST type, serial numbers of machines, e-invoice and e-way bill), **Challans**, serial
numbers. Prints invoices. The invoice is approved by another user and then posted to accounts.

## Accounts
**Receipts** (allocated to open invoices), **Vendor bills** (three-way match with the GRN), **Payments**, **Journals**,
**Credit and debit notes**, **Opening balances**, the **Day Book**, Cash and Bank Book, **Receivables** and **Payables**,
**Trial Balance**, the **Books Check**, **Staff expenses**, and **Year-end Closing** (soft close with the closing stock
journal; the hard close and re-open are the Admin's).

## Service
**Warranty Register** (by serial number), **Service requests** (assigned, closed with remarks), **Free replacements**,
**Repair job cards**, **Sales returns** and challan returns, visit reports.
