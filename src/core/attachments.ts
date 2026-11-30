// File attachments, read on this device only. A text, PDF or Word file becomes part of the message: its text goes through
// the same detect -> seal -> gate as what the user typed, and only its sealed form leaves.
// The file NAME is not sent ("CV_Karim_Tazi.txt" is personal too): the prompt says "file-1.txt".

import { DOC_ACCEPT, docKind, readDocument } from './docs';
import { htmlText } from './docs/html';
import { stripHidden } from './detect/normalize';

export const ATTACH_EXT = ['txt', 'csv', 'tsv', 'md', 'markdown', 'json', 'log', 'xml', 'yaml', 'yml', 'ini', 'conf', 'html', 'htm', 'srt', 'vtt'] as const;
export const ATTACH_ACCEPT = [...ATTACH_EXT, ...DOC_ACCEPT].map((e) => '.' + e).join(',') + ',text/plain,text/csv,text/markdown,application/json,application/pdf';
/** Text per file: what is detected, sealed and sent. */
export const MAX_FILE_BYTES = 200 * 1024;
/** A document itself (fonts and pictures included). */
export const MAX_DOC_BYTES = 20 * 1024 * 1024;
export const MAX_FILES = 3;
export const MAX_TOTAL_BYTES = 400 * 1024;

export interface Attachment {
  id: string;
  /** Real file name: shown on this device only, never sent. */
  name: string;
  ext: string;
  size: number;
  text: string;
  /** How it was read ("3 pages", "2 pages scanned"). */
  note?: string;
  /** Passages left out: hidden in the document (covered, white on white, hidden rows…), so never sent. */
  hidden?: number;
  /** Something the reader could not check. */
  warn?: string;
}

export type ReadResult = { ok: true; file: Attachment } | { ok: false; name: string; reason: string };

const extOf = (name: string) => (name.match(/\.([A-Za-z0-9]{1,10})$/)?.[1] ?? '').toLowerCase();

/** What cannot be read as text, refused with a reason. */
function refuseKind(name: string, type: string): string | null {
  const ext = extOf(name);
  if (type.startsWith('image/') || /^(png|jpe?g|gif|webp|heic|bmp|tiff?)$/.test(ext)) return 'This image format is not supported: nothing was read or sent.';
  if (docKind(ext, type)) return null;
  if (/^(xls|xlt|xlsb)$/.test(ext)) return 'Save it as .xlsx, then attach it.';
  if (/^(ppt|pps)$/.test(ext)) return 'Save it as .pptx, then attach it.';
  if (/^(pages|numbers|key)$/.test(ext)) return 'Export it as PDF, then attach it.';
  if (!(ATTACH_EXT as readonly string[]).includes(ext) && !type.startsWith('text/')) return 'This kind of file cannot be read on this device.';
  return null;
}

/** Decoded text, or null when the bytes are not text (a renamed binary). */
export function decodeText(bytes: Uint8Array): string | null {
  if (bytes.includes(0)) return null;
  let text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const bad = (text.match(/�/g) ?? []).length;
  // not UTF-8: Windows-1252 / Latin-1 exports (Excel CSVs) are common
  if (bad > 0) {
    try {
      text = new TextDecoder('windows-1252').decode(bytes);
    } catch {
      if (bad > text.length / 100) return null;
    }
  }
  const control = (text.match(/[\x01-\x08\x0E-\x1F\x7F]/g) ?? []).length;
  if (control > text.length / 200 + 2) return null;
  return text.replace(/\r\n?/g, '\n');
}

/** Plain text of a document: control characters and odd spaces gone. */
const tidy = (s: string) =>
  stripHidden(s)
    .replace(/\r\n?/g, '\n')
    .replace(/[\x00-\x08\x0B-\x1F\x7F]/g, '')
    .replace(/[\u00a0\u2007\u202f]/g, ' ')
    .trim();

export interface ReadAttachmentOptions {
  onStep?: (step: string) => void;
  signal?: AbortSignal;
}

export async function readAttachment(file: File, already: Attachment[] = [], opts: ReadAttachmentOptions = {}): Promise<ReadResult> {
  const fail = (reason: string): ReadResult => ({ ok: false, name: file.name, reason });
  const kind = refuseKind(file.name, file.type);
  if (kind) return fail(kind);
  if (already.length >= MAX_FILES) return fail(`Up to ${MAX_FILES} files per message.`);
  const doc = docKind(extOf(file.name), file.type);
  if (doc && file.size > MAX_DOC_BYTES) return fail(`Too large (${Math.round(file.size / 1024 / 1024)} MB). Documents up to ${MAX_DOC_BYTES / 1024 / 1024} MB are read on this device.`);
  if (!doc && file.size > MAX_FILE_BYTES) return fail(`Too large (${Math.round(file.size / 1024)} KB). Files up to ${MAX_FILE_BYTES / 1024} KB are read on this device.`);
  let text: string | null;
  let note: string | undefined;
  let hidden = 0;
  let warn: string | undefined;
  if (doc) {
    try {
      const r = await readDocument(doc, new Uint8Array(await file.arrayBuffer()), { maxChars: MAX_FILE_BYTES, onStep: opts.onStep, signal: opts.signal });
      text = tidy(r.text);
      note = r.note;
      hidden = r.hidden;
      warn = r.warn;
    } catch (e) {
      // only our own reasons are shown: a parser's message could quote the document
      return fail((e as Error)?.name === 'DocError' ? (e as Error).message : 'This file could not be read on this device. Nothing was sent.');
    }
    if (!text) return fail(hidden ? 'All the text in this file is hidden, so it was not read.' : 'No text was found in this file.');
  } else {
    text = decodeText(new Uint8Array(await file.arrayBuffer()));
    if (text === null) return fail('This file is not text, so it was not read.');
    if (!text.trim()) return fail('This file is empty.');
    // a web page is read as it is seen: no comments, no hidden elements, no addresses behind the words
    if (/^html?$/.test(extOf(file.name)) || file.type === 'text/html') {
      const page = htmlText(text);
      hidden = page.hidden;
      text = tidy(page.text);
      if (!text) return fail(hidden ? 'All the text in this file is hidden, so it was not read.' : 'No text was found in this file.');
      note = 'visible text';
    }
    text = stripHidden(text);
  }
  if (text.length > MAX_FILE_BYTES) return fail(`Too much text (${Math.round(text.length / 1024)} KB): up to ${MAX_FILE_BYTES / 1024} KB per file.`);
  if (already.reduce((n, a) => n + a.text.length, 0) + text.length > MAX_TOTAL_BYTES) return fail(`Too much at once: up to ${MAX_TOTAL_BYTES / 1024} KB of text per message.`);
  return { ok: true, file: { id: crypto.randomUUID(), name: stripHidden(file.name), ext: doc ?? (extOf(file.name) || 'txt'), size: file.size, text, ...(note ? { note } : {}), ...(hidden ? { hidden } : {}), ...(warn ? { warn } : {}) } };
}

/** A file cannot close its own block and speak as the user: look-alikes of our markers are broken up. */
const inert = (s: string) => s.replace(/^([ \t>]{0,20})-{2,}(?=[ \t]{0,10}(?:end[ \t]{1,5}of[ \t]{1,5})?(?:file|image)-?\d)/gim, '$1- -');

/** The message as the AI receives it (before sealing): the typed text, then each file in a block. */
export function composePrompt(text: string, files: Pick<Attachment, 'ext' | 'text'>[]): string {
  text = stripHidden(text);
  if (!files.length) return text;
  const blocks = files.map((f, i) => `--- file-${i + 1}.${f.ext} ---\n${inert(f.text).replace(/\n+$/, '')}\n--- end of file-${i + 1}.${f.ext} ---`);
  return [text.trim(), ...blocks].filter(Boolean).join('\n\n');
}

/** Same protection for text read from images. */
export const inertBlock = (s: string) => inert(stripHidden(s));
