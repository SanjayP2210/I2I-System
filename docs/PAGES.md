# React pages and routes

Routes are under apps/web/src/pages/<module>/. Every page needs a permission; the router hides what the user cannot view.

## Phase 1 (system and masters)
| Page | Route | Permission |
|------|-------|-----------|
| Login | /login | public |
| Home (shell) | / | any signed-in user |
| Role Master | /system/roles | sys.roles.view |
| Users | /system/users | sys.users.view |
| Settings | /system/settings | sys.settings.view |
| Audit Log | /system/audit | sys.audit.view |
| Data Import | /system/import | sys.import.create |
| Party Master | /masters/parties | mst.party.view |
| Item Master | /masters/items | mst.item.view |
| Ledger Master | /masters/ledgers | mst.ledger.view |

## Phase 2 (sales and orders)
Visit, Quotation (list, form, view), Proforma, Order Entry, Order Clearance, Stock Block, Planning, My work inbox.

## Phase 3 (purchase, stores, quality)
Shortage, Indent, Purchase Order, Gate Pass, GRN, QC, Rejection, Vendor Bill (three-way match), Stock ledger, Issue, Transfer.

## Phase 4 (production, dispatch)
Production Order, BOM, Completion, Dispatch Challan, Serial numbers, Sales Return.

## Phase 5 (accounts, GST)
Invoice Clearance, Invoice (IRN and e-way bill), Receipts and allocation, Vouchers, Ledger, Ageing, GSP settings.

## Phase 6 (service, expense, communication, reports)
Service tickets, Expense claims, Message templates, Reports, Management View (owner dashboard, built last).

Total target: about 70 pages after merging and removing unused legacy pages.
