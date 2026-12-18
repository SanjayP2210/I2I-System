# 08 Page-by-page guide

How each screen of the new ERP works, cluster by cluster, in the order a user meets them. Every list page has the same tools: search, saved filters, group by, export and a New button. Every document has Entry By, Auth By and a change history, and every document number is a link. Pages marked (assumed) were locked in the legacy login and follow the proposed design in `10_LOCKED_PAGES_DESIGN.md`.

**Behaviour on every page since 6f**: too many requests from one computer in a minute shows "Too many requests from this computer. Try again in N seconds." (429); a file that is not a real Excel (.xlsx) file is refused on upload with "Upload an Excel file (.xlsx)"; a session ends 90 days after sign-in however often it was used (sign in again); the vendor bill print leaves the rates out for a role that hides the purchase rate, as its page does.

### A. Sales and Pre-sales

| Page | What the user does | What the system does | Next |
|---|---|---|---|
| Inquiry Entry | Sales records a lead: customer or prospect, contact, how it came, the products, what each needs (quotation, service) and the next action | Numbers it (INQ); refuses a prospect that is already a party; shows follow-ups due in My work; makes the quotation or service request from its lines | Visit, quotation or service request |
| Visit Entry | Sales or Service records a visit with type, people, products, outcome and next action ({T}/VR) | Links to the inquiry; adds the next action to My work; hands off like an inquiry | Quotation or service request |
| Sales Activity | One page for daily diary, minutes of meeting, application update, exhibition entry and visit report | Groups entries by customer and by day | Reports and follow-ups |
| Customer Quotation Entry | Picks the party and items, sets price, business terms and payment terms ({T}/QT) | Fills prices from the item master; Sales head authorises; PDF is produced; Open and Close are filters on the list | Proforma or order |
| Proforma Invoice | Raised when the client must pay in advance ({T}/PRO) | Copies items from the quotation; tracks the advance received | Order Entry |
| Order Entry | Converts an accepted quotation with one click, or books directly; sets order type and the client PO number ({T}/OP; `OB` is only the status of imported legacy orders) | Copies items, terms and prices; status moves from Booked to Authorised after Auth By | Order Clearance |
| Customer Setup | Maintains the client's addresses, GSTIN, payment terms and contacts | Duplicate check on GSTIN and name; fills city and state | Used by every order |

### B. Order Control and Planning

| Page | What the user does | What the system does | Next |
|---|---|---|---|
| Order Clearance | Order control opens an authorised order and sets the confirmed amount, production quantity, material rate and the Make Invoice flag | Checks credit and payment terms; checks that every item has a BOM and raises a Design task if one is missing | Stock Block |
| Order Stock Block | Reserves stock against the order lines | Shows free stock and shortage per item; a hold, cancel or split releases the block automatically | Planning |
| Production Planning | Sets design, purchase and production dates per order on one board | Warns when a date clashes with a shortage; updates the order timeline | Production order |
| Order Report | One report for booking, region, in hand, pending summary, stock, BOM and PO status, and pending lines | Filters by month, region, customer and status; every figure opens the list behind it | Management View |
| Invoice Clearance | Order control lists orders ready to invoice and releases them | Hard stop: payment terms must be met; only Admin can override, with a reason that is logged and reported | Invoice Entry |

### C. Purchase

| Page | What the user does | What the system does | Next |
|---|---|---|---|
| Material Shortage List | Purchase reviews what is short for confirmed orders | Calculates need from BOMs against stock and open POs; creates a draft indent | Indent List |
| Indent List | Purchase or Factory raises or edits an indent ({T}/IND), optionally against an order or production order | Approver authorises; approved indents group by vendor into draft POs | Purchase Order |
| Purchase Order | Reviews the draft PO, sets terms, tax, QC type and the order it serves ({T}/G/POI) | Fills vendor prices; checks the approval limit; sends to the vendor after Auth By | Gate Pass and GRN |
| Purchase Lines View | Tracks pending indent, PO and requisition lines | One list with pending quantity and delivery date; overdue lines escalate | Follow-up with the vendor |

### D. Stores and Quality

| Page | What the user does | What the system does | Next |
|---|---|---|---|
| Gate Pass | Security or Stores records returnable and non-returnable movement in and out | Links to a PO or challan; open returnable passes show their age | GRN |
| Goods Receipt Note | Stores opens the GRN from the PO; quantities are pre-filled; enters what arrived ({T}/GR) | Every line starts on QC hold; stock is not yet available | QC Inward |
| QC Inward | Quality inspects each line and records accepted and rejected quantity ({T}/QC) | Accepted quantity releases stock; rejected quantity creates a rejection memo and a debit note draft | Stock, Vendor Bill |
| GRN and Pending Views | Stores and Quality watch what is waiting | One list with age: GRNs waiting for QC, GRN lines, job-card GRNs | QC Inward |
| Daily Inspection | Quality records measured deviations on machined parts with accept, conditional accept, rework or reject quantities | Keeps a history per item and per vendor | Production decisions |
| Stock reports | Item Stock Statement, Stock in WIP, Item Consumption and Min/Max, rebuilt | One stock view per item: stock, WIP, reserved, shortage, consumption and reorder level | Indents |

### E. Production

| Page | What the user does | What the system does | Next |
|---|---|---|---|
| Bill of Material | Design builds a multi-level BOM: lines with make or buy source, sub-BOM, drawing revision, vendor; copies from another BOM; locks it | Part codes are created with the BOM; a locked BOM cannot change without a revision; shows cost roll-up and linked orders | Production order |
| Prod. Order List | Production creates an order of one of three types: S.O. Production ({T}/PROD against an order), Sub Production (child of a parent) or Production Stock | Shows material availability per line as red or green; Auth By releases it; order status moves to Part Execute then Executed as work completes | Invoice Clearance |

### F. Dispatch and Invoice

| Page | What the user does | What the system does | Next |
|---|---|---|---|
| Invoice Entry | Billing opens the draft that Invoice Clearance created; checks party, ship-to, items, HSN and tax, business terms, transporter | Picks the type (GST Tax, GST Service, GST OGS, Free Replacement); numbers it (REG, RES, REFOC); Billing head authorises; the e-invoice IRN and e-way bill are generated in line | Dispatch Sr. No. |
| Dispatch Sr. No. | Stores scans or enters the serial number of each machine per invoice line | Writes to the serial register linked to item, production order, invoice and warranty | Goods leave |
| Dispatch Challan (assumed) | Dispatch raises a challan for goods that leave before an invoice or without a sale | Takes serial numbers from Dispatch Sr. No.; stock leaves on the challan; converts to the invoice in one click | Invoice Entry |
| Challan Returns | Stores opens an issued returnable or sample challan and enters what came back, with its serial numbers | Lists what is still out and what is overdue; makes a draft return GRN; the goods wait on QC hold once another user authorises it | GRN, then QC inward |
| Invoice Report | One report for invoice list, industry, region summary, dispatch details, pending orders and production-invoice links | Filters by period, party, region and industry; exports | Management View |

### G. Accounts

| Page | What the user does | What the system does | Next |
|---|---|---|---|
| Vendor Bill | Accounts enters the supplier's bill against a PO and GRN | Shows the three-way match (PO, accepted GRN quantity, bill); flags any difference; Checked By then Auth By | Payment |
| Payment | Accounts selects the supplier's open bills and pays | Pays accepted quantity only; reduces the payable by any debit note; blocked until the match passes | Ledger |
| Receipt | Accounts records a customer receipt and allocates it to invoices | Allocates against the open items the invoice created; handles part and advance receipts | Ledger |
| Journal, Debit and Credit Notes | Accounts posts adjustments; debit note comes from a rejection, credit note from a sales return | Drafts are created automatically from the source document; Accounts head approves | Ledger |
| Ledger View, Party Balance, Form Receivable | Accounts and Owner read ledgers, balances and receivable ageing | Paged and indexed; ageing by party; drill from a balance to the open items | Follow-up on dues |
| Ledger Master, Currency Master, Payment Terms List | Accounts maintains ledgers, 6 currencies and the payment terms | Payment terms are structured (advance %, balance %, trigger, days); legacy ledger boxes are not carried over | Used by orders and bills |
| Import Opening Balances (`/accounts/opening-balances/import`) | Accounts downloads the template (Excel, CSV or the allowed values: the company's ledger and party codes), fills ledger balances and customers' and vendors' open bills, uploads it and clicks Check file | Shows the branch and year it goes into; checks every row and the entry as a whole and saves nothing: rows, ready lines, problems (Excel row and message; "Whole file" for one live entry per branch and year), and for a clean file ledger lines, customer bills, vendor bills, total debit and credit and the suspense difference; the error list downloads as CSV. Confirm is possible only after a clean check: all or nothing, one draft entry saved; the result shows what was imported and opens the draft | The draft is submitted and approved by another user on the Opening Balances page |

### H. After-sales

| Page | What the user does | What the system does | Next |
|---|---|---|---|
| Service Request | Service records a client's call ({T}/SR) with machine serial number and problem | Finds the machine and warranty from the serial register; assigns an engineer | Visit, repair or replacement |
| Free Replacement Req | Service picks the invoice the goods were billed on and adds the faulty serial numbers or items (under warranty), or other items supplied free of cost; submits | Checks the warranty on the date and the quantity left on the invoice; another user approves on the value of the goods; the approval makes the free-replacement order at 100% discount, invoiced on the FOC series with no payment step and nothing posted | Order Entry, then Invoice Entry |
| Repair JobCard | Stores receives the machine on a GRN of type Repairing material; Service makes the job card from it, finds the machine by its serial, lists parts and labour, submits; after the repair records the result and test report | Checks the warranty; another user approves the parts and labour; done issues the parts from stock; a chargeable repair makes a service order, a warranty one none; the machine goes back on a repair-return challan | Order Entry and Invoice Entry (chargeable), Dispatch Challan, then Close |
| Sales Return | Sales or Service picks the invoice, the serial numbers or quantities that come back, the reason and the decision; Stores receives the goods; Quality inspects | Keeps quantities within the invoice; another user approves the value; the goods wait on QC hold; settling makes a free order, a repair job card or a draft credit note | Credit note, Order Entry or Repair JobCard |

### I. Admin and Masters

| Page | What the user does | What the system does | Next |
|---|---|---|---|
| Party Master | Maintains customers, suppliers, principals, transporters and group companies in one record with roles | Mandatory category, region and industry; duplicate check on GSTIN and name; GSTIN lookup | Used everywhere |
| CITY | Maintains country, state and city | Validates the party address and fills the state code for GST | Party Master |
| Item Master | Stores, Design and Purchase maintain items in one record; each role sees its own columns | Auto prefix for part codes; vendor price grid, godown min and max, serial flag; Admin, Basic, Sales, Stores and Vendor views become role views | BOM, orders, POs |
| User Master | Admin creates users and sets the reporting tree | Assigns roles and branch; a user cannot approve their own documents | Role Master |
| Role Master | Admin sets screen rights, approval limits, hidden fields and users per role, for the 12 seeded roles (the Admin role included) and the company's own roles | Applies on each user's next request, without signing in again; every change is logged; the Admin role always keeps Users: Edit and Role Master: Edit; the company never has zero active Admins | All pages |
| Computer Registration | Admin approves a device before a user can log in from it | Blocks unregistered devices | Login |
| Communication | Admin and Sales write email and SMS templates, send one message to a party, or prepare a bulk message (customers or vendors, a state, or chosen parties) | Leaves out parties with no address or who asked for no promotions; another user approves a bulk message; sends in the background with retries and logs every message | Message log |
| Staff Expense Module | Staff enter cash vouchers, petrol bills, T.A. bills and tour advances for themselves | Routes to the reporting head for approval (never the claimant); an approved claim is booked to its expense heads and owed to the employee, which Accounts pays as a vendor payment with allocation; a tour advance is paid as an advance and allocated to the T.A. bill | Accounts (Vendor Payments) |
| Year-end Closing | Accounts checks a finished year and soft closes it; an Admin who did not soft close it hard closes it, or re-opens it, with a reason | Each check links to what it found; a warning must be confirmed. The hard close posts the profit or loss to reserves, locks the year and shows the proof that the next year opens with the same ledgers, open bills and stock. Nothing is typed | Books Check, Ledger Mapping, Financial Years |
| Print layout | Admin sets the logo, address, GSTIN, bank details and closing lines once | Every document and report prints with them; a branch with its own address and GSTIN prints those | Settings |
| Email and GSP connections | Admin chooses the email provider and the GSP, enters the server, addresses and password, and tests each | Shows Not configured with what is missing, Test provider or Ready; a test signs in and sends nothing | Settings, Message Log, Pending IRN |
| Scheduled Jobs | Admin switches each reminder on, sets its hour and limits, and can run it now | Shows the last run and a run log with how much was found and mailed; mails go to users of the company, never to customers | Email and GSP connections, Message Log |
| Management View (assumed) | Owner reads the dashboard: orders booked, confirmed, invoiced, received, balance, top customers and red flags | Every figure opens the list behind it | Reports |
| Management View (built 6e) | Owner chooses the period and one or all branches and reads sales, collections, ageing, payables, stock, shortages, production, approvals and service | Every tile opens its report with the same filters, when the role may see it; values of stock are hidden with the purchase rate | Invoices, Receipts, Receivables, Payables Ageing, Stock Valuation, Shortage List, Production Orders, Service Requests |
| Menu, search and profile | Everyone uses the sidebar, Ctrl K search and My work; password change is in the profile menu | Replaces Menu List, Calculator, Help File and Change Password pages | Any page |
