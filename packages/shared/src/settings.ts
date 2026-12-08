export type StockValuation = 'FIFO' | 'WEIGHTED_AVG';

/** Company settings (JSON on sys_tenant.settings). Business rules are settings, never code. */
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
