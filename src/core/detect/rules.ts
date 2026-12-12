// Deterministic detectors. They run on every device, need no model, and never miss
// a well-formed value they know about. Gemini Nano adds fuzzy entities on top.
//
// Every pattern here must stay LINEAR on adversarial input (a pasted 200k-char blob must not
// freeze the tab): unbounded runs are anchored with a negative lookbehind so a match can only
// start at the beginning of a run, and repetitions are bounded. The red-team suite enforces it.
import type { EntityType, Span } from '../../types';
import { onNormalized } from './normalize';
import { findBlobs } from './decode';
import { detectNames } from './names';
import { detectLocales, type LocaleOptions } from './locales';
import { detectFields } from './fields';
import { detectShapes } from './shapes';
import { detectTables } from './table';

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
  const flags = re.flags.includes('g') ? re.flags : re.flags + 'g';
  return (text) => {
    const out: Span[] = [];
    if (opts.group) {
      const rd = new RegExp(re.source, flags.includes('d') ? flags : flags + 'd');
      for (const m of text.matchAll(rd)) {
        const idx = (m as any).indices?.[opts.group];
        if (!idx) continue;
        const v = text.slice(idx[0], idx[1]);
        if (opts.validate && !opts.validate(v)) continue;
        out.push(span(idx[0], idx[1], type, text, opts.confidence));
      }
      return out;
    }
    for (const m of text.matchAll(new RegExp(re.source, flags))) {
      const v = m[0];
      if (!v || (opts.validate && !opts.validate(v))) continue;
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

/** IBAN, minus a trailing lower-case word: in "MA00 4701 … 0837 pour", "pour" is French, not a 7th group
 *  (and joined to the number it passes mod-97 about once in 97 tries). A lower-case IBAN keeps its groups. */
function findIban(text: string): Span[] {
  const out: Span[] = [];
  for (const m of text.matchAll(IBAN)) {
    const v = /^[A-Z]{2}/.test(m[0]) ? m[0].replace(/(?: [a-z]{1,4})+$/, '') : m[0];
    if (ibanValid(v)) out.push(span(m.index!, m.index! + v.length, 'IBAN', text, 0.99));
  }
  return out;
}

const ipv4Valid =(s: string) => s.split('.').every((o) => +o >= 0 && +o <= 255 && String(+o) === o);

export function ipv6Valid(s: string): boolean {
  if ((s.match(/::/g) ?? []).length > 1) return false;
  const [head, tail] = s.includes('::') ? s.split('::') : [s, null];
  const groups = [...(head ? head.split(':') : []), ...(tail ? tail.split(':') : [])];
  if (!groups.every((g) => /^[0-9a-f]{1,4}$/i.test(g))) return false;
  if (tail === null ? groups.length !== 8 : groups.length > 7 || groups.length < 2) return false;
  return true;
}

/** Shannon entropy in bits per character. Random tokens sit above ~3.5, words below ~3. */
export function entropy(s: string): number {
  const f = new Map<string, number>();
  for (const c of s) f.set(c, (f.get(c) ?? 0) + 1);
  let h = 0;
  for (const n of f.values()) h -= (n / s.length) * Math.log2(n / s.length);
  return h;
}

const looksRandom = (v: string) => v.length >= 16 && entropy(v) >= 3.3 && /[A-Za-z]/.test(v) && /\d/.test(v);
const NOT_A_PASSWORD = new Set(['is', 'est', 'the', 'required', 'expired', 'changed', 'reset', 'here', 'below', 'above', 'null', 'none', 'true', 'false', 'undefined', 'empty', 'hidden', 'redacted', 'xxxx', '****', 'same', 'missing', 'wrong', 'incorrect', 'invalid', 'protected', 'secret', 'password', 'example']);
const passwordValue = (v: string) => !NOT_A_PASSWORD.has(v.toLowerCase()) && !/^REDACTED_SECRET_\d+$/.test(v) && !/^\*+$/.test(v);
const secretValue = (v: string) =>
  passwordValue(v) && !/^\d{1,7}$/.test(v) && (/[\d\W_]/.test(v) || v.length >= 16 || ((v.match(/[A-Z]/g)?.length ?? 0) >= 2 && (v.match(/[a-z]/g)?.length ?? 0) >= 2));

// ---------- patterns ----------
const EMAIL = /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){0,8}\.[A-Za-z]{2,24}(?![A-Za-z])/g;
// "youssef dot alami at gmail dot com", "y.alami (at) mail [dot] ma", "youssef AT acme DOT ma"
const DOT = String.raw`(?:\s*\(dot\)\s*|\s*\[dot\]\s*|\s*\{dot\}\s*|\s+dot\s+)`;
const AT = String.raw`(?:\s*\(at\)\s*|\s*\[at\]\s*|\s*\{at\}\s*|\s+at\s+)`;
const EMAIL_OBFUSCATED = new RegExp(
  String.raw`(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]{1,64}(?:${DOT}[A-Za-z0-9_-]{1,64}){0,4}${AT}[A-Za-z0-9-]{1,63}(?:(?:\.|${DOT})[A-Za-z0-9-]{1,63}){0,4}(?:\.|${DOT})(?:com|net|org|ma|fr|io|co|edu|gov|uk|de|es|be|ch|ca|us|info|biz)\b`,
  'gi',
);
const PHONE_MA = /(?<![\d+])(?:\+212|00212|0)[\s.-]?[5-7](?:[\s.-]?\d){8}(?!\d)/g;
const PHONE_FR = /(?<![\d+])(?:\+33|0033|0)[\s.-]?[1-9](?:[\s.-]?\d{2}){4}(?!\d)/g;
const PHONE_INTL = /(?<![\d\w])\+\d{1,3}(?:[\s.-]?\(?\d{1,4}\)?){2,5}(?!\d)/g;
const PHONE_US = /(?<!\d)\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}(?!\d)/g;
// national trunk-prefix numbers: UK 07700 900123, DE 030 12345678, ES/IT/NL 0xx ...
// (a , or . only blocks when it is a decimal separator: "0123,45" no, "07700 900123, Berlin" yes)
const PHONE_NATIONAL = /(?<![\d+/]|\d[.,])0\d{2,4}[\s.-]?\d{3,4}[\s.-]?\d{3,4}(?![\d/]|[.,]\d)/g;
// 9-digit mobiles written 3-3-3 without a trunk prefix (ES 612 345 678, PT, PL ...)
const PHONE_333 = /(?<![\d+/]|\d[.,])[6-9]\d{2}([ .-])\d{3}\1\d{3}(?![\d/]|[.,]\d)/g;
const IBAN = /(?<![A-Za-z0-9])[A-Za-z]{2}\d{2}(?:[ ]?[A-Za-z0-9]{4}){2,7}(?:[ ]?[A-Za-z0-9]{1,4})?(?![A-Za-z0-9])/g;
const RIB_MA = /(?<!\d)\d{3}[ ]?\d{3}[ ]?\d{16}[ ]?\d{2}(?!\d)/g; // 24-digit Moroccan RIB
const CARD = /(?<!\d)(?:\d[ \-./\n]?){12,18}\d(?!\d)/g;
const CIN_MA = /(?<![A-Za-z0-9])[A-Za-z]{1,2}\d{5,6}(?![A-Za-z0-9])/g;
const SSN_US = /\b\d{3}-\d{2}-\d{4}\b/g;
const IPV4 = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
const IPV6 = /(?<![\w:.])(?:[0-9A-Fa-f]{0,4}:){2,7}[0-9A-Fa-f]{0,4}(?![\w:])/g;
const DATE = /\b(?:\d{1,2}[/.-]\d{1,2}[/.-](?:19|20)\d{2}|(?:19|20)\d{2}-\d{2}-\d{2})\b/g;
const SECRET_TOKENS = new RegExp(
  [
    String.raw`sk-(?:proj-|ant-|svcacct-)?[A-Za-z0-9_-]{16,}`, // OpenAI / Anthropic
    String.raw`[rs]k_(?:live|test)_[A-Za-z0-9]{16,}`, // Stripe
    String.raw`AIza[0-9A-Za-z_-]{30,}`, // Google API key
    String.raw`ya29\.[0-9A-Za-z_-]{20,}`, // Google OAuth access token
    String.raw`GOCSPX-[A-Za-z0-9_-]{20,}`, // Google OAuth client secret
    String.raw`gh[pousr]_[A-Za-z0-9]{30,}`, // GitHub
    String.raw`github_pat_[A-Za-z0-9_]{30,}`,
    String.raw`glpat-[A-Za-z0-9_-]{20,}`, // GitLab
    String.raw`(?:AKIA|ASIA)[0-9A-Z]{16}`, // AWS access key id
    String.raw`xox[abposr]-[A-Za-z0-9-]{10,}`, // Slack
    String.raw`xapp-[A-Za-z0-9-]{20,}`,
    String.raw`SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}`, // SendGrid
    String.raw`npm_[A-Za-z0-9]{36}`,
    String.raw`hf_[A-Za-z0-9]{30,}`, // Hugging Face
    String.raw`r8_[A-Za-z0-9]{30,}`, // Replicate
    String.raw`eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}`, // JWT
  ].map((p) => `(?<![A-Za-z0-9_-])${p}`).join('|'),
  'g',
);
const WEBHOOKS =
  /https:\/\/(?:hooks\.slack\.com\/(?:services|workflows|triggers)\/[A-Za-z0-9/_-]{8,}|(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]{20,}|[a-z0-9-]+\.webhook\.office\.com\/[^\s"'<>]{10,})/g;
const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g;
// password-ish key, optionally quoted (JSON/YAML/env), then = : -> => := is est
const SEP = String.raw`["'\x60]?\s*(?:=>|->|:=|=|:|\bis\b|\best\b)\s*["'\x60]?`;
const PASSWORD_ASSIGN = new RegExp(
  String.raw`(?<![\p{L}\p{N}_-])(?:[\w-]{0,40}(?:password|passwd|passphrase)[\w-]{0,40}|mot de passe)${SEP}([^\s"'\x60,;}]{4,128})`,
  'giu',
);
// short aliases are also everyday words ("pass: build ok"), so they need a password-shaped value
const PASSWORD_ALIAS = new RegExp(String.raw`(?<![\p{L}\p{N}_-])(?:pwd|pw|pass|mdp)${SEP}([^\s"'\x60,;}]{4,128})`, 'giu');
const KEY_ASSIGN = new RegExp(
  String.raw`(?<![\p{L}\p{N}_-])[\w-]{0,40}(?:secret|tokens?|api[_-]?key|apikey|access[_-]?key|private[_-]?key|credentials?|auth[_-]?token|authorization|[_-]key)(?:[_-]?(?:id|value))?${SEP}([^\s"'\x60,;}]{6,256})`,
  'giu',
);
const URL_CREDENTIALS = /(?<![A-Za-z0-9+.-])[a-z][a-z0-9+.-]{1,20}:\/\/[^\s/:@]{1,64}:([^\s/@]{3,128})@/gi;
const BEARER = /\b(?:Bearer|Basic)\s+([A-Za-z0-9._~+/-]{16,}=*)/g;
const CREDS_PAIR = /\b(?:creds?|credentials?|login)\b[^\n]{0,20}?(?:\s(?:are|is)\b|[:=])\s*[^\s/|]{1,64}\s*[/|]\s*([^\s"',;]{4,128})/gi;
// random-looking string within 40 chars after a secret-ish word: "twilio auth token 9f8e7d..."
const NEAR_KEYWORD = /\b(?:token|key|secret|auth|sid|credential|password|signature)\b[^\n]{0,40}?(?<![A-Za-z0-9_+/=-])([A-Za-z0-9_+/=-]{16,256})(?![A-Za-z0-9_+/=-])/gi;
// a secret word, then the value in quotes with no "=" or ":" between, as people write in chat:
// my key "@21-21…", this is a password "99999", the wifi password for the office 'Xk!9…'
const QUOTED_SECRET = new RegExp(
  String.raw`(?<![\p{L}\p{N}_-])(password|passwd|passphrase|passcode|pwd|mot de passe|mdp|pin|key|api[ _-]?key|token|secret)((?:\s+\p{L}{1,15}){0,3})\s*["'\x60“‘«]\s?([^\s"'\x60”’»]{4,128})\s?["'\x60”’»]`,
  'giud',
);
const PASSWORD_WORD = /^(?:password|passwd|passphrase|passcode|pwd|mot de passe|mdp|pin)$/i;
const FILE_OR_LINK = /^(?:https?:|www\.)|\.(?:json|ya?ml|toml|txt|csv|md|js|ts|py|html?|pdf|docx?|xlsx?|png|jpe?g|env|ini|cfg)$/i;

/** A password word right before the quotes vouches for any value; words in between, or a generic
 *  "key"/"token", need the value to look made up: "the key "name"" is a JSON field, not a secret. */
function findQuotedSecrets(text: string): Span[] {
  const out: Span[] = [];
  for (const m of text.matchAll(QUOTED_SECRET)) {
    const [, word, gap, v] = m;
    const idx = (m as any).indices?.[3];
    if (!idx || !passwordValue(v) || FILE_OR_LINK.test(v)) continue;
    const ok = PASSWORD_WORD.test(word) ? !gap.trim() || /[\d\W_]/.test(v) : v.length >= 6 && /\d/.test(v) && !/^\d{1,5}$/.test(v);
    if (ok) out.push(span(idx[0], idx[1], 'SECRET', text, 0.8));
  }
  return out;
}
const URL_WITH_TOKEN = /https?:\/\/[^\s?]{1,2048}[?&](?:token|key|api_key|apikey|access_token|auth|sig|signature|password|session|code)=[^\s&]+[^\s]*/gi;

const RAW_FINDERS: Finder[] = [
  regexFinder(PRIVATE_KEY, 'SECRET', { confidence: 1 }),
  regexFinder(SECRET_TOKENS, 'SECRET', { confidence: 0.99 }),
  regexFinder(WEBHOOKS, 'SECRET', { confidence: 0.99 }),
  regexFinder(URL_WITH_TOKEN, 'SECRET', { confidence: 0.9 }),
  regexFinder(URL_CREDENTIALS, 'SECRET', { group: 1, confidence: 0.95 }),
  regexFinder(BEARER, 'SECRET', { group: 1, confidence: 0.95 }),
  regexFinder(PASSWORD_ASSIGN, 'SECRET', { group: 1, validate: passwordValue, confidence: 0.85 }),
  regexFinder(PASSWORD_ALIAS, 'SECRET', { group: 1, validate: secretValue, confidence: 0.8 }),
  regexFinder(KEY_ASSIGN, 'SECRET', { group: 1, validate: secretValue, confidence: 0.85 }),
  regexFinder(CREDS_PAIR, 'SECRET', { group: 1, validate: passwordValue, confidence: 0.8 }),
  regexFinder(NEAR_KEYWORD, 'SECRET', { group: 1, validate: looksRandom, confidence: 0.75 }),
  findQuotedSecrets,
  regexFinder(EMAIL,'EMAIL', { confidence: 0.99 }),
  regexFinder(EMAIL_OBFUSCATED, 'EMAIL', { confidence: 0.85 }),
  findIban,
  regexFinder(RIB_MA, 'IBAN', { confidence: 0.85 }),
  regexFinder(CARD, 'CARD', { validate: luhn, confidence: 0.95 }),
  regexFinder(PHONE_MA, 'PHONE', { confidence: 0.95 }),
  regexFinder(PHONE_FR, 'PHONE', { confidence: 0.9 }),
  regexFinder(PHONE_INTL, 'PHONE', { validate: (v) => digitsOnly(v).length >= 8 && digitsOnly(v).length <= 15, confidence: 0.85 }),
  regexFinder(PHONE_US, 'PHONE', { confidence: 0.8 }),
  regexFinder(PHONE_NATIONAL, 'PHONE', { validate: (v) => digitsOnly(v).length >= 10 && digitsOnly(v).length <= 12, confidence: 0.75 }),
  regexFinder(PHONE_333, 'PHONE', { confidence: 0.7 }),
  regexFinder(SSN_US, 'NATIONAL_ID', { confidence: 0.9 }),
  regexFinder(CIN_MA, 'NATIONAL_ID', { confidence: 0.8 }),
  regexFinder(IPV4, 'IP', { validate: ipv4Valid, confidence: 0.9 }),
  regexFinder(IPV6, 'IP', { validate: ipv6Valid, confidence: 0.85 }),
  regexFinder(DATE, 'DATE', { confidence: 0.7 }),
  findSpelledDigits,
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

// ---------- encoded blocks (base64, hex, character codes…): decode, rescan, flag the wrapper ----------
/** A block that says something sensitive, or a long one nothing here can read (a file, a key), never leaves. */
function findEncoded(text: string, locale: LocaleOptions, depth: number): Span[] {
  const out: Span[] = [];
  // a short block that is just an email stays an email; any other is a secret as a whole
  const says = (t: string): EntityType | null => {
    const hits = detectAll(t, locale, depth + 1).filter((x) => x.type !== 'DATE' && x.type !== 'MONEY');
    if (!hits.length) return detectNames(t).some((x) => x.confidence >= 0.65) ? 'SECRET' : null;
    return t.length <= 64 && hits.every((x) => x.type === 'EMAIL') ? 'EMAIL' : 'SECRET';
  };
  for (const b of findBlobs(text)) {
    const type = b.text ? says(b.text) : b.opaque ? 'SECRET' : null;
    if (type) out.push(span(b.start, b.end, type, text, 0.9));
  }
  // base64 split into pieces ("Y29udGFjdDogZm F0aW1hQGNvcnAubWE="): rejoin up to 8 fragments
  for (const m of text.matchAll(/(?<![A-Za-z0-9+/=])(?:[A-Za-z0-9+/]{4,}\s{1,3}){1,7}[A-Za-z0-9+/]{2,}={0,2}(?![A-Za-z0-9+/=])/g)) {
    const joined = m[0].replace(/\s+/g, '');
    if (joined.length < 16 || joined.length % 4 === 1 || !/\d|[+/=]/.test(joined)) continue;
    const t = findBlobs(joined).find((b) => b.start === 0 && b.end === joined.length)?.text;
    if (t && /^[\x20-\x7E\s]+$/.test(t) && says(t) && !out.some((o) => o.start <= m.index! && o.end >= m.index! + m[0].length)) out.push(span(m.index!, m.index! + m[0].length, 'SECRET', text, 0.85));
  }
  return out;
}

const MAX_NESTING = 2; // base64 of base64

function detectAll(text: string, locale: LocaleOptions, depth: number): Span[] {
  return onNormalized(text, (t) => [
    ...RAW_FINDERS.flatMap((f) => f(t)),
    ...detectLocales(t, locale),
    ...detectFields(t, locale),
    ...detectShapes(t),
    ...detectTables(t, locale),
    ...(depth <= MAX_NESTING ? findEncoded(t, locale, depth) : []),
  ]);
}

/** All rule detectors (ours + the locale packs), run on what the text says: normalized, escapes and blocks decoded. */
export function detectRules(text: string, locale: LocaleOptions = {}): Span[] {
  return detectAll(text, locale, 0);
}
