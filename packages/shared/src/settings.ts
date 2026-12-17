import { ConfigurableSeries } from './numbering';
import { DEFAULT_GSP, GspSettings } from './dispatch';
import { DEFAULT_MESSAGING, MessagingSettings } from './communication';
import { DEFAULT_TDS_RETURN, TdsReturnSettings } from './tds26q';

export type StockValuation = 'FIFO' | 'WEIGHTED_AVG';

/** Company settings (JSON on sys_tenant.settings). Business rules are settings, never code. */
export interface TenantSettings {
  challanRequiredBeforeInvoice: boolean;
  stockValuation: StockValuation;
  /** Allow dispatch beyond the usable stock (stock goes below zero). Off by default (Phase 3a). */
  allowNegativeStock: boolean;
  /** GSP for e-invoice and e-way bill (01 #10): non-secret fields only; credentials are stored encrypted apart. */
  gsp: GspSettings;
  /** Email and SMS providers, senders and limits (5g): non-secret fields only. */
  messaging: MessagingSettings;
  /** The deductor and the person responsible for deduction, for the TDS return file (Form 26Q): non-secret details of the company. */
  tdsReturn: TdsReturnSettings;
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
  /** GRN over-receipt tolerance: % above a PO line's quantity a GRN may receive in all (0 = none; Phase 3d). */
  grnOverReceiptPct: number;
  /** Months of warranty of a machine whose item names none, counted from the invoice date (Phase 5a; 0 = none). */
  defaultWarrantyMonths: number;
  /** Vendor bill three-way match (4b): % above the QC accepted quantity a bill may charge for (0 = none). */
  billQtyTolerancePct: number;
  /** Vendor bill three-way match (4b): % above the PO's net rate a bill's rate may be (0 = none). */
  billRateTolerancePct: number;
}

export const DEFAULT_SETTINGS: TenantSettings = {
  challanRequiredBeforeInvoice: false,
  stockValuation: 'WEIGHTED_AVG',
  allowNegativeStock: false,
  gsp: DEFAULT_GSP,
  messaging: DEFAULT_MESSAGING,
  tdsReturn: DEFAULT_TDS_RETURN,
  numberPatterns: {},
  deviceApprovalRequired: false,
  masterApprovalRequired: false,
  partCodePattern: '{G}{T}{YY}{N:4}',
  passwordMinLength: 8,
  loginMaxFailures: 5,
  loginLockMinutes: 15,
  invoiceRoundOff: true,
  grnOverReceiptPct: 0,
  defaultWarrantyMonths: 12,
  billQtyTolerancePct: 0,
  billRateTolerancePct: 0,
};
