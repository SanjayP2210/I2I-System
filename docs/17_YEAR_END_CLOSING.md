# 17 Year-end closing and carry-forward (built in Phase 6a)

Status: **built in slice 6a** (2026-12-17, branch `feat/phase6a-year-end`). The owner's decisions are beside each question in
16_OPEN_QUESTIONS.md. Where the build differs from the design below, this holds:
- two closes: a soft close (Accounts; adjustments still allowed with approval) and a hard close (Admin, locked, a reason);
- the closing journals are made and posted inside the hard close (maker: who soft closed; checker: the Admin), not as drafts;
- the soft close proposes the closing-stock journal of each branch; it is approved before the hard close and reversed on the next year's first day (question 4, built in the Phase 6 follow-up; 04 "Closing stock");
- a receipt of a closed year that the bank returns is reversed by a cheque return in the new year (04 "Cheque returns");
- the lock is `sys_fy.close_state` (OPEN, SOFT, HARD) with a database trigger on both ledgers, besides the books lock date;
- tables and API: 03_DATABASE (6a rows) and 04_MODULES_AND_EVENTS "Year-end closing".

## 1. Where the books stand today

- Every posting is a row of the append-only ledger `acc_ledger_entry` (fy_code, txn_date, branch). Stock moves are rows
  of the append-only stock ledger `sto_stock_ledger` (item, godown, location, stock type, quantity in and out, rate,
  value). Balances are sums of these rows, never stored.
- Balances run across years. The 4c-2 reports already read a second year correctly without any closing entry:
  - an asset or liability ledger (bank, debtors, creditors, GST, capital) opens the year with all its earlier rows;
  - an income or expense ledger starts each year at zero: its earlier rows are the profit or loss of earlier years
    "not closed", shown on one line of the Trial Balance and the Balance Sheet, so both still balance;
  - open items (`acc_open_item`) are not tied to a year: a bill open on 31 March is still open on 1 April.
- Opening balances (`acc_opening_balance`, posted as an OPB voucher on the year's first day) are a go-live tool: one per
  branch and year, locked once approved. Opening stock (`sto_opening_stock`) is the same for stock.
- `sys_fy.is_open` exists: a closed year takes no new numbers (FY_CLOSED). The books lock date on the Ledger Mapping page
  (`locked_until`) refuses postings and reversals on or before it (PERIOD_LOCKED).

So "closing" is not needed for the numbers to be right; it is needed to (a) move the year's profit into capital or
reserves so the earlier-years line goes away, (b) freeze the old year, (c) give the auditor a clean opening statement,
and (d) agree stock in the books with stock in the stores.

## 2. What closes

| Area | What happens at close |
|---|---|
| Profit and loss | One closing journal per branch moves each income and expense ledger's year balance to the "Profit and loss account" (or a reserve) ledger. After it the P&L ledgers are zero and the Balance Sheet shows the result inside capital or reserves. |
| Balance sheet ledgers | Nothing is posted: their balances carry into the new year by themselves (rows run across years). |
| Party open items | Nothing is posted: open bills and money on account stay open; ageing continues from the bill dates. |
| Stock | Nothing is posted in the stock ledger; a closing stock valuation is frozen per branch, godown, location, item and stock type (quantity and value at the year's last day) for the report and the books entry below. |
| Closing stock in the books | One journal dated the last day: Dr Closing stock (asset) / Cr Closing stock (P&L, or reduced purchases), at the frozen value; reversed on the new year's first day (the usual Indian practice when the books do not run perpetual inventory). Question Q4. |
| The old year | Locked: `sys_fy.is_open = false` and the books lock date moved to the year's last day. |

## 3. Order of steps (a "Year-end Closing" page, one per company and year, full-page, audited)

1. **Readiness check** (read only). Lists what blocks the close: drafts and submitted documents dated in the old year
   (receipts, payments, journals, bills, notes, stock journals, issues, challans not invoiced); the books check of
   4c-2 must pass for every branch (Trial Balance balanced, Balance Sheet balanced, party ledgers equal open items);
   GST summary reviewed; TDS challans entered for every deduction (TDS return difference zero); stock valuation has no
   negative quantity.
2. **Make the new year** (Financial Years page, exists): its dates, numbering restarts by the series' own rule.
3. **Stock freeze**: compute closing quantity and value per branch, godown, location, item and stock type from
   `sto_stock_ledger` up to the last day, at the company's valuation method (FIFO layers or weighted average). Saved as a
   snapshot (new table `sto_year_close_line`), shown and exported. Q3 decides whether FIFO layers carry over.
4. **Closing journals** (drafts made by the system, one per branch): P&L transfer and closing stock. Maker = the user
   who runs the close; each journal approved by a different user with `acc.journal.approve` (maker-checker), through the
   approval rules as any journal.
5. **Lock the old year**: an Admin (new key `sys.fy.close`) closes it. The server checks steps 1 to 4 are done, sets
   `is_open = false`, sets `locked_until` to the last day, and writes an audit row with the totals of the closing
   Trial Balance.
6. **New-year opening statement**: the Trial Balance of the new year's first day (already correct by the rules of 1),
   exported for the auditor; the stock snapshot of step 3 is its stock opening.

## 4. Who approves

- Readiness and stock freeze: anyone with `acc.year_close.view` / `.create` (Accounts).
- Closing journals: approved by a second user (maker-checker), Accounts head or Admin.
- Lock the year: Admin only (`sys.fy.close`), never the user who made the closing journals. Audited with a reason.

## 5. How the P&L moves to capital or reserves

- The Ledger Mapping gets one more ledger, "Profit and loss account / reserves" (LIABILITY group).
- The closing journal: for each income ledger Dr its year balance, for each expense ledger Cr its year balance, the
  difference to the reserves ledger (profit Cr, loss Dr). Dated the year's last day, voucher type JV with a closing flag,
  so the P&L report can leave it out ("before closing entries") while the Balance Sheet includes it.
- Partners' or proprietors' capital split (if a client is a firm) is a manual journal after it (Q2).

## 6. Party open items and stock into the new year

- Open items: carried as they are (no new rows). Receivables, Payables Ageing and party checks keep working across the
  boundary. A receipt in the new year may settle an old-year bill.
- Stock: quantities and values carry by themselves in the stock ledger. The snapshot of step 3 is the proof of what was
  carried, per godown and item, and the closing-stock journal ties the books to it. No OS voucher is posted (that would
  double the stock), unless the owner chooses Q1 (b).

## 7. Re-opening rules

- A closed year may be re-opened only by an Admin with `sys.fy.close`, with a reason, audited; the books lock date is
  moved back to the date the Admin gives.
- Re-opening cancels the closing journals (reversing rows dated the year's last day) so they are made again after the
  corrections; the stock snapshot is marked superseded and a new one is taken.
- Corrections inside a closed year are never posted in the new year by hand; they need the re-open.

## 8. Numbering

- Every series restarts by its own rule (`DEFAULT_SERIES`: per financial year), keyed by fy_code: nothing is renumbered.
- Closing journals take the old year's JV series (dated the last day). Opening statements have no number.
- A document of the old year cannot be numbered after the close (FY_CLOSED already refuses it).

## 9. Changes this needs (for the build slice)

- Tables: `acc_year_close` (company, branch, fy_code, status, steps done, closing journal ids, closed_by, closed_at,
  reason), `sto_year_close_line` (snapshot). Check constraints and rowVersion as usual.
- Ledger Mapping: reserves ledger, closing stock ledgers.
- Keys: `acc.year_close.view|create|approve`, `sys.fy.close` (granted to Admin by migration).
- Reports: P&L "before closing entries" option; Balance Sheet uses the reserves line instead of the earlier-years line
  once closed (the earlier-years line will then be zero by itself).
- Tests: closing journal math, readiness blockers, maker-checker on the journals, lock and re-open, stock snapshot
  equals the stock valuation report, TB and BS still balance in both years.

## 10. Open questions for the owner

1. Stock at the year boundary: (a) balances keep running in the stock ledger with only a frozen snapshot (proposed),
   or (b) an OS opening voucher per godown and item in the new year with the old year's rows closed off?
2. Where does the profit go: one "Profit and loss account" ledger, or a reserves ledger, or (firms) split to partners'
   capital by their ratio (a setting)?
3. Valuation across the boundary: does the new year continue the old FIFO layers and weighted-average rate (proposed),
   or restart from the closing value as one layer?
4. Closing stock in the books: post the closing-stock journal at year end (and reverse it on the first day), or will
   the clients' CAs post it themselves?
5. Who may close and re-open a year: Admin only (proposed), or also an Accounts head with a separate key?
6. Pending documents at year end: refuse the close until every old-year draft and submitted document is posted or
   cancelled (proposed), or allow them to be moved to the new year's first day?
7. Is a close per branch needed (a branch closing before others), or one close per company (proposed)?
