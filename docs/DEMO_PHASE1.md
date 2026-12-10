# Phase 1 demo guide (sample data)

A 20-minute walk through what Phase 1 delivers: masters that can be created, approved and imported, and permissions that hide screens. Every name, code and amount below is invented. Do not demo on a client's data.

## 1. Set up (once)

```
npm install
npm run db:up                      # Postgres in Docker
npm run db:migrate                 # apps/api/.env holds DATABASE_URL and JWT_SECRET
SEED_TENANT_CODE=DEMO SEED_TENANT_NAME="Sample Engineering Works" SEED_ADMIN_PASSWORD=<choose one> npm run db:seed
npm run dev:api                    # http://localhost:3000, API description at /docs
npm run dev:web                    # http://localhost:5173
```

The seed makes one company (code DEMO), a Head Office branch (HO), the year 2026-27, the 12 standard roles, the standard data (states with GST codes, units, GST rates, currencies) and the user `admin`.

## 2. Sign in and set the company up (as admin)

1. Sign in with company code DEMO, user `admin`.
2. **Branches**: add `WK`, "Sample Works". Sign out and in again: you now choose the branch and year after sign-in.
3. **Settings**: turn on "Approve new and changed masters". Under Security, set the shortest password to 10 and the lock after 3 failed sign-ins for 5 minutes.
4. **Users**: add `meera.sales` (role Sales, branch HO). Try the password `Password123`: refused as too common. Use a long, uncommon one.
5. **Role Master**: open Stores and hide the purchase rate.

## 3. Masters, approval and permissions

1. **Party Master**, New: code `SP-001`, "Sample Pumps Pvt Ltd", Vendor, GSTIN `24AAACS1234F1Z5` (the state fills in as Gujarat). Save: status "Waiting for approval".
2. Sign in as a second admin (add one in Users) and open **Pending Approvals** (sidebar, Masters): approve SP-001. The first admin cannot approve their own entry.
3. **Approval Rules**: add a rule for Masters: Party Master, step 1, from 0, approver role Admin. "Who approves?" shows the chain.
4. **Number Series**: open Quotation for WK and set `{T}/{B}/QT/{FY}/{N}`, padding 4. The preview shows `DEMO/WK/QT/2627/0001`.
5. Sign in as `meera.sales`: the sidebar shows only her clusters; Role Master, Users and Settings are not there, and their addresses say "no access".

## 4. Import from Excel (Data Import)

Make three small sheets (first row is the header) and load each with Preview first, then Import:

| Sheet | Header | Sample rows |
|---|---|---|
| Parties | code, name, type, gstin, state, city | `SC-101, Sample Castings, CUSTOMER, , Maharashtra, Pune` and `SC-102, Sample Forge, VENDOR, 27AAACF0000A1Z5, , Nashik` |
| Items | code, name, uom, salesrate, purchaserate | `IM-120, Sample Impeller 120 mm, NOS, 1450, 900` and `SH-25, Sample Shaft 25 mm, NOS, 600, 380` |
| Ledgers | code, name, group, openingbalance | `CASH, Sample Cash in Hand, ASSET, 25000` and `SALES-GJ, Sample Sales Gujarat, INCOME,` and `BAD-1, Wrong Group, CAPITAL,` |

The preview counts clean rows, errors (BAD-1: invalid group) and duplicates; Import loads only the clean rows. With approval on, imported masters wait in Pending Approvals. A user whose role hides the opening balance or purchase rate imports the rest of the row; the hidden column stays empty.

## 5. Lists, saved filters and export

1. **Party Master**: filter Type = Vendor, Status = Active; Save filter as "Active vendors". Clear it and pick it again from Saved filters.
2. **Export** downloads the filtered list as Excel. It shows only for roles with the Export right; a role that hides the purchase rate gets an Item export without that column. Each export is in the Audit Log.

## 6. Sign-in security and audit

1. Sign out and try `meera.sales` with a wrong password three times: the fourth try, even with the right password, says "Too many failed sign-ins for this username. Try again in 5 minutes".
2. As admin, **Users** shows the lock; setting a new password lifts it.
3. **Audit Log**: the lock (LOGIN_LOCKED), approvals, imports, exports and every change, with who and when.

## Checks behind the demo

`npm test` (unit), `npm run test:e2e` (API, each run on its own database), `npm run test:ui` (the browser path above: sign in, branch and year, party, item, number series, approval rule) and `docs/openapi.json` (the API description, `npm run docs:openapi`).
