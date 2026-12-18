import { BadRequestException, UnsupportedMediaTypeException } from '@nestjs/common';
import type { Request } from 'express';

/**
 * 6f: limits of every file upload (imports). The size is UPLOAD_MAX_MB (default 5); one file per request; the
 * type is checked by the name when the file arrives and by its own first bytes after (a renamed file is refused).
 */
export type UploadKind = 'xlsx' | 'csv';

export const uploadMaxBytes = (env = process.env) => (Number(env.UPLOAD_MAX_MB) > 0 ? Number(env.UPLOAD_MAX_MB) : 5) * 1024 * 1024;

const EXT: Record<UploadKind, RegExp> = { xlsx: /\.xlsx$/i, csv: /\.(csv|txt)$/i };

const refuseType = (kinds: readonly UploadKind[]) =>
  new UnsupportedMediaTypeException({ code: 'FILE_TYPE', message: `Upload ${kinds.map((k) => (k === 'xlsx' ? 'an Excel file (.xlsx)' : 'a CSV file (.csv)')).join(' or ')}` });

/** Multer options for FileInterceptor('file', uploadOptions(['xlsx'])). Too large: 413 PAYLOAD_TOO_LARGE. */
export function uploadOptions(kinds: readonly UploadKind[] = ['xlsx']) {
  return {
    limits: { fileSize: uploadMaxBytes(), files: 1, fields: 10, parts: 12, fieldSize: 1024 },
    fileFilter: (_req: Request, file: { originalname: string }, cb: (e: Error | null, ok: boolean) => void) =>
      kinds.some((k) => EXT[k].test(file.originalname)) ? cb(null, true) : cb(refuseType(kinds), false),
  };
}

/** Which kind the bytes are: an .xlsx is a zip (PK\x03\x04); a CSV is text with no NUL byte and valid UTF-8. */
export function sniff(buf: Buffer): UploadKind | null {
  if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) return 'xlsx';
  const head = buf.subarray(0, 64 * 1024);
  if (head.includes(0)) return null;
  // The 64 KB cut may split the last character: drop up to 3 bytes of it before decoding.
  const cuts = head.length < buf.length ? [0, 1, 2, 3] : [0];
  const utf8 = (b: Buffer) => { try { new TextDecoder('utf-8', { fatal: true }).decode(b); return true; } catch { return false; } };
  return cuts.some((k) => utf8(head.subarray(0, head.length - k))) ? 'csv' : null;
}

/** The uploaded file, checked: present, not empty, and of an allowed kind by its content. Returns the kind. */
export function checkedUpload(f: { buffer?: Buffer; originalname?: string } | undefined, kinds: readonly UploadKind[] = ['xlsx']): UploadKind {
  if (!f?.buffer) throw new BadRequestException({ code: 'FILE_REQUIRED', message: 'Choose a file to upload' });
  if (!f.buffer.length) throw new BadRequestException({ code: 'FILE_EMPTY', message: 'The file is empty' });
  if (f.buffer.length > uploadMaxBytes()) throw new BadRequestException({ code: 'PAYLOAD_TOO_LARGE', message: 'The file is too large' });
  const kind = sniff(f.buffer);
  if (!kind || !kinds.includes(kind)) throw refuseType(kinds);
  // The name must say what the bytes are: a CSV renamed .xlsx (or the other way round) is refused.
  if (f.originalname && !EXT[kind].test(f.originalname)) throw refuseType(kinds);
  return kind;
}
