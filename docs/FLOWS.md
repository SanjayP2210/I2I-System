# Business flows

## Sales to cash
Inquiry/Visit > Quotation > Proforma > Order Entry > Order Clearance (gate) > Stock Block > Planning > Production Order > Invoice Clearance (hard stop) > Invoice (IRN, e-way bill) > Dispatch (serial numbers) > Receipt.

Gates:
- Order Clearance: an order cannot be planned or invoiced until cleared (credit, advance, price checks).
- Invoice Clearance: hard stop. Only Admin can override, with a reason, and the override is audited.
- Challan: if tenant setting challanRequiredBeforeInvoice is on, an invoice requires a dispatch challan; otherwise the invoice can be created directly from a cleared order. One-click conversion: cleared order > challan > invoice.
- Sales Return: pick the original invoice; items and serial numbers auto-fill; credit note follows.

## Purchase chain
Shortage > Indent > Purchase Order > Gate Pass / GRN (goods on QC hold) > QC (gate) > vendor bill with three-way match (PO, GRN, bill) as a gate > payment (accepted quantity only). Rejected goods produce a rejection note and a debit note.

## Payment matching (accounts)
Receipts are allocated bill-by-bill to invoices (oldest first by default, user can change). Unallocated amounts stay as advance. Ageing is computed nightly.

## Stock valuation
Tenant setting: FIFO or WEIGHTED_AVG. Both read from the append-only stock ledger.

## Number series
Pattern tokens: {T} tenant short code, {FY} financial year code (e.g. 2627), {N:5} zero-padded serial. Gap-free, allocated in a transaction. Patterns (editable per tenant):
- VR {T}/VR/{N:4}/{FY} (visit)
- QT {T}/QT/{N:5}/{FY} (quotation)
- PRO {T}/PRO/{N:4}/{FY} (proforma)
- OB {T}/OB/{N:5}/{FY} (order)
- PROD {T}/PROD/{N:5}/{FY} (production order)
- IND {T}/IND/{N:5}/{FY} (indent)
- GR {T}/GR/{FY}/{N:5} (GRN)
- QC {T}/QC/{N:5}/{FY}
- SR {T}/SR/{N:5}/{FY}
- DC {T}/DC/{N:5}/{FY} (dispatch challan, new)
- SRT {T}/SRT/{N:5}/{FY} (sales return, new)
Implementation: apps/api/src/numbering.

## Status codes
Order: B booked, A approved, H hold, PE pending, E executed, F finished, X cancelled, D dispatched, OP opening balance (renamed from OB so it is not confused with the OB order-number prefix).
Other documents use: DR draft, SB submitted, CK checked, AU authorised, RJ rejected, CL closed, CN cancelled.
