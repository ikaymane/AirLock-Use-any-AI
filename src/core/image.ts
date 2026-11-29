// Images, protected on this device. Two ways, the user picks per image:
//  1) Redacted image: on-device OCR (tesseract.js, WebAssembly, self-hosted) reads every word and its
//     box; the same detectors as for text find what is personal; those boxes are painted over on a
//     canvas; the redacted copy is read AGAIN and must come back clean (the image gate). Only that
//     copy, re-encoded (no EXIF/GPS metadata), can leave.
//  2) Text only: the image never leaves. Gemini Nano (when Chrome has it) or the OCR reads it on the
//     device, and that text goes through detect -> seal -> gate like a typed message.
// Honest limit: OCR only sees printed text. Faces, signatures, logos and handwriting are not covered.
import type { EntityType, Span } from '../types';
import { detectSync, type PolicyPack } from './detect';

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export interface OcrWord {
  text: string;
  conf: number;
  box: Box;
}
export interface OcrResult {
  lines: OcrWord[][];
  width: number;
  height: number;
}

/** OCR lines -> one text (words joined by spaces, lines by newlines) and where each word sits in it. */
export function layoutText(lines: OcrWord[][]): { text: string; at: { start: number; end: number; word: OcrWord }[] } {
  let text = '';
  const at: { start: number; end: number; word: OcrWord }[] = [];
  for (const line of lines) {
    if (text) text += '\n';
    line.forEach((w, i) => {
      if (i) text += ' ';
      at.push({ start: text.length, end: text.length + w.text.length, word: w });
      text += w.text;
    });
  }
  return { text, at };
}

/** A word OCR was unsure of that could hold a number we failed to read right: cover it too. */
const doubtful = (w: OcrWord) => w.conf < 70 && (/\d.*\d/.test(w.text) || /@/.test(w.text));

/** The boxes to paint over: every word a detected span touches, plus doubtful numbers. */
export function coverBoxes(at: { start: number; end: number; word: OcrWord }[], spans: Span[]): Box[] {
  const out: Box[] = [];
  for (const a of at) if (spans.some((s) => s.start < a.end && a.start < s.end) || doubtful(a.word)) out.push(a.word.box);
  return out;
}

/** Half or more of word box `w` lies inside painted box `p`. */
export function mostlyInside(w: Box, p: Box): boolean {
  const ix = Math.max(0, Math.min(w.x1, p.x1) - Math.max(w.x0, p.x0));
  const iy = Math.max(0, Math.min(w.y1, p.y1) - Math.max(w.y0, p.y0));
  const area = Math.max(1, (w.x1 - w.x0) * (w.y1 - w.y0));
  return (ix * iy) / area >= 0.5;
}

/** The visible lines with a black block where something was painted over, in reading order. */
export function withBlocks(lines: OcrWord[][], painted: Box[]): OcrWord[][] {
  return lines.map((line) => {
    const rtl = line.filter((w) => ARABIC.test(w.text)).length * 2 > line.length;
    const top = Math.min(...line.map((w) => w.box.y0));
    const bottom = Math.max(...line.map((w) => w.box.y1));
    const out = [...line];
    for (const box of painted) {
      const middle = (box.y0 + box.y1) / 2;
      if (middle < top || middle > bottom) continue;
      let after = out.length - 1;
      while (after >= 0 && !(rtl ? out[after].box.x1 > box.x1 : out[after].box.x0 < box.x0)) after--;
      out.splice(after + 1, 0, { text: '█', conf: 100, box });
    }
    return out;
  });
}

/**
 * What the second reading found. With its value painted over, a label takes the next line for its value ("Adresse :"
 * then "Le règlement est dû"): words are only counted when they are found with the black blocks in place too.
 * Anything with a digit, an @ or chosen by the user always counts.
 */
export function stillLegible(bare: Span[], blocked: Span[]): Span[] {
  return bare.filter((x) => x.source === 'manual' || x.source === 'policy' || /[\p{N}@]/u.test(x.value) || blocked.some((b) => b.value.includes(x.value) || x.value.includes(b.value)));
}

// ---------- OCR (lazy: ~4 MB of WebAssembly and ~5 MB of models, loaded only when an image is attached) ----------
type TesseractWorker = { recognize(img: unknown, opts?: unknown, out?: unknown): Promise<{ data: any }> };
const ALL = 'eng+fra+ara';
const LATIN = 'eng+fra';
const workers = new Map<string, Promise<TesseractWorker>>();

function ocrWorker(langs: string): Promise<TesseractWorker> {
  const known = workers.get(langs);
  if (known) return known;
  const base = `${import.meta.env.BASE_URL}ocr/`;
  const worker = import('tesseract.js').then(async (T) => {
    const w = await T.createWorker(langs.split('+'), 1 /* LSTM only */, {
      workerPath: `${base}worker.min.js`,
      corePath: `${base}core`,
      langPath: `${base}lang`,
      gzip: true,
      workerBlobURL: false, // a same-origin worker file: the CSP stays 'self', no blob: script
    });
    return w as unknown as TesseractWorker;
  });
  workers.set(langs, worker);
  worker.catch(() => workers.delete(langs));
  return worker;
}

// the marks OCR writes around a change of direction: not part of any word
const DIRECTION = /[‎‏؜‪-‮⁦-⁩]/g;
const ARABIC = /[؀-ۿݐ-ݿﭐ-﷿ﹰ-ﻼ]/;

/**
 * Two readings of one page: `all` knows Arabic, `latin` does not. Next to Arabic, a Latin word or a number is
 * sometimes misread ("AB123456" as "88123456"): there the surer reading wins, and what only the Latin reading saw is
 * added. Arabic words stay as `all` read them (the Latin reading makes nonsense of them).
 */
export function mergeReadings(all: OcrWord[][], latin: OcrWord[][]): OcrWord[][] {
  const same = (a: Box, b: Box) => mostlyInside(a, b) && mostlyInside(b, a);
  const words = latin.flat();
  const lines = all.map((l) =>
    l.map((w) => {
      if (ARABIC.test(w.text)) return w;
      const other = words.find((x) => same(x.box, w.box));
      return other && other.conf > w.conf ? other : w;
    }),
  );
  const seen = all.flat();
  const extra = latin.map((l) => l.filter((x) => !seen.some((w) => mostlyInside(x.box, w.box) || mostlyInside(w.box, x.box)))).filter((l) => l.length);
  return [...lines, ...extra];
}

export async function ocr(canvas: HTMLCanvasElement | OffscreenCanvas): Promise<OcrResult> {
  const all = await readWith(ALL, canvas);
  // only a page with Arabic on it is read twice
  const lines = all.flat().some((w) => ARABIC.test(w.text)) ? mergeReadings(all, await readWith(LATIN, canvas)) : all;
  return { lines, width: canvas.width, height: canvas.height };
}

async function readWith(langs: string, canvas: HTMLCanvasElement | OffscreenCanvas): Promise<OcrWord[][]> {
  const w = await ocrWorker(langs);
  const { data } = await w.recognize(canvas, {}, { blocks: true, text: true });
  const lines: OcrWord[][] = [];
  for (const b of data.blocks ?? [])
    for (const p of b.paragraphs ?? [])
      for (const l of p.lines ?? []) {
        const words = (l.words ?? [])
          .map((x: any) => ({ ...x, text: String(x.text ?? '').replace(DIRECTION, '').trim() }))
          .filter((x: any) => x.text)
          .map((x: any) => ({ text: x.text, conf: Number(x.confidence ?? 0), box: x.bbox as Box }));
        if (words.length) lines.push(words);
      }
  return lines;
}

// ---------- canvas ----------
const MAX_OCR_SIDE = 2400; // enough detail for small print
const MAX_SEND_SIDE = 1600; // what the cloud model needs, and no more

function canvasOf(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

function draw(bitmap: ImageBitmap, maxSide: number) {
  const k = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const c = canvasOf(bitmap.width * k, bitmap.height * k);
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; // transparent PNGs read better on white
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bitmap, 0, 0, c.width, c.height);
  return { c, k };
}

const toBlob = (c: HTMLCanvasElement, type: string, q?: number) =>
  new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not encode the image'))), type, q));

export const blobToBase64 = async (b: Blob) => {
  const bytes = new Uint8Array(await b.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

export interface RedactedImage {
  /** Re-encoded, painted-over copy: the only form of the image that may leave. */
  blob: Blob;
  mime: string;
  width: number;
  height: number;
  /** Small preview of the redacted copy (data URL) for the chip and "what left your device". */
  thumb: string;
  /** Number of areas painted over. */
  covered: number;
  /** What was found (real values: stays on this device). */
  found: { text: string; type: EntityType }[];
  /** Text read by OCR on the ORIGINAL image (real values: stays on this device). */
  text: string;
  /** Re-read of the redacted copy: anything sensitive still visible. Empty = the image gate passed. */
  leftover: { text: string; type: EntityType }[];
}

export async function thumbnail(c: HTMLCanvasElement, side = 320): Promise<string> {
  const k = Math.min(1, side / Math.max(c.width, c.height));
  const t = canvasOf(c.width * k, c.height * k);
  t.getContext('2d')!.drawImage(c, 0, 0, t.width, t.height);
  return t.toDataURL('image/jpeg', 0.75);
}

/**
 * Read an image on this device, paint over what is personal, and check the result.
 * `opts.detect` lets the caller add learned terms / ignored values (same as for text).
 */
export async function redactImage(
  file: Blob,
  opts: { policy: PolicyPack | null; ignored?: string[]; manual?: (t: string) => { start: number; end: number; type?: EntityType }[]; onStep?: (s: string) => void },
): Promise<RedactedImage> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    opts.onStep?.('Reading the image on this device');
    const big = draw(bitmap, MAX_OCR_SIDE);
    const read = await ocr(big.c);
    const { text, at } = layoutText(read.lines);
    const spans = detectSync(text, { policy: opts.policy, ignored: opts.ignored, manual: opts.manual?.(text) });
    const boxes = coverBoxes(at, spans);

    opts.onStep?.('Painting over what is personal');
    const out = draw(bitmap, MAX_SEND_SIDE);
    const g = out.c.getContext('2d')!;
    g.fillStyle = '#000';
    const s = out.k / big.k; // OCR coordinates -> output coordinates
    const pad = Math.max(2, Math.round(3 * s));
    for (const b of boxes) g.fillRect(b.x0 * s - pad, b.y0 * s - pad, (b.x1 - b.x0) * s + 2 * pad, (b.y1 - b.y0) * s + 2 * pad);

    // the image gate: read the redacted copy again; nothing sensitive may still be legible
    opts.onStep?.('Checking the redacted copy');
    const again = await ocr(out.c);
    // OCR "reads" shapes in the black boxes ("INI IN"): only words outside them can show anything
    const painted = boxes.map((b) => ({ x0: b.x0 * s - pad, y0: b.y0 * s - pad, x1: b.x1 * s + pad, y1: b.y1 * s + pad }));
    const visible = again.lines.map((l) => l.filter((w) => !painted.some((p) => mostlyInside(w.box, p)))).filter((l) => l.length);
    const look = (t: string) => detectSync(t, { policy: opts.policy, ignored: opts.ignored, manual: opts.manual?.(t) });
    const leftover = stillLegible(look(layoutText(visible).text), look(layoutText(withBlocks(visible, painted)).text)).map((x) => ({ text: x.value, type: x.type }));

    const blob = await toBlob(out.c, 'image/jpeg', 0.9); // re-encoded: EXIF, GPS and camera data are gone
    return {
      blob,
      mime: 'image/jpeg',
      width: out.c.width,
      height: out.c.height,
      thumb: await thumbnail(out.c),
      covered: boxes.length,
      found: spans.map((x) => ({ text: x.value, type: x.type })),
      text,
      leftover,
    };
  } finally {
    bitmap.close();
  }
}

export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp'];
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
