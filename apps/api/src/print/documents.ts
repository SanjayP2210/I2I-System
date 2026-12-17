import {
  ACC_DOC_STATUS_LABEL, amountInWords, CHALLAN_TYPES, EXPENSE_CLAIM_TYPES, GATE_PASS_KINDS, hsnTaxTable, INDENT_DEPARTMENTS, INDENT_STATUS_LABEL, INVOICE_TYPES, JOB_CARD_STATUS_LABEL, JOB_CARD_TYPES, NOTE_KINDS, NOTE_REASONS, PO_TYPES, PrintDocKey, printDate, printDateTime, printMoney, PrintProfile,
  PROD_STATUS_LABEL, PROD_TYPES, REQUISITION_STATUS_LABEL,
  printQty, PrintTotals, RECEIPT_MODES, REPAIR_RESULTS, REPAIR_TYPES, RETURN_DECISIONS, RETURN_REASONS, SERVICE_NATURES, SERVICE_TYPES, STOCK_TYPES, totalLines, totalsAgree, WARRANTY_STATUSES, withRevision,
} from '@erp/shared';
import type { PdfColumn, PrintDoc } from './pdf';

/**
 * The printed layouts (6b): each turns one loaded document into a PrintDoc. Pure functions: the service has checked who
 * may print it and removed what the role may not see (a missing rate or amount prints no money columns). `who` names the
 * users on the signature lines.
 */
type Row = Record<string, any>;
export interface TemplateContext { profile: PrintProfile; companyGstin: string; companyState: string; who: (id: string | null | undefined) => string }
type Template = (d: Row, c: TemplateContext) => PrintDoc;

const n = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const label = (map: object, key: string) => { const v = (map as Record<string, unknown>)[key]; return typeof v === 'string' ? v : ((v as { name?: string; label?: string } | undefined)?.name ?? (v as { label?: string } | undefined)?.label ?? key ?? ''); };
const stateLine = (s?: Row | null) => (s ? `State: ${s.name}${s.gstStateCode ? ` (${s.gstStateCode})` : ''}` : '');

/** Not final: a draft or a submitted document says so across the page; so does a cancelled or rejected one. */
export function watermarkOf(status: string): string | null {
  if (status === 'DR' || status === 'SB' || status === 'B') return 'DRAFT';
  if (status === 'CN' || status === 'X') return 'CANCELLED';
  if (status === 'RT') return 'RETURNED';
  return status === 'RJ' ? 'REJECTED' : null;
}

function party(heading: string, p: Row | null | undefined, address?: string | null, gstin?: string | null) {
  return { heading, lines: p ? [p.name, address ?? [p.city?.name].filter(Boolean).join(', '), stateLine(p.state), (gstin ?? p.gstin) ? `GSTIN: ${gstin ?? p.gstin}` : p.gstin === null ? 'GSTIN: not registered' : '', p.phone ? `Phone: ${p.phone}` : ''] : [] };
}
const itemText = (l: Row) => `${l.item?.name ?? l.description ?? ''}${l.item ? `\n${l.item.code}` : ''}${l.description && l.description !== l.item?.name ? `\n${l.description}` : ''}`;
const sign = (c: TemplateContext, d: Row, first = 'Prepared by') => [`${first}${d.enteredBy ? `: ${c.who(d.enteredBy)}` : ''}`, `Approved by${d.authBy ? `: ${c.who(d.authBy)}` : ''}`, c.profile.signatory || 'Authorised signatory'];
const terms = (t: unknown) => (Array.isArray(t) ? (t as { term?: string; text?: string }[]).filter((x) => x.text).map((x) => `${x.term}: ${x.text}`).join('\n') : '');
const notes = (list: [string, string | null | undefined][]) => list.filter(([, t]) => t?.trim()).map(([heading, text]) => ({ heading, text: text! }));

const bankText = (p: PrintProfile) => [p.bankAccountName && `Account name: ${p.bankAccountName}`, p.bankName && `Bank: ${p.bankName}${p.bankBranch ? `, ${p.bankBranch}` : ''}`, p.bankAccountNo && `Account number: ${p.bankAccountNo}`, p.bankIfsc && `IFSC: ${p.bankIfsc}`].filter(Boolean).join('\n');

/** Refuses to print a document whose parts do not add up to its total, so a wrong figure never leaves on paper. */
export class TotalsMismatch extends Error {}
function totals(t: PrintTotals, what: string, totalLabel?: string, cur?: string) {
  if (!totalsAgree(t)) throw new TotalsMismatch(`The printed lines of ${what} do not add up to its total`);
  return totalLines(t, totalLabel, cur);
}

// ---------------------------------------------------------------- sales documents with tax

const TAXED: PdfColumn[] = [
  { header: '#', width: 4 }, { header: 'Item', width: 30 }, { header: 'HSN/SAC', width: 9 }, { header: 'Qty', width: 8, right: true }, { header: 'Unit', width: 6 },
  { header: 'Rate', width: 11, right: true }, { header: 'Disc %', width: 6, right: true }, { header: 'Amount', width: 13, right: true }, { header: 'GST %', width: 6, right: true },
];
const taxedRow = (l: Row, i: number, cur = 'INR') => [String(i + 1), itemText(l), l.hsn?.code ?? '', printQty(l.qty), l.uom?.code ?? '', printMoney(l.listRate ?? l.rate, cur), n(l.discPct) ? printQty(l.discPct) : '', printMoney(l.amount, cur), printQty(l.gstRate)];
const taxedTotals = (d: Row, total: number): PrintTotals => ({ taxable: n(d.taxableTotal), nonTaxable: n(d.nonTaxableTotal), cgst: n(d.cgstTotal), sgst: n(d.sgstTotal), igst: n(d.igstTotal), roundOff: n(d.roundOff), total });
const taxLines = (lines: Row[]) => lines.map((l) => ({ hsn: l.hsn?.code ?? '', amount: n(l.amount), gstRate: n(l.gstRate), cgstAmount: n(l.cgstAmount), sgstAmount: n(l.sgstAmount), igstAmount: n(l.igstAmount) }));
const taxTable = (lines: Row[]) => {
  const rows = hsnTaxTable(taxLines(lines));
  const sum = (f: 'taxable' | 'cgst' | 'sgst' | 'igst' | 'tax') => printMoney(rows.reduce((s, r) => s + r[f], 0));
  return {
    title: 'Tax by HSN/SAC',
    columns: [{ header: 'HSN/SAC', width: 14 }, { header: 'GST %', width: 8, right: true }, { header: 'Value', width: 18, right: true }, { header: 'CGST', width: 15, right: true }, { header: 'SGST', width: 15, right: true }, { header: 'IGST', width: 15, right: true }, { header: 'Total tax', width: 15, right: true }],
    rows: rows.map((r) => [r.hsn, printQty(r.gstRate), printMoney(r.taxable), printMoney(r.cgst), printMoney(r.sgst), printMoney(r.igst), printMoney(r.tax)]),
    totalRow: ['Total', '', sum('taxable'), sum('cgst'), sum('sgst'), sum('igst'), sum('tax')],
  };
};

const salesDoc = (title: string): Template => (d, c) => ({
  title, watermark: watermarkOf(d.status),
  meta: [
    ['Number', d.revision ? withRevision(d.docNo, d.revision) : d.docNo], ['Date', printDate(d.docDate)], ['Valid until', printDate(d.validUntil)], ['Quotation', d.quotation?.docNo ?? ''], ['Order', d.order?.docNo ?? ''],
    ['Customer PO', [d.poNo, printDate(d.poDate)].filter(Boolean).join(', ')], ['Payment terms', d.paymentTerm?.name ?? ''], ['Delivery', d.deliveryTerms ?? printDate(d.deliveryDate)], ['Place of supply', d.party?.state ? `${d.party.state.name} (${d.party.state.gstStateCode ?? ''})` : ''],
  ],
  parties: [{ ...party('To', d.party, d.invoiceAddress), lines: [...party('To', d.party, d.invoiceAddress).lines, d.contactName ? `Attention: ${d.contactName}` : ''] }, ...(d.deliveryAddress ? [{ heading: 'Deliver to', lines: ['', d.deliveryAddress] }] : [])],
  tables: [{ columns: TAXED, rows: d.lines.map((l: Row, i: number) => taxedRow(l, i)) }],
  totals: totals(taxedTotals(d, n(d.grandTotal)), title.toLowerCase()), words: amountInWords(n(d.grandTotal)),
  notes: notes([['Terms', terms(d.terms)], ['Notes', d.notes], ...(title === 'Proforma Invoice' ? [['Bank details', bankText(c.profile)] as [string, string]] : [])]),
  signatures: sign(c, d),
});

/**
 * GST invoice (rule 46 of the CGST Rules): supplier with GSTIN, number, date, recipient with GSTIN and state code, place of
 * supply, delivery address, HSN, quantity and unit, taxable value, rate and amount of each tax, reverse charge, signature;
 * and the IRN with its signed QR code when the e-invoice was made.
 */
const invoice: Template = (d, c) => ({
  title: d.invoiceType === 'FREE_REPLACEMENT' ? 'Free Replacement Invoice' : 'Tax Invoice', watermark: watermarkOf(d.status),
  meta: [
    ['Invoice number', d.docNo ?? 'Not issued yet'], ['Invoice date', printDate(d.docDate)], ['Type', label(INVOICE_TYPES, d.invoiceType)], ['Our GSTIN', d.gstin], ['Order', d.order?.docNo ?? ''], ['Customer PO', [d.poNo, printDate(d.poDate)].filter(Boolean).join(', ')],
    ['Challan', d.challan?.docNo ?? ''], ['Place of supply', placeOfSupply(d)], ['Reverse charge', 'No'],
    ['Transporter', d.transporterName ?? ''], ['Vehicle', d.vehicleNo ?? ''], ['LR', [d.lrNo, printDate(d.lrDate)].filter(Boolean).join(', ')], ['E-way bill', [d.ewayNo, printDate(d.ewayDate)].filter(Boolean).join(', ')],
  ],
  parties: [party('Bill to', d.party, d.billToAddress), party('Ship to', d.shipTo ?? d.party, d.shipToAddress ?? d.billToAddress)],
  ...(d.irn && d.einvoiceStatus !== 'CANCELLED' ? { einvoice: { lines: [['IRN', d.irn], ['Acknowledgement', [d.ackNo, printDate(d.ackDate)].filter(Boolean).join(', ')]], qr: d.signedQr ?? null } } : {}),
  tables: [
    { columns: TAXED, rows: d.lines.map((l: Row, i: number) => { const r = taxedRow(l, i); const serials = l.serials?.length ? l.serials.map((s: Row) => s.serialNo).join(', ') : l.serialNos; if (serials) r[1] += `\nSerial: ${serials}`; return r; }) },
    taxTable(d.lines),
  ],
  totals: totals(taxedTotals(d, n(d.invoiceTotal)), 'the invoice', 'Invoice total'), words: amountInWords(n(d.invoiceTotal)),
  notes: notes([['Remarks', d.remarks], ['Bank details', bankText(c.profile)], ['Terms', c.profile.invoiceTerms]]),
  signatures: ['Received by', `For ${c.profile.legalName || 'the company'}: ${c.profile.signatory || 'Authorised signatory'}`],
});
/** The bill-to customer's state, also when the goods go to another address (IGST Act section 10(1)(b)); CGST and SGST or IGST follow it. */
function placeOfSupply(d: Row) { const s = d.party?.state; return s ? `${s.name} (${s.gstStateCode ?? ''})` : ''; }

const note: Template = (d, c) => {
  const total = n(d.total);
  return {
    title: label(NOTE_KINDS, d.kind), watermark: watermarkOf(d.status),
    meta: [['Number', d.docNo ?? 'Not posted yet'], ['Date', printDate(d.docDate)], [d.kind === 'CREDIT' ? 'Against invoice' : 'Against bill', d.sourceNo ?? ''], ['Reason', label(NOTE_REASONS, d.noteReason)], ['Reference', [d.refNo, printDate(d.refDate)].filter(Boolean).join(', ')], ['Our GSTIN', c.companyGstin], ['Place of supply', d.party?.state ? `${d.party.state.name} (${d.party.state.gstStateCode ?? ''})` : '']],
    parties: [party('To', d.party)],
    ...(d.irn && d.einvoiceStatus !== 'CANCELLED' ? { einvoice: { lines: [['IRN', d.irn], ['Acknowledgement', [d.ackNo, printDate(d.ackDate)].filter(Boolean).join(', ')]], qr: d.signedQr ?? null } } : {}),
    tables: [{ columns: TAXED, rows: d.lines.map((l: Row, i: number) => taxedRow(l, i)) }, taxTable(d.lines)],
    totals: totals({ taxable: n(d.basic), cgst: n(d.cgstTotal), sgst: n(d.sgstTotal), igst: n(d.igstTotal), roundOff: Math.round((total - n(d.basic) - n(d.taxTotal)) * 100) / 100, total }, 'the note', 'Note total'), words: amountInWords(total),
    notes: notes([['Remarks', d.remarks]]), signatures: sign(c, d),
  };
};

// ---------------------------------------------------------------- goods documents

/** Item, quantity and, when the role sees them, rate and amount. */
function goods(lines: Row[], extra: { header: string; width: number; right?: boolean; of: (l: Row) => string }[] = [], money: string | null = 'amount', qty = 'qty', cur = 'INR') {
  const priced = money !== null && lines.some((l) => l[money] !== undefined);
  return {
    columns: [{ header: '#', width: 4 }, { header: 'Item', width: 34 }, { header: 'Unit', width: 6 }, ...extra.map(({ header, width, right }) => ({ header, width, right })), { header: 'Qty', width: 9, right: true }, ...(priced ? [{ header: 'Rate', width: 11, right: true }, { header: 'Amount', width: 13, right: true }] : [])],
    rows: lines.map((l, i) => [String(i + 1), `${itemText(l)}${l.remarks ? `\n${l.remarks}` : ''}`, l.uom?.code ?? '', ...extra.map((e) => e.of(l)), printQty(l[qty]), ...(priced ? [printMoney(l.rate, cur), printMoney(l[money!], cur)] : [])]),
  };
}
const place = { header: 'Godown / location', width: 14, of: (l: Row) => [l.godown?.code, l.location?.code].filter(Boolean).join(' / ') };
const type = { header: 'Stock type', width: 9, of: (l: Row) => label(STOCK_TYPES, l.stockType) };
const qtyTotal = (v: unknown): [string, string, boolean?] => ['Total quantity', printQty(v as number), true];

const challan: Template = (d, c) => ({
  title: 'Delivery Challan', watermark: watermarkOf(d.status),
  meta: [['Number', d.docNo ?? 'Not issued yet'], ['Date', printDate(d.docDate)], ['Type', label(CHALLAN_TYPES, d.challanType)], ['Order', d.order?.docNo ?? ''], ['Our GSTIN', c.companyGstin], ['Transporter', d.transporterName ?? ''], ['Vehicle', d.vehicleNo ?? ''], ['LR', [d.lrNo, printDate(d.lrDate)].filter(Boolean).join(', ')], ['E-way bill', d.ewayNo ?? ''], ['Return expected', printDate(d.expectedReturnDate)]],
  parties: [party('Consignee', d.party, d.shipToAddress)],
  tables: [goods(d.lines, [{ header: 'HSN/SAC', width: 9, of: (l) => l.item?.hsn?.code ?? '' }, { header: 'Serial numbers', width: 14, of: (l) => (l.serials ?? []).map((s: Row) => s.serialNo).join(', ') }])],
  totals: [qtyTotal(d.totalQty), ['Value of goods', printMoney(d.totalValue)]],
  notes: notes([['Remarks', d.remarks], ['Note', 'Goods sent on this challan are not a sale by themselves.']]), signatures: ['Received by', 'Dispatched by', c.profile.signatory || 'Authorised signatory'],
});

const gatePass: Template = (d, c) => ({
  title: 'Gate Pass', watermark: watermarkOf(d.status),
  meta: [['Number', d.docNo], ['Date', printDate(d.docDate)], ['Kind', label({ ...GATE_PASS_KINDS, GRG: 'Return to vendor (GRG)' }, d.kind)], ['Godown', d.godown?.name ?? ''], ['Purpose', d.purpose ?? ''], ['Return expected', printDate(d.expectedReturnDate)], ['Vehicle', d.vehicleNo ?? ''], ['Rejection memo', d.rejectionMemo?.docNo ?? '']],
  parties: [party('To', d.party, d.partyAddress)], tables: [goods(d.lines, [{ header: 'Returned', width: 9, right: true, of: (l) => printQty(l.returnedQty) }], 'value')],
  totals: [qtyTotal(d.totalQty), ...(d.totalValue === undefined ? [] : [['Value of goods', printMoney(d.totalValue)] as [string, string]])],
  notes: notes([['Remarks', d.remarks]]), signatures: ['Received by', 'Security', ...sign(c, d).slice(1)],
});

const purchaseOrder: Template = (d, c) => {
  const priced = d.grandTotal !== undefined;
  const inr = !d.currency || d.currency.code === 'INR';
  const cur = inr ? 'Rupees' : d.currency.code;
  return {
    title: 'Purchase Order', watermark: watermarkOf(d.status),
    meta: [['Number', d.docNo], ['Date', printDate(d.docDate)], ['Type', label(PO_TYPES, d.poType)], ['Vendor reference', [d.refNo, printDate(d.refDate)].filter(Boolean).join(', ')], ['Required by', printDate(d.requiredDate)], ['Delivery', printDate(d.deliveryDate)], ['Payment terms', d.paymentTerm?.name ?? ''], ['Currency', inr ? '' : `${d.currency.code} at ${printQty(d.currencyRate)}`], ['Our GSTIN', c.companyGstin]],
    parties: [party('Vendor', d.vendor, d.vendorAddress, d.vendorGstin), { heading: 'Deliver to', lines: [d.branch?.name ?? '', d.branch?.address ?? ''] }],
    tables: [priced ? { columns: TAXED, rows: d.lines.map((l: Row, i: number) => { const r = taxedRow({ ...l, listRate: l.rate }, i, inr ? 'INR' : d.currency.code); if (l.dueDate) r[1] += `\nDue ${printDate(l.dueDate)}`; return r; }) } : goods(d.lines, [], null)],
    ...(priced ? { totals: totals(taxedTotals(d, n(d.grandTotal)), 'the purchase order', `Order total${inr ? '' : ` (${d.currency.code})`}`, inr ? 'INR' : d.currency.code), words: amountInWords(n(d.grandTotal), cur, inr ? 'Paise' : 'Cents') } : { totals: [qtyTotal(d.totalQty)] }),
    notes: notes([['Machine', d.machineDetails], ['Remarks', d.remarks]]), signatures: sign(c, d),
  };
};

const grn: Template = (d, c) => ({
  title: 'Goods Receipt Note', watermark: watermarkOf(d.status),
  meta: [['Number', d.docNo], ['Date', printDate(d.docDate)], ['Type', d.voucherType?.name ?? ''], ['Purchase order', d.po?.docNo ?? ''], ['Vendor bill or reference', [d.refNo, printDate(d.refDate)].filter(Boolean).join(', ')], ['Vendor challan', d.challanNo ?? ''], ['Godown', d.godown?.name ?? ''], ['Gate entry', d.gateEntryNo ?? ''], ['Transporter', d.transporter ?? ''], ['Vehicle', d.vehicleNo ?? ''], ['LR', [d.lrNo, printDate(d.lrDate)].filter(Boolean).join(', ')]],
  parties: [party('Received from', d.vendor, d.vendorAddress)],
  tables: [goods(d.lines, [{ header: 'Received', width: 9, right: true, of: (l) => printQty(l.receivedQty) }, { header: 'Refused', width: 8, right: true, of: (l) => printQty(l.rejectedQty) }, type], 'amount', 'qty', d.currency?.code)],
  totals: [qtyTotal(d.totalQty), ...(d.totalAmount === undefined ? [] : [['Value', printMoney(d.totalAmount, d.currency?.code)] as [string, string]])],
  notes: notes([['Received without a purchase order because', d.noPoReason], ['Remarks', d.remarks]]), signatures: sign(c, d, 'Received by'),
});

const qcInward: Template = (d, c) => ({
  title: 'QC Inward Report', watermark: watermarkOf(d.status),
  meta: [['Number', d.docNo], ['Date', printDate(d.docDate)], ['GRN', d.grn?.docNo ?? ''], ['Godown', d.godown?.name ?? ''], ['Reference', [d.refNo, printDate(d.refDate)].filter(Boolean).join(', ')], ['Inspected by', d.qcBy ? c.who(d.qcBy) : '']],
  parties: [party('Vendor', d.vendor)],
  tables: [goods(d.lines, [{ header: 'GRN qty', width: 9, right: true, of: (l) => printQty(l.grnQty) }, { header: 'Accepted', width: 9, right: true, of: (l) => printQty(l.acceptedQty) }, { header: 'Rejected', width: 9, right: true, of: (l) => printQty(l.rejectedQty) }, { header: 'Reason', width: 14, of: (l) => l.rejectionReason?.name ?? '' }], null, 'inspectedQty')],
  totals: [['Inspected', printQty(d.totalQty)], ['Accepted', printQty(d.totalAccepted), true], ['Rejected', printQty(d.totalRejected), true]],
  notes: notes([['Remarks', d.remarks]]), signatures: sign(c, d, 'Inspected by'),
});

const issue: Template = (d, c) => ({
  title: 'Material Issue', watermark: watermarkOf(d.status),
  meta: [['Number', d.docNo ?? 'Not saved yet'], ['Date', printDate(d.docDate)], ['Requisition', d.requisition?.docNo ?? ''], ['Job card', d.jobCard?.docNo ?? ''], ['Production order', d.prodOrder?.docNo ?? ''], ['Order', d.order?.docNo ?? ''], ['Godown', d.godown?.name ?? '']],
  parties: [{ heading: 'Issued to', lines: [d.issueTo ?? d.department ?? 'Production', d.issueTo ? d.department ?? '' : ''] }],
  tables: [goods(d.lines, [{ header: 'Requested', width: 9, right: true, of: (l) => printQty(l.requestedQty) }, { ...place, header: 'Location', of: (l) => l.location?.code ?? '' }, type], 'value')],
  totals: [qtyTotal(d.totalQty), ...(d.totalValue === undefined ? [] : [['Value', printMoney(d.totalValue)] as [string, string]])],
  notes: notes([['Serial numbers', d.serialNos], ['Remarks', d.remarks]]), signatures: ['Received by', ...sign(c, d, 'Issued by').slice(0, 2)],
});

// ---------------------------------------------------------------- shop floor and purchase requests

const customer = (d: Row) => d.order?.party?.name ?? '';
const product = (d: Row) => ({ heading: 'Product', lines: [d.item?.name ?? '', d.item?.code ?? '', `Quantity: ${printQty(d.qty)} ${d.uom?.code ?? ''}`] });
const sumQty = (lines: Row[], f: string) => lines.reduce((s, l) => s + n(l[f]), 0);

const indent: Template = (d, c) => ({
  title: 'Indent', watermark: watermarkOf(d.status),
  meta: [['Number', d.revision ? withRevision(d.docNo, d.revision) : d.docNo], ['Date', printDate(d.docDate)], ['Status', label(INDENT_STATUS_LABEL, d.status)], ['Order', d.order?.docNo ?? ''], ['Production order', d.prodOrder?.docNo ?? ''], ['Requisition', d.requisition?.docNo ?? '']],
  parties: [{ heading: 'Raised by', lines: [`${label(INDENT_DEPARTMENTS, d.department)} department`, c.who(d.enteredBy)] }],
  tables: [goods(d.lines.map((l: Row) => (l.rate === undefined ? l : { ...l, amount: n(l.qty) * n(l.rate) })), [
    { header: 'Required by', width: 11, of: (l) => printDate(l.requiredDate) }, { header: 'In stock', width: 9, right: true, of: (l) => printQty(l.stockQty) }, { header: 'On PO', width: 8, right: true, of: (l) => printQty(l.poQty) },
  ])],
  totals: [qtyTotal(d.totalQty), ...(d.totalValue === undefined ? [] : [['Value at purchase rate', printMoney(d.totalValue)] as [string, string]])],
  notes: notes([['Machine', d.machineDetails], ['Why it is indented by hand', d.manualReason], ['Remarks', d.remarks]]), signatures: sign(c, d, 'Raised by'),
});

const requisition: Template = (d, c) => ({
  title: 'Material Requisition', watermark: watermarkOf(d.status),
  meta: [['Number', d.docNo], ['Date', printDate(d.docDate)], ['Status', label(REQUISITION_STATUS_LABEL, d.status)], ['Required by', printDate(d.requiredDate)], ['Order', d.order?.docNo ?? ''], ['Production order', d.prodOrder?.docNo ?? ''], ['Job card', d.jobCard?.docNo ?? d.jobCardNo ?? '']],
  parties: [{ heading: 'Asked by', lines: [d.department ?? 'Production', c.who(d.enteredBy)] }, { heading: 'From godown', lines: [d.godown?.name ?? 'Any godown', d.godown?.code ?? ''] }],
  tables: [goods(d.lines, [{ header: 'Required by', width: 11, of: (l) => printDate(l.requiredDate) }, { header: 'In stock', width: 9, right: true, of: (l) => printQty(l.stockQty) }, { header: 'Issued', width: 9, right: true, of: (l) => printQty(l.issuedQty) }], null)],
  totals: [qtyTotal(sumQty(d.lines, 'qty')), ['Issued so far', printQty(sumQty(d.lines, 'issuedQty'))]],
  notes: notes([['Remarks', d.remarks]]), signatures: ['Asked by', 'Issued by', 'Received by'],
});

const jobCard: Template = (d, c) => {
  const priced = d.totalAmount !== undefined;
  return {
    title: 'Manufacturing Job Card', watermark: watermarkOf(d.status),
    meta: [['Number', d.docNo], ['Date', printDate(d.docDate)], ['Type', label(JOB_CARD_TYPES, d.jcType)], ['Status', label(JOB_CARD_STATUS_LABEL, d.status)], ['Production order', d.prodOrder?.docNo ?? ''], ['For production order', d.parentProdOrder?.docNo ?? ''], ['Order', d.order?.docNo ?? ''], ['Customer', customer(d)], ['Machine', d.machine?.name ?? ''], ['Godown', d.godown?.name ?? ''], ['Completed', printQty(d.completedQty)]],
    parties: [product(d)],
    tables: [
      { ...goods(d.materials, [{ header: 'Per unit', width: 9, right: true, of: (l) => printQty(l.qtyPer) }, { header: 'Issued', width: 9, right: true, of: (l) => printQty(l.issuedQty) }, { header: 'Returned', width: 9, right: true, of: (l) => printQty(l.returnedQty) }], null, 'requiredQty'), title: 'Material' },
      {
        title: 'Work', columns: [{ header: '#', width: 4 }, { header: 'Process', width: 30 }, { header: 'Start', width: 15 }, { header: 'End', width: 15 }, { header: 'Hours', width: 9, right: true }, { header: 'Rate per hour', width: 13, right: true }, { header: 'Amount', width: 14, right: true }],
        rows: (d.processes ?? []).map((p: Row, i: number) => [String(i + 1), [p.process, p.remarks].filter(Boolean).join('\n'), printDateTime(p.startAt), printDateTime(p.endAt), printQty(p.hours), printMoney(p.costRate), printMoney(p.amount)]),
      },
    ],
    totals: [...(priced ? [['Material', printMoney(d.materialAmount)] as [string, string]] : []), ['Work', printMoney(d.processAmount)], ...(priced ? [['Cost so far', printMoney(d.totalAmount), true] as [string, string, boolean]] : [])],
    notes: notes([['Remarks', d.remarks]]), signatures: [...sign(c, d).slice(0, 2), 'Operator', 'Checked by'],
  };
};

const prodOrder: Template = (d, c) => ({
  title: 'Production Order', watermark: watermarkOf(d.status),
  meta: [['Number', d.docNo], ['Date', printDate(d.docDate)], ['Type', label(PROD_TYPES, d.prodType)], ['Status', label(PROD_STATUS_LABEL, d.status)], ['Order', d.order?.docNo ?? ''], ['Customer', customer(d)], ['Delivery', printDate(d.order?.deliveryDate)], ['Planned start', printDate(d.plannedStart)], ['Planned end', printDate(d.plannedEnd)]],
  parties: [product(d)],
  tables: [
    { title: 'Job cards', columns: [{ header: 'Number', width: 30 }, { header: 'Date', width: 16 }, { header: 'Status', width: 18 }, { header: 'Qty', width: 12, right: true }, { header: 'Completed', width: 12, right: true }], rows: (d.jobCards ?? []).map((j: Row) => [j.docNo, printDate(j.docDate), label(JOB_CARD_STATUS_LABEL, j.status), printQty(j.qty), printQty(j.completedQty)]) },
    { title: 'Produced', columns: [{ header: 'Date', width: 18 }, { header: 'Qty', width: 14, right: true }, { header: 'Remarks', width: 60 }], rows: (d.progress ?? []).map((p: Row) => [printDate(p.entryDate), printQty(p.qty), p.remarks ?? '']) },
  ],
  totals: [['To produce', printQty(d.qty), true], ['Completed', printQty(d.completedQty)], ['Still to make', printQty(Math.max(0, n(d.qty) - n(d.completedQty)))]],
  notes: notes([['Remarks', d.remarks]]), signatures: sign(c, d),
});

// ---------------------------------------------------------------- accounts

const LEDGER_COLS: PdfColumn[] = [{ header: '#', width: 4 }, { header: 'Ledger', width: 46 }, { header: 'Remarks', width: 22 }, { header: 'Debit', width: 14, right: true }, { header: 'Credit', width: 14, right: true }];
const allocations = (d: Row) => ({
  title: 'Against bills', columns: [{ header: 'Bill', width: 30 }, { header: 'Date', width: 18 }, { header: 'Bill amount', width: 20, right: true }, { header: 'This amount', width: 20, right: true }],
  rows: (d.allocations ?? []).filter((a: Row) => a.status !== 'RELEASED').map((a: Row) => [a.openItem.docNo, printDate(a.openItem.docDate), printMoney(a.openItem.amount), printMoney(a.amount)]),
});
/** Bank details of a receipt or payment are left out for a role that hides them: the service has removed them. */
const instrument = (d: Row): [string, string][] => [['Mode', label(RECEIPT_MODES, d.mode)], ['Cheque or reference', d.instrumentNo ?? ''], ['Instrument date', printDate(d.instrumentDate)], ['Bank', d.bankName ?? '']];

const receipt: Template = (d, c) => ({
  title: 'Receipt', watermark: watermarkOf(d.status),
  meta: [['Number', d.docNo ?? 'Not posted yet'], ['Date', printDate(d.docDate)], ['Received into', d.ledger?.name ?? ''], ['Order', d.order?.docNo ?? ''], ...instrument(d)],
  parties: [party('Received with thanks from', d.party)], tables: [allocations(d)],
  totals: [['Amount received', printMoney(d.amount), true], ...(n(d.amount) > n(d.allocatedAmount) ? [['On account', printMoney(n(d.amount) - n(d.allocatedAmount))] as [string, string]] : [])], words: amountInWords(n(d.amount)),
  notes: notes([['Remarks', d.remarks], ...(d.mode === 'CHEQUE' ? [['Note', 'Subject to the cheque being cleared.'] as [string, string]] : [])]), signatures: sign(c, d),
});
const chequeReturn: Template = (d, c) => ({
  title: 'Cheque Return', watermark: watermarkOf(d.status),
  meta: [['Number', d.docNo ?? 'Not posted yet'], ['Date of return', printDate(d.docDate)], ['Receipt', d.receipt?.docNo ?? ''], ['Receipt date', printDate(d.receipt?.docDate)], ['Bank account', d.ledger?.name ?? ''], ...instrument(d.receipt ?? {})],
  parties: [party('Customer', d.party)], tables: [],
  totals: [['Amount returned', printMoney(d.amount), true]], words: amountInWords(n(d.amount)),
  notes: notes([['Returned because', d.returnReason], ['Remarks', d.remarks], ['Note', 'The bills this receipt had settled are due again.']]), signatures: sign(c, d),
});
const payment: Template = (d, c) => ({
  title: 'Payment Voucher', watermark: watermarkOf(d.status),
  meta: [['Number', d.docNo ?? 'Not posted yet'], ['Date', printDate(d.docDate)], ['Paid from', d.ledger?.name ?? ''], ...instrument(d), ['TDS section', d.tdsSection ? `${d.tdsSection.code} at ${printQty(d.tdsRatePct)}%` : '']],
  parties: [{ ...party('Paid to', d.party), lines: [...party('Paid to', d.party).lines, d.printName && d.printName !== d.party?.name ? `Payee: ${d.printName}` : ''] }], tables: [allocations(d)],
  totals: [['Amount', printMoney(d.amount)], ...(n(d.tdsAmount) ? [['Less TDS', printMoney(d.tdsAmount)] as [string, string]] : []), ['Net paid', printMoney(d.netAmount), true]], words: amountInWords(n(d.netAmount)),
  notes: notes([['Remarks', d.remarks]]), signatures: [...sign(c, d).slice(0, 2), 'Received by'],
});
const journal: Template = (d, c) => ({
  title: 'Journal Voucher', watermark: watermarkOf(d.status),
  meta: [['Number', d.docNo ?? 'Not posted yet'], ['Date', printDate(d.docDate)], ['Reference', d.refNo ?? ''], ['Status', label(ACC_DOC_STATUS_LABEL, d.status)]],
  parties: [{ heading: 'Reason', lines: [d.adjustReason ?? ''] }],
  tables: [{ columns: LEDGER_COLS, rows: d.lines.map((l: Row, i: number) => [String(i + 1), `${l.ledger.name}\n${l.ledger.code}`, l.remarks ?? '', n(l.debit) ? printMoney(l.debit) : '', n(l.credit) ? printMoney(l.credit) : '']), totalRow: ['', 'Total', '', printMoney(d.totalDebit), printMoney(d.totalCredit)] }],
  words: amountInWords(n(d.totalDebit)), notes: notes([['Narration', d.narration]]), signatures: sign(c, d),
});
const vendorBill: Template = (d, c) => ({
  title: 'Purchase Voucher', watermark: watermarkOf(d.status),
  meta: [['Number', d.docNo ?? 'Not posted yet'], ['Date', printDate(d.docDate)], ['Vendor bill', `${d.billNo}, ${printDate(d.billDate)}`], ['Due', printDate(d.dueDate)], ['Purchase order', d.po?.docNo ?? ''], ['GRN', d.grn?.docNo ?? ''], ['TDS section', d.tdsSection ? `${d.tdsSection.code} at ${printQty(d.tdsRatePct)}%` : '']],
  parties: [party('Vendor', d.vendor)],
  tables: [{ columns: TAXED, rows: d.lines.map((l: Row, i: number) => taxedRow({ ...l, listRate: l.rate, description: l.description ?? l.ledger?.name }, i)) }],
  totals: [...totals(taxedTotals(d, n(d.billTotal)), 'the bill', 'Bill total'), ...(n(d.tdsAmount) ? [['Less TDS', printMoney(d.tdsAmount)], ['Payable', printMoney(d.netPayable), true]] as [string, string, boolean?][] : [])], words: amountInWords(n(d.billTotal)),
  notes: notes([['Remarks', d.remarks]]), signatures: sign(c, d),
});
const expense: Template = (d, c) => ({
  title: label(EXPENSE_CLAIM_TYPES, d.claimType), watermark: watermarkOf(d.status),
  meta: [['Number', d.docNo], ['Date', printDate(d.docDate)], ['Tour', [printDate(d.tourFrom), printDate(d.tourTo)].filter(Boolean).join(' to ')], ['Vehicle', d.vehicleNo ?? ''], ['Advance', d.tourAdvance?.docNo ?? '']],
  parties: [{ heading: 'Claimed by', lines: [d.user?.fullName ?? '', `Purpose: ${d.purpose}`] }],
  tables: [{
    columns: [{ header: '#', width: 4 }, { header: 'Date', width: 11 }, { header: 'Particulars', width: 45 }, { header: 'Qty', width: 9, right: true }, { header: 'Rate', width: 12, right: true }, { header: 'Amount', width: 14, right: true }],
    rows: d.lines.map((l: Row, i: number) => [String(i + 1), printDate(l.lineDate), [l.description, [l.fromPlace, l.toPlace].filter(Boolean).join(' to '), l.mode, l.ledger?.name].filter(Boolean).join('\n'), printQty(l.qty), printMoney(l.rate), printMoney(l.amount)]),
  }],
  totals: [['Total', printMoney(d.total), true], ...(d.tourAdvance ? [['Advance taken', printMoney(d.tourAdvance.total)] as [string, string]] : [])], words: amountInWords(n(d.total)), notes: notes([['Remarks', d.remarks]]), signatures: sign(c, d, 'Claimed by'),
});

// ---------------------------------------------------------------- after-sales

const serviceRequest: Template = (d, c) => ({
  title: 'Service Request', watermark: watermarkOf(d.status),
  meta: [['Number', d.docNo], ['Date', printDate(d.docDate)], ['Type', label(SERVICE_TYPES, d.serviceType)], ['Nature', label(SERVICE_NATURES, d.serviceNature)], ['Warranty', `${label(WARRANTY_STATUSES, d.warrantyStatus)}${d.warrantyEnd ? `, up to ${printDate(d.warrantyEnd)}` : ''}`], ['Invoice', d.invoice?.docNo ?? ''], ['Engineer', c.who(d.serviceById)], ['Closed on', printDate(d.closedOn)]],
  parties: [party('Customer', d.party), { heading: 'Machine', lines: [d.item?.name ?? '', d.item?.code ?? '', d.serial ? `Serial: ${d.serial.serialNo}` : ''] }],
  tables: [{ title: 'Visits', columns: [{ header: 'From', width: 15 }, { header: 'To', width: 15 }, { header: 'Status', width: 15 }, { header: 'Work done', width: 45 }], rows: (d.visits ?? []).map((v: Row) => [printDate(v.fromDate), printDate(v.toDate), v.status === 'DONE' ? 'Done' : 'Assigned', v.remarks ?? v.workDone ?? '']) }],
  ...(d.serviceType === 'CHARGEABLE' ? { totals: [['Per day', printMoney(d.perDayCharges)], ['Lump sum', printMoney(d.lumpSum)], ['Travel', printMoney(d.travelCharges)], ['Boarding', printMoney(d.boardingCharges)], ['Estimated charges', printMoney(d.estimatedCharges), true]] as [string, string, boolean?][] } : {}),
  notes: notes([['Complaint', [d.complaint, d.complaintBy && `Reported by ${d.complaintBy}${d.complaintMobile ? `, ${d.complaintMobile}` : ''}`].filter(Boolean).join('\n')], ['Remarks', d.remarks], ['Closing remarks', d.closingRemarks]]),
  signatures: ['Customer', 'Service engineer', c.profile.signatory || 'Authorised signatory'],
});
const repair: Template = (d, c) => ({
  title: 'Repair Job Card', watermark: watermarkOf(d.status),
  meta: [['Number', d.docNo], ['Date', printDate(d.docDate)], ['Type', label(REPAIR_TYPES, d.repairType)], ['Warranty', label(WARRANTY_STATUSES, d.warrantyStatus)], ['Received on', d.grnLine?.doc?.docNo ?? ''], ['Result', d.result ? label(REPAIR_RESULTS, d.result) : ''], ['Repaired on', printDate(d.repairedOn)], ['Tested on', printDate(d.testedOn)]],
  parties: [party('Customer', d.party), { heading: 'Machine', lines: [d.item?.name ?? '', d.item?.code ?? '', d.serial ? `Serial: ${d.serial.serialNo}` : '', `Quantity: ${printQty(d.qty)}`] }],
  tables: [{ ...goods(d.lines), title: 'Parts and charges' }], totals: [['Total charges', printMoney(d.totalCharges), true]],
  notes: notes([['Fault', d.fault], ['Physical condition', d.physicalCondition], ['Missing parts', d.missingParts], ['Test report', d.testReport], ['Conclusion', d.conclusion], ['Remarks', d.remarks]]), signatures: ['Customer', ...sign(c, d).slice(0, 2)],
});
const salesReturn: Template = (d, c) => ({
  title: 'Sales Return', watermark: watermarkOf(d.status),
  meta: [['Number', d.docNo], ['Date', printDate(d.docDate)], ['Invoice', d.invoice?.docNo ?? ''], ['Reason', label(RETURN_REASONS, d.returnReason)], ['Decision', label(RETURN_DECISIONS, d.decision)], ['Customer reference', d.customerRef ?? ''], ['Credit note', d.creditNote?.docNo ?? '']],
  parties: [party('Customer', d.party)], tables: [goods(d.lines, [{ header: 'Serial', width: 14, of: (l) => l.serial?.serialNo ?? '' }])], totals: [qtyTotal(d.totalQty), ['Value', printMoney(d.totalValue)]],
  notes: notes([['Remarks', d.remarks]]), signatures: sign(c, d),
});

export const TEMPLATES: Readonly<Record<PrintDocKey, Template>> = {
  quotations: salesDoc('Quotation'), proformas: salesDoc('Proforma Invoice'), orders: salesDoc('Order Acknowledgement'), invoices: invoice, challans: challan, 'gate-passes': gatePass, 'purchase-orders': purchaseOrder,
  grn, 'qc-inward': qcInward, issues: issue, receipts: receipt, payments: payment, notes: note, 'vendor-bills': vendorBill, journals: journal, 'service-requests': serviceRequest, repairs: repair, 'sales-returns': salesReturn,
  indents: indent, requisitions: requisition, 'job-cards': jobCard, 'production-orders': prodOrder, 'cheque-returns': chequeReturn,
  'cash-vouchers': expense, 'petrol-bills': expense, 'ta-bills': expense, 'tour-advances': expense,
};
