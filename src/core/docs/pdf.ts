// PDF text, read on this device by Mozilla's pdf.js in a worker (self-hosted: no CDN). Scripts, links,
// attachments and fonts in the file are never run or fetched. Each page is also drawn here, and only text
// that can be seen on the drawing is kept (see pdfVisible). A page that is only a picture (a scan), or whose
// text does not match what it shows, is read by the same on-device OCR as images: no picture ever leaves.
// Honest limit: a scan is read as well as its print is sharp.
import { DocError, type DocRead } from './zip';
import { pdfPageText, type PdfPiece } from './pdfText';
import { printedOver, visibleText, type Picture, type Placed } from './pdfVisible';

export const MAX_PAGES = 100;
export const MAX_OCR_PAGES = 20;
const PAGE_MS = 15_000;
const OCR_MS = 60_000;
const TOTAL_MS = 180_000;
const MAX_ITEMS = 60_000; // pieces of text on one page
/** Fewer letters and digits than this on a page: it may be a scan with a stamp or a page number. */
const SCAN_BELOW = 50;
/** More hidden words than this share: the text layer is not what the page shows. */
const DISTRUST = 0.4;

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

export interface Drawn {
  img: Picture;
  /** PDF point -> pixel. */
  toPixel(x: number, y: number): [number, number];
  /** Relative width of each character. */
  widths(str: string, family: string): number[];
  free(): void;
}

/** Draws and reads pages; the tests bring their own canvas. */
export interface Eyes {
  draw(page: any, side: number, stop: AbortSignal): Promise<Drawn | null>;
  ocr(page: any, stop: AbortSignal): Promise<string>;
}

const letters = (s: string) => (s.match(/[\p{L}\p{N}]/gu) ?? []).length;

/** Runs with a deadline and a signal that fires at the deadline, so the work really stops. */
async function within<T>(ms: number, work: (stop: AbortSignal) => Promise<T>, outer?: AbortSignal): Promise<T> {
  const ac = new AbortController();
  let t: ReturnType<typeof setTimeout> | undefined;
  const onAbort = () => ac.abort();
  outer?.addEventListener('abort', onAbort, { once: true });
  try {
    return await Promise.race([
      work(ac.signal),
      new Promise<never>((_, rej) => {
        t = setTimeout(() => rej(new DocError('This PDF takes too long to read.')), Math.max(0, ms));
        ac.signal.addEventListener('abort', () => rej(new DocError('Stopped.')), { once: true });
      }),
    ]);
  } finally {
    clearTimeout(t);
    outer?.removeEventListener('abort', onAbort);
    ac.abort();
  }
}

interface Annotations {
  form: string;
  /** Areas marked for redaction but not applied yet (PDF points): their text is not meant to be seen. */
  redact: number[][];
}

/** Filled-in form fields: they are drawn over the page and are not part of its text. */
async function annotations(page: any): Promise<Annotations> {
  const lines: string[] = [];
  const redact: number[][] = [];
  for (const a of ((await page.getAnnotations()) as any[]).slice(0, 5000)) {
    if (a.subtype === 'Redact' && Array.isArray(a.rect)) redact.push(a.rect);
    const unseen = a.hidden || a.password || (a.annotationFlags & 0x22) !== 0; // hidden, no view
    if (a.subtype !== 'Widget' || unseen || (a.fieldType !== 'Tx' && a.fieldType !== 'Ch')) continue;
    const value = (Array.isArray(a.fieldValue) ? a.fieldValue : [a.fieldValue]).filter((x: unknown) => typeof x === 'string' && x.trim()).join(', ');
    if (!value || lines.length >= 500) continue;
    const label = String(a.alternativeText || a.fieldName || 'Field').slice(0, 80).replace(/[\s:]+/g, ' ').trim();
    lines.push(`${label}: ${value}`);
  }
  return { form: lines.join('\n'), redact };
}

/** Keep the words that show on the drawn page. */
function seen(items: any[], styles: any, d: Drawn, redact: number[][]): { pieces: PdfPiece[]; hidden: number; words: number } {
  const placed: Placed[] = items.map((it) => {
    const [a, b, c, e, x, y] = it.transform as number[];
    const points = Math.hypot(c, e) || Math.abs(it.height) || 0;
    const run = Math.hypot(a, b) || 1;
    const [px, py] = d.toPixel(x, y);
    const [qx, qy] = d.toPixel(x + (a / run) * it.width, y + (b / run) * it.width);
    const [hx, hy] = d.toPixel(x, y + points);
    const length = Math.hypot(qx - px, qy - py);
    return { str: it.str, x: px, y: py, dx: length ? (qx - px) / length : 1, dy: length ? (qy - py) / length : 0, length, height: Math.hypot(hx - px, hy - py), points };
  });
  const under = printedOver(placed);
  let hidden = 0;
  let words = 0;
  const pieces = items.map((it, i): PdfPiece => {
    const n = it.str.trim() ? it.str.trim().split(/\s+/).length : 0;
    words += n;
    const cx = it.transform[4] + it.width / 2;
    const cy = it.transform[5] + (it.height || 8) / 3;
    const marked = redact.some((r) => cx >= r[0] && cx <= r[2] && cy >= r[1] && cy <= r[3]);
    let text = it.str as string;
    if (n) {
      const v = under.has(i) || marked ? { text: '', hidden: n } : visibleText(d.img, placed[i], d.widths(it.str, styles?.[it.fontName]?.fontFamily ?? 'sans-serif'));
      hidden += v.hidden;
      text = v.text;
    }
    return { str: text, x: it.transform[4], y: it.transform[5], width: it.width, height: it.height, eol: !!it.hasEOL };
  });
  return { pieces, hidden, words };
}

export async function extractPdf(doc: PdfDoc, eyes: Eyes, opts: ReadOptions): Promise<DocRead & { pages: number; ocrPages: number }> {
  if (doc.numPages > MAX_PAGES) throw new DocError(`This PDF has ${doc.numPages} pages: up to ${MAX_PAGES} are read on this device.`);
  const out: string[] = [];
  const until = Date.now() + TOTAL_MS;
  let chars = 0;
  let hidden = 0;
  let ocrPages = 0; // pages whose text came from the OCR
  let tried = 0;
  const step = <T>(ms: number, work: (stop: AbortSignal) => Promise<T>) => within(Math.min(ms, until - Date.now()), work, opts.signal);
  for (let n = 1; n <= doc.numPages; n++) {
    if (opts.signal?.aborted) throw new DocError('Stopped.');
    const where = doc.numPages > 1 ? ` page ${n} of ${doc.numPages}` : '';
    opts.onStep?.(`Reading${where}`);
    const page = await step(PAGE_MS, () => doc.getPage(n));
    const content: any = await step(PAGE_MS, () => page.getTextContent());
    const items = content.items.filter((it: any) => typeof it.str === 'string');
    if (items.length > MAX_ITEMS) throw new DocError('A page of this PDF holds too much text to be read safely.');
    const notes = await step(PAGE_MS, () => annotations(page));
    let pieces: PdfPiece[] = items.map((it: any) => ({ str: it.str, x: it.transform[4], y: it.transform[5], width: it.width, height: it.height, eol: !!it.hasEOL }));
    let distrust = false;
    if (letters(items.map((it: any) => it.str).join('')) > 0) {
      const d = await step(PAGE_MS, (stop) => eyes.draw(page, 1700, stop));
      if (!d) throw new DocError('This PDF could not be drawn, so its text could not be checked.');
      try {
        const s = seen(items, content.styles, d, notes.redact);
        pieces = s.pieces;
        hidden += s.hidden;
        distrust = s.words >= 8 && s.hidden > DISTRUST * s.words;
      } finally {
        d.free();
      }
    }
    let text = [pdfPageText(pieces), notes.form].filter(Boolean).join('\n');
    if (letters(text) < SCAN_BELOW || distrust) {
      if (tried++ >= MAX_OCR_PAGES) throw new DocError(`This PDF is scanned: up to ${MAX_OCR_PAGES} scanned pages are read on this device. Split it, or export it with its text.`);
      opts.onStep?.(`Reading the scan${where && ','}${where}`);
      // marked-for-redaction areas show on the drawing: such a page is not read from its picture
      const read = notes.redact.length ? '' : await step(OCR_MS, (stop) => eyes.ocr(page, stop));
      if (letters(read) > letters(text)) {
        text = notes.form ? `${read}\n${notes.form}` : read;
        ocrPages++;
      }
    }
    page.cleanup?.();
    chars += text.length;
    if (chars > opts.maxChars) throw new DocError(`Too much text: up to ${Math.round(opts.maxChars / 1024)} KB of text per file is read on this device.`);
    if (text.trim()) out.push(text.trim());
  }
  const pages = `${doc.numPages} page${doc.numPages > 1 ? 's' : ''}`;
  return { text: out.join('\n\n'), hidden, pages: doc.numPages, ocrPages, note: ocrPages ? `${pages}, ${ocrPages === doc.numPages ? 'scanned' : `${ocrPages} scanned`}` : pages };
}

// ---------- in the browser ----------
const yielding = () => {
  const c = new MessageChannel();
  return new Promise<void>((res) => {
    c.port1.onmessage = () => {
      c.port1.close();
      res();
    };
    c.port2.postMessage(0);
  });
};

async function render(page: any, side: number, stop: AbortSignal): Promise<{ canvas: HTMLCanvasElement; viewport: any }> {
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.min(4, side / Math.max(base.width, base.height, 1)) });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(viewport.width));
  canvas.height = Math.max(1, Math.ceil(viewport.height));
  // 'print': not tied to requestAnimationFrame, which a hidden tab pauses. Between slices of work the page
  // gets its turn (a hostile page would freeze the tab otherwise) and the deadline is checked.
  const task = page.render({ canvas, viewport, background: '#fff', intent: 'print' });
  task.onContinue = (go: () => void) => void yielding().then(() => (stop.aborted ? task.cancel() : go()));
  stop.addEventListener('abort', () => task.cancel(), { once: true });
  await task.promise;
  return { canvas, viewport };
}

let ruler: CanvasRenderingContext2D | null = null;

const browserEyes: Eyes = {
  async draw(page, side, stop) {
    const { canvas, viewport } = await render(page, side, stop);
    const g = canvas.getContext('2d', { willReadFrequently: true });
    if (!g) return null;
    const img = g.getImageData(0, 0, canvas.width, canvas.height);
    return {
      img,
      toPixel: (x, y) => viewport.convertToViewportPoint(x, y),
      widths(str, family) {
        ruler ??= document.createElement('canvas').getContext('2d')!;
        ruler.font = `100px ${/^[\w -]{1,40}$/.test(family) ? family : 'sans-serif'}`;
        return Array.from({ length: str.length }, (_, i) => ruler!.measureText(str[i]).width);
      },
      free: () => void (canvas.width = canvas.height = 0),
    };
  },
  async ocr(page, stop) {
    const { ocr, layoutText } = await import('../image');
    const { canvas } = await render(page, 2400, stop);
    const read = await ocr(canvas);
    canvas.width = canvas.height = 0; // free the pixels now
    return layoutText(read.lines).text;
  },
};

/** The text of a PDF. Throws DocError with a reason the user can read. */
export async function readPdf(bytes: Uint8Array, opts: ReadOptions): Promise<DocRead> {
  // "%PDF-" may follow a few bytes of junk (the PDF readers' own rule)
  if (!new TextDecoder('latin1').decode(bytes.subarray(0, 1024)).includes('%PDF-')) throw new DocError('This is not a PDF file.');
  opts.onStep?.('Opening');
  const [pdfjs, { default: workerUrl }] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?worker&url')]);
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const base = new URL(`${import.meta.env.BASE_URL}pdf/`, location.href).href;
  // one worker per file, ended below whatever it is doing: a hostile file cannot keep it busy
  const port = new Worker(workerUrl, { type: 'module' });
  const worker = pdfjs.PDFWorker.create({ port });
  const task = pdfjs.getDocument({
    data: bytes,
    worker,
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
    const doc = await within(PAGE_MS, () => Promise.race([task.promise, locked]), opts.signal);
    return await extractPdf(doc, browserEyes, opts);
  } catch (e) {
    if (e instanceof DocError) throw e;
    console.info('[airlock] PDF not read:', (e as Error)?.name);
    throw new DocError((e as Error)?.name === 'PasswordException' ? 'This PDF is password-protected.' : 'This PDF is damaged and could not be read.');
  } finally {
    port.terminate();
    void task.destroy().catch(() => {});
    worker.destroy();
  }
}
