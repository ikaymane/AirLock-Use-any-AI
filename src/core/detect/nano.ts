// Gemini Nano entity extraction, through Firebase AI Logic in ONLY_ON_DEVICE mode.
// Raw text only ever goes to this on-device model. If Nano is missing, slow or
// still downloading, we return [] and the rules tier carries on. Never the cloud.
import type { EntityType, Span } from '../../types';
import { localGenerate } from '../../ai/models';
import { isStopWord } from './names';

const SCHEMA = {
  type: 'object',
  properties: {
    // bounded on purpose: constrained decoding enforces these, so one prompt can never generate an
    // endless list (a runaway prompt kept running after our timeout and blocked Nano for minutes)
    entities: {
      type: 'array',
      maxItems: 40,
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['PERSON', 'ORG', 'ADDRESS', 'NATIONAL_ID', 'EMAIL', 'PHONE', 'IBAN', 'SECRET', 'OTHER'] },
          text: { type: 'string', maxLength: 120 },
        },
        required: ['type', 'text'],
      },
    },
  },
  required: ['entities'],
};

const PROMPT = (chunk: string, ignore: string[]) => `You are a data-protection scanner running on the user's device.
List every piece of personal or confidential information in the TEXT: people's names (any language or script, including Arabic and Darija), companies/clients, street addresses, ID numbers, emails, phone numbers, bank accounts, passwords or keys.
Copy each item EXACTLY as written in the text. Do not invent items. Return an empty list if there is nothing.
${ignore.length ? `Ignore these placeholder values: ${ignore.slice(0, 60).join(', ')}\n` : ''}
TEXT:
"""
${chunk}
"""`;

const NANO_TYPES = ['PERSON', 'ORG', 'ADDRESS', 'NATIONAL_ID', 'EMAIL', 'PHONE', 'IBAN', 'SECRET'];
const CHUNK = 4000; // characters; Nano's context is ~9k tokens

// Circuit breaker: a timed-out prompt keeps running inside the browser (the SDK cannot cancel it), so
// the next ones queue behind it. After two timeouts in a row Nano is skipped for a minute: each
// message then gets the rules tier at once instead of waiting 8 s for nothing.
let timeoutsInARow = 0;
let pausedUntil = 0;
const PAUSE_MS = 60_000;

type NanoEntity = { type: string; text: string };

/** One prompt on one chunk: what Nano lists, before it is placed in the text. */
export async function askNano(chunk: string, opts: { ignore?: string[]; timeoutMs?: number } = {}): Promise<NanoEntity[]> {
  return parseEntities(await localGenerate(PROMPT(chunk, opts.ignore ?? []), SCHEMA, opts.timeoutMs ?? 8000)).entities ?? [];
}

/** The type to seal with, or null for an item that says nothing about anyone. */
function typeOf(type: string, t: string): EntityType | null {
  // a type outside the schema (Nano does not always follow it) is treated as an organisation
  const known = (NANO_TYPES.includes(type) ? type : 'ORG') as EntityType;
  if (known !== 'ORG' || /\p{L}/u.test(t)) return known;
  // an "organisation" without a letter is a number: a quantity or a year says nothing, a longer one is an ID
  const digits = t.replace(/\P{Nd}/gu, '');
  return digits.length < 4 || /^(?:19|20)\d\d$/.test(digits) ? null : 'ID';
}

const PLACEHOLDER_WORDS = new Set(
  'redacted|masked|hidden|removed|anonymized|anonymised|anonymous|withheld|unknown|n/a|none|null|undefined|caviardé|masqué|anonyme|anonymisé|inconnu|inconnue|supprimé'.split('|'),
);

/** "[Redacted]", "N/A", "XXXX", "____": already hidden, there is nothing to protect. */
function isPlaceholder(t: string): boolean {
  if (t.length > 40) return false;
  const bare = t.replace(/[[\](){}<>"'*_.:]/g, '').trim().toLowerCase();
  return !bare || /^(?:x{2,}|[\s\-–—•#█]+)$/.test(bare) || PLACEHOLDER_WORDS.has(bare);
}

const FUNCTION_WORDS = new Set(
  'the a an he she it we you they i me him her us them his its our your their this that le la les un une il elle on nous vous ils elles ce cet cette ces lui leur je tu moi toi'.split(' '),
);
const TITLE_BEFORE = /(?:^|[^\p{L}])(?:Mr|Mrs|Ms|Miss|Dr|Prof|M|Mme|Mlle|Me|Monsieur|Madame|Sir|Si|Sidi|Lalla)\.?\s$/iu;

/** Only articles, pronouns and form words ("Le", "Policy Summary"): not a name of anyone. */
function onlyGenericWords(t: string): boolean {
  if (t.length > 60 || /\p{N}/u.test(t)) return false;
  const words = t.match(/\p{L}[\p{L}'’-]*/gu) ?? [];
  return words.length > 0 && words.every((w) => FUNCTION_WORDS.has(w.toLowerCase()) || isStopWord(w));
}

const GRAMMAR_WORDS = new Set([
  ...FUNCTION_WORDS,
  ...'my your is are was do does did can could should would what who how why when where which est sont mon ma mes ton ta tes son sa ses quel quelle quels quelles qui que quoi comment pourquoi moi'.split(' '),
]);
const SENTENCE_START = /(?:^|[.!?:…\n])["'«“(\s]{0,3}$/u;

/**
 * Nano sometimes returns the request itself as "OTHER" ("Traduis ce texte en anglais"): sealed as a
 * company, the AI would receive a fake company instead of the question. Deliberately narrow: no digit,
 * no symbol, no capital after the first letter (so no name in it), Latin script, at least one grammar
 * word. Typed items (PERSON, SECRET, ADDRESS…) never reach this, an "ORG" only when it is long.
 */
function isPlainSentence(type: EntityType, nanoType: string, t: string): boolean {
  if (type !== 'ORG' || t.length > 400) return false;
  if (!/^\p{Script=Latin}[\p{Script=Latin}\s'’,;.!?…-]*$/u.test(t) || /\p{Lu}/u.test(t.slice(1))) return false;
  const words = t.toLowerCase().match(/\p{L}+/gu) ?? [];
  return words.length >= (nanoType === 'ORG' ? 5 : 3) && words.some((w) => GRAMMAR_WORDS.has(w));
}

/** Nano's list -> spans in the chunk. */
export function nanoSpans(chunk: string, entities: NanoEntity[], opts: { ignore?: string[]; offset?: number } = {}): Span[] {
  const off = opts.offset ?? 0;
  const out: Span[] = [];
  for (const e of entities) {
    const t = String(e?.text ?? '').trim();
    if (t.length < 2 || opts.ignore?.some((i) => i.toLowerCase() === t.toLowerCase())) continue;
    const type = typeOf(e.type, t);
    if (!type || isPlaceholder(t)) continue;
    // "http://host": only the host is swapped, so what leaves is still a link (and restore treats it as one)
    const skip = type === 'ORG' ? (/^[a-z][a-z0-9+.-]{0,15}:\/\//i.exec(t)?.[0].length ?? 0) : 0;
    if (t.length - skip < 2) continue;
    const generic = (type === 'PERSON' || type === 'ORG') && onlyGenericWords(t);
    const sentence = isPlainSentence(type, e.type, t);
    for (const pos of findAll(chunk, t)) {
      if (sentence && SENTENCE_START.test(chunk.slice(Math.max(0, pos - 4), pos))) continue;
      // "Le", "He" and "An" are surnames too: after a title they are kept
      if (generic && !TITLE_BEFORE.test(chunk.slice(Math.max(0, pos - 14), pos))) continue;
      const a = pos + skip;
      const b = pos + t.length;
      out.push({ start: off + a, end: off + b, type, value: chunk.slice(a, b), source: 'nano', confidence: 0.75 });
    }
  }
  return out;
}

/** Cut at a line end or a space, so a name is never split between two prompts. */
export function nanoChunks(text: string): { off: number; chunk: string }[] {
  const out: { off: number; chunk: string }[] = [];
  for (let off = 0; off < text.length; ) {
    let end = Math.min(text.length, off + CHUNK);
    if (end < text.length) {
      const line = text.lastIndexOf('\n', end);
      const space = text.lastIndexOf(' ', end);
      if (line > off + CHUNK / 2) end = line + 1;
      else if (space > off + CHUNK / 2) end = space + 1;
    }
    out.push({ off, chunk: text.slice(off, end) });
    off = end;
  }
  return out;
}

const BUDGET_MS = 60_000; // all the prompts for one text (a long attached document)

/**
 * What Nano found, or null when it read nothing. `complete` is false when only a part was read (one
 * prompt failed, or a long document ran out of time): what it did find still counts, but the caller
 * must not say the whole text had Nano's reading.
 */
export async function detectNano(text: string, opts: { ignore?: string[]; timeoutMs?: number } = {}): Promise<{ spans: Span[]; complete: boolean } | null> {
  const ignore = opts.ignore ?? [];
  const spans: Span[] = [];
  if (Date.now() < pausedUntil) return null;
  const until = Date.now() + BUDGET_MS;
  let read = 0;
  const chunks = nanoChunks(text);
  for (const { off, chunk } of chunks) {
    if (Date.now() > until) break;
    try {
      const found = await askNano(chunk, { ignore, timeoutMs: opts.timeoutMs });
      for (const s of nanoSpans(chunk, found, { ignore, offset: off })) spans.push(s);
      timeoutsInARow = 0;
      read++;
    } catch (err) {
      const msg = (err as Error).message;
      console.info('[airlock] Nano did not read a part, rules tier only there:', msg);
      if (!/timed out/i.test(msg)) {
        if (!read) break; // not available at all: do not try the rest
      } else if (++timeoutsInARow >= 2) {
        pausedUntil = Date.now() + PAUSE_MS;
        timeoutsInARow = 0;
        console.info('[airlock] Gemini Nano is busy: rules tier only for the next minute');
        break;
      }
    }
  }
  return read ? { spans, complete: read === chunks.length } : null;
}

/** Nano's JSON, even wrapped in a ```json fence or a sentence; anything unreadable throws (rules tier carries on). */
export function parseEntities(raw: string): { entities?: { type: string; text: string }[] } {
  const a = raw.indexOf('{');
  const b = raw.lastIndexOf('}');
  if (a === -1 || b < a) throw new Error(`Nano did not return JSON: ${raw.slice(0, 40)}`);
  const parsed = JSON.parse(raw.slice(a, b + 1));
  if (!parsed || typeof parsed !== 'object' || (parsed.entities !== undefined && !Array.isArray(parsed.entities))) throw new Error('Nano returned an unexpected shape');
  return parsed;
}

const LATIN = /[\p{Script=Latin}]/u;
const LOWER = /\p{Ll}/u;
const UPPER = /\p{Lu}/u;

/**
 * Does the match at [a, b) start and end where a word does? "Al" inside "also" is not the person Al
 * (widening to whole words would then seal "also"). A join such as "AnaRuiz", "ana_ruiz" or "ana99" counts as
 * an edge, and so does any other script: Arabic writes "and" and "to" glued to the name.
 */
function wholeWord(hay: string, a: number, b: number): boolean {
  const edge = (l: string, r: string) =>
    !l || !r || !LATIN.test(l) || !LATIN.test(r) || (LOWER.test(l) && UPPER.test(r));
  return edge(hay[a - 1] ?? '', hay[a]) && edge(hay[b - 1], hay[b] ?? '');
}

/** Every occurrence; those inside a longer word only when Nano's item never stands on its own. */
function findAll(hay: string, needle: string): number[] {
  const res: number[] = [];
  const h = hay.toLowerCase();
  const n = needle.toLowerCase();
  // a character whose lower case is longer ("İ") would shift every position after it
  if (h.length !== hay.length || n.length !== needle.length) {
    for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + 1)) res.push(i);
  } else for (let i = h.indexOf(n); i !== -1; i = h.indexOf(n, i + 1)) res.push(i);
  const whole = res.filter((i) => wholeWord(hay, i, i + needle.length));
  return whole.length ? whole : res;
}
