/// <reference lib="es2022.intl" />
import { readFileSync } from 'fs';
import { join } from 'path';
import { FONT_DIR } from '../common/runtime';

/**
 * The text of a printed page (Phase 6 follow-up). Two open fonts (SIL Open Font License, apps/api/assets/fonts) are embedded:
 * Noto Sans has Latin, the rupee sign and Devanagari; Noto Sans Gujarati has Gujarati. A line may mix them: it is cut into
 * runs, each drawn in the font that holds its letters, on one baseline. A character neither font has (another script, an
 * emoji) prints as a question mark, never as an empty box.
 */
const DIR = FONT_DIR;
export const PDF_FONTS = [
  { key: 'base', regular: 'NotoSans-Regular.ttf', bold: 'NotoSans-Bold.ttf' },
  { key: 'gujarati', regular: 'NotoSansGujarati-Regular.ttf', bold: 'NotoSansGujarati-Bold.ttf' },
] as const;
type FontKey = (typeof PDF_FONTS)[number]['key'];

/** Line height and the baseline's distance from the line's top, as shares of the font size; Indian scripts need more room. */
const LATIN = { height: 1.22, base: 0.95 };
const INDIC = { height: 1.5, base: 1.1 };
const INDIC_CHARS = /[\u0900-\u097F\u0A80-\u0AFF\uA8E0-\uA8FF]/;

const files = new Map<string, Buffer>();
const file = (name: string) => files.get(name) ?? files.set(name, readFileSync(join(DIR, name))).get(name)!;

export interface PdfRun { font: FontKey; text: string }
interface Glyphs { hasGlyphForCodePoint(code: number): boolean; layout(text: string): { glyphs: { id: number }[] } }
export interface TextStyle { size?: number; bold?: boolean; color?: string; align?: 'left' | 'right' | 'center' }

/**
 * Writes text into a PDFKit document with the fonts above: measures, wraps, aligns and draws it. What it works out (which
 * font has a letter, how wide a word is, how a text breaks) is kept for the document: a long report repeats itself.
 */
export class PdfText {
  private readonly fontOf = new Map<string, FontKey | null>();
  private readonly widths = new Map<string, number>();
  private readonly wrapped = new Map<string, string[]>();

  constructor(private doc: PDFKit.PDFDocument) {
    for (const f of PDF_FONTS) { doc.registerFont(`${f.key}`, file(f.regular)); doc.registerFont(`${f.key}-bold`, file(f.bold)); }
  }

  private use(key: FontKey, bold = false) { return this.doc.font(bold ? `${key}-bold` : key); }
  /** The opened font behind PDFKit's: which characters it has, and the glyphs a text becomes. */
  private glyphs(key: FontKey, bold = false): Glyphs {
    this.use(key, bold);
    return (this.doc as unknown as { _font: { font: Glyphs } })._font.font;
  }

  private has(key: FontKey, c: string): boolean {
    const k = key + c;
    let on = this.fontOf.get(k);
    if (on === undefined) { on = this.glyphs(key).hasGlyphForCodePoint(c.codePointAt(0)!) ? key : null; this.fontOf.set(k, on); }
    return on !== null;
  }

  /** What is printed: one form for each letter, no control characters, and a question mark for what no font has. */
  clean(v: unknown): string {
    const s = String(v ?? '').normalize('NFC').replace(/\r/g, '').replace(/[\t\u00A0\u2007\u202F]/g, ' ').replace(/[\u200B\u2060\uFEFF]/g, '');
    return [...s].map((c) => (c === '\n' || PDF_FONTS.some((f) => this.has(f.key, c)) ? c : '?')).join('');
  }

  /** A line's runs. The font in use goes on while it has the next character, so spaces, digits and signs stay with their word. */
  runs(line: string): PdfRun[] {
    const out: PdfRun[] = [];
    for (const c of line) {
      const last = out[out.length - 1];
      if (last && this.has(last.font, c)) { last.text += c; continue; }
      out.push({ font: PDF_FONTS.find((f) => this.has(f.key, c))?.key ?? 'base', text: c });
    }
    return out;
  }

  width(line: string, size: number, bold = false): number {
    const k = `${bold ? 'b' : ''}${size}|${line}`;
    let w = this.widths.get(k);
    if (w === undefined) { w = this.runs(line).reduce((s, r) => s + this.use(r.font, bold).fontSize(size).widthOfString(r.text), 0); this.widths.set(k, w); }
    return w;
  }

  /** Breaks a text into lines of a width: at its line breaks, then between words; a word wider than the line, between letters. */
  wrap(text: string, width: number, size: number, bold = false): string[] {
    const key = `${bold ? 'b' : ''}${size}|${width}|${text}`;
    const known = this.wrapped.get(key);
    if (known) return known;
    const out: string[] = [];
    const space = this.width(' ', size, bold);
    for (const para of this.clean(text).split('\n')) {
      let line = '';
      let used = 0;
      for (const word of para.split(' ')) {
        const w = this.width(word, size, bold);
        if (line && used + space + w <= width) { line += ` ${word}`; used += space + w; continue; }
        if (line) out.push(line);
        line = word;
        used = w;
        if (w <= width) continue;
        line = '';
        for (const { segment } of new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(word)) {
          if (line && this.width(line + segment, size, bold) > width) { out.push(line); line = ''; }
          line += segment;
        }
        used = this.width(line, size, bold);
      }
      out.push(line);
    }
    this.wrapped.set(key, out);
    return out;
  }

  private metrics(line: string) { return INDIC_CHARS.test(line) ? INDIC : LATIN; }
  height(text: string, width: number, size = 9, bold = false): number {
    return this.wrap(text || ' ', width, size, bold).reduce((h, l) => h + this.metrics(l).height * size, 0);
  }

  /** Draws a text in a box of a width from a top edge; returns the bottom edge. */
  draw(text: string, x: number, y: number, width: number, o: TextStyle = {}): number {
    const size = o.size ?? 9;
    for (const line of this.wrap(text, width, size, o.bold)) {
      const m = this.metrics(line);
      const left = width - this.width(line, size, o.bold);
      let cx = x + (o.align === 'right' ? left : o.align === 'center' ? left / 2 : 0);
      for (const r of this.runs(line)) {
        this.use(r.font, o.bold).fontSize(size).fillColor(o.color ?? '#000000');
        const w = this.doc.widthOfString(r.text);
        this.doc.text(r.text, cx, y + m.base * size, { lineBreak: false, baseline: 'alphabetic' });
        cx += w;
      }
      y += m.height * size;
    }
    return y;
  }

  /** The largest size, up to the one asked, at which a figure stays on one line (never below half of it). */
  fit(text: string, width: number, size: number, bold = false): number {
    const w = this.width(this.clean(text), size, bold);
    return w <= width ? size : Math.max(size / 2, Math.floor((size * width * 100) / w) / 100);
  }

  /** The characters that would print as an empty box: none, or the page is wrong. For the tests of the layouts. */
  boxes(text: string): string[] {
    return this.clean(text).split('\n').flatMap((l) => this.runs(l)).filter((r) => [false, true].some((b) => this.glyphs(r.font, b).layout(r.text).glyphs.some((g) => g.id === 0))).map((r) => r.text);
  }
}
