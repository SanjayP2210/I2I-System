# NestJS modules

Each module lives in apps/api/src/<name>/ with controller, service, DTOs and a spec. Modules talk through events or exported services, not by reading each other's tables.

| # | Module | Cluster | Purpose | Phase |
|---|--------|---------|---------|-------|
| 1 | Auth | System | Login, JWT, refresh, devices | 1 |
| 2 | Tenant | System | Tenant, branch, financial year | 1 |
| 3 | Users | System | Users and role assignment | 1 |
| 4 | Roles | System | Role Master, permissions, hidden fields, approval limits | 1 |
| 5 | Masters | Masters | Party, item, ledger (later groups, UOM, tax, terms) | 1 |
| 6 | Numbering | System | Document number series | 1 |
| 7 | Workflow | System | Maker-checker, approvals, limits | 2 |
| 8 | Audit | System | Audit log writing and viewing | 1 |
| 9 | Attachments | System | File upload and links to documents | 2 |
| 10 | Notifications | System | In-app, WhatsApp/SMS/email | 3+ |
| 11 | Sales | Sales | Visit, quotation, proforma | 2 |
| 12 | Orders | Orders | Order entry, clearance, stock block, planning | 2 |
| 13 | Purchase | Purchase | Shortage, indent, PO, vendor bill | 3 |
| 14 | Stores | Stores | Gate pass, GRN, stock ledger, issue, transfer | 3 |
| 15 | Quality | Quality | QC inspection, rejection | 3 |
| 16 | Production | Production | Production order, BOM, completion | 4 |
| 17 | Dispatch | Dispatch | Challan, serial numbers, sales return | 4 |
| 18 | Accounts | Accounts | Invoice, receipts, vouchers, ledgers, ageing | 5 |
| 19 | Service | Service | Tickets, warranty | 6 |
| 20 | Expense | Expense | Claims | 6 |
| 21 | Communication | Communication | Templates, message log | 6 |
| 22 | Reports | Reports | Reports and Management View | 6 |
| 23 | Integrations | Integrations | GSP e-invoice and e-way bill | 5 |

## Events (names are fixed, payload carries tenantId and the document id)
quotation.accepted, order.confirmed, order.cleared, grn.posted, qc.accepted, qc.rejected, production.completed, invoice.cleared, invoice.issued, receipt.allocated.
