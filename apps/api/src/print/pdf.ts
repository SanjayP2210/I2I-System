import PDFDocument from 'pdfkit';
import * as QRCode from 'qrcode';
import { PdfText, TextStyle } from './pdf-text';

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

const M = 36;
const GREY = '#555555';
const LINE = '#BBBBBB';

/** Draws a document as a PDF (A4; tables repeat their header on each page; page x of y). The fonts are embedded (pdf-text.ts). */
export async function renderPdf(head: PdfLetterhead, d: PrintDoc): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', layout: d.landscape ? 'landscape' : 'portrait', margin: M, bufferPages: true, info: { Title: d.title, Producer: 'I2I ERP System', Creator: 'I2I ERP System' } });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => { doc.on('data', (c: Buffer) => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject); });
  const t = new PdfText(doc);
  const W = doc.page.width - 2 * M;
  const bottom = () => doc.page.height - M - 22;
  let y = M;
  const room = (h: number) => { if (y + h > bottom()) { doc.addPage(); y = M; } };
  const rule = () => { doc.moveTo(M, y).lineTo(M + W, y).lineWidth(0.6).strokeColor(LINE).stroke(); y += 6; };
  const text = (s: string, x: number, at: number, w: number, o: TextStyle = {}) => t.draw(s, x, at, w, o);
  const height = (s: string, w: number, size = 9, bold = false) => t.height(s, w, size, bold);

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

  for (const tb of d.tables) {
    const total = tb.columns.reduce((s, c) => s + c.width, 0);
    const widths = tb.columns.map((c) => (c.width / total) * W);
    const size = d.landscape || tb.columns.length > 8 ? 7.5 : 8.5;
    const draw = (cells: string[], bold: boolean, fill?: string) => {
      // A figure never breaks over two lines: it is printed smaller when its column is too narrow.
      const sizes = cells.map((c, i) => (tb.columns[i].right && !fill ? t.fit(c, widths[i] - 6, size, bold) : size));
      const h = Math.max(...cells.map((c, i) => height(c, widths[i] - 6, sizes[i], bold))) + 5;
      if (y + h > bottom()) { doc.addPage(); y = M; if (!fill) draw(tb.columns.map((c) => c.header), true, '#EEEEEE'); }
      if (fill) doc.rect(M, y, W, h).fill(fill);
      let cx = M;
      cells.forEach((c, i) => { text(c, cx + 3, y + 3, widths[i] - 6, { size: sizes[i], bold, align: tb.columns[i].right ? 'right' : 'left' }); cx += widths[i]; });
      y += h;
      doc.moveTo(M, y).lineTo(M + W, y).lineWidth(0.4).strokeColor(LINE).stroke();
    };
    if (tb.title) { room(34); y = text(tb.title, M, y + 2, W, { size: 9, bold: true }) + 3; }
    draw(tb.columns.map((c) => c.header), true, '#EEEEEE');
    for (const r of tb.rows) draw(r, false);
    if (!tb.rows.length) draw(tb.columns.map((_, i) => (i === 0 ? 'None' : '')), false);
    if (tb.totalRow) draw(tb.totalRow, true);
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
      t.draw(d.watermark, 0, doc.page.height / 2 - 48, doc.page.width, { size: 84, bold: true, align: 'center' });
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
