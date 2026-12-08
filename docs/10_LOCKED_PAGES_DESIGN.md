# 10 Locked pages: proposed design

Four pages were locked ("no rights") in the legacy login, so their real purpose is unconfirmed: Management View, Dispatch Challan, Sales Return and Role Master. The designs below are assumptions based on how manufacturing ERPs normally work. Confirm each with the client.

#### Management View (owner dashboard)

Purpose: one screen where the owner sees the business without opening reports. View only, for Owner and Admin.

Layout: cards for orders booked, confirmed, invoiced, received and pending balance; a monthly trend of order book against invoicing; tables for top 10 customers, order book by region and orders by status; a red-flag column (hard stops, QC waiting over 7 days, overdue POs, payments due).

Filters: branch, financial year, month range. Every number opens the list behind it.

Replaces Order Booking, Order Region, Order In Hand, Pending Order Summary and Party Balance as separate pages.

#### Dispatch Challan

Purpose: the delivery document for goods that leave before an invoice, or without a sale (samples, job work, repair returns).

List: challan number (prefix {T}/DC), date, party, order, status, transporter, vehicle.

Form: party and ship-to with GSTIN, reference order or production order, item lines with quantity and serial numbers, challan type (against order, sample, returnable, repair return), transporter and e-way bill details.

Flow: created from a cleared order, takes serial numbers from Dispatch Sr. No., converts to the invoice in one click. A returnable challan stays open until the goods return.

Rules: stock leaves on the challan; old open challans escalate; the Billing head authorises.

To confirm: whether a challan is raised before every invoice, or only a gate pass.

#### Sales Return

Purpose: goods a customer sends back (rejection, wrong supply, warranty) and the money that follows.

List: return number (prefix {T}/SRT), date, party, original invoice, reason, status.

Form: pick the original invoice to fill items and serial numbers; return quantity; reason (damaged, wrong item, quality, excess); decision (replace, repair, credit).

Flow: return request, goods received as a GRN of type customer return, QC inspects, then one outcome: a replacement order, a repair job card, or a credit note.

Rules: quantity cannot exceed what was invoiced; serial numbers must match; the credit note reverses the receivable and the GST.

Shares one return record with Free Replacement Req.

#### Role Master

Purpose: defines what each role can do and who holds it. Admin only.

Layout: the 12 roles on the left with user counts; on the right tabs for Screens (one row per screen with view, create, edit, approve, export and print), Limits (approval amounts and branch scope), Fields (hidden fields) and Users.

Tools: copy rights from another role, and a search that answers who can do this screen.

Rules: changes apply on the user's next request (no new sign-in needed), every change is logged with old and new rights, the Admin role always keeps Users: Edit and Role Master: Edit, and the company never has zero active Admins (01_DECISIONS #26, #27).

To confirm: how rights are set in DevERP today and who maintains them.


## Decisions already taken by the owner for these pages

- Role Master is built first (Phase 1) because all security depends on it. It has a screen-by-role grid with View, Create, Edit, Approve, Export and Print, hidden fields (for example Purchase Rate) and approval limits.
- Dispatch Challan: whether a challan is mandatory before an invoice is a **tenant setting** (`challanRequiredBeforeInvoice`). A cleared order converts to a challan in one click, and a challan converts to an invoice in one click.
- Sales Return: choosing the original invoice fills items and serial numbers.
- Management View is built last (Phase 6), when live data reports exist.
- Applying a role change takes effect on the user's next request (the review requested a per-request permission check instead of "next login"). Built: permissions are read from the database on every request.
- Role Master edits every role, Admin included; the Admin role keeps `sys.role.edit` and `sys.user.edit`; never zero active Admins (replaces "at least two Admins"). See `05_ROLES_PERMISSIONS.md`.
