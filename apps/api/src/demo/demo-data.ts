/**
 * Invented sample data for the manual test walk-through (docs/MANUAL_TEST_GUIDE.md), loaded by `npm run seed:demo`.
 * Every company, person, GSTIN and amount here is made up. No passwords: the seed takes DEMO_PASSWORD from the
 * environment.
 */
import { RoleKey } from '@erp/shared';

export const DEMO_TENANT = { code: 'DMO', name: 'Demo Precision Pumps' };
/** A second company, only to check that nothing of one company is visible to the other. */
export const OTHER_TENANT = { code: 'DMO2', name: 'Demo Other Company' };

/** GST state codes used below: 24 Gujarat, 27 Maharashtra, 29 Karnataka, 33 Tamil Nadu, 08 Rajasthan. */
export const DEMO_CITIES: readonly { state: string; name: string; std: string }[] = [
  { state: '24', name: 'Ahmedabad', std: '079' },
  { state: '24', name: 'Vadodara', std: '0265' },
  { state: '24', name: 'Rajkot', std: '0281' },
  { state: '27', name: 'Pune', std: '020' },
  { state: '27', name: 'Mumbai', std: '022' },
  { state: '29', name: 'Bengaluru', std: '080' },
  { state: '33', name: 'Chennai', std: '044' },
  { state: '08', name: 'Jaipur', std: '0141' },
];

/** HO and WK share one GSTIN (one invoice series); PN has its own. */
export const DEMO_BRANCHES: readonly { code: string; name: string; gstin: string; city: string }[] = [
  { code: 'HO', name: 'Demo Head Office', gstin: '24AAACD1111A1Z5', city: 'Ahmedabad' },
  { code: 'WK', name: 'Demo Works', gstin: '24AAACD1111A1Z5', city: 'Vadodara' },
  { code: 'PN', name: 'Demo Pune Depot', gstin: '27AAACD1111A1Z3', city: 'Pune' },
];

export interface DemoUser { username: string; fullName: string; role: RoleKey; branches: string[]; reportsTo?: string }
/** One user per seeded role, plus a second Sales user who reports to the first. */
export const DEMO_USERS: readonly DemoUser[] = [
  { username: 'admin', fullName: 'Demo Admin', role: 'admin', branches: ['HO', 'WK', 'PN'] },
  { username: 'owner1', fullName: 'Demo Owner', role: 'owner', branches: ['HO', 'WK', 'PN'] },
  { username: 'sales1', fullName: 'Demo Sales Head', role: 'sales', branches: ['HO', 'PN'] },
  { username: 'sales2', fullName: 'Demo Sales Executive', role: 'sales', branches: ['HO'], reportsTo: 'sales1' },
  { username: 'ctrl1', fullName: 'Demo Order Control', role: 'order_control', branches: ['HO', 'WK'] },
  { username: 'design1', fullName: 'Demo Designer', role: 'design', branches: ['HO', 'WK'] },
  { username: 'prod1', fullName: 'Demo Production', role: 'production', branches: ['HO', 'WK'] },
  { username: 'purch1', fullName: 'Demo Purchase', role: 'purchase', branches: ['HO'] },
  { username: 'stores1', fullName: 'Demo Stores', role: 'stores', branches: ['HO', 'WK'] },
  { username: 'qc1', fullName: 'Demo Quality', role: 'quality', branches: ['WK'] },
  { username: 'billing1', fullName: 'Demo Billing', role: 'billing', branches: ['HO', 'PN'] },
  { username: 'accts1', fullName: 'Demo Accounts', role: 'accounts', branches: ['HO'] },
  { username: 'service1', fullName: 'Demo Service', role: 'service', branches: ['HO'] },
];

export const DEMO_PAYMENT_TERMS: readonly { code: string; name: string; advancePct: number; balancePct: number; trigger: string; days: number }[] = [
  { code: 'ADV100', name: '100% advance with order', advancePct: 100, balancePct: 0, trigger: 'ORDER', days: 0 },
  { code: 'ADV30', name: '30% advance, balance before dispatch', advancePct: 30, balancePct: 70, trigger: 'DISPATCH', days: 0 },
  { code: 'CR30', name: 'Credit 30 days from invoice', advancePct: 0, balancePct: 100, trigger: 'INVOICE', days: 30 },
  { code: 'CR90', name: 'Credit 90 days from invoice', advancePct: 0, balancePct: 100, trigger: 'INVOICE', days: 90 },
];

/** HSN and SAC codes with their GST slab (standard slab codes from the seeded GST rates). */
export const DEMO_HSN: readonly { code: string; description: string; tax: string; isService?: boolean }[] = [
  { code: '8413', description: 'Pumps for liquids', tax: 'GST18' },
  { code: '8483', description: 'Shafts, bearings and couplings', tax: 'GST18' },
  { code: '8481', description: 'Valves and taps', tax: 'GST18' },
  { code: '7318', description: 'Screws, bolts and nuts', tax: 'GST18' },
  { code: '4016', description: 'Articles of vulcanised rubber', tax: 'GST18' },
  { code: '8432', description: 'Agricultural machinery parts', tax: 'GST5' },
  { code: '998719', description: 'Installation and repair services', tax: 'GST18', isService: true },
];
/** The date the demo HSN rates apply from (the current slabs). */
export const DEMO_HSN_RATE_FROM = '2025-09-22';

export interface DemoItem { code: string; name: string; uom: string; hsn: string; salesRate: number; purchaseRate: number }
/** 20 items: two pump models (the BOM products), their parts, and a service. */
export const DEMO_ITEMS: readonly DemoItem[] = [
  { code: 'PMP-5HP', name: 'Demo Monoblock Pump 5 HP', uom: 'NOS', hsn: '8413', salesRate: 48000, purchaseRate: 0 },
  { code: 'PMP-10HP', name: 'Demo Monoblock Pump 10 HP', uom: 'NOS', hsn: '8413', salesRate: 86000, purchaseRate: 0 },
  { code: 'CAS-5', name: 'Pump casing 5 HP', uom: 'NOS', hsn: '8413', salesRate: 6200, purchaseRate: 4100 },
  { code: 'CAS-10', name: 'Pump casing 10 HP', uom: 'NOS', hsn: '8413', salesRate: 9800, purchaseRate: 6500 },
  { code: 'IMP-150', name: 'Impeller 150 mm', uom: 'NOS', hsn: '8413', salesRate: 2900, purchaseRate: 1800 },
  { code: 'IMP-220', name: 'Impeller 220 mm', uom: 'NOS', hsn: '8413', salesRate: 4400, purchaseRate: 2900 },
  { code: 'SFT-25', name: 'Shaft 25 mm', uom: 'NOS', hsn: '8483', salesRate: 1500, purchaseRate: 950 },
  { code: 'SFT-35', name: 'Shaft 35 mm', uom: 'NOS', hsn: '8483', salesRate: 2100, purchaseRate: 1350 },
  { code: 'BRG-6205', name: 'Ball bearing 6205', uom: 'NOS', hsn: '8483', salesRate: 420, purchaseRate: 260 },
  { code: 'BRG-6308', name: 'Ball bearing 6308', uom: 'NOS', hsn: '8483', salesRate: 780, purchaseRate: 490 },
  { code: 'SEAL-25', name: 'Mechanical seal 25 mm', uom: 'NOS', hsn: '4016', salesRate: 1250, purchaseRate: 760 },
  { code: 'SEAL-35', name: 'Mechanical seal 35 mm', uom: 'NOS', hsn: '4016', salesRate: 1650, purchaseRate: 1020 },
  { code: 'MTR-5', name: 'Electric motor 5 HP', uom: 'NOS', hsn: '8413', salesRate: 21000, purchaseRate: 15500 },
  { code: 'MTR-10', name: 'Electric motor 10 HP', uom: 'NOS', hsn: '8413', salesRate: 38000, purchaseRate: 28500 },
  { code: 'BLT-M12', name: 'Bolt set M12', uom: 'SET', hsn: '7318', salesRate: 180, purchaseRate: 95 },
  { code: 'GSK-150', name: 'Gasket 150 mm', uom: 'NOS', hsn: '4016', salesRate: 140, purchaseRate: 70 },
  { code: 'VLV-50', name: 'Foot valve 50 mm', uom: 'NOS', hsn: '8481', salesRate: 1900, purchaseRate: 1200 },
  { code: 'PIPE-50', name: 'Delivery pipe 50 mm', uom: 'MTR', hsn: '8432', salesRate: 260, purchaseRate: 150 },
  { code: 'PNT-BLU', name: 'Enamel paint blue', uom: 'LTR', hsn: '8432', salesRate: 520, purchaseRate: 330 },
  { code: 'SRV-INST', name: 'Installation and commissioning', uom: 'NOS', hsn: '998719', salesRate: 3500, purchaseRate: 0 },
];

/** Master BOMs: per one unit of the product (loaded only when the BOM tables exist, slice 2c). */
export const DEMO_BOMS: readonly { product: string; name: string; lines: { item: string; qty: number; scrapPct?: number }[] }[] = [
  {
    product: 'PMP-5HP', name: 'Monoblock pump 5 HP, standard',
    lines: [
      { item: 'CAS-5', qty: 1 }, { item: 'IMP-150', qty: 1 }, { item: 'SFT-25', qty: 1 }, { item: 'BRG-6205', qty: 2 },
      { item: 'SEAL-25', qty: 1 }, { item: 'MTR-5', qty: 1 }, { item: 'BLT-M12', qty: 2 }, { item: 'GSK-150', qty: 2, scrapPct: 5 },
      { item: 'PNT-BLU', qty: 0.5, scrapPct: 10 },
    ],
  },
  {
    product: 'PMP-10HP', name: 'Monoblock pump 10 HP, standard',
    lines: [
      { item: 'CAS-10', qty: 1 }, { item: 'IMP-220', qty: 1 }, { item: 'SFT-35', qty: 1 }, { item: 'BRG-6308', qty: 2 },
      { item: 'SEAL-35', qty: 1 }, { item: 'MTR-10', qty: 1 }, { item: 'BLT-M12', qty: 3 }, { item: 'GSK-150', qty: 2, scrapPct: 5 },
      { item: 'PNT-BLU', qty: 0.8, scrapPct: 10 },
    ],
  },
];

export interface DemoParty { code: string; name: string; type: 'CUSTOMER' | 'VENDOR'; gstin: string; city: string; term: string; marketing?: string }
/** 6 customers (two in Gujarat, the branch state: CGST and SGST; the rest IGST) and 3 vendors. */
export const DEMO_PARTIES: readonly DemoParty[] = [
  { code: 'C-AGRO', name: 'Sample Agro Farms Pvt Ltd', type: 'CUSTOMER', gstin: '24AAGCS2101A1Z2', city: 'Rajkot', term: 'ADV30', marketing: 'sales1' },
  { code: 'C-CITY', name: 'Sample City Water Works', type: 'CUSTOMER', gstin: '24AAGCS2102B1Z9', city: 'Ahmedabad', term: 'CR30', marketing: 'sales2' },
  { code: 'C-DECCAN', name: 'Sample Deccan Builders', type: 'CUSTOMER', gstin: '27AAGCS2103C1Z7', city: 'Mumbai', term: 'ADV100', marketing: 'sales1' },
  { code: 'C-GARDEN', name: 'Sample Garden City Estates', type: 'CUSTOMER', gstin: '29AAGCS2104D1Z5', city: 'Bengaluru', term: 'CR90', marketing: 'sales2' },
  { code: 'C-MARINA', name: 'Sample Marina Textiles', type: 'CUSTOMER', gstin: '33AAGCS2105E1Z3', city: 'Chennai', term: 'ADV30', marketing: 'sales1' },
  { code: 'C-PINK', name: 'Sample Pink City Hotels', type: 'CUSTOMER', gstin: '08AAGCS2106F1Z1', city: 'Jaipur', term: 'CR30', marketing: 'sales1' },
  { code: 'V-CAST', name: 'Sample Castings Foundry', type: 'VENDOR', gstin: '24AAHCV3101G1Z8', city: 'Rajkot', term: 'CR30' },
  { code: 'V-MOTOR', name: 'Sample Motors Ltd', type: 'VENDOR', gstin: '27AAHCV3102H1Z6', city: 'Pune', term: 'CR90' },
  { code: 'V-BEAR', name: 'Sample Bearings Co', type: 'VENDOR', gstin: '24AAHCV3103J1Z4', city: 'Vadodara', term: 'CR30' },
];

export const DEMO_LEDGERS: readonly { code: string; name: string; group: string; openingBalance: number }[] = [
  { code: 'CASH', name: 'Cash in hand', group: 'ASSET', openingBalance: 25000 },
  { code: 'BANK-1', name: 'Sample Bank current account', group: 'ASSET', openingBalance: 350000 },
  { code: 'SALES-GJ', name: 'Sales within Gujarat', group: 'INCOME', openingBalance: 0 },
  { code: 'SALES-IS', name: 'Sales outside Gujarat', group: 'INCOME', openingBalance: 0 },
  { code: 'PURCHASE', name: 'Purchase of parts', group: 'EXPENSE', openingBalance: 0 },
  // 6h: the expense head of the staff expense claims in the full test guide.
  { code: 'TRAVEL', name: 'Staff travel expense', group: 'EXPENSE', openingBalance: 0 },
];

export const DEMO_GODOWNS: readonly { branch: string; code: string; name: string }[] = [
  { branch: 'HO', code: 'HO-MAIN', name: 'Head Office main store' },
  { branch: 'WK', code: 'WK-RM', name: 'Works raw material store' },
  { branch: 'WK', code: 'WK-FG', name: 'Works finished goods store' },
  { branch: 'PN', code: 'PN-DEP', name: 'Pune depot store' },
];

/** 6h: godown locations: a bin for stock and a rejected bay, where QC puts rejected goods (never usable stock). */
export const DEMO_LOCATIONS: readonly { godown: string; code: string; name: string; type: string; isRejected?: boolean }[] = [
  { godown: 'WK-RM', code: 'R1', name: 'Rack 1', type: 'BIN' },
  { godown: 'WK-RM', code: 'REJ', name: 'Rejected bay', type: 'BIN', isRejected: true },
  { godown: 'HO-MAIN', code: 'REJ', name: 'Rejected bay', type: 'BIN', isRejected: true },
];

export const DEMO_MACHINES: readonly { model: string; name: string; category: string; warrantyMonths: number }[] = [
  { model: 'PMP-5HP', name: 'Demo Monoblock Pump 5 HP', category: 'Monoblock pump', warrantyMonths: 12 },
  { model: 'PMP-10HP', name: 'Demo Monoblock Pump 10 HP', category: 'Monoblock pump', warrantyMonths: 18 },
];

/** Fields hidden per role (Role Master): Sales and Stores do not see the purchase rate; Sales does not see cost or margin. */
export const DEMO_HIDDEN_FIELDS: Partial<Record<RoleKey, string[]>> = {
  sales: ['purchase_rate', 'cost_price', 'margin'],
  stores: ['purchase_rate'],
};

/** Order control approves up to this amount; above it, the Owner. */
export const DEMO_CONTROL_LIMIT = 500000;

/** Extra rights per role, with an approval limit on Approve keys (null: no limit). Admin already holds every key. */
export const DEMO_GRANTS: Partial<Record<RoleKey, { key: string; limit?: number | null }[]>> = {
  // Pre-go-live role check: sales1 is the reporting head who approves the staff cash vouchers of sales2 (test guide 4.7).
  sales: [{ key: 'exp.cash_voucher.approve' }],
  order_control: [
    { key: 'sal.quotation.view' }, { key: 'sal.quotation.approve', limit: DEMO_CONTROL_LIMIT },
    { key: 'sal.proforma.view' }, { key: 'sal.proforma.approve', limit: DEMO_CONTROL_LIMIT },
    // 01 #38: order control books orders, so it does not approve them (the Owner does); it cancels them and releases
    // them at Invoice Clearance (gate 2).
    { key: 'ord.order.cancel' }, { key: 'ord.invoice_clearance.approve' },
    { key: 'prd.order.view' }, { key: 'prd.order.approve', limit: 2000000 },
  ],
  owner: [
    { key: 'sal.quotation.view' }, { key: 'sal.quotation.approve', limit: null },
    { key: 'sal.proforma.view' }, { key: 'sal.proforma.approve', limit: null },
    { key: 'ord.order.view' }, { key: 'ord.order.approve', limit: null },
    { key: 'mst.party.view' }, { key: 'mst.party.approve', limit: null },
    { key: 'mst.item.view' }, { key: 'mst.item.approve', limit: null },
    { key: 'mst.ledger.view' }, { key: 'mst.ledger.approve', limit: null },
    { key: 'dis.invoice.view' }, { key: 'dis.invoice.approve', limit: null },
  ],
};

/** Approval rules: document type, step, amount band (max null: no upper bound) and the approving role. */
export const DEMO_APPROVAL_RULES: readonly { docType: string; step: number; min: number; max: number | null; role: RoleKey }[] = [
  { docType: 'sal.quotation', step: 1, min: 0, max: DEMO_CONTROL_LIMIT, role: 'order_control' },
  { docType: 'sal.quotation', step: 1, min: DEMO_CONTROL_LIMIT + 0.01, max: null, role: 'owner' },
  { docType: 'sal.proforma', step: 1, min: 0, max: DEMO_CONTROL_LIMIT, role: 'order_control' },
  { docType: 'sal.proforma', step: 1, min: DEMO_CONTROL_LIMIT + 0.01, max: null, role: 'owner' },
  { docType: 'ord.order', step: 1, min: 0, max: null, role: 'owner' },
  { docType: 'dis.invoice', step: 1, min: 0, max: null, role: 'owner' },
  { docType: 'mst.party', step: 1, min: 0, max: null, role: 'owner' },
  { docType: 'mst.item', step: 1, min: 0, max: null, role: 'owner' },
  { docType: 'mst.ledger', step: 1, min: 0, max: null, role: 'owner' },
  { docType: 'prd.bom', step: 1, min: 0, max: null, role: 'admin' },
  { docType: 'prd.order', step: 1, min: 0, max: null, role: 'order_control' },
];

/** Branch series created up front (default patterns); invoices get one series per GSTIN. */
export const DEMO_BRANCH_SERIES = ['QT', 'PRO', 'OP'] as const;
export const DEMO_INVOICE_SERIES = ['INV'] as const;

/** The financial year holding a date: 1 April to 31 March, code like 2627. */
export function financialYearOf(d: Date): { code: string; start: string; end: string } {
  const y = d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  const yy = (n: number) => String(n % 100).padStart(2, '0');
  return { code: `${yy(y)}${yy(y + 1)}`, start: `${y}-04-01`, end: `${y + 1}-03-31` };
}
