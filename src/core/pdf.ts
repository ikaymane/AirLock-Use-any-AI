// PDF text, read on this device by Mozilla's pdf.js in a worker (self-hosted: no CDN). Scripts, links,
// attachments and fonts in the file are never run or fetched. A page that is only a picture (a scan) is
// drawn here and read by the same on-device OCR as images: the picture itself never leaves.
// Honest limits: text hidden under a black box or in white on white is still text in the file, so it is
// read (then sealed like the rest); a scan is read as well as its print is sharp.
import { DocError } from './docx';
import { pdfPageText, type PdfPiece } from './pdfText';

export const MAX_PAGES = 100;
export const MAX_OCR_PAGES = 10;
const PAGE_MS = 20_000;
const OCR_MS = 60_000;
const OCR_SIDE = 2400;
/** Fewer letters and digits than this on a page: it may be a scan with a stamp or a page number. */
const SCAN_BELOW = 50;

export interface PdfRead {
  text: string;
  pages: number;
  ocrPages: number;
}

/** The little of pdf.js used here (the tests open documents with its Node build). */
export interface PdfDoc {
  numPages: number;
  getPage(n: number): Promise<any>;
}

export interface ReadOptions {
  maxChars: number;
  onStep?: (s: string) => void;
  signal?: AbortSignal;
}

export type OcrPage = (page: any) => Promise<string>;

const letters = (s: string) => (s.match(/[\p{L}\p{N}]/gu) ?? []).length;

async function within<T>(p: Promise<T>, ms: number): Promise<T> {
  let t: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([p, new Promise<never>((_, rej) => (t = setTimeout(() => rej(new DocError('This PDF takes too long to read.')), ms)))]);
  } finally {
    clearTimeout(t);
  }
}

/** Filled-in form fields: they are drawn over the page and are not part of its text. */
async function formText(page: any): Promise<string> {
  const lines: string[] = [];
  for (const a of (await page.getAnnotations()) as any[]) {
    if (a.subtype !== 'Widget' || a.hidden || a.password || (a.fieldType !== 'Tx' && a.fieldType !== 'Ch')) continue;
    const value = (Array.isArray(a.fieldValue) ? a.fieldValue : [a.fieldValue]).filter((x: unknown) => typeof x === 'string' && x.trim()).join(', ');
    if (!value) continue;
    const label = String(a.alternativeText || a.fieldName || 'Field').slice(0, 80).replace(/[\s:]+/g, ' ').trim();
    lines.push(`${label}: ${value}`);
    if (lines.length >= 500) break;
  }
  return lines.join('\n');
}

export async function extractPdf(doc: PdfDoc, ocrPage: OcrPage, opts: ReadOptions): Promise<PdfRead> {
  if (doc.numPages > MAX_PAGES) throw new DocError(`This PDF has ${doc.numPages} pages: up to ${MAX_PAGES} are read on this device.`);
  const out: string[] = [];
  let chars = 0;
  let ocrPages = 0; // pages whose text came from the OCR
  let tried = 0;
  for (let n = 1; n <= doc.numPages; n++) {
    if (opts.signal?.aborted) throw new DocError('Stopped.');
    const where = doc.numPages > 1 ? ` page ${n} of ${doc.numPages}` : '';
    opts.onStep?.(`Reading${where}`);
    const page = await within(doc.getPage(n), PAGE_MS);
    const content: any = await within(page.getTextContent(), PAGE_MS);
    const pieces: PdfPiece[] = [];
    for (const it of content.items)
      if (typeof it.str === 'string') pieces.push({ str: it.str, x: it.transform[4], y: it.transform[5], width: it.width, height: it.height, eol: !!it.hasEOL });
    const form = await within(formText(page), PAGE_MS);
    let text = [pdfPageText(pieces), form].filter(Boolean).join('\n');
    if (letters(text) < SCAN_BELOW) {
      if (tried++ >= MAX_OCR_PAGES) throw new DocError(`This PDF is scanned: up to ${MAX_OCR_PAGES} scanned pages are read on this device. Split it, or export it with its text.`);
      opts.onStep?.(`Reading the scan${where && ','}${where}`);
      const read = await within(ocrPage(page), OCR_MS);
      if (letters(read) > letters(text)) {
        text = form ? `${read}\n${form}` : read;
        ocrPages++;
      }
    }
    page.cleanup?.();
    chars += text.length;
    if (chars > opts.maxChars) throw new DocError(`Too much text: up to ${Math.round(opts.maxChars / 1024)} KB of text per file is read on this device.`);
    if (text.trim()) out.push(text.trim());
  }
  return { text: out.join('\n\n'), pages: doc.numPages, ocrPages };
}

/** Draw the page on a white canvas here, and read it with the on-device OCR. */
const drawAndRead: OcrPage = async (page) => {
  const { ocr, layoutText } = await import('./image');
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.min(4, OCR_SIDE / Math.max(base.width, base.height)) });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(viewport.width));
  canvas.height = Math.max(1, Math.ceil(viewport.height));
  // 'print': drawn at once. The default draws with requestAnimationFrame, which a hidden tab pauses
  await page.render({ canvas, viewport, background: '#fff', intent: 'print' }).promise;
  const read = await ocr(canvas);
  canvas.width = canvas.height = 0; // free the pixels now
  return layoutText(read.lines).text;
};

/** The text of a PDF. Throws DocError with a reason the user can read. */
export async function readPdf(bytes: Uint8Array, opts: ReadOptions): Promise<PdfRead> {
  opts.onStep?.('Opening');
  const [pdfjs, { default: workerUrl }] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?worker&url')]);
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const base = new URL(`${import.meta.env.BASE_URL}pdf/`, location.href).href;
  const task = pdfjs.getDocument({
    data: bytes,
    cMapUrl: `${base}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${base}standard_fonts/`,
    wasmUrl: `${base}wasm/`,
    iccUrl: `${base}iccs/`,
    enableXfa: false,
    disableFontFace: true, // a font from the file is never installed in our page
    useSystemFonts: false,
    maxImageSize: 60_000_000,
    verbosity: 0,
  });
  // a password is never asked for: the file is refused instead
  const locked = new Promise<never>((_, rej) => {
    task.onPassword = () => rej(new DocError('This PDF is password-protected.'));
  });
  locked.catch(() => {});
  try {
    const doc = await within(Promise.race([task.promise, locked]), PAGE_MS);
    return await extractPdf(doc, drawAndRead, opts);
  } catch (e) {
    if (e instanceof DocError) throw e;
    console.info('[airlock] PDF not read:', (e as Error)?.name);
    throw new DocError((e as Error)?.name === 'PasswordException' ? 'This PDF is password-protected.' : 'This PDF is damaged and could not be read.');
  } finally {
    void task.destroy().catch(() => {}); // stops the worker, even mid-page
  }
}
