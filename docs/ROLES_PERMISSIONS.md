# Roles and permissions

## Permission key
module.resource.action. Actions: view, create, edit, delete, approve, export, print.
The catalog of modules and resources is in packages/shared/src/index.ts (MODULES). Add new resources there; Role Master reads the catalog.
The module part of the key is the module that owns the data, the same as its table prefix (DECISIONS #15). Current resources: sys.users, sys.roles, sys.settings, sys.audit, sys.import, mst.party, mst.item, mst.ledger, sal.quotation, ord.order, dis.challan, dis.return, acc.invoice.
Renaming a key later needs a migration that updates sys_role_permission rows (see migration std_columns_and_perm_keys).

## Rules
- The server checks permissions on every route (@RequirePerm). The UI only hides what the server would refuse.
- The system role Admin (isSystem) has every permission and cannot be edited or deleted.
- Approval limits are per role per permission (sys_role_permission.approval_limit). An approval above the limit must go to a role with a higher or no limit. Never hardcode amounts.
- Hidden fields per role (sys_role_hidden_field), e.g. purchase_rate, cost_price, margin, bank_details. Hidden fields are removed from every API response (list, create, update), not only in the UI. Stored snake_case; removed from the camelCase response field (purchase_rate > purchaseRate). Admin sees all fields.
- Permissions are read from the database on every request (never from the token), so a deactivation, a removed role or a changed role applies to the user's very next request.
- Approvals go through ApprovalService.assertCanApprove: the user's highest limit among active roles granting the Approve permission (any role with no limit means unlimited; Admin is unlimited), and never on a document the same user entered.
- Maker-checker: the approving user must differ from the entry user.
- Scoping: users may be limited to a branch and, for sales roles, to their own records.
- Overrides (for example invoice clearance override) are Admin-only and always written to the audit log with a reason.

## The 12 roles (starting set, editable per tenant)
1. Admin 2. Management/Owner 3. Sales Executive 4. Sales Support (order entry) 5. Sales Manager 6. Purchase 7. Stores 8. Quality 9. Production/Planning 10. Dispatch 11. Accountant 12. Service
Each tenant can add or change roles. Seed creates only Admin.

## Role Master screen
Grid: rows = screens (module/resource), columns = View, Create, Edit, Delete, Approve, Export, Print. Extra panel for hidden fields and an approval-limit amount on Approve cells.
