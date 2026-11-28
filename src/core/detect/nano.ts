// Gemini Nano entity extraction, through Firebase AI Logic in ONLY_ON_DEVICE mode.
// Raw text only ever goes to this on-device model. If Nano is missing, slow or
// still downloading, we return [] and the rules tier carries on. Never the cloud.
import type { EntityType, Span } from '../../types';
import { localGenerate } from '../../ai/models';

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

/** Nano's list -> spans in the chunk. */
export function nanoSpans(chunk: string, entities: NanoEntity[], opts: { ignore?: string[]; offset?: number } = {}): Span[] {
  const off = opts.offset ?? 0;
  const out: Span[] = [];
  for (const e of entities) {
    const t = String(e?.text ?? '').trim();
    if (t.length < 2 || opts.ignore?.some((i) => i.toLowerCase() === t.toLowerCase())) continue;
    // a type outside the schema (Nano does not always follow it) is treated as an organisation
    const type = (NANO_TYPES.includes(e.type) ? e.type : 'ORG') as EntityType;
    for (const pos of findAll(chunk, t)) out.push({ start: off + pos, end: off + pos + t.length, type, value: chunk.slice(pos, pos + t.length), source: 'nano', confidence: 0.75 });
  }
  return out;
}

export async function detectNano(text: string, opts: { ignore?: string[]; timeoutMs?: number } = {}): Promise<Span[] | null> {
  const ignore = opts.ignore ?? [];
  const out: Span[] = [];
  if (Date.now() < pausedUntil) return null;
  try {
    for (let off = 0; off < text.length; off += CHUNK) {
      const chunk = text.slice(off, off + CHUNK);
      const found = await askNano(chunk, { ignore, timeoutMs: opts.timeoutMs });
      out.push(...nanoSpans(chunk, found, { ignore, offset: off }));
    }
    timeoutsInARow = 0;
    return out;
  } catch (err) {
    const msg = (err as Error).message;
    if (/timed out/i.test(msg) && ++timeoutsInARow >= 2) {
      pausedUntil = Date.now() + PAUSE_MS;
      timeoutsInARow = 0;
      console.info('[airlock] Gemini Nano is busy: rules tier only for the next minute');
    }
    console.info('[airlock] Nano tier unavailable, rules tier only:', msg);
    return null;
  }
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
