// File attachments, read on this device only. A text file becomes part of the message: it goes through
// the same detect -> seal -> gate as what the user typed, and only its sealed form leaves.
// The file NAME is not sent ("CV_Karim_Tazi.txt" is personal too): the prompt says "file-1.txt".

export const ATTACH_EXT = ['txt', 'csv', 'tsv', 'md', 'markdown', 'json', 'eml', 'log', 'xml', 'yaml', 'yml', 'ini', 'conf', 'html', 'htm', 'srt', 'vtt'] as const;
export const ATTACH_ACCEPT = ATTACH_EXT.map((e) => '.' + e).join(',') + ',text/plain,text/csv,text/markdown,application/json';
export const MAX_FILE_BYTES = 200 * 1024;
export const MAX_FILES = 3;
export const MAX_TOTAL_BYTES = 400 * 1024;

export interface Attachment {
  id: string;
  /** Real file name: shown on this device only, never sent. */
  name: string;
  ext: string;
  size: number;
  text: string;
}

export type ReadResult = { ok: true; file: Attachment } | { ok: false; name: string; reason: string };

const extOf = (name: string) => (name.match(/\.([A-Za-z0-9]{1,10})$/)?.[1] ?? '').toLowerCase();

/** Images, PDFs, Office files: not read yet (they need a parser or OCR), refused with a reason. */
function refuseKind(name: string, type: string): string | null {
  const ext = extOf(name);
  if (type.startsWith('image/') || /^(png|jpe?g|gif|webp|heic|bmp|tiff?)$/.test(ext)) return 'Images are not supported yet: nothing was read or sent.';
  if (ext === 'pdf' || type === 'application/pdf') return 'PDF files are not supported yet. Paste the text instead.';
  if (/^(docx?|xlsx?|pptx?|odt|ods|rtf|pages|numbers|key)$/.test(ext)) return 'Office files are not supported yet. Export as .txt or .csv.';
  if (!(ATTACH_EXT as readonly string[]).includes(ext) && !type.startsWith('text/')) return 'Only text files (.txt, .csv, .md, .json, .eml, .log…) can be attached.';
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

export async function readAttachment(file: File, already: Attachment[] = []): Promise<ReadResult> {
  const fail = (reason: string): ReadResult => ({ ok: false, name: file.name, reason });
  const kind = refuseKind(file.name, file.type);
  if (kind) return fail(kind);
  if (already.length >= MAX_FILES) return fail(`Up to ${MAX_FILES} files per message.`);
  if (file.size > MAX_FILE_BYTES) return fail(`Too large (${Math.round(file.size / 1024)} KB). Files up to ${MAX_FILE_BYTES / 1024} KB are read on this device.`);
  if (already.reduce((n, a) => n + a.size, 0) + file.size > MAX_TOTAL_BYTES) return fail(`Too much at once: up to ${MAX_TOTAL_BYTES / 1024} KB of files per message.`);
  const text = decodeText(new Uint8Array(await file.arrayBuffer()));
  if (text === null) return fail('This file is not text, so it was not read.');
  if (!text.trim()) return fail('This file is empty.');
  return { ok: true, file: { id: crypto.randomUUID(), name: file.name, ext: extOf(file.name) || 'txt', size: file.size, text } };
}

/** The message as the AI receives it (before sealing): the typed text, then each file in a block. */
export function composePrompt(text: string, files: Pick<Attachment, 'ext' | 'text'>[]): string {
  if (!files.length) return text;
  const blocks = files.map((f, i) => `--- file-${i + 1}.${f.ext} ---\n${f.text.replace(/\n+$/, '')}\n--- end of file-${i + 1}.${f.ext} ---`);
  return [text.trim(), ...blocks].filter(Boolean).join('\n\n');
}
