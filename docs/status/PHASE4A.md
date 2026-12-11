# Phase 4a status (receipts and open items)

Branch `feat/phase4a-receipts-openitems`, built 2026-12-11 in parallel with Phase 3b. To be merged into `docs/15_CURRENT_STATUS.md` by the owner.

## Done
- Migration `20261221090000_phase4a_receipts_openitems`: acc_ledger_mapping, acc_voucher, acc_voucher_line, acc_ledger_entry (append-only trigger; deferred balance trigger per voucher), acc_open_item, acc_receipt, acc_allocation; mst_ledger.party_id; ord_order.receipts_covered; ord_invoice_clearance.payment_basis; checks (status, one-sided amounts, debit = credit, maker-checker, allocated within amount, settled within amount); voucher types SV, RCT, JV and standard posting ledgers with the mapping for every company; grants of the new keys to Admin and the seeded Accounts role.
- API (AccountsModule): voucher engine, ledger mapping with books lock date and Post pending invoices, party ledgers on approval, sales posting and open items on invoice.issued (advances held for the order applied), invoice cancel reverses and releases allocations, receipts (allocation oldest first or chosen, part payments, advances, later allocation, over-allocation refused, approval, numbering, cancel), journals, receivables with ageing, party balance, ledger view (hidden opening balance honoured), receipt.allocated handled by Orders.
- Invoice Clearance: posted receipts are the source for advance clients (`advanceRequired` vs cover); the manual marker is a labelled, audited fallback; `paymentBasis` recorded on release.
- Web: receipts, journals, receivables, party balance, ledger view, ledger mapping pages; Invoice Clearance payment card; Playwright step "Phase 4a: receipt and receivables".
- Tests: unit `apps/api/src/accounts/accounts.spec.ts` (balance, sales posting, allocation, ageing, clearance from receipts, keys), event handlers in `phase2-events.spec.ts`; e2e `apps/api/test/accounts.e2e-spec.ts` (flow invoice to open item to receipt to clearance, allocation rules, cancellations, ledger view, journals, append-only and balance triggers, stale rowVersion, maker-checker, period lock, tenant isolation, branch scope).
- Docs 03, 04, 05, 07 updated.

## Known gaps and next
- `docs/openapi.json` not regenerated (per instruction): the e2e test "docs/openapi.json is current" fails until `npm run docs:openapi` is run after the merge.
- Opening balances (mst_ledger.opening_balance) are not posted to the ledger: an Opening Balance Entry comes later; the Ledger View opening is the sum of postings before the from date in the branch.
- Credit clients still pass Invoice Clearance by the CREDIT_OK marker; working credit terms out from overdue open items is open.
- Receivables age by due date as on a date, but outstanding is today's (no as-of reconstruction of allocations).
- Later slices: vendor bills and payments (payables, three-way match), credit and debit notes through open items, ageing escalation job, owner role view of receivables.
