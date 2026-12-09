# 00 Overview: what we are building and why

## The product

**I2I ERP System** is a multi-tenant, cloud manufacturing ERP for small and mid-size Indian make-to-order manufacturers (machinery, engineering, fabrication), sold as a subscription. It follows the workflow of a legacy system (DevERP 4.0) that the owner studied through 98 pages in a Support login and the Accountant login, but it is a new build with the unused pages removed and the controls tightened. Logo: isometric cube, navy #0F2A43 and teal #14B8A6, font Space Grotesk (see `brand/`). UI mockups are in `docs/design/`.

Do not copy the legacy product's code, database, branding, help text or pixel layouts. Build from the functional specification in these docs. No live client data is stored in this project.

## The promise

One order number tracked from booking to BOM, purchase, receiving, QC, issue, dispatch and invoice, with GST built in, and two hard gates: **Order Clearance** (before production commits) and **Invoice Clearance** (before an invoice can be raised).

## Who it serves (12 roles)

admin, owner, sales, order_control (Support), design, production, purchase, stores, quality, billing (Dispatch), accounts, service. See `05_ROLES_PERMISSIONS.md`.

## Document map (read in this order)

| File | What it holds |
|---|---|
| `CLAUDE.md` (repo root) | Rules and read order, loaded every session |
| 00 OVERVIEW | This file |
| 01 DECISIONS | Choices already made. Do not re-ask |
| 02 ARCHITECTURE | Stack, layers, hard rules |
| 03 DATABASE | Conventions and every table by module |
| 04 MODULES AND EVENTS | NestJS modules, events, API and cross-cutting services |
| 05 ROLES PERMISSIONS | 12 roles, permission keys, approvals, scope, hidden data |
| 06 FLOWS | Order to cash, purchase to pay, gates, numbering, statuses, business rules, BOM and QC rules |
| 07 PAGES AND ROUTES | All pages with route, role and phase |
| 08 PAGE GUIDE | How each page behaves, cluster by cluster |
| 09 LEGACY PAGE MAP | 98 legacy pages and what each becomes |
| 10 LOCKED PAGES DESIGN | Management View, Dispatch Challan, Sales Return, Role Master |
| 11 ACCOUNTS PROCESS | Accounting flows and payment matching |
| 12 SCREEN REFERENCES | Field-level legacy detail: sales and orders, stores and production, accounts |
| 13 UX GUIDELINES | Screen rules |
| 14 BUILD PLAN | Phases 0 to 6 and the done-when test |
| 15 CURRENT STATUS | What is built now (update every session) |
| 16 OPEN QUESTIONS | What still needs an answer |

## The nine clusters

A Sales and pre-sales. B Order control and planning. C Purchase. D Stores and quality. E Production. F Dispatch and invoice. G Accounts. H After-sales. I Admin and masters.

## Glossary

| Term | Meaning |
|---|---|
| Tenant | One customer company using the SaaS. Everything is scoped by tenant_id |
| Branch, FY | Branch and financial year (April to March). Chosen at login; they scope data and numbering |
| Maker-checker | Entry By and Auth By must be different people |
| Order Clearance | Gate where Support confirms the order (payment terms, advance) so production can commit |
| Invoice Clearance | Hard stop before invoicing. Only Admin can override, with a logged reason |
| GRN | Goods receipt note, raised by Stores. Stock sits in QC hold |
| GAM / QC Inward | Goods acceptance memo: QC accepts or rejects quantity from a GRN |
| Indent | Request to Purchase for material |
| BOM, order BOM | Bill of materials. The master BOM is per product model; the order BOM is a per-order copy Design may change |
| Challan (DC) | Dispatch challan. Mandatory before invoice only if the tenant setting says so |
| GSP | GST Suvidha Provider: the API provider for e-invoice and e-way bill |
| IRN | Invoice reference number from the e-invoice portal |
| Three-way match | PO, accepted GRN quantity and vendor bill must agree before payment |
| Open item | An invoice or bill balance that receipts and payments are allocated against |
| RGP / NGP | Returnable and non-returnable gate pass |
| HSN | Goods classification code for GST |
