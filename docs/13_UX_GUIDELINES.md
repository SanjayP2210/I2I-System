# 13 UX guidelines

The legacy system opens every page as a browser-style tab, which gets crowded. The new system must not.

### Screen and navigation design

DevERP opens each page in a new tab, so one job leaves many tabs open with nothing linking them. The new ERP works from one workspace and from the record. Two mockups are in : the order record with a side panel, and the My work inbox.

#### Navigation

A sidebar grouped into the 9 clusters; each role sees only its own groups.

Global search on Ctrl K finds screens and records (an order number, a party, an item code).

A strip of at most 5 open items; opening a sixth closes the oldest unchanged one.

Every screen and record has its own web address, so the back button works and a link can be shared.

A warning appears before closing anything with unsaved changes.

#### Work from the record

The order record is the centre: a timeline from quotation to receipt and the four amounts (ordered, confirmed, invoiced, received).

Linked documents open in a side panel; the order stays on screen.

Every document number is a link.

#### Lists and forms

Every list has saved filters, saved columns, group by, colour status chips with a legend, bulk approve, export and print, and defaults to the last 30 days in pages.

Forms are full pages or side drawers, never pop-ups; fields are checked as the user types; drafts save automatically; Copy from previous is available; the maker-checker status shows at the top.

#### My work and notifications

A personal inbox per role: items to approve, quality checks waiting, hard stops, oldest first, with Approve or Reject on the row.

Email or WhatsApp alerts for approvals and overdue items.

#### Everywhere

One list, form and report pattern across all modules.

Friendly error pages; reports load in pages.

Phone and tablet layouts for sales visits, approvals and QC; barcode scanning in stores.

Comments, attachments and change history on every record; in-app help on every screen.


## Rules for the build

- Left sidebar grouped by cluster (Sales, Orders, Purchase, Stores, Quality, Production, Dispatch, Accounts, After-sales, System). Collapsible. Built: cluster I (Admin and masters) shows as Masters and System, after After-sales; masters owned by Accounts (ledger, currency, payment terms) sit under Accounts (07 section G).
- Ctrl+K global search: jump to a page or find a document by number or party. Built: pages first, then up to 3 records per type from `GET /search`, then "See all results" to `/search`.
- At most 5 open items at once; the oldest unpinned closes when a sixth opens.
- Full-page forms. No pop-up forms for data entry (small confirmations only).
- Record view: header with number and status, main details, side panel for related documents, and a timeline of who did what and when. Work happens from the record: the next-step button changes with the status.
- "My work" inbox on home: documents waiting for me (check, approve, clear), grouped by type, with age.
- Lists: server-side paging, search, saved filters, group by, column chooser, export when permitted. Build one metadata-driven list component and reuse it everywhere. Built on every master list (`ListTools`): search, filter selects (status, approval, party type, ledger group), saved filters (per user, kept on the server, applied from a menu, saved inline, never a pop-up) and Export to Excel (shown only with the Export right; hidden fields left out). Filters live in the address bar, so links and Back keep them. Not built yet: group by, column chooser, print, bulk approve.
- Forms: React Hook Form + Zod, inline validation, keyboard friendly, autosave drafts for long documents.
- Status is a coloured badge with text, never colour alone.
- Show only the fields the role may see. Hidden fields are not rendered (the server already removed them).
- Document numbers are links. Every list row opens the record.
- Responsive and usable on a tablet; barcode and QR scanning for stores and dispatch later (PWA first).
- Indian needs: INR with lakh/crore grouping, GSTIN, HSN, state codes, DD-MM-YYYY.
- Brand: navy #0F2A43, teal #14B8A6, slate #3E4C59, mist #F4F7FA; Space Grotesk. Mockups: `docs/design/` (Order record, My work inbox). Designs not yet made: Role Master grid, master pages, Settings, Import, Audit Log, Login.
