import PDFDocument from 'pdfkit';
import * as QRCode from 'qrcode';

/** One column of a printed table: its share of the width and its side. */
export interface PdfColumn { header: string; width: number; right?: boolean }
export interface PdfTable { title?: string; columns: PdfColumn[]; rows: string[][]; totalRow?: string[] }
export interface PdfLetterhead { name: string; lines: string[]; logo?: Buffer | null; footer?: string }

/**
 * A document ready to print: what every layout is made of. The templates (documents.ts) fill it; renderPdf draws it.
 * Everything is text: a template decides what a role may see before it gets here.
 */
export interface PrintDoc {
  title: string;
  /** Shown across the page, for a document that is not final: DRAFT, CANCELLED. */
  watermark?: string | null;
  /** Number, date and references, beside the parties. */
  meta: [string, string][];
  parties: { heading: string; lines: string[] }[];
  tables: PdfTable[];
  totals?: [string, string, boolean?][];
  words?: string;
  notes?: { heading: string; text: string }[];
  /** IRN, acknowledgement and the signed QR code of an e-invoice. */
  einvoice?: { lines: [string, string][]; qr: string | null };
  signatures?: string[];
  landscape?: boolean;
}

/**
 * Text the built-in PDF fonts can draw (Windows-1252): the rupee sign becomes Rs, anything else outside it a question
 * mark, so a name in another script never breaks a page.
 */
export function pdfText(v: unknown): string {
  return String(v ?? '').replace(/₹\s?/g, 'Rs ').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/\r/g, '').replace(/\t/g, ' ').replace(/[^\n\x20-\x7E\xA0-\xFF•]/g, '?');
}

const M = 36;
const GREY = '#555555';
const LINE = '#BBBBBB';
const FONT = 'Helvetica';
const BOLD = 'Helvetica-Bold';

/** Draws a document as a PDF (A4; tables repeat their header on each page; page x of y). */
export async function renderPdf(head: PdfLetterhead, d: PrintDoc): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', layout: d.landscape ? 'landscape' : 'portrait', margin: M, bufferPages: true, info: { Title: pdfText(d.title), Producer: 'I2I ERP System', Creator: 'I2I ERP System' } });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => { doc.on('data', (c: Buffer) => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject); });
  const W = doc.page.width - 2 * M;
  const bottom = () => doc.page.height - M - 22;
  let y = M;
  const room = (h: number) => { if (y + h > bottom()) { doc.addPage(); y = M; } };
  const rule = () => { doc.moveTo(M, y).lineTo(M + W, y).lineWidth(0.6).strokeColor(LINE).stroke(); y += 6; };
  const text = (s: string, x: number, at: number, w: number, o: { size?: number; bold?: boolean; color?: string; align?: 'left' | 'right' | 'center' } = {}) => {
    doc.font(o.bold ? BOLD : FONT).fontSize(o.size ?? 9).fillColor(o.color ?? '#000000').text(pdfText(s), x, at, { width: w, align: o.align ?? 'left' });
    return doc.y;
  };
  const height = (s: string, w: number, size = 9, bold = false) => doc.font(bold ? BOLD : FONT).fontSize(size).heightOfString(pdfText(s) || ' ', { width: w });

  // Letterhead: the logo on the left when there is one, the company beside it.
  let x = M;
  if (head.logo) { try { doc.image(head.logo, M, y, { fit: [90, 54] }); x = M + 100; } catch { x = M; } }
  let ly = text(head.name, x, y, W - (x - M), { size: 14, bold: true });
  for (const l of head.lines.filter(Boolean)) ly = text(l, x, ly + 1, W - (x - M), { size: 8, color: GREY });
  y = Math.max(ly, head.logo ? y + 54 : ly) + 6;
  rule();
  y = text(d.title, M, y, W, { size: 13, bold: true, align: 'center' }) + 6;

  // Parties on the left, number and date on the right.
  const metaW = d.meta.length ? W * 0.38 : 0;
  const partyW = (W - metaW - 10) / Math.max(1, d.parties.length);
  const top = y;
  let low = y;
  d.parties.forEach((p, i) => {
    const px = M + i * partyW;
    let py = text(p.heading, px, top, partyW - 8, { size: 8, bold: true, color: GREY }) + 1;
    p.lines.filter(Boolean).forEach((l, k) => { py = text(l, px, py, partyW - 8, { bold: k === 0 }) + 1; });
    low = Math.max(low, py);
  });
  let my = top;
  for (const [k, v] of d.meta.filter(([, v]) => v)) {
    const mx = M + W - metaW;
    const a = text(k, mx, my, metaW * 0.42, { size: 8, color: GREY });
    const b = text(v, mx + metaW * 0.42, my, metaW * 0.58, { bold: false });
    my = Math.max(a, b) + 1;
  }
  y = Math.max(low, my) + 6;

  if (d.einvoice) {
    const size = 92;
    room(size + 8);
    const at = y;
    let ey = at;
    for (const [k, v] of d.einvoice.lines) ey = text(`${k}: ${v}`, M, ey, W - size - 12, { size: 8 }) + 2;
    if (d.einvoice.qr) drawQr(doc, d.einvoice.qr, M + W - size, at, size);
    y = Math.max(ey, d.einvoice.qr ? at + size : ey) + 6;
  }

  for (const t of d.tables) {
    const total = t.columns.reduce((s, c) => s + c.width, 0);
    const widths = t.columns.map((c) => (c.width / total) * W);
    const size = d.landscape || t.columns.length > 8 ? 7.5 : 8.5;
    const draw = (cells: string[], bold: boolean, fill?: string) => {
      const h = Math.max(...cells.map((c, i) => height(c, widths[i] - 6, size, bold))) + 5;
      if (y + h > bottom()) { doc.addPage(); y = M; if (!fill) draw(t.columns.map((c) => c.header), true, '#EEEEEE'); }
      if (fill) doc.rect(M, y, W, h).fill(fill);
      let cx = M;
      cells.forEach((c, i) => { text(c, cx + 3, y + 3, widths[i] - 6, { size, bold, align: t.columns[i].right ? 'right' : 'left' }); cx += widths[i]; });
      y += h;
      doc.moveTo(M, y).lineTo(M + W, y).lineWidth(0.4).strokeColor(LINE).stroke();
    };
    if (t.title) { room(34); y = text(t.title, M, y + 2, W, { size: 9, bold: true }) + 3; }
    draw(t.columns.map((c) => c.header), true, '#EEEEEE');
    for (const r of t.rows) draw(r, false);
    if (!t.rows.length) draw(t.columns.map((_, i) => (i === 0 ? 'None' : '')), false);
    if (t.totalRow) draw(t.totalRow, true);
    y += 8;
  }

  if (d.totals?.length) {
    const tw = Math.min(250, W * 0.5);
    room(d.totals.length * 15 + 4);
    for (const [k, v, bold] of d.totals) {
      const b = Math.max(text(k, M + W - tw, y, tw * 0.58, { bold }), text(v, M + W - tw * 0.42, y, tw * 0.42, { bold, align: 'right' }));
      y = b + 3;
    }
    y += 3;
  }
  if (d.words) { room(height(d.words, W) + 8); y = text(`Amount in words: ${d.words}`, M, y, W, { bold: true }) + 8; }
  for (const n of d.notes ?? []) {
    if (!n.text.trim()) continue;
    room(Math.min(height(n.text, W, 8.5) + 16, 200));
    y = text(n.heading, M, y, W, { size: 8, bold: true, color: GREY }) + 1;
    y = text(n.text, M, y, W, { size: 8.5 }) + 6;
    if (y > bottom()) { doc.addPage(); y = M; }
  }
  if (d.signatures?.length) {
    room(62);
    y += 40;
    const sw = W / d.signatures.length;
    d.signatures.forEach((s, i) => { doc.moveTo(M + i * sw + 10, y).lineTo(M + (i + 1) * sw - 10, y).lineWidth(0.5).strokeColor(LINE).stroke(); text(s, M + i * sw, y + 3, sw, { size: 8, align: 'center' }); });
  }

  // Footer and watermark on every page. The bottom margin is lifted so the footer does not start a new page.
  const pages = doc.bufferedPageRange();
  for (let i = 0; i < pages.count; i++) {
    doc.switchToPage(pages.start + i);
    doc.page.margins.bottom = 0;
    const fy = doc.page.height - M - 8;
    text(head.footer ?? '', M, fy, W * 0.75, { size: 7.5, color: GREY });
    text(`Page ${i + 1} of ${pages.count}`, M + W * 0.75, fy, W * 0.25, { size: 7.5, color: GREY, align: 'right' });
    if (d.watermark) {
      doc.save().rotate(-35, { origin: [doc.page.width / 2, doc.page.height / 2] }).opacity(0.1);
      doc.font(BOLD).fontSize(84).fillColor('#000000').text(pdfText(d.watermark), 0, doc.page.height / 2 - 42, { width: doc.page.width, align: 'center', lineBreak: false });
      doc.restore();
    }
  }
  doc.end();
  return done;
}

/** The signed QR as vector squares (no image file). A string too long for a QR code is left out. */
function drawQr(doc: PDFKit.PDFDocument, data: string, x: number, y: number, size: number) {
  let qr: QRCode.QRCode;
  try { qr = QRCode.create(data, { errorCorrectionLevel: 'L' }); } catch { return; }
  const n = qr.modules.size;
  const s = size / n;
  doc.save();
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.modules.get(r, c)) doc.rect(x + c * s, y + r * s, s + 0.05, s + 0.05);
  doc.fill('#000000').restore();
}
