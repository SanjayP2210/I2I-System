export * from './catalog';
export * from './roles';
export * from './settings';
export * from './numbering';
export * from './statuses';
export * from './context';
export * from './standard-data';
export * from './devices';
export * from './master-approval';
export * from './password-policy';
export * from './sales';

/** Fields a role can hide (sys_role_hidden_field), stored snake_case; API rows use camelCase. */
export const HIDEABLE_FIELDS = ['purchase_rate', 'cost_price', 'margin', 'bank_details', 'opening_balance'] as const;
export * from './orders';
export * from './production';
export * from './invoices';
export * from './tax-category';
export * from './line-tax';
export * from './dispatch';
export * from './stock';
export * from './purchase';
export * from './accounts';
export * from './purchase-order';
export * from './grn';
export * from './quality';
export * from './shop-floor';
export * from './stock-reports';
export * from './payables';
