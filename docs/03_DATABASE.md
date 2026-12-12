# 03 Database

Source of truth: the Technical Design document (sections "Database conventions" and "Database tables by module"). The Prisma schema in `apps/api/prisma/schema.prisma` implements the Phase 1 tables; later phases add the rest. When code and this file disagree, fix whichever is wrong and update this file.

Prefixes: `sys_` system, `mst_` masters, `sal_` sales, `ord_` orders, `prd_` production, `pur_` purchase, `sto_` stores, `qc_` quality, `dis_` dispatch, `acc_` accounts, `ser_` after-sales, `exp_` expense, `com_` communication, `int_` integrations.

## Database conventions

### Naming

Tables and columns in snake_case, singular table names, module prefix (sal_quotation, sto_grn).

Primary key id (uuid). Foreign keys are named <table>_id (party_id, item_id).

Line tables use the header name plus _line (sal_quotation_line). Log tables end in _log.

Enumerations are text columns with a check constraint, with the values kept in packages/shared (`statuses.ts`: party types, ledger groups, order and document statuses). Built: `mst_party_type_check`, `mst_ledger_group_check`.

Money is numeric(18,2), quantity numeric(18,3), rates numeric(18,4) (01_DECISIONS #29); percentages such as a GST rate are numeric(5,2). Dates are date, times are timestamptz.

### Common columns on every table

Every table has all of these (01_DECISIONS #29). The one exception is `sys_tenant`, which has no tenant_id because its own id is the tenant id. Append-only tables (the audit log, later the stock and accounting ledgers) carry them too: their rows are never updated, so updated_at and updated_by equal the creation. `test/schema.e2e-spec.ts` checks the migrated database, so a new table without them fails the tests.

| Column | Meaning |
|---|---|
| id | uuid primary key |
| tenant_id | company that owns the row; every query filters on it; row-level security enforces it |
| created_at, created_by | when and who created |
| updated_at, updated_by | when and who last changed |
| row_version | integer for safe concurrent edits |
| is_active | soft switch for masters (A or D in DevERP) |

### Extra columns on every document header

| Column | Meaning |
|---|---|
| branch_id | branch that issued it |
| fy_id | financial year (for example 2627) |
| doc_no | number from the series, unique per tenant, branch, type and financial year |
| doc_date | document date |
| status | code from the status list (next section) |
| entry_by, entry_at | maker |
| checked_by, checked_at | checker where the flow has one (vendor bill, QC) |
| auth_by, auth_at | approver; must differ from entry_by |
| remarks | free text |

### Rules in the database

Unique constraint on (tenant_id, branch_id, doc_type, fy_id, doc_no).

Check constraint that auth_by differs from entry_by.

Check constraints that quantities cannot go below zero and that accepted plus rejected cannot exceed received.

Posted stock and accounting rows are append-only; a correction is a new reversing row, never an update.

Every foreign key is indexed (checked by `test/schema.e2e-spec.ts`); list filters have composite indexes starting with tenant_id.

## Database tables by module

Key columns only; the common and document-header columns above apply to every table. Phase 1 tables (system and masters) are marked P1.

### System (sys_) P1

| Table | Key columns |
|---|---|
| sys_tenant | name, code (the short code used as {T} in document numbers, for example RE), settings (json, see below), gstin, pan, plan (gstin, pan and plan not built yet) |
| sys_branch | tenant_id, code (upper case, unique per tenant, never changed: it is the X-Branch value and the {B} token), name, gstin, state_code (two-digit GST state code, from the GSTIN when there is one), address, state_id (mst_state; must match the GSTIN's state code), is_active (the company keeps at least one active branch); godown_default_id (3a-2: the main godown, an active godown of the branch; dispatch lines default to it; empty: the first active godown by code; the migration set it for existing branches) |
| sys_fy | tenant_id, code (2627), start_date (1 April), end_date (31 March), is_current (one per company, offered first at sign-in; must be open), is_open (a closed year takes no new documents or numbers), is_active. Table name kept (01_DECISIONS #28) |
| sys_user | login, name, email, mobile, password_hash, reports_to_id, department, is_locked (built: username, full_name, email, password_hash, is_active, failed_logins (failed sign-ins in a row, check >= 0), locked_until (sign-in lock after settings loginMaxFailures; cleared by a successful sign-in or a password reset); the branch is not on the user but in sys_user_branch) |
| sys_user_branch | tenant_id, user_id, branch_id (unique per user and branch). The branches a user works in: the X-Branch of every request must be one of them (01_DECISIONS #36); a user needs at least one to sign in |
| sys_role | key (one of the 12 role keys, null for a company's own roles; unique per tenant), name, description, is_system (seeded: cannot be deleted) |
| sys_role_permission | role_id, permission (the key, module.resource.action), approval_limit (null = unlimited, 01_DECISIONS #7). There is no permission table: the catalog of valid keys is `MODULES` in `packages/shared` |
| sys_role_hidden_field | role_id, field (snake_case, from `HIDEABLE_FIELDS` in `packages/shared`) |
| sys_user_role | id, tenant_id, user_id, role_id (unique per user and role) |
| sys_user_device | user_id, device_name (browser), token_hash (hash of the current refresh token), expires_at, last_seen_at, revoked_at, device_id (the registered device, sys_device; null when the client named none): one row per signed-in session. Blocking the device revokes its sessions |
| sys_device | user_id, device_key (random id the browser keeps and sends at sign-in), name (Admin may rename), user_agent, status (`REQUESTED`, `APPROVED`, `BLOCKED`; check constraint), last_seen_at, decided_by, decided_at. Unique per tenant, user and device_key. Registered Devices page; see 05 "Devices" |
| sys_number_series | branch_id or gstin (exactly one, check constraint sys_number_series_scope_check), doc_type, fy_code, pattern (`{T}/QT/{N:5}/{FY}` style, padding inside the pattern), start_no (first number of the series), next_no (check: next_no >= start_no >= 1), restart_rule (`FY` restart at 1 every year, or `CONTINUE` carry on from last year; check constraint). Invoices (INV, SINV, FOC) have one series per tenant, GSTIN, doc_type and fy_code, shared by the branches on that GSTIN; every other document has one per tenant, branch, doc_type and fy_code (01_DECISIONS #36). The row owns its pattern: set on the Number Series page, or, when a series is first used, taken from the same series last year if that one is `CONTINUE`, else from Settings (invoice and gate-pass patterns, 01_DECISIONS #31), else `DEFAULT_SERIES` in packages/shared. Once next_no > start_no (a number issued) the pattern, padding and next number are fixed for that year (`SERIES_IN_USE`), so numbering stays gap-free; the restart rule may still change. A closed or unknown year gets no number; `{B}` puts the branch code in a number (not allowed in invoice patterns); `{FY}` is required unless the rule is `CONTINUE` |
| (sys_setting) | Not a table today: company settings are JSON in `sys_tenant.settings` (shape `TenantSettings` in `packages/shared`; sign-in security: passwordMinLength 8 to 64, default 8; loginMaxFailures 3 to 20, default 5; loginLockMinutes 1 to 1440, default 15). A sys_setting table (key, value, scope) comes only if branch- or user-level settings are needed |
| sys_audit_log | entity, entity_id, action, before, after, user_id, created_at, reason (append-only). Actions include CREATE, UPDATE, APPROVE, IMPORT, EXPORT (rows, filters and columns of a list export), SAVE and DELETE (saved filters), LOGIN, LOGIN_LOCKED (the failed attempts and the client address) |
| (Sales scope) | Phase 2a: sys_user.reports_to_id (reporting head; no loops, refused by the API, and never the user itself, check constraint), sys_role.own_parties_only (seeded true for the Sales role), mst_party.marketing_user_id. A user whose every role is own-parties-only sees parties, quotations and proformas whose party's marketing user is the user or anyone below them in the reporting tree (recursive query) |
| sys_saved_filter | user_id, list_key (the list: parties, items, ledgers, uoms, ...), name (unique per user and list), params (jsonb: the list's query parameters such as q, type, isActive; never the page). A user's own named filters (13 Lists); built in migration phase1_closeout |
| sys_override_log | Built in 2d-1 (migration `phase2d1_invoice`): rule (invoice_clearance), entity (ord.order), entity_id, doc_no, approver_id, reason (check: not blank), at. Append-only; listed by `GET /audit/overrides` |
| sys_approval_rule | doc_type (a catalog resource with an Approve action, e.g. `sal.quotation`), step (>= 1), min_amount, max_amount (numeric(18,2); null = no upper bound; check min <= max), role_id (the approver role; it must hold `<doc_type>.approve`). A document's chain is its type's active rules whose band holds its amount, by step. Bands of one doc_type and step must not overlap among active rules (checked by the API, `BAND_OVERLAP`). Built in Phase 1 (gap 3) |
| sys_approval_request | doc_type, doc_id, step_no, requested_to_role_id, status, acted_by, acted_at, comment |
| sys_attachment | entity, entity_id, file_key, file_name, size, uploaded_by |
| sys_comment | entity, entity_id, body, author_id |
| sys_notification | user_id, channel, title, body, entity, entity_id, read_at, sent_at |

### Masters (mst_) P1

| Table | Key columns |
|---|---|
| mst_party | code, name, short_name, group_id, category_id, industry_id, region_id, gstin, pan, gst_nature, payment_term_id, marketing_user_id, status (built: code, name, type, gstin, pan, phone, email, city_id, state_id, payment_term_id. The state comes from the city, or from the GSTIN's first two digits when there is no city; a city or GSTIN in another state is refused) |
| mst_party_role | party_id, role (customer, supplier, principal, transporter, group_company), vendor_grade |
| mst_party_address | party_id, type (bill, ship), line1, line2, city_id, pincode, is_default |
| mst_party_contact | party_id, name, designation, mobile, email, is_primary |
| mst_party_category, mst_industry, mst_region, mst_party_group | name, code |
| mst_party, mst_item, mst_ledger: approval columns | approval_status (`DRAFT`, `SUBMITTED`, `APPROVED`, `REJECTED`; check constraint; default `APPROVED`), entered_by (maker: who created or last changed it), approved_by (checker: who approved or rejected it), approved_at, reject_reason; index (tenant_id, approval_status). Rows that existed before are `APPROVED` with entered_by from updated_by or created_by. See 05 "Master approval" |
| mst_country | code (ISO 3166 alpha-2, unique per tenant), name. Seeded: IN |
| mst_state | country_id, code (unique per tenant), name, gst_state_code (two digits, unique per tenant, null outside India). Seeded: the 37 Indian states and union territories with their GST state codes (`INDIAN_STATES` in packages/shared) |
| mst_city | state_id, name (unique per tenant and state), std_code. Not seeded: added by hand or by import (a party import creates a missing city) |
| mst_item | part_code, name, short_name, item_type (item, component), group_id, category_id, source (mfg_inhouse, mfg_outsource, bought_out), uom_id, hsn_id, is_serialised, flags (against_order_only, for_sale, for_stock), usage, status (built: code, name, sales_rate, purchase_rate, uom_id (required), hsn_id; the GST rate comes from the HSN's tax rate, not from the item. Built in 2d-1 addendum: tax_category (nullable override of the HSN code's category; TAXABLE, NIL_RATED, EXEMPT, NON_GST, ZERO_RATED; check; 01 #41). Built in 2c: item_group and item_type (codes used by the part code rule), source MFG_INHOUSE, MFG_OUTSOURCE or BOUGHT_OUT (check). A new item saved without a code gets one from the company setting partCodePattern, default `{G}{T}{YY}{N:4}`, next serial after the highest used with that prefix, under an advisory lock) |
| mst_item_group, mst_item_category | name, code_prefix |
| mst_uom | code (GST UQC where one exists, unique per tenant), name. Seeded: 18 common UQC units (`STANDARD_UOMS`) |
| mst_tax | code (unique per tenant, e.g. GST18), name, rate, cgst_rate, sgst_rate, igst_rate (numeric(7,4); CGST and SGST are half the rate, IGST the whole), effective_from, effective_to (from must not be after to). is_standard. Seeded: the GST slabs 0, 0.25, 3, 5, 18 and 40 active from 22 Sep 2025; 12 and 28 inactive, ending 21 Sep 2025 (`STANDARD_GST_RATES`). Standard slabs (is_standard) are vendor-maintained by migration and locked: a company may only deactivate or reactivate them (STANDARD_SLAB_LOCKED); its own slabs are editable (01 #37) |
| mst_hsn | code (unique per tenant; HSN for goods, 4 to 8 digits, or SAC for services, 6 digits starting 99, flagged by is_service), description, tax_id (the current rate: the one with the latest date in mst_hsn_rate), tax_category (TAXABLE by default, NIL_RATED, EXEMPT, NON_GST, ZERO_RATED; check; built in the 2d-1 addendum, 01 #41). Not seeded |
| mst_hsn_rate | hsn_id, tax_id, effective_from (unique per HSN code and date). A code's rate from a date: a new code's rate applies from 1 July 2017 or the slab's start, whichever is later; a change needs the date it applies from, after the current one, inside the slab's validity. Documents take the rate in force on their date (`GET /masters/hsn/:id/rate?on=`), so old documents keep their old rates (01 #37) |
| mst_item_vendor_price | Built in 3c (migration `phase3c_purchase_order`): vendor_id (mst_party, a supplier: VENDOR or BOTH), item_id, uom_id (the item's unit, set on saving), currency_id (null = INR), rate (numeric(18,4); the hideable purchase_rate), min_qty (the price applies from this quantity), valid_from, valid_to (null = open; check: rate and min_qty not negative, valid_to not before valid_from), vendor_part_code, remarks, approval_status (DRAFT, SUBMITTED, APPROVED, REJECTED; check; a new or changed price is SUBMITTED, or DRAFT when kept as one), entered_by, approved_by, approved_at, reject_reason. Prices of one vendor, item, currency and minimum quantity may not overlap in time (service: PRICE_OVERLAP). Only approved, active prices valid on the PO date are a PO line's default rate (`vendorPriceOn`, packages/shared purchase-order.ts: the lowest rate whose minimum the line reaches) |
| mst_godown | branch_id, code (unique per tenant), name, address. Storage locations inside it: sto_location (built 3a) |
| mst_item_stock_level | Built in 3b: item_id, godown_id (unique per tenant, item and godown), min_qty, max_qty (0 = none), batch_qty (0 = none) (numeric(18,4); check: not negative, max 0 or not below min). The godowns' levels of a branch add up per item for the shortage list |
| mst_currency | code (ISO 4217, unique per tenant, never changed), name, symbol, rate_to_inr (numeric(18,4), entered by the company; INR is always 1). Seeded: 8 common currencies, without rates |
| mst_payment_term | code, name, advance_pct, balance_pct (numeric(5,2), the two add up to 100), trigger (ORDER, DISPATCH, DELIVERY, INVOICE: `PAYMENT_TRIGGERS`), days. Not seeded; party credit days moved into terms coded CR<n> by the link_masters migration |
| mst_machine | model (unique per tenant), name, category, warranty_months |

### Sales (sal_)

| Table | Key columns |
|---|---|
| sal_inquiry, sal_visit, sal_activity | header columns plus party_id, type, contact, next_date, owner_id |
| sal_quotation, sal_quotation_line | Built (Phase 2a, migration `phase2a_quotation`). Header: branch_id, fy_code, doc_no (QT series; unique per company, branch and number, because series run per branch), doc_date, party_id, contact_name, contact_phone, contact_email, payment_term_id, delivery_terms, terms (jsonb [{term, text}]), notes, valid_until, quote_by_id, revision (0 first; Revise raises it and keeps the number), revisions (jsonb snapshots of earlier revisions), accepted_at (customer accepted; event quotation.accepted), intra_state, sub_total, discount_total, taxable_total, cgst_total, sgst_total, igst_total, tax_total, grand_total (numeric(18,2)), status (DR, SB, AU, RJ, CL, CN; check constraint), reason (reject, cancel or close), entered_by, submitted_at, approval_step, approver_ids (uuid[]), auth_by, auth_at. Lines: doc_id, seq, item_id, description, uom_id, hsn_id, gst_rate (the HSN rate in force on doc_date), qty, list_rate, disc_pct, rate, cost_price (numeric(18,4); hideable cost_price), amount, cgst_amount, sgst_amount, igst_amount (numeric(18,2)), delivery_days. Added by migration `tax_category_everywhere` (01 #41): line tax_category (the item's override, else the HSN code's, when saved; check; gst_rate is then 0 unless Taxable) and header non_taxable_total (value of nil rated, exempt, non-GST and zero-rated lines, apart from taxable_total). Lines saved before keep TAXABLE until the document is saved again. Not yet: buyer, currency, principal, inquiry link |
| sal_proforma, sal_proforma_line | Built (Phase 2a): the same header and line columns (PRO series), plus quotation_id and order_id (the source: an accepted quotation, or an order of an advance-payment customer, 01 #39; one of the two required by check sal_proforma_source_check; order_id added by migration `phase2d1_addendum`), po_no, po_date, and tax_category on lines and non_taxable_total on the header as on the quotation. Not yet: advance_amount (Phase 4 receipts) |

### Orders (ord_)

| Table | Key columns |
|---|---|
| ord_order | Built in 2b (migration `phase2b_orders`): branch_id, fy_code, doc_no (OP series, unique per branch; a split child keeps the parent number with `-n`), doc_date, delivery_date, party_id, invoice_to_id, delivery and invoice address, po_no, po_date, order_type (14 codes, check), quotation_id (one order per accepted quotation, partial unique index), parent_id and split_no (split), dispatch_remarks, order_by_id, order_by2_id, payment_term_id, advance_pct, advance_amount, credit_days, terms (JSON, 30 term types), totals, total_qty, draft, status (B, A, H, PE, E, F, X, D, OB; check), reason, revision and revisions (JSON), entered_by, submitted_at, approval_step, approver_ids, auth_by, auth_at; clearance: payment_terms_confirmed, advance_received, confirmed_amount, clearance_remarks, cleared_by, cleared_at; planning_released_at and _by. Built in 2c (migration `phase2c_bom_production`): planning dates design_start/_end, purchase_start/_end, production_start/_end (each end on or after its start, check). Editing a held order that was authorised voids auth_by, auth_at, the clearance columns and planning_released_at/_by; refused once it has a production order that is not cancelled. non_taxable_total (migration `tax_category_everywhere`, 01 #41) |
| ord_order_line | doc_id, seq, item_id, uom_id, hsn_id, gst_rate (in force on the order date), qty, list_rate, disc_pct, rate, amount, CGST/SGST/IGST amounts, cost_price (hideable), description, remarks, tax_category (the item's override, else the HSN code's, when saved; check; migration `tax_category_everywhere`; a split copies it) |
| ord_stock_block | order_id, line_id (restrict: a fully moved split line is re-pointed, keeping its history), item_id, qty, status ACTIVE or RELEASED (check), remarks, released_at, released_by, release_reason. Clearance is held on ord_order (one clearance per order; a split child is cleared on its own), so no ord_clearance table yet. 3a-2: used_doc_type, used_doc_id, used_qty (the challan or invoice that used the block up, and how much: check used_qty > 0 when set), restored_at (a cancelled dispatch blocked the quantity again as a new active block, once) |
| ord_plan | Not built: the planning dates are columns of ord_order (one plan per order) |
| ord_invoice_clearance | Built in 2d-1: order_id (unique: one request per order), status PENDING, RELEASED or OVERRIDDEN (check), requested_by, requested_at, production_completed_at (set by production.completed), released_by, released_at, override (bool; check: an override has a reason), override_reason, remarks. The order carries payment_status (PENDING, RECEIVED, CREDIT_OK; check), payment_status_by, payment_status_at, payment_status_remarks until Phase 4 receipts |
| ord_status_log | order_id, from_status, to_status, user_id, at |

### Purchase (pur_)

| Table | Key columns |
|---|---|
| pur_indent, pur_indent_line | Built in 3b (migration `phase3b_shortage_indent`): branch_id, fy_code, doc_no (IND series of the branch, given on saving; unique per tenant and branch), doc_date, department (PURCHASE, PRODUCTION, STORES; check), order_id, prod_order_id, requisition_id (all nullable), machine_details, manual_reason (required by the service when a line is manual), remarks, total_qty, total_value (quantity x purchase rate: the Approval Rules amount; hideable), status DR, SB, AU, RJ, CN, CL (check), reason, revision, revisions (JSON: earlier authorised versions), entered_by, submitted_at, approval_step, approver_ids, auth_by (differs from entered_by: check), auth_at. Lines: seq, item_id, uom_id, required_date, qty (> 0), po_qty (0 to qty: check; 3c: the quantity on live POs, every status but cancelled, kept in step by the PO service), po_auth_qty (3c: of that, on authorised or closed POs; 0 to po_qty: check), stock_qty, min_qty, max_qty (as when saved), rate (purchase rate, hideable), source SHORTAGE, MIN_STOCK or MANUAL (check), new_part (a part code made from the indent), requisition_line_id, remarks. Open indents (DR, SB, AU) count as on indent in the shortage list (qty - po_auth_qty: a draft or submitted PO does not take it off the indent yet); rejected and cancelled ones do not. 3c: an authorised indent whose every line is fully on authorised POs is closed (CL); cancelling such a PO reopens it (AU) |
| pur_po, pur_po_line | 3e: pur_po_line.reopened_qty (rejected quantity the buyer reopened for replacement; grn_qty = authorised GRN quantity less reopened_qty). Built in 3c (migration `phase3c_purchase_order`): branch_id, fy_code, doc_no (POI series of the branch, `{T}/{B}/G/POI/{FY}/nnnn`, given on saving; unique per tenant and branch), doc_date, vendor_id, vendor_address, vendor_gstin (the vendor's when saved), po_type (GENERAL, JOB_WORK, SERVICE, CAPITAL; check), tax_type (GST or NO_GST; check), intra_state, ref_no, ref_date, required_date, delivery_date, qc_type (OWN, SUPPLIER; check), currency_id (null = INR), currency_rate (> 0: check), payment_term_id, order_id (the sales order it serves), machine_details, terms (jsonb [{ head, text }]), remarks, total_qty, sub_total, discount_total, taxable_total, non_taxable_total, cgst_total, sgst_total, igst_total, tax_total, grand_total, base_total (grand total in INR: the Approval Rules amount), status DR, SB, AU, RJ, CN, CL (check), reason, cancelled_by, cancelled_at, entered_by, submitted_at, approval_step, approver_ids, auth_by (differs from entered_by: check), auth_at. Lines: seq, item_id, uom_id, hsn_id, indent_line_id (restrict), vendor_price_id (the price the rate came from), qty (> 0), grn_qty (received on authorised GRNs; 3d), rate, disc_pct (0 to 100), net_rate, amount, gst_rate (the HSN rate in force on the PO date; 0 unless Taxable), tax_category (check), cgst, sgst and igst amounts, delivery_days, due_date (PO date + delivery days, else the PO's delivery date, else its required date), remarks (check: qty > 0, grn_qty and rate not negative). Totals and tax by the sales documents' shared `lineTax` (`poTotals`, `poTaxSummary`) |
| pur_shortage (view) | Not a table or view (3b): `ShortageService` works the list out from prd_order_bom_line, the stock ledger, ord_stock_block, open POs (3c: authorised PO lines not yet received, qty - grn_qty, by item and order, the pure rule `openPoSupply`) and open indents, with the pure rule `computeShortage` (packages/shared purchase.ts): required, stock, on order, on indent, shortage per order BOM line, plus minimum-stock lines |

### Stores (sto_) and Quality (qc_)

| Table | Key columns |
|---|---|
| sto_gate_pass, sto_gate_pass_line | 3e: rejection_memo_id (a return gate pass of rejected goods: kind NGP (check), voucher type RTV, -1 out of REJECTED stock; not edited, cancel and make again). Built in 3d (migration `phase3d_gate_pass_grn`): branch_id, fy_code, doc_no (the series of its voucher type, RGP or NGP, per branch; given on saving), doc_date, kind (RGP, NGP; check), voucher_type_id, party_id, party_address, godown_id (the goods leave from it), purpose, expected_return_date (RGP: required, on or after doc_date; NGP: null; check), vehicle_no, remarks, total_qty, total_value (at purchase rates: the Approval Rules amount), status DR, SB, AU, RJ, CN, CL (check; CL = all returned), reason, cancelled_by, cancelled_at, entered_by, submitted_at, approval_step, approver_ids, auth_by (differs from entered_by: check), auth_at. Lines: seq, item_id, uom_id, hsn_id (from the item), location_id, qty (> 0), returned_qty (on authorised return gate pass GRNs; 0 to qty: check), rate (purchase rate), value, remarks. Posting: the voucher type's stock effect (-1) out of usable stock, through `StockLedgerService.dispatch` |
| sto_grn, sto_grn_line | Built in 3d: branch_id, fy_code, doc_no (GR series of the branch, `{T}/{B}/GR/{FY}/nnnnn`; given on saving), doc_date, voucher_type_id (GRN goods receipt, REP repairing material, GRG return gate pass; each +1, sharing the GR series), vendor_id, vendor_address, currency_id (null = INR; a GRN against a PO takes the PO's), currency_rate (> 0: check), ref_no, ref_date, transporter, gate_entry_no, vehicle_no, driver_name, lr_no, lr_date, godown_id, department, challan_no, po_id (when all lines are from one PO), no_po_reason (goods receipt lines without a PO), remarks, total_received, total_rejected, total_qty, total_amount, base_total (in INR: the Approval Rules amount), status DR, SB, AU, RJ, CN (check), reason, cancelled_by, cancelled_at, entered_by, submitted_at, approval_step, approver_ids, auth_by (differs from entered_by: check), auth_at. Lines: seq, item_id, uom_id, location_id, stock_type (always QC_HOLD: check), pkg_nos, pkg_qty, received_qty (> 0), rejected_qty (at the gate, at most received), qty (= received - rejected: check), pending_qty (the PO or gate pass line still pending after it, on saving), rate, amount, po_line_id or gate_pass_line_id (not both: check; restrict), qc_accepted_qty, qc_rejected_qty (QC slice; together at most qty), billed_qty (Phase 4 vendor bill). Posting: on QC hold through the voucher type; pur_po_line.grn_qty = qty on authorised GRNs (a fully received PO closes, CL; a cancelled GRN reopens it); sto_gate_pass_line.returned_qty likewise |
| sto_stock_ledger | Built in 3a. Append-only: the trigger `sto_stock_ledger_append_only` refuses UPDATE, DELETE and TRUNCATE. seq (posting order), branch_id, fy_code, txn_date, voucher_type_id, doc_type, doc_id, doc_line_id, doc_no, item_id, godown_id, location_id, stock_type FRESH, QC_HOLD or REJECTED (check), qty_in, qty_out (exactly one above zero: check), rate (receipt rate or issue cost), value, reverses_id (a reversing row; unique: a row is reversed once), remarks. A correction or a cancelled document posts reversing rows. No stored balance: balances, usable stock and values are sums of this table (StockLedgerService) |
| sto_location_type | Built in 3a: code (unique per tenant), name. Seeded BIN, RACK, PALLET, OPEN |
| sto_location | Built in 3a: godown_id, parent_id (same godown, no loops; parent_id <> id check), location_type_id, code (unique per godown), name, is_rejected (stock here is never usable) |
| sto_opening_stock, sto_opening_stock_line | Built in 3a: branch_id, fy_code, voucher_type_id (OS), doc_no (from the voucher type's series on the last approval), doc_date, remarks, total_qty, total_value, status DR, SB, AU (posted), RJ, CN (check), reason, entered_by, approval_step, approver_ids, auth_by (differs from entered_by: check), auth_at; lines: seq, item_id, godown_id, location_id, stock_type, qty (> 0), rate, value |
| sto_stock_journal, sto_stock_journal_line | Built in 3a-2: branch_id, fy_code, voucher_type_id (AD), doc_no (from the voucher type's series on the last approval), doc_date, adjust_reason (required: check), remarks, total_in, total_out, total_value (value moved either way: the Approval Rules amount), status DR, SB, AU (posted), RJ, CN (check), reason, entered_by, approval_step, approver_ids, auth_by (differs from entered_by: check), auth_at; lines: seq, item_id, godown_id, location_id, stock_type, direction 1 or -1 (check), qty (> 0), rate (an increase's cost; a decrease shows its cost, the ledger takes the valuation cost), value, remarks |
| sto_stock_balance (view) | Not built: balances come from StockLedgerService (sums of sto_stock_ledger); reserved is ord_stock_block |
| sto_serial | item_id, serial_no, production_order_id, invoice_line_id, warranty_start, warranty_end, status |
| qc_rejection_reason | Built in 3e (migration `phase3e_qc_rejection`): code (unique per tenant), name, is_active. Seeded DIM, DMG, MAT, FIN, DOC (`STANDARD_REJECTION_REASONS`) |
| qc_inward, qc_inward_line | Built in 3e: branch_id, fy_code, doc_no (QC series of the branch, `{T}/{B}/QC/nnnnn/{FY}`; the unused old pattern moved in the migration), doc_date, voucher_type_id (QC, adjusts), grn_id (an authorised GRN of the branch, any year), vendor_id, godown_id (the GRN's), rejected_location_id (a rejected-stock location of the godown; required when anything is rejected), ref_no, ref_date, remarks, total_qty = total_accepted + total_rejected (check), total_value (inspected at the GRN rates in INR: the Approval Rules amount), status DR, SB, AU, RJ, CN (check), reason, cancelled_by, cancelled_at, qc_by (the inspector, who submits), entered_by, submitted_at, approval_step, approver_ids, auth_by (differs from qc_by and entered_by: check), auth_at. Lines: seq, grn_line_id, item_id, uom_id, stock_type (QC_HOLD: check), grn_qty, inspected_qty = accepted_qty + rejected_qty (> 0, at most grn_qty: check), rejection_reason_id (required when rejected_qty > 0: check), location_id (the GRN line's), rate (INR), remarks. Posting on approval through QC: out of QC hold at the valuation cost; accepted into FRESH in the line's location, rejected into REJECTED in the rejected-stock location, at that cost. Fills sto_grn_line.qc_accepted_qty and qc_rejected_qty (sums of authorised GAM lines) |
| qc_inspection, qc_inspection_line | part_no, supplier_id, project, deviation_notes; lines: accepted, conditional, rework, reject qty |
| qc_rejection_memo | Built in 3e: one per rejected GAM line, made as a draft by the GAM's approval. branch_id, fy_code, doc_no (RJM series of the branch, `{T}/{B}/RJM/nnnnn/{FY}`), doc_date, qc_inward_id, qc_inward_line_id (unique), grn_line_id, po_line_id (null without a PO), vendor_id, item_id, godown_id, location_id (rejected-stock location), qty (> 0), rate, amount (Approval Rules amount), rejection_reason_id, remarks, returned_qty (on authorised return gate passes, at most qty), reopened_qty (the buyer's decision, at most qty; needs po_line_id, reopen_reason and reopened_by: check), reopen_reason, reopened_by, reopened_at, debit_note_id (Phase 4), status DR, SB, AU, RJ, CN, CL (CL = all returned; check), approval columns (auth_by differs from entered_by: check). Every rejection stays against the supplier for the supplier rejection summary |

### Production (prd_)

| Table | Key columns |
|---|---|
| prd_bom, prd_bom_line | Built in 2c (master BOM, a company master: no branch or year). prd_bom: item_id (the product model; unique per company), name, remarks, status DR, SB, AU, RJ (check), reason, revision and revisions (JSON: authorised versions with their lines), entered_by, submitted_at, approval_step, approver_ids, auth_by, auth_at. prd_bom_line: bom_id, seq, item_id, qty (per one unit of the product, > 0), uom_id (from the item), scrap_pct (0 to below 100), remarks. Not yet: sub-BOM, drawing revision, vendor, lock (an authorised BOM is changed only by a revision) |
| prd_order_bom, prd_order_bom_line | Built in 2c. prd_order_bom: order_id (unique), remarks. Lines: order_bom_id, seq, product_item_id (the order's product), item_id, qty (per unit of the product), uom_id, scrap_pct, remarks, origin MASTER or ADDED (check), changed, master_bom_id and master_revision (no foreign key: the copy outlives master revisions). Made when the order is authorised (empty for a custom machine) |
| prd_order | Built in 2c: branch_id, fy_code, doc_no (PROD series, `{T}/{B}/PROD/{N:5}/{FY}`, unique per branch), doc_date, prod_type (SO only for now, check), order_id, item_id (the product), uom_id, qty, completed_qty (0 to qty, check), planned_start, planned_end, remarks, status DR, SB, AU, RJ, CL, CN (check), reason, entered_by, submitted_at, approval_step, approver_ids, auth_by, auth_at, started_at, completed_at. Not yet: Sub Production (parent), Production Stock, bom_id |
| prd_order_progress | Built in 2c: prod_order_id, entry_date, qty (> 0), remarks; never changed or deleted |
| prd_order_material | prd_order_id, item_id, required_qty, issued_qty, available (bool) |

### Dispatch (dis_)

| Table | Key columns |
|---|---|
| dis_invoice, dis_invoice_line | Built in 2d-1: branch_id, fy_code, gstin (the branch's, the series the number comes from), doc_no (given on issue; unique per tenant and GSTIN; check: at most 16 characters, and set when issued), doc_date, invoice_type (GST_TAX, GST_OGS, GST_SERVICE, FREE_REPLACEMENT; check), order_id, party_id (bill-to), bill_to_address, ship_to_id, ship_to_address, intra_state, po_no, po_date, transporter_name, transporter_gstin, transport_mode, vehicle_no, lr_no, lr_date, remarks, sub, discount, taxable, CGST, SGST, IGST and tax totals, grand_total, round_off, non_taxable_total (nil rated, exempt, non-GST and zero-rated value, apart from the taxable total; 2d-1 addendum), invoice_total, total_qty, irn, ack_no, eway_no (Phase 5), status DR, SB, AU (issued), RJ, CN (check), reason, entered_by, submitted_at, approval_step, approver_ids, auth_by, auth_at; lines: seq, order_line_id, item_id, uom_id, hsn_id, description, gst_rate (in force on the invoice date; 0 unless the line is Taxable), tax_category (the item's override, else the HSN code's, when saved; check), qty (check > 0), list_rate, disc_pct, rate, amount, cgst, sgst and igst amounts, serial_nos (text until the serial register), remarks; 3a-2: lines godown_id and location_id (nullable: lines saved before keep none) |
| dis_challan, dis_challan_line | Built in 2d-2: branch_id, fy_code, doc_no (DC series, given on issue; unique per tenant and branch; set when issued: check), doc_date, challan_type (AGAINST_ORDER, SAMPLE, RETURNABLE, REPAIR_RETURN; check), order_id (required for AGAINST_ORDER: check), party_id, ship_to_address, transporter_name, vehicle_no, lr_no, lr_date, eway_no, remarks, total_qty, total_value, status DR, SB, AU, RJ, CN (check), reason, entered_by, submitted_at, approval_step, approver_ids, auth_by, auth_at; lines: seq, order_line_id (null without an order), item_id, uom_id, description, qty (check > 0), rate, amount, remarks; 3a-2: lines godown_id and location_id (nullable: lines saved before keep none) |
| dis_invoice (2d-2 columns) | challan_id (the challan it was made from), einvoice_status (NOT_REQUIRED, PENDING, GENERATED, FAILED, CANCEL_PENDING, CANCELLED, CANCEL_FAILED; check), irn, irn_at, ack_no, ack_date, signed_qr, eway_no, eway_date, eway_valid_until, irn_cancelled_at; lines: challan_line_id |
| dis_dispatch_serial | Built in 2d-2 (the dispatch serial register; replaces invoice_line_id + serial_id until sto_serial in Phase 3): branch_id, fy_code, item_id, serial_no (trimmed, capitals, 1 to 60 characters: check), party_id, challan_line_id, invoice_line_id (at least one: check), status LIVE or RELEASED (check), released_reason. **Partial unique index** `dis_dispatch_serial_live_key` on (tenant_id, item_id, serial_no) where status = 'LIVE': a serial of an item is dispatched once; cancelling the document releases it |
| int_einvoice_log | Built in 2d-2: one row per GSP job: invoice_id, operation (GENERATE: IRN with the e-way bill when the invoice has transport details; CANCEL; check), provider, status (QUEUED, RUNNING, SUCCESS, FAILED, SKIPPED; check), attempts, max_attempts, request (the e-invoice payload; never credentials), response, error (credentials blanked), irn, ack_no, ack_date, signed_qr, eway_no, eway_date, eway_valid_until, queued_by, started_at, finished_at |
| int_gsp_credential | Built in 2d-2: tenant_id (unique), secret_enc (AES-256-GCM of the GSP password, client id and client secret; key from the environment variable GSP_CREDENTIALS_KEY). Never returned by the API, logged or audited. The provider and username are company settings (`gsp`) |

### Accounts (acc_)

| Table | Key columns |
|---|---|
| acc_group | name, parent (account groups; Phase 4) |
| mst_ledger | code, name, group, opening_balance; **party_id (built 4a: unique; the customer party whose account it is, made when the party is approved, or by the first posting that finds it missing; code = the party code, or code-L, -L2 when taken; group from the receivable control ledger)**; later group_id (acc_group), gst_nature, payment_term_id. Table name kept (01_DECISIONS #28); permission `mst.ledger` |
| acc_ledger_mapping | Built in 4a (migration `phase4a_receipts_openitems`): one row per company (tenant_id unique): sales_ledger_id, cgst_ledger_id, sgst_ledger_id, igst_ledger_id, round_off_ledger_id, receivable_ledger_id (control), bank_ledger_ids, cash_ledger_ids (uuid[]: the ledgers a receipt may use), locked_until (books locked up to and including this date: no posting or reversal on or before it). Every company starts with the standard ledgers SALES, CGST-OUT, SGST-OUT, IGST-OUT, ROUND-OFF, DEBTORS, CASH, BANK (`STANDARD_LEDGERS`; a company's own ledger with that code is kept) mapped here |
| acc_voucher, acc_voucher_line | Built in 4a. acc_voucher: branch_id, fy_code, voucher_type_id (sys_voucher_type: SV sales, RCT receipt, JV journal), doc_no (from the type's series on posting; a sales voucher takes the invoice number; unique per tenant, branch, type, year), doc_date, source_type and source_id (dis.invoice, acc.receipt; null for a journal; unique: one voucher per source), party_id, ref_no, narration, adjust_reason (a journal's reason), total_debit, total_credit (check: equal), status DR, SB, AU, RJ, CN (check; AU needs doc_no), reason, entered_by, submitted_at, approval_step, approver_ids, auth_by (differs from entered_by: check), auth_at. Lines: seq, ledger_id, debit, credit (check: one side above zero), remarks. Journals are entered and approved as vouchers; sales and receipt vouchers are made posted |
| acc_ledger_entry | Built in 4a. **Append-only**: the trigger `acc_ledger_entry_append_only` refuses UPDATE, DELETE and TRUNCATE; the deferred constraint trigger `acc_ledger_entry_balance` refuses, at commit, any voucher whose rows do not balance. seq, branch_id, fy_code, txn_date, voucher_id, voucher_line_id, voucher_type_id, doc_type, doc_id, doc_no, ledger_id, party_id, debit, credit (check: one side), narration, reverses_id (unique: a row is reversed once). A cancellation posts reversing rows (debit and credit swapped). Balances are sums of this table |
| acc_vendor_bill, acc_vendor_bill_line | vendor_id, po_id, grn_id, bill_no, bill_date, match_status |
| acc_open_item | Built in 4a: branch_id, fy_code, party_id, ledger_id (the party's), doc_type (dis.invoice), doc_id (unique per tenant and doc_type), doc_no, doc_date, due_date (invoice date + the order's payment term days, else its credit days, else the party's term), order_id, voucher_id, amount, settled_amount (check: 0 to amount), status OPEN, SETTLED, CANCELLED (check), cancelled_at, cancel_reason. Settled under a row check: never above what it owes |
| acc_allocation | Built in 4a: receipt_id, open_item_id, amount (> 0), status PLANNED (draft receipt), ACTIVE (settles), RELEASED (receipt or invoice cancelled) (check), allocated_at, allocated_by, released_at, released_by, release_reason. Payments use it in a later slice |
| acc_receipt | Built in 4a: branch_id, fy_code, voucher_type_id (RCT), doc_no (on posting; unique per tenant and branch), doc_date, party_id, ledger_id (bank or cash, debited), order_id (an advance held for that order), amount, allocated_amount (check: 0 to amount; the rest is the advance), mode CASH, CHEQUE, NEFT, RTGS, UPI, CARD, OTHER (check), instrument_no, instrument_date, bank_name (API `bankDetails`, hideable as bank_details), remarks, status DR, SB, AU, RJ, CN (check), reason, entered_by, approval columns, auth_by (differs: check), voucher_id |
| acc_payment | party_id, mode, bank_ledger_id, amount, reference (later slice) |
| ord_order, ord_invoice_clearance (4a columns) | ord_order.receipts_covered, receipts_covered_at: what posted receipts cover for the order (allocations to its bills plus advances held for it), kept by receipt.allocated. ord_invoice_clearance.payment_basis: RECEIPTS, MANUAL_MARKER, CREDIT_TERMS, NO_PAYMENT_STEP (check) |
| acc_debit_note, acc_credit_note | party_id, source_doc (qc_rejection_memo or sales_return), amount |

### Service (ser_)

| Table | Key columns |
|---|---|
| ser_service_request | party_id, invoice_id, serial_id, service_type, complaint_by, service_by, close_date |
| ser_free_replacement | invoice_id, fr_type, new_order_id, requested_by, approved_by |
| ser_repair_jobcard | party_id, grn_id, type (chargeable, warranty), charges, invoice_id |
| ser_sales_return, ser_sales_return_line | invoice_id, reason, decision (replace, repair, credit); lines: item_id, serial_id, qty |

### Expense (exp_) and Communication (com_)

| Table | Key columns |
|---|---|
| exp_cash_voucher, exp_petrol_bill, exp_ta_bill, exp_tour_advance, exp_event | user_id, date, amount, details, approver_id, status |
| com_template | channel (email, sms), type, subject, body |
| com_bulk_message, com_bulk_recipient | template_id, created_by; recipient party_id, status |


## Tables the Technical Design does not list yet (design them when their phase starts)

The legacy review shows these documents exist in the old system. They are not in the table list above and need a design before Phase 3 and 4:

| Needed | Why | Notes from the legacy review |
|---|---|---|
| sys_voucher_type | **Built in 3a**: code (unique per tenant, fixed), name, series_code (a number series), doc_type (the screen), stock_effect '1', '0', '-1' or 'ADJ' (check), is_standard. Seeded: GRN, OS, IR, PR (+1); ISP, RGP, NGP, DC, SI (-1); SSI, RJC (0); AD (ADJ). Every voucher type is data: prefix, restart rule, which screen it uses and its **stock effect (+1, 0, -1)** | Legacy has a voucher-type master with a stock-effect column. GRN, opening stock, issue return, production return add stock; issue for production, returnable and non-returnable gate pass, challan reduce it; stock adjustment adjusts; repair job card has no effect. Copy this idea: stock direction is configuration, not code. |
| sto_location, sto_location_type | **Built in 3a.** Locations form a tree inside a godown (bin, rack, pallet, open space) | A rejected-stock location is needed to support the QC rejection flow. |
| sto_requisition (+ _line) | **Built in 3b**: branch_id, fy_code, doc_no (REQ series of the branch, on saving), doc_date, required_date, godown_id, department, order_id, prod_order_id, job_card_no (text until the job card register), remarks, status DR, OP, CL, CN (check), reason, entered_by; lines: seq, item_id, uom_id, qty (> 0), stock_qty, issued_qty, required_date, remarks | Buttons "Issue" and "Indent" on an open requisition: Issue makes a draft sto_issue, Indent a draft indent (lines linked by requisition_line_id). |
| sto_issue, sto_issue_return (+ lines) | Issue to production and return from production. **sto_issue (+ line) built in 3b as drafts only**: branch_id, fy_code, doc_no (null until the issue slice numbers it), doc_date, requisition_id, godown_id, status (check DR, SB, AU, RJ, CN), remarks, entered_by; lines: seq, item_id, uom_id, requested_qty (> 0), qty, requisition_line_id | Issue carries production no, order no, job card no, serial ids. Numbering (ISP), posting and returns come in the issue slice. |
| prd_jobcard (+ material lines + process lines) | Manufacturing job card with material cost lines and process lines (process, start, end, hours, cost) | Order costing needs labour and machine time. |
| sto_opening_stock (built 3a), sto_stock_journal (built 3a-2) | Year-start stock and stock journal | The journal posts through the voucher type with stock effect "adjusts" (AD). |
| pur_inquiry, pur_vendor_quotation | Purchase inquiry and vendor quotation | Rarely used in the legacy login (no rights seen); confirm before building. |
| acc_voucher_type (or reuse sys_voucher_type) | **Built in 4a by reusing sys_voucher_type**: SV (sales, no series: the invoice number), RCT (series RCT), JV (series JV), stock effect 0. Prefix and restart rule are the number series' | Legacy has 54 voucher types; many inactive. |
| acc_tds_section, acc_tax, acc_tax_class | TDS and tax masters | TDS is per party (applicable, section, rate) and applied on the vendor bill, with an "on basic amount" option. |
| sal_exhibition | Exhibition register | Participation type, place, dates, participation by, booth size. Inquiry links to an exhibition. |
| sal_customer_setup (machinery) | Customer machines and competitor equipment | Treated as customer intelligence, not a transaction. |

## Legacy volumes (aggregate, for sizing and import tests only)

About 37,900 items, 9,200 parties, 10,700 ledgers, 4,700 BOMs, 70 payment terms, 6 currencies, 35 users, 233 registered computers, 2,600 cities, about 11,000 GRN lines waiting for QC. Plan the import tools and list performance for tables of this size. No client names or amounts are stored in this project.
