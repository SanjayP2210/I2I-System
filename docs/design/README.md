# UI mockups (reference for apps/web)

Static mockups with invented sample data. Use them as the visual and layout reference when building the real React pages. Do not copy the HTML; rebuild with React, Tailwind and the shared components.

| File | Screen | Notes |
|------|--------|-------|
| order-record.png / .html | Order record | Header with customer, status badge and actions; four summary cards; order timeline with a hard-stop step; side panel for a linked document so the user never leaves the order |
| my-work-inbox.png / .html | My work inbox | Counts at the top; groups "Waiting for your approval", "Quality check waiting", "Blocked at a hard stop"; Approve / Reject / Open on each row |

## Layout rules shown in both
- Left sidebar, grouped: My work, Sales, Orders, Purchase, Stores and QC, Production, Dispatch and invoice, Accounts, After-sales, Admin and masters. Logo at the top, branch and financial year at the bottom.
- Top bar: Ctrl+K search and the signed-in user.
- Open-items strip under the top bar: at most 5 open items, the oldest unchanged one closes first.
- Full-page screens, no pop-up forms. Related documents open in a side panel.
- Amounts in lakh/crore format with the rupee sign; document numbers in a monospace font.
- Colours: indigo primary (#3730A3), green for done, amber for hard stops, red for overdue. The brand teal and navy from brand/ are used for the logo.
- Fonts: IBM Plex Sans for text, IBM Plex Mono for numbers and document numbers.

## Not yet designed
Role Master grid, Party/Item/Ledger list and form pages, Settings, Data Import, Audit Log, Login. Build these in the same style.
