import { ConfigurableSeries } from './numbering';

export type StockValuation = 'FIFO' | 'WEIGHTED_AVG';

/** Company settings (JSON on sys_tenant.settings). Business rules are settings, never code. */
export interface TenantSettings {
  challanRequiredBeforeInvoice: boolean;
  stockValuation: StockValuation;
  gsp: { provider: string; username: string; enabled: boolean };
  /** The company's own number patterns for invoices and gate passes; a missing one uses the neutral default. */
  numberPatterns: Partial<Record<ConfigurableSeries, string>>;
  /** Sign-in from a device the user has not used before waits for an Admin to approve it (Registered Devices). */
  deviceApprovalRequired: boolean;
  /** New and changed parties, items and ledgers wait for approval (maker-checker) before documents may use them. */
  masterApprovalRequired: boolean;
}

export const DEFAULT_SETTINGS: TenantSettings = {
  challanRequiredBeforeInvoice: false,
  stockValuation: 'WEIGHTED_AVG',
  gsp: { provider: '', username: '', enabled: false },
  numberPatterns: {},
  deviceApprovalRequired: false,
  masterApprovalRequired: false,
};
