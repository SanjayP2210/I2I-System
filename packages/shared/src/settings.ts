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
  /** Part code naming rule for new items whose code is left blank (Design, before the BOM): tokens in packages/shared production.ts; empty = typed by hand. */
  partCodePattern: string;
  /** Shortest password allowed (at least 8). A password may also not contain the username or be a common one. */
  passwordMinLength: number;
  /** Failed sign-ins in a row before a username is locked for a while (audited as LOGIN_LOCKED). */
  loginMaxFailures: number;
  /** How long a locked username must wait, in minutes. */
  loginLockMinutes: number;
  /** Invoice totals are rounded to the nearest rupee, the difference shown as round-off (Invoice Entry). */
  invoiceRoundOff: boolean;
}

export const DEFAULT_SETTINGS: TenantSettings = {
  challanRequiredBeforeInvoice: false,
  stockValuation: 'WEIGHTED_AVG',
  gsp: { provider: '', username: '', enabled: false },
  numberPatterns: {},
  deviceApprovalRequired: false,
  masterApprovalRequired: false,
  partCodePattern: '{G}{T}{YY}{N:4}',
  passwordMinLength: 8,
  loginMaxFailures: 5,
  loginLockMinutes: 15,
  invoiceRoundOff: true,
};
