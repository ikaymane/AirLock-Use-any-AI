// Detection-time normalization. Attackers hide data from regexes with characters a human
// never sees or reads past: zero-width joiners, soft hyphens, Unicode "Tags" (ASCII smuggling),
// bidi overrides, full-width digits, Arabic-Indic digits and Cyrillic/Greek look-alikes.
// Detectors run on a normalized copy; every match is mapped back to the ORIGINAL offsets, so
// sealing replaces exactly what the user typed (invisible characters included).
import type { Span } from '../../types';
import { decodeEscapes } from './decode';

/** Characters with no visible glyph that can be slipped inside a value. */
export const INVISIBLE =
  /[­͏؜ᅟᅠ឴឵᠋-᠏​-‏‪-‮⁠-⁯ㅤ︀-️﻿ﾠ]|[\u{E0000}-\u{E007F}]|[\u{E0100}-\u{E01EF}]/u;
const INVISIBLE_G = new RegExp(INVISIBLE.source, 'gu');

// Script look-alikes that render like Latin letters (the common phishing/evasion set).
const CONFUSABLE: Record<string, string> = {
  а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', і: 'i', ј: 'j', ԁ: 'd', ѕ: 's', ӏ: 'l', һ: 'h', ԛ: 'q', ԝ: 'w', ɡ: 'g',
  А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T', Х: 'X', У: 'Y', І: 'I', Ј: 'J', Ѕ: 'S',
  ο: 'o', α: 'a', ν: 'v', ρ: 'p', τ: 't', υ: 'u', ι: 'i', κ: 'k', Α: 'A', Β: 'B', Ε: 'E', Ζ: 'Z', Η: 'H', Ι: 'I', Κ: 'K',
  Μ: 'M', Ν: 'N', Ο: 'O', Ρ: 'P', Τ: 'T', Υ: 'Y', Χ: 'X',
};

function normChar(ch: string): string {
  if (INVISIBLE.test(ch)) return '';
  const cp = ch.codePointAt(0)!;
  if (cp >= 0x0660 && cp <= 0x0669) return String(cp - 0x0660); // Arabic-Indic digits
  if (cp >= 0x06f0 && cp <= 0x06f9) return String(cp - 0x06f0); // Extended (Persian) digits
  if (cp >= 0x0966 && cp <= 0x096f) return String(cp - 0x0966); // Devanagari digits
  const c = CONFUSABLE[ch];
  if (c) return c;
  if (cp < 0x80) return ch;
  return ch.normalize('NFKC'); // full-width digits/letters, ligatures, compatibility forms
}

export interface Normalized {
  text: string;
  /** start[i] / end[i] = original offsets covered by normalized char i */
  start: number[];
  end: number[];
}

export function normalize(text: string): Normalized {
  let out = '';
  const start: number[] = [];
  const end: number[] = [];
  let i = 0;
  for (const ch of text) {
    const n = normChar(ch);
    for (let k = 0; k < n.length; k++) {
      start.push(i);
      end.push(i + ch.length);
    }
    out += n;
    i += ch.length;
  }
  return { text: out, start, end };
}

/** Cheap path: true when normalization would change nothing. */
const needsNormalizing = (text: string) => /[^\x00-\x7F]/.test(text);

/** Normalized form of a single value (for vault keys and fake generation). */
export function normalizeString(s: string): string {
  return needsNormalizing(s) ? normalize(s).text : s;
}

/**
 * Run a detector on what the text says: normalized, and (second pass) with its escapes decoded
 * ("odile&#64;x.fr", "odile\\u0040x.fr"). Spans come back in the original's offsets.
 */
export function onNormalized(text: string, detector: (t: string) => Span[]): Span[] {
  const plain = onPlain(text, detector);
  const d = decodeEscapes(text);
  if (!d || d.text === text) return plain;
  for (const s of onPlain(d.text, detector)) {
    if (s.end <= s.start || s.start >= d.start.length) continue;
    const start = d.start[s.start];
    const end = d.end[Math.min(s.end, d.end.length) - 1];
    plain.push({ ...s, start, end, value: text.slice(start, end) });
  }
  return plain;
}

function onPlain(text: string, detector: (t: string) => Span[]): Span[] {
  if (!needsNormalizing(text)) return detector(text);
  const n = normalize(text);
  if (n.text === text) return detector(text);
  const out: Span[] = [];
  for (const s of detector(n.text)) {
    if (s.end <= s.start || s.start >= n.start.length) continue;
    const start = n.start[s.start];
    const end = n.end[Math.min(s.end, n.end.length) - 1];
    out.push({ ...s, start, end, value: text.slice(start, end) });
  }
  return out;
}

export function stripInvisible(s: string): string {
  return s.replace(INVISIBLE_G, '');
}

// A family or a red heart is written with a joiner or a variation selector: kept only where an emoji needs them
const EMOJI = String.raw`\p{Extended_Pictographic}(?:\uFE0F|[\u{1F3FB}-\u{1F3FF}])?`;
const EMOJI_SEQ = new RegExp(String.raw`${EMOJI}(?:\u200D${EMOJI}){0,8}|[0-9#*]\uFE0F\u20E3`, 'gu');
const HAS_JOINER = /[\u200D\uFE0F]/;

/** An answer without its invisible characters, except the joiners inside an emoji. */
export function cleanAnswer(s: string): string {
  if (!HAS_JOINER.test(s)) return stripInvisible(s);
  let out = '';
  let pos = 0;
  for (const m of s.matchAll(EMOJI_SEQ)) {
    out += stripInvisible(s.slice(pos, m.index!)) + m[0];
    pos = m.index! + m[0].length;
  }
  return out + stripInvisible(s.slice(pos));
}

/** Decode ASCII smuggled through the Unicode Tags block (U+E0020..U+E007E). */
export function decodeTags(s: string): string {
  let out = '';
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    if (cp >= 0xe0020 && cp <= 0xe007e) out += String.fromCharCode(cp - 0xe0000);
  }
  return out;
}

/** Invisible characters that cleanAnswer removes. */
export function countInvisible(s: string): number {
  return (s.match(INVISIBLE_G) ?? []).length - (cleanAnswer(s).match(INVISIBLE_G) ?? []).length;
}

/**
 * Characters nobody sees but the model reads: Unicode "tags" (ASCII smuggling), bidi overrides, zero-width
 * and filler characters. They carry hidden instructions, never content. Joiners used by emoji and by Arabic,
 * Persian or Indic scripts stay, one at a time.
 */
export const stripHidden = (s: string): string =>
  s
    .replace(/[\u{E0000}-\u{E01EF}\u00AD\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B\u200E\u200F\u202A-\u202E\u2060-\u206F\u3164\uFEFF\uFFA0\uFFF9-\uFFFB]/gu, '')
    .replace(/([\u200C\u200D\uFE00-\uFE0F])[\u200C\u200D\uFE00-\uFE0F]+/g, '$1');
