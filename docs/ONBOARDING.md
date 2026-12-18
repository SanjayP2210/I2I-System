# Onboarding a new company

How the person who runs the system sets up a new customer's company. Sample names below are invented.

## 1. Create the company

On the server, in `infra/staging` (the production stack uses the same compose file, see DEPLOYMENT.md):

```
docker compose run --rm api onboard \
  --code=ACME --name="Acme Works Pvt Ltd" --fy-start=2026 \
  --branch=HO:"Head Office":24AABCA1234F1Z5 --branch=WK:"Works" \
  --admin-user=admin --admin-name="Acme Administrator" --admin-email=admin@acme.example
```

- `--code`: the company code users type at sign-in: 2 to 20 capital letters or digits, unique.
- `--fy-start=2026`: the year starts on 1 April 2026 (year code 2627). Pass the year the customer's books start in.
- `--branch=CODE:Name[:GSTIN]`: one per branch. The GSTIN sets the branch's state.
- Everything is created in one transaction: if anything fails, nothing is created. Run it again after fixing the input.

The script creates: the company with its default settings (number patterns, approval and security settings), India's
states, the GST rate slabs, regions, industries, units, currencies, location types and rejection reasons, the 12 seeded
roles with their permissions, the first financial year, the branches, and the Admin user (working at every branch).
Parties, items and godowns start empty (the standard ledgers come with the standard data).

**The Admin password is printed once on the screen, in the line "Admin password (shown once, not saved anywhere)".**
It is not written to any file or log and cannot be shown again. Copy it into a password manager now and send it to the
customer's Admin through a different channel from the user name. The Admin changes it at the first sign-in (Profile).
If it is lost, another Admin resets it on the Users page. Keep a second Admin user for that purpose.

## 2. First sign-in and setup (the customer's Admin)

1. Sign in with the company code, `admin` and the password; choose a branch and the year. Change the password.
2. Settings: company name and print profile (logo, address, bank details), the number patterns, approval rules and the
   passwords rules.
3. Users and Roles: create a user for each person, with the seeded role that matches the job (see
   [USER_GUIDE.md](USER_GUIDE.md)), and the branches they work in. Create the approvers' rules on the Approval Rules page.
4. Godowns (and locations) for each branch; the Ledger Mapping (the standard ledgers the postings use).

## 3. Load the existing data (Data Import)

Menu: Data Import. For each kind download the template (Excel, CSV, and the list of allowed values: they are read from
this company's own masters), fill it, **Preview**, and import. The tool is all or nothing: if one row has a problem,
nothing is imported, and the error list (row number and what to change) can be downloaded as a CSV. Maximum
`IMPORT_MAX_ROWS` (10,000) rows per file.

Load in this order, because each depends on the one before:

1. HSN and SAC codes, then Cities (a party's new city is also added automatically).
2. Customers and Vendors (regions and industries must be names from the Allowed values; add a missing one on the Regions
   or Industries page first).
3. Items (units and HSN codes from the masters).
4. Ledgers (with an opening balance for the plain ledgers).
5. Opening balances of the branch and year (customers' and vendors' open bills, other ledgers): API
   `POST /accounts/opening-balances/import` (columns in the template `opening-balances`); it saves one **draft** entry that
   Accounts submits and a second user approves on the Opening Balances page. Opening balances are loaded only once the
   ledgers and parties exist and before the first real posting.
6. Opening stock of each branch: Opening Stock page, Import (columns in the template `opening-stock`); a draft entry,
   approved by a second user, which posts the stock.

Imported parties, items and ledgers wait for approval when master approval is on (a second user approves them).

## 4. Check before handing over

Go through [GO_LIVE_CHECKLIST.md](GO_LIVE_CHECKLIST.md).
