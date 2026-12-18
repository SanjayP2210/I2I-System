# Go-live checklist

Tick each line, write the date and who ticked it. Nothing here is a developer task only: the customer's owner and
accountant sign where marked. Do not go live with an open line.

## A. The system (before the customer touches it)

- [ ] Production server built from [STAGING.md](STAGING.md) steps 1 to 9 and [DEPLOYMENT.md](DEPLOYMENT.md) (`APP_ENV=production`).
- [ ] Domain and certificate work (`https://`), the browser shows no warning.
- [ ] The first release was made through **Deploy to production** (approved by a reviewer), not by hand.
- [ ] **Branch protection** on `main`: pull request, `build-and-test` required, up to date, no force push, administrators included.
- [ ] GitHub environment `production` has required reviewers and its five secrets (DEPLOYMENT.md section 4).
- [ ] `/api/v1/health/ready` answers 200 from outside.
- [ ] Secrets are random, unique to production, kept in a password manager (not in chat, e-mail or the repository).

## B. The company

- [ ] Company created with the onboarding script ([ONBOARDING.md](ONBOARDING.md)); the Admin password was copied once and changed at first sign-in.
- [ ] A second Admin user exists.
- [ ] Branches, GSTINs, financial year, print profile (logo, address, bank), number patterns and approval rules set.
- [ ] Users created with the right role and branches; each signed in once; roles checked against [USER_GUIDE.md](USER_GUIDE.md).
- [ ] Master data imported in the order of ONBOARDING.md section 3; every import previewed with no errors; counts checked against the customer's lists.
- [ ] Opening balances and opening stock entered as drafts, approved by a second person.

## C. Manual test pass

- [ ] The full manual test pass ([FULL_TEST_GUIDE.md](FULL_TEST_GUIDE.md) when available, until then MANUAL_TEST_GUIDE.md) was run on the **staging** site with the customer's own forms and numbers; every failure fixed or accepted in writing.
- [ ] One real document of each kind was entered on production by the customer and approved by a second user, then cancelled with a reason (the reversal checked).
- [ ] Printed invoice, challan, PO and GRN checked by the customer (names, GSTIN, totals, bank, terms).

## D. Accountant sign-off

- [ ] The customer's accountant checked the Ledger Mapping (which ledger each posting uses) and the GST rates per item and HSN.
- [ ] Opening Trial Balance agrees with the customer's last closing books; the Books Check shows no difference.
- [ ] A sample sale, purchase, receipt and payment were traced to the Day Book and the Trial Balance.
- [ ] GST summary for a test month agrees with the accountant's own working.
- [ ] **Signed off by:** ____________________ **Date:** __________ (the accountant)   **Owner:** ____________________

## E. Providers (the system sends nothing until these are set; the test providers are refused in production)

- [ ] **GSP / e-invoice and e-way bill**: provider account, credentials saved on Settings (stored encrypted), a test invoice generates an IRN in the provider's sandbox, then the live switch is made by the Admin. Failed jobs are watched on Scheduled Jobs.
- [ ] **E-mail**: SMTP account or service for the company's domain, sender address, SPF and DKIM set on the domain, a test mail received and not in spam.
- [ ] **SMS**: provider account, **DLT registration** (principal entity, sender ID, each message template registered with the operator and its template id entered on the message template). Registration takes days to weeks: start it first. Nothing is sent until it is approved.
- [ ] A test message of each kind was received by the owner.

## F. Backups

- [ ] Nightly backup scheduled; the newest dump exists.
- [ ] Dumps are copied off the server every night.
- [ ] A restore into an empty database was done and the row counts agreed (`restore-check.sh`); date: __________
- [ ] The person who restores knows where the dumps are and has the steps (DEPLOYMENT.md, Rollback).

## G. Monitoring

- [ ] External uptime monitor on `/api/v1/health/ready` alerting two named people.
- [ ] Disk space alert at 80%.
- [ ] Someone looks at the logs (`level":"error"`) and at Scheduled Jobs each day for the first month.
- [ ] The support contact and the escalation path are written down for the customer.

## H. Go-live day

- [ ] Users told the date and given their user names (passwords handed over separately).
- [ ] Old system closed for entry (or the cut-over date agreed) so opening balances and stock do not move.
- [ ] A backup taken just before the first real entry.
- [ ] First week: daily check with the customer; every problem written in one list with its fix date.
