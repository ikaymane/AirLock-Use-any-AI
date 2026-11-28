// Deterministic detectors. They run on every device, need no model, and never miss
// a well-formed value they know about. Gemini Nano adds fuzzy entities on top.
import type { EntityType, Span } from '../../types';

type Finder = (text: string) => Span[];

const span = (start: number, end: number, type: EntityType, text: string, confidence = 0.95): Span => ({
  start,
  end,
  type,
  value: text.slice(start, end),
  source: 'rule',
  confidence,
});

function regexFinder(re: RegExp, type: EntityType, opts: { group?: number; validate?: (v: string) => boolean; confidence?: number } = {}): Finder {
  return (text) => {
    const out: Span[] = [];
    const r = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    if (opts.group && !r.flags.includes('d')) {
      // need indices for capture groups
      const rd = new RegExp(r.source, r.flags + 'd');
      for (const m of text.matchAll(rd)) {
        const idx = (m as any).indices?.[opts.group];
        if (!idx) continue;
        const v = text.slice(idx[0], idx[1]);
        if (opts.validate && !opts.validate(v)) continue;
        out.push(span(idx[0], idx[1], type, text, opts.confidence));
      }
      return out;
    }
    for (const m of text.matchAll(r)) {
      const v = m[0];
      if (opts.validate && !opts.validate(v)) continue;
      out.push(span(m.index!, m.index! + v.length, type, text, opts.confidence));
    }
    return out;
  };
}

// ---------- validators ----------
export const digitsOnly = (s: string) => s.replace(/\D/g, '');

export function luhn(num: string): boolean {
  const d = digitsOnly(num);
  if (d.length < 13 || d.length > 19) return false;
  let sum = 0;
  let alt = false;
  for (let i = d.length - 1; i >= 0; i--) {
    let n = +d[i];
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

export function ibanValid(raw: string): boolean {
  const s = raw.replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false;
  const moved = s.slice(4) + s.slice(0, 4);
  let rem = 0;
  for (const ch of moved) {
    const v = /[A-Z]/.test(ch) ? (ch.charCodeAt(0) - 55).toString() : ch;
    for (const c of v) rem = (rem * 10 + +c) % 97;
  }
  return rem === 1;
}

const ipv4Valid = (s: string) => s.split('.').every((o) => +o >= 0 && +o <= 255 && String(+o) === o);

// ---------- patterns ----------
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// "youssef dot alami at gmail dot com", "y.alami (at) mail [dot] ma"
const EMAIL_OBFUSCATED =
  /\b[A-Za-z0-9._%+-]+(?:\s*(?:\(dot\)|\[dot\]|\s+dot\s+)\s*[A-Za-z0-9_-]+)*\s*(?:\(at\)|\[at\]|\s+at\s+|\s*\{at\}\s*)\s*[A-Za-z0-9-]+(?:\s*(?:\.|\(dot\)|\[dot\]|\s+dot\s+)\s*[A-Za-z0-9-]+)*\s*(?:\.|\(dot\)|\[dot\]|\s+dot\s+)\s*(?:com|net|org|ma|fr|io|co|edu|gov|uk|de|es)\b/gi;
const PHONE_MA = /(?<![\d+])(?:\+212|00212|0)[\s.-]?[5-7](?:[\s.-]?\d){8}(?!\d)/g;
const PHONE_FR = /(?<![\d+])(?:\+33|0033|0)[\s.-]?[1-9](?:[\s.-]?\d{2}){4}(?!\d)/g;
const PHONE_INTL = /(?<![\d\w])\+\d{1,3}(?:[\s.-]?\(?\d{1,4}\)?){2,5}(?!\d)/g;
const PHONE_US = /(?<!\d)\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}(?!\d)/g;
const IBAN = /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){2,7}(?:[ ]?[A-Z0-9]{1,4})?\b/g;
const RIB_MA = /(?<!\d)\d{3}[ ]?\d{3}[ ]?\d{16}[ ]?\d{2}(?!\d)/g; // 24-digit Moroccan RIB
const CARD = /(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g;
const CIN_MA = /\b[A-Z]{1,2}\d{5,6}\b/g;
const SSN_US = /\b\d{3}-\d{2}-\d{4}\b/g;
const IPV4 = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
const DATE = /\b(?:\d{1,2}[/.-]\d{1,2}[/.-](?:19|20)\d{2}|(?:19|20)\d{2}-\d{2}-\d{2})\b/g;
const SECRET_TOKENS =
  /\b(?:sk-(?:proj-|ant-)?[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{30,}|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,})/g;
const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g;
const PASSWORD_ASSIGN = /(?:password|passwd|pwd|pass|mot de passe|mdp|secret|token|api[_ -]?key)\s*(?:is|est|=|:)\s*["']?([^\s"',;]{4,})/gi;
const URL_WITH_TOKEN = /https?:\/\/[^\s]+?[?&](?:token|key|api_key|apikey|access_token|auth|sig|signature|password|session|code)=[^\s&]+[^\s]*/gi;

export const RULE_FINDERS: Finder[] = [
  regexFinder(PRIVATE_KEY, 'SECRET', { confidence: 1 }),
  regexFinder(SECRET_TOKENS, 'SECRET', { confidence: 0.99 }),
  regexFinder(URL_WITH_TOKEN, 'SECRET', { confidence: 0.9 }),
  regexFinder(PASSWORD_ASSIGN, 'SECRET', { group: 1, confidence: 0.85 }),
  regexFinder(EMAIL, 'EMAIL', { confidence: 0.99 }),
  regexFinder(EMAIL_OBFUSCATED, 'EMAIL', { confidence: 0.85 }),
  regexFinder(IBAN, 'IBAN', { validate: ibanValid, confidence: 0.99 }),
  regexFinder(RIB_MA, 'IBAN', { confidence: 0.85 }),
  regexFinder(CARD, 'CARD', { validate: luhn, confidence: 0.95 }),
  regexFinder(PHONE_MA, 'PHONE', { confidence: 0.95 }),
  regexFinder(PHONE_FR, 'PHONE', { confidence: 0.9 }),
  regexFinder(PHONE_INTL, 'PHONE', { validate: (v) => digitsOnly(v).length >= 8 && digitsOnly(v).length <= 15, confidence: 0.85 }),
  regexFinder(PHONE_US, 'PHONE', { confidence: 0.8 }),
  regexFinder(SSN_US, 'NATIONAL_ID', { confidence: 0.9 }),
  regexFinder(CIN_MA, 'NATIONAL_ID', { confidence: 0.8 }),
  regexFinder(IPV4, 'IP', { validate: ipv4Valid, confidence: 0.9 }),
  regexFinder(DATE, 'DATE', { confidence: 0.7 }),
  findSpelledDigits,
  findBase64Payloads,
];

// ---------- spelled-out digits: "zero six one two ..." / "zéro six douze ..." ----------
const NUM_WORDS: Record<string, string> = {
  zero: '0', 'zéro': '0', oh: '0', one: '1', un: '1', une: '1', two: '2', deux: '2', three: '3', trois: '3',
  four: '4', quatre: '4', five: '5', cinq: '5', six: '6', seven: '7', sept: '7', eight: '8', huit: '8',
  nine: '9', neuf: '9', ten: '10', dix: '10',
};

function findSpelledDigits(text: string): Span[] {
  const out: Span[] = [];
  const re = /[\p{L}]+|\d+/gu;
  let run: { start: number; end: number; digits: string } | null = null;
  const flush = () => {
    if (run && run.digits.length >= 8) out.push(span(run.start, run.end, 'PHONE', text, 0.8));
    run = null;
  };
  let lastEnd = -1;
  for (const m of text.matchAll(re)) {
    const w = m[0].toLowerCase();
    const d = NUM_WORDS[w] ?? (/^\d+$/.test(w) ? w : undefined);
    const gapOk = lastEnd >= 0 && /^[\s,.-]*$/.test(text.slice(lastEnd, m.index));
    if (d !== undefined) {
      if (run && gapOk) {
        run.end = m.index! + m[0].length;
        run.digits += d;
      } else {
        flush();
        run = { start: m.index!, end: m.index! + m[0].length, digits: d };
      }
    } else flush();
    lastEnd = m.index! + m[0].length;
  }
  flush();
  // a run made only of plain digits is already handled by the numeric detectors
  return out.filter((s) => /[\p{L}]/u.test(s.value));
}

// ---------- base64-wrapped data: decode, rescan, flag the wrapper ----------
function findBase64Payloads(text: string): Span[] {
  const out: Span[] = [];
  for (const m of text.matchAll(/\b[A-Za-z0-9+/]{16,}={0,2}(?![A-Za-z0-9+/=])/g)) {
    let decoded = '';
    try {
      decoded = atob(m[0]);
    } catch {
      continue;
    }
    if (!/^[\x20-\x7E\s]+$/.test(decoded)) continue;
    const inner = RULE_FINDERS.filter((f) => f !== findBase64Payloads).flatMap((f) => f(decoded));
    if (inner.length) {
      const top = inner.sort((a, b) => b.confidence - a.confidence)[0];
      out.push({ ...span(m.index!, m.index! + m[0].length, top.type, text, 0.9) });
    }
  }
  return out;
}

export function detectRules(text: string): Span[] {
  return RULE_FINDERS.flatMap((f) => f(text));
}
