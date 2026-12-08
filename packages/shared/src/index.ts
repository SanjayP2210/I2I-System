export const ACTIONS = ['view', 'create', 'edit', 'delete', 'approve', 'export', 'print'] as const;
export type Action = (typeof ACTIONS)[number];

/** Permission key format: module.resource.action */
export const MODULES: { key: string; label: string; resources: { key: string; label: string }[] }[] = [
  { key: 'sys', label: 'System', resources: [
    { key: 'users', label: 'Users' }, { key: 'roles', label: 'Role Master' },
    { key: 'settings', label: 'Settings' }, { key: 'audit', label: 'Audit Log' },
    { key: 'import', label: 'Data Import' } ] },
  { key: 'mst', label: 'Masters', resources: [
    { key: 'party', label: 'Party Master' }, { key: 'item', label: 'Item Master' },
    { key: 'ledger', label: 'Ledger Master' } ] },
  // Each resource sits under the module that owns its data (same prefix as its tables: sal_, ord_, dis_, acc_).
  { key: 'sal', label: 'Sales', resources: [
    { key: 'quotation', label: 'Quotation' } ] },
  { key: 'ord', label: 'Orders', resources: [
    { key: 'order', label: 'Order Entry' } ] },
  { key: 'dis', label: 'Dispatch', resources: [
    { key: 'challan', label: 'Dispatch Challan' }, { key: 'return', label: 'Sales Return' } ] },
  { key: 'acc', label: 'Accounts', resources: [
    { key: 'invoice', label: 'Invoice' } ] },
];

export const HIDEABLE_FIELDS = ['purchase_rate', 'cost_price', 'margin', 'bank_details'] as const;

export type StockValuation = 'FIFO' | 'WEIGHTED_AVG';

export interface TenantSettings {
  challanRequiredBeforeInvoice: boolean;
  stockValuation: StockValuation;
  gsp: { provider: string; username: string; enabled: boolean };
}

export const DEFAULT_SETTINGS: TenantSettings = {
  challanRequiredBeforeInvoice: false,
  stockValuation: 'WEIGHTED_AVG',
  gsp: { provider: '', username: '', enabled: false },
};

export const permKey = (module: string, resource: string, action: Action) => `${module}.${resource}.${action}`;
