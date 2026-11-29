// Encoded text. The cloud model reads "odile&#64;x.fr", "odile@x.fr", "odile%40x.fr" or a base64
// block as easily as plain text, so the detectors must too. Two views of a text:
//   decodeEscapes: escapes written inside the text (HTML entities, JSON / JS escapes, URL and
//                  quoted-printable codes, l e t t e r   s p a c i n g), with a map back to the original;
//   findBlobs:     whole encoded blocks (base64, base32, hex, character codes), decoded.
// Every pattern is linear: bounded repetitions, and a match can only start at the start of a run.

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', commat: '@', period: '.', comma: ',', colon: ':', semi: ';', sol: '/', num: '#', plus: '+',
  lowbar: '_', hyphen: '-', dash: '-', ndash: '-', mdash: '-', lpar: '(', rpar: ')', equals: '=', Tab: ' ', NewLine: '\n', shy: '', zwj: '', zwnj: '', ensp: ' ', emsp: ' ', thinsp: ' ',
  agrave: 'à', aacute: 'á', acirc: 'â', atilde: 'ã', auml: 'ä', aring: 'å', aelig: 'æ', ccedil: 'ç', egrave: 'è', eacute: 'é', ecirc: 'ê', euml: 'ë', igrave: 'ì', iacute: 'í', icirc: 'î', iuml: 'ï',
  ntilde: 'ñ', ograve: 'ò', oacute: 'ó', ocirc: 'ô', otilde: 'õ', ouml: 'ö', oslash: 'ø', oelig: 'œ', ugrave: 'ù', uacute: 'ú', ucirc: 'û', uuml: 'ü', yacute: 'ý', yuml: 'ÿ', szlig: 'ß',
  Agrave: 'À', Aacute: 'Á', Acirc: 'Â', Auml: 'Ä', Aring: 'Å', AElig: 'Æ', Ccedil: 'Ç', Egrave: 'È', Eacute: 'É', Ecirc: 'Ê', Euml: 'Ë', Icirc: 'Î', Iuml: 'Ï', Ntilde: 'Ñ', Oacute: 'Ó', Ocirc: 'Ô', Ouml: 'Ö', Oslash: 'Ø', Ugrave: 'Ù', Uuml: 'Ü',
};

const cp = (n: number) => (n > 0 && n <= 0x10ffff && (n < 0xd800 || n > 0xdfff) ? String.fromCodePoint(n) : '');

// 1 dec entity, 2 hex entity, 3 named entity, 4 \uXXXX or \u{X}, 5 \xXX, 6 %XX run, 7 =XX run, 8 \n \r \t, 9 soft line break, 10 spaced letters
const ESCAPE =
  /&#(\d{1,7});?|&#[xX]([0-9a-fA-F]{1,6});?|&([A-Za-z]{2,8});|\\u\{?([0-9a-fA-F]{4,6})\}?|\\x([0-9a-fA-F]{2})|((?:%[0-9a-fA-F]{2}){1,400})|((?:=[0-9A-F]{2}){1,400})|(\\[nrt])|(=\r?\n)|(?<![^\s"'(])([\p{L}\p{N}@._+-](?: {1,3}[\p{L}\p{N}@._+-]){5,200})(?![^\s"'),;:])/gu;

const HAS_ESCAPE = /&#|&[A-Za-z]{2,8};|\\[uxnrt]|%[0-9a-fA-F]{2}|=[0-9A-F]{2}|=\r?\n|[\p{L}\p{N}@._+-] {1,3}[\p{L}\p{N}@._+-] {1,3}[\p{L}\p{N}@._+-] {1,3}[\p{L}\p{N}@._+-] /u;

export interface Decoded {
  text: string;
  /** Original offsets covered by decoded character i. */
  start: number[];
  end: number[];
  /** Original ranges that are escapes: a value is never widened into the middle of one. */
  escapes: [number, number][];
}

const utf8 = new TextDecoder('utf-8', { fatal: true });

function bytesToText(hexes: string[]): string {
  const b = Uint8Array.from(hexes, (h) => parseInt(h, 16));
  try {
    return utf8.decode(b);
  } catch {
    return String.fromCharCode(...b); // Latin-1
  }
}

function decodeOne(m: RegExpMatchArray): string | null {
  if (m[1]) return cp(Number(m[1]));
  if (m[2]) return cp(parseInt(m[2], 16));
  if (m[3]) return ENTITIES[m[3]] ?? null;
  if (m[4]) return cp(parseInt(m[4], 16));
  if (m[5]) return String.fromCharCode(parseInt(m[5], 16));
  if (m[6]) return bytesToText(m[6].slice(1).split('%'));
  if (m[7]) {
    const t = bytesToText(m[7].slice(1).split('='));
    // "x=42" is arithmetic, not quoted-printable: only what mail really encodes is decoded
    return /^[@.=\s_,;:+-]+$/.test(t) || /[^\x00-\x7f]/.test(t) ? t : null;
  }
  if (m[8]) return ' ';
  if (m[9]) return '';
  return null;
}

/** The text with its escapes decoded, or null when there is none. */
export function decodeEscapes(text: string): Decoded | null {
  if (!HAS_ESCAPE.test(text)) return null;
  const parts: string[] = [];
  const start: number[] = [];
  const end: number[] = [];
  const escapes: [number, number][] = [];
  let pos = 0;
  const copy = (a: number, b: number) => {
    parts.push(text.slice(a, b));
    for (let i = a; i < b; i++) {
      start.push(i);
      end.push(i + 1);
    }
  };
  for (const m of text.matchAll(ESCAPE)) {
    const a = m.index!;
    const b = a + m[0].length;
    if (m[10] !== undefined) {
      if (!/\p{L}/u.test(m[10])) continue; // "1 2 3 4 5 6": a row of numbers
      copy(pos, a);
      // one space is letter spacing; two or three separate words
      for (let i = a; i < b; ) {
        if (text[i] !== ' ') {
          copy(i, i + 1);
          i++;
          continue;
        }
        let j = i;
        while (text[j] === ' ') j++;
        if (j - i > 1) {
          parts.push(' ');
          start.push(i);
          end.push(j);
        }
        i = j;
      }
      escapes.push([a, b]);
      pos = b;
      continue;
    }
    const d = decodeOne(m);
    if (d === null) continue;
    copy(pos, a);
    parts.push(d);
    for (let i = 0; i < d.length; i++) {
      start.push(a);
      end.push(b);
    }
    escapes.push([a, b]);
    pos = b;
  }
  if (!escapes.length) return null;
  copy(pos, text.length);
  return { text: parts.join(''), start, end, escapes };
}

/** 1 for every character that belongs to an escape, or null when there is none. */
export function escapeMask(text: string): Uint8Array | null {
  const d = decodeEscapes(text);
  if (!d) return null;
  const mask = new Uint8Array(text.length);
  for (const [a, b] of d.escapes) mask.fill(1, a, b);
  return mask;
}

// ---------- encoded blocks ----------
export interface Blob64 {
  start: number;
  end: number;
  /** What it says, or null: it decodes to something that is not text (a picture, an archive, a key). */
  text: string | null;
  /** Long enough to be a file rather than an identifier. */
  opaque: boolean;
}

const MAX_DECODE = 64 * 1024;
export const OPAQUE_MIN = 256;

function readable(b: Uint8Array): string | null {
  if (b.length < 6) return null;
  let t: string | null = null;
  // UTF-16: every second byte is zero
  let even = 0;
  let odd = 0;
  const n = Math.min(b.length, 2000);
  for (let i = 0; i + 1 < n; i += 2) {
    if (!b[i]) even++;
    if (!b[i + 1]) odd++;
  }
  if (odd > n * 0.4) t = new TextDecoder('utf-16le').decode(b);
  else if (even > n * 0.4) t = new TextDecoder('utf-16be').decode(b);
  else
    try {
      // a block cut at MAX_DECODE may end inside a character: streaming mode ignores the tail
      t = new TextDecoder('utf-8', { fatal: true }).decode(b, { stream: true });
    } catch {
      const l = new TextDecoder('windows-1252').decode(b);
      t = /[\x80-\x9f]/.test(l) ? null : l;
      // Latin-1 text has few accents; random bytes are half of them
      if (t && (t.match(/[^\x20-\x7e\s]/g)?.length ?? 0) > t.length * 0.15) t = null;
    }
  if (!t) return null;
  const bad = t.match(/[\x00-\x08\x0e-\x1f\x7f�]/g)?.length ?? 0;
  return bad > t.length * 0.02 ? null : t;
}

function unbase64(s: string): Uint8Array | null {
  const t = s.replace(/[\s=]+/g, '').replace(/-/g, '+').replace(/_/g, '/').slice(0, MAX_DECODE);
  const cut = t.length % 4 === 1 ? t.slice(0, -1) : t;
  try {
    return Uint8Array.from(atob(cut.padEnd(Math.ceil(cut.length / 4) * 4, '=')), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

function unbase32(s: string): Uint8Array {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const out: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const c of s.replace(/=+$/, '').slice(0, MAX_DECODE)) {
    acc = ((acc << 5) | A.indexOf(c)) & 0xfff;
    bits += 5;
    if (bits >= 8) out.push((acc >> (bits -= 8)) & 255);
  }
  return Uint8Array.from(out);
}

export function findBlobs(text: string): Blob64[] {
  const out: Blob64[] = [];
  const add = (start: number, end: number, bytes: Uint8Array | null, opaque = false) => {
    const t = bytes && readable(bytes);
    if (t || opaque) out.push({ start, end, text: t, opaque });
  };
  // base64 / base64url, one block even when wrapped over several lines (email bodies, certificates)
  let a = -1;
  let b = -1;
  let last = 0;
  const flush = () => {
    if (a < 0) return;
    const raw = text.slice(a, b);
    const long = b - a >= OPAQUE_MIN && /[A-Z]/.test(raw) && /[a-z]/.test(raw) && /\d/.test(raw);
    add(a, b, unbase64(raw), long);
    a = -1;
  };
  for (const m of text.matchAll(/(?<![A-Za-z0-9+/_=-])[A-Za-z0-9+/_-]{2,}={0,2}(?![A-Za-z0-9+/_=-])/g)) {
    const s = m.index!;
    const e = s + m[0].length;
    const glued = a >= 0 && last >= 40 && s - b <= 4 && /^[ \t]{0,2}\r?\n[ \t]{0,2}$/.test(text.slice(b, s));
    if (glued) b = e;
    else {
      flush();
      if (m[0].length >= 16) {
        a = s;
        b = e;
      }
    }
    last = m[0].length;
  }
  flush();
  // hex, with or without separators: "6f64…", "6f 64 …", "\x6f\x64", "0x6f,0x64"
  for (const m of text.matchAll(/(?<![0-9A-Za-z])(?:(?:0x|\\x)?[0-9A-Fa-f]{2}[ ,:;-]{0,2}){8,}(?![0-9A-Za-z])/g)) {
    const pairs = m[0].slice(0, MAX_DECODE).replace(/0x|\\x/g, ' ').match(/[0-9A-Fa-f]{2}/g)!;
    const tail = m[0].length - m[0].trimEnd().length;
    add(m.index!, m.index! + m[0].length - tail, Uint8Array.from(pairs, (h) => parseInt(h, 16)));
  }
  for (const m of text.matchAll(/(?<![A-Z2-7=])[A-Z2-7]{16,}={0,6}(?![A-Za-z0-9=])/g)) add(m.index!, m.index! + m[0].length, unbase32(m[0]));
  // character codes: "111 100 105 …", "01101111 01100100 …"
  for (const m of text.matchAll(/(?<!\d)(?:\d{2,3}[ ,;]{1,2}){7,}\d{2,3}(?!\d)/g)) {
    const n = m[0].slice(0, MAX_DECODE).match(/\d+/g)!.map(Number);
    if (n.every((x) => x >= 32 && x < 256)) add(m.index!, m.index! + m[0].length, Uint8Array.from(n));
  }
  for (const m of text.matchAll(/(?<!\d)(?:[01]{8} ?){6,}(?!\d)/g)) {
    const n = m[0].slice(0, MAX_DECODE).match(/[01]{8}/g)!;
    add(m.index!, m.index! + m[0].trimEnd().length, Uint8Array.from(n, (x) => parseInt(x, 2)));
  }
  return out;
}

/** Everything the cloud could read in `text` beyond its plain form (for the gate). */
export function decodedViews(text: string, depth = 2): string[] {
  const out: string[] = [];
  const d = decodeEscapes(text);
  if (d) out.push(d.text);
  if (depth > 0)
    for (const src of d ? [text, d.text] : [text])
      for (const b of findBlobs(src)) if (b.text) out.push(b.text, ...decodedViews(b.text, depth - 1));
  return out;
}
