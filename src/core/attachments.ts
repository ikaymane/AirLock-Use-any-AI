// File attachments, read on this device only. A text, PDF or Word file becomes part of the message: its text goes through
// the same detect -> seal -> gate as what the user typed, and only its sealed form leaves.
// The file NAME is not sent ("CV_Karim_Tazi.txt" is personal too): the prompt says "file-1.txt".

export const ATTACH_EXT = ['txt', 'csv', 'tsv', 'md', 'markdown', 'json', 'eml', 'log', 'xml', 'yaml', 'yml', 'ini', 'conf', 'html', 'htm', 'srt', 'vtt'] as const;
export const DOC_EXT = ['pdf', 'docx'] as const;
export const ATTACH_ACCEPT = [...ATTACH_EXT, ...DOC_EXT].map((e) => '.' + e).join(',') + ',text/plain,text/csv,text/markdown,application/json,application/pdf';
/** Text per file: what is detected, sealed and sent. */
export const MAX_FILE_BYTES = 200 * 1024;
/** A PDF or Word file itself (fonts and pictures included). */
export const MAX_DOC_BYTES = 10 * 1024 * 1024;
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
}

export type ReadResult = { ok: true; file: Attachment } | { ok: false; name: string; reason: string };

const extOf = (name: string) => (name.match(/\.([A-Za-z0-9]{1,10})$/)?.[1] ?? '').toLowerCase();

/** PDF and Word files go to a parser (which then checks the file's own first bytes). */
function docKind(name: string, type: string): 'pdf' | 'docx' | null {
  const ext = extOf(name);
  if (ext === 'pdf' || type === 'application/pdf') return 'pdf';
  return ext === 'docx' ? 'docx' : null;
}

/** What cannot be read as text, refused with a reason. */
function refuseKind(name: string, type: string): string | null {
  const ext = extOf(name);
  if (type.startsWith('image/') || /^(png|jpe?g|gif|webp|heic|bmp|tiff?)$/.test(ext)) return 'This image format is not supported: nothing was read or sent.';
  if (docKind(name, type)) return null;
  if (/^(doc|docm|dot|dotx|odt|rtf|pages)$/.test(ext)) return 'Save it as .docx or PDF, then attach it.';
  if (/^(xlsx?|xlsm|ods|numbers|pptx?|odp|key)$/.test(ext)) return 'Spreadsheets and slides are not supported yet. Export as .csv or PDF.';
  if (!(ATTACH_EXT as readonly string[]).includes(ext) && !type.startsWith('text/')) return 'Only text files (.txt, .csv, .md, .json…), PDF and .docx can be attached.';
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

/** A pasted run of blank lines and odd spaces from a document, made plain; nothing else is touched. */
const tidy = (s: string) =>
  s
    .replace(/\r\n?/g, '\n')
    .replace(/[\x00-\x08\x0B-\x1F\x7F]/g, '')
    .replace(/[\u00a0\u2007\u202f]/g, ' ')
    .trim();

async function readDoc(kind: 'pdf' | 'docx', file: File, opts: ReadAttachmentOptions): Promise<{ text: string; note?: string }> {
  const { DocError, docxText } = await import('./docx');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (kind === 'docx') return { text: tidy(await docxText(bytes)) };
  // "%PDF-" may follow a few bytes of junk (the PDF readers' own rule)
  if (!new TextDecoder('latin1').decode(bytes.subarray(0, 1024)).includes('%PDF-')) throw new DocError('This is not a PDF file.');
  const { readPdf } = await import('./pdf');
  const r = await readPdf(bytes, { maxChars: MAX_FILE_BYTES, onStep: opts.onStep, signal: opts.signal });
  const pages = `${r.pages} page${r.pages > 1 ? 's' : ''}`;
  return { text: tidy(r.text), note: r.ocrPages ? `${pages}, ${r.ocrPages === r.pages ? 'scanned' : `${r.ocrPages} scanned`}` : pages };
}

export interface ReadAttachmentOptions {
  onStep?: (step: string) => void;
  signal?: AbortSignal;
}

export async function readAttachment(file: File, already: Attachment[] = [], opts: ReadAttachmentOptions = {}): Promise<ReadResult> {
  const fail = (reason: string): ReadResult => ({ ok: false, name: file.name, reason });
  const kind = refuseKind(file.name, file.type);
  if (kind) return fail(kind);
  if (already.length >= MAX_FILES) return fail(`Up to ${MAX_FILES} files per message.`);
  const doc = docKind(file.name, file.type);
  if (doc && file.size > MAX_DOC_BYTES) return fail(`Too large (${Math.round(file.size / 1024 / 1024)} MB). PDF and Word files up to ${MAX_DOC_BYTES / 1024 / 1024} MB are read on this device.`);
  if (!doc && file.size > MAX_FILE_BYTES) return fail(`Too large (${Math.round(file.size / 1024)} KB). Files up to ${MAX_FILE_BYTES / 1024} KB are read on this device.`);
  let text: string | null;
  let note: string | undefined;
  if (doc) {
    try {
      ({ text, note } = await readDoc(doc, file, opts));
    } catch (e) {
      // only our own reasons are shown: a parser's message could quote the document
      return fail((e as Error)?.name === 'DocError' ? (e as Error).message : 'This file could not be read on this device. Nothing was sent.');
    }
    if (!text) return fail('No text was found in this file.');
  } else {
    text = decodeText(new Uint8Array(await file.arrayBuffer()));
    if (text === null) return fail('This file is not text, so it was not read.');
    if (!text.trim()) return fail('This file is empty.');
  }
  if (text.length > MAX_FILE_BYTES) return fail(`Too much text (${Math.round(text.length / 1024)} KB): up to ${MAX_FILE_BYTES / 1024} KB per file.`);
  if (already.reduce((n, a) => n + a.text.length, 0) + text.length > MAX_TOTAL_BYTES) return fail(`Too much at once: up to ${MAX_TOTAL_BYTES / 1024} KB of text per message.`);
  return { ok: true, file: { id: crypto.randomUUID(), name: file.name, ext: doc ?? (extOf(file.name) || 'txt'), size: file.size, text, ...(note ? { note } : {}) } };
}

/** The message as the AI receives it (before sealing): the typed text, then each file in a block. */
export function composePrompt(text: string, files: Pick<Attachment, 'ext' | 'text'>[]): string {
  if (!files.length) return text;
  const blocks = files.map((f, i) => `--- file-${i + 1}.${f.ext} ---\n${f.text.replace(/\n+$/, '')}\n--- end of file-${i + 1}.${f.ext} ---`);
  return [text.trim(), ...blocks].filter(Boolean).join('\n\n');
}
