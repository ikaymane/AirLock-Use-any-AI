// What a person can SEE on a PDF page. Text under a black box ("redacted" with a drawing), white on white,
// behind a picture or outside the page is still text in the file, and the plain way of reading a PDF would
// send it. Here every piece of text is checked against the drawn page: where there is no ink, there is no
// text. The check is on pixels, so it does not matter how the text was hidden.

export interface Picture {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

/** One piece of text as placed on the drawn page (pixels). */
export interface Placed {
  str: string;
  /** Start of the baseline. */
  x: number;
  y: number;
  /** Unit vector along the text. The text's "up" is this one turned a quarter counter-clockwise on screen. */
  dx: number;
  dy: number;
  length: number;
  height: number;
  /** Font size in points. */
  points: number;
}

const CONTRAST = 24; // of 255: less than this is not legible
const TINY = 2.2; // points
const MAX_COLUMNS = 6000;

/** Does each pixel column along the text hold ink? */
function inkColumns(img: Picture, t: Placed): Uint8Array {
  const n = Math.min(MAX_COLUMNS, Math.max(1, Math.round(t.length)));
  const out = new Uint8Array(n);
  const ux = t.dy; // up, on a canvas whose y grows downwards
  const uy = -t.dx;
  const step = Math.max(1, t.height / 18);
  for (let c = 0; c < n; c++) {
    const bx = t.x + t.dx * (c + 0.5);
    const by = t.y + t.dy * (c + 0.5);
    let lo0 = 255, lo1 = 255, lo2 = 255, hi0 = 0, hi1 = 0, hi2 = 0, seen = 0;
    for (let h = -0.12 * t.height; h <= 0.8 * t.height; h += step) {
      const x = Math.floor(bx + ux * h);
      const y = Math.floor(by + uy * h);
      if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue; // off the page: no ink there
      const i = (y * img.width + x) * 4;
      const r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
      if (r < lo0) lo0 = r;
      if (r > hi0) hi0 = r;
      if (g < lo1) lo1 = g;
      if (g > hi1) hi1 = g;
      if (b < lo2) lo2 = b;
      if (b > hi2) hi2 = b;
      seen++;
    }
    if (seen > 1 && (hi0 - lo0 > CONTRAST || hi1 - lo1 > CONTRAST || hi2 - lo2 > CONTRAST)) out[c] = 1;
  }
  return out;
}

/**
 * The words of a piece that can be seen, the others replaced by nothing. `widths` is the relative width of
 * each character (the real font is not known here, so positions are estimates: a doubtful word is left out).
 */
export function visibleText(img: Picture, t: Placed, widths: number[]): { text: string; hidden: number } {
  if (!t.str.trim()) return { text: t.str, hidden: 0 };
  const words = [...t.str.matchAll(/\S+/g)];
  if (t.points > 0 && t.points <= TINY) return { text: '', hidden: words.length };
  if (!(t.length >= 1) || !(t.height >= 1) || !Number.isFinite(t.x + t.y)) return { text: '', hidden: words.length };
  const ink = inkColumns(img, t);
  // stretches without ink too long to be the gap between two letters or words
  const bare: [number, number][] = [];
  const limit = Math.max(3, 1.1 * t.height);
  for (let i = 0; i < ink.length; ) {
    if (ink[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j < ink.length && !ink[j]) j++;
    if (j - i >= limit || j - i === ink.length) bare.push([i, j]);
    i = j;
  }
  if (!bare.length) return { text: t.str, hidden: 0 };
  const total = widths.reduce((a, b) => a + b, 0) || 1;
  const k = ink.length / total;
  const at = [0];
  for (const w of widths) at.push(at[at.length - 1] + w * k);
  let out = '';
  let pos = 0;
  let hidden = 0;
  for (const w of words) {
    const a = at[w.index!] ?? 0;
    const b = at[w.index! + w[0].length] ?? ink.length;
    const under = bare.reduce((n, [x, y]) => n + Math.max(0, Math.min(b, y) - Math.max(a, x)), 0);
    out += t.str.slice(pos, w.index!);
    pos = w.index! + w[0].length;
    if (under >= 0.5 * (b - a) || under >= 0.9 * t.height) hidden++;
    else out += w[0];
  }
  return { text: out + t.str.slice(pos), hidden };
}

/** Pieces printed over by a different, later text: what is below cannot be read (a label on a black box). */
export function printedOver(ts: Placed[]): Set<number> {
  const out = new Set<number>();
  const rows = new Map<number, number[]>();
  ts.forEach((t, i) => {
    if (!t.str.trim() || Math.abs(t.dy) > 0.02 || !Number.isFinite(t.y) || !(t.height > 0)) return;
    const key = Math.round(t.y / 8);
    const near = [key - 1, key, key + 1].flatMap((r) => (rows.get(r) ?? []).slice(-200));
    for (const j of near) {
      const u = ts[j];
      const wide = Math.min(t.x + t.length, u.x + u.length) - Math.max(t.x, u.x);
      if (wide < 0.6 * u.length || Math.abs(t.y - u.y) > 0.5 * u.height || t.height > 1.6 * u.height || u.height > 1.6 * t.height) continue;
      const a = t.str.replace(/\s+/g, '');
      const b = u.str.replace(/\s+/g, '');
      if (!a.includes(b) && !b.includes(a)) out.add(j); // the same text twice is only a bold effect
    }
    const list = rows.get(key);
    if (list) list.push(i);
    else rows.set(key, [i]);
  });
  return out;
}
