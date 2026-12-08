# UX guidelines

The legacy system opens every page as a browser-style tab, which gets crowded. The new system must not.

- Left sidebar grouped by cluster (Sales, Orders, Purchase, Stores, Quality, Production, Dispatch, Accounts, System). Collapsible.
- Ctrl+K global search: jump to a page or find a document by number or party.
- At most 5 open items at once; oldest unpinned item closes when a sixth opens.
- Full-page forms. No pop-up forms for data entry (small confirmations only).
- Record view: header with number and status, main details, a side panel for related documents, and a timeline of who did what and when.
- "My work" inbox on home: documents waiting for me (to check, approve, clear), grouped by type.
- Lists: server-side paging, search, saved filters, column chooser, export when permitted.
- Forms: React Hook Form + Zod, inline validation, keyboard friendly, autosave drafts for long documents.
- Status shown as a coloured badge with text (not colour alone).
- Show only fields the role may see. Hidden fields are not rendered.
- Responsive: usable on a tablet. Barcode/serial scanning on mobile for stores and dispatch (later).
- Indian business needs: INR formatting (lakh/crore), GSTIN, HSN, state codes, DD-MM-YYYY display.
- No hardcoded sample client names or amounts in screens.
