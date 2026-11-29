import type { DetectionTier, EntityType, Span } from '../../types';
import { detectRules } from './rules';
import { detectNames, isFirstName } from './names';
import { detectPolicy, localeOptions, type PolicyPack } from './policy';
import { detectNano } from './nano';
import { escapeMask } from './decode';

// ORG before PERSON: an organisation span ends in a legal/sector suffix ("Lakeside Family Clinic"),
// so when the capitalised-words name heuristic claims the exact same span, the suffix is the better signal
const PRIORITY: EntityType[] = ['SECRET', 'POLICY', 'IBAN', 'CARD', 'EMAIL', 'NATIONAL_ID', 'PHONE', 'IP', 'ID', 'ORG', 'PERSON', 'HEALTH', 'MONEY', 'ADDRESS', 'DATE'];

/** Overlaps resolve to the longest span; ties go to the higher-priority type. */
export function mergeSpans(spans: Span[]): Span[] {
  const sorted = [...spans].sort(
    (a, b) => b.end - b.start - (a.end - a.start) || PRIORITY.indexOf(a.type) - PRIORITY.indexOf(b.type) || b.confidence - a.confidence,
  );
  // per-character coverage instead of comparing with every kept span: 50k amount spans were O(n²) (2.5 s)
  const covered = new Uint8Array(sorted.reduce((m, s) => Math.max(m, s.end), 0));
  const kept: Span[] = [];
  for (const s of sorted) {
    let free = true;
    for (let i = s.start; i < s.end && free; i++) if (covered[i]) free = false;
    if (!free) continue;
    covered.fill(1, s.start, s.end);
    kept.push(s);
  }
  return kept.sort((a, b) => a.start - b.start);
}

const WORD_CH = /[\p{L}\p{N}]/u;
const MAX_WIDEN = 40;
const DIGIT_TYPES: EntityType[] = ['PHONE', 'CARD', 'DATE', 'IP', 'NATIONAL_ID'];
const EDGE_TRIM: EntityType[] = ['PHONE', 'CARD', 'IBAN', 'IP', 'NATIONAL_ID', 'ID'];

/**
 * A value cut out of the middle of a word ("Cathy" in "CathyGamer99", "0000000001" in the ISIN
 * "FR0000000001", "55@aol.com" in "assiéné55@aol.com") is widened to the whole word. Otherwise the
 * rest of the word leaks next to the fake, and restore (which only matches whole words) cannot
 * put the real value back. A digit value that swallows letters is a reference, not a phone/card.
 */
export function widenToWords(text: string, spans: Span[]): Span[] {
  let changed = false;
  // "\\nOdile" in JSON: the "n" belongs to the escape, not to the name
  const mask = spans.length ? escapeMask(text) : null;
  const out = spans.map((s) => {
    if (s.source === 'manual') return s;
    let a = s.start;
    let b = s.end;
    // identifiers are matched by their letters and digits: punctuation at the edges ("#001234",
    // "-83.94", "5635402307)") stays outside, or restore writes it twice. A phone keeps "+" and "(".
    if (EDGE_TRIM.includes(s.type)) {
      while (b > a + 1 && !WORD_CH.test(text[b - 1])) b--;
      while (a < b - 1 && !WORD_CH.test(text[a]) && !(s.type === 'PHONE' && (text[a] === '+' || text[a] === '('))) a++;
    }
    // an unbalanced bracket is punctuation around the value, not part of it: "(06734 009985" sealed
    // with a bracket-less fake would drop the user's "("
    if (text[a] === '(' && !text.slice(a, b).includes(')')) a++;
    if (text[b - 1] === ')' && !text.slice(a, b).includes('(')) b--;
    // "+" right after a letter or digit joins fields ("BGM+220+5321…"), it is not a country prefix
    if (text[a] === '+' && a > 0 && WORD_CH.test(text[a - 1])) a++;
    const trimmed = a !== s.start || b !== s.end;
    if (trimmed) s = { ...s, start: a, end: b, value: text.slice(a, b) };
    while (a > 0 && s.start - a < MAX_WIDEN && WORD_CH.test(text[a - 1]) && !mask?.[a - 1]) a--;
    while (b < text.length && b - s.end < MAX_WIDEN && WORD_CH.test(text[b]) && !mask?.[b]) b++;
    if (trimmed) changed = true;
    if (a === s.start && b === s.end) return s;
    if ((a > 0 && WORD_CH.test(text[a - 1]) && !mask?.[a - 1]) || (b < text.length && WORD_CH.test(text[b]) && !mask?.[b])) return s; // a run too long to be one value
    changed = true;
    const left = text.slice(a, s.start);
    const right = text.slice(s.end, b);
    const phoneExt = s.type === 'PHONE' && !left && /^x\d{1,6}$/i.test(right); // "280.900.0632x9032"
    const type = DIGIT_TYPES.includes(s.type) && /\p{L}/u.test(left + right) && !phoneExt ? 'ID' : s.type;
    return { ...s, start: a, end: b, type, value: text.slice(a, b) };
  });
  return changed ? mergeSpans(out) : spans;
}

export interface DetectOptions {
  useNano: boolean;
  policy: PolicyPack | null;
  /** User-chosen spans; `type` defaults to POLICY (company term). */
  manual?: { start: number; end: number; type?: EntityType }[];
  ignored?: string[]; // values the user marked as not sensitive
  keepHealth?: string[]; // illnesses the user chose to send as they are (HEALTH values only)
}

const ORG_WORD =
  /(?:^|[^\p{L}])(?:clinic|clinique|hospital|group|groupe|bank|banque|partners?|holdings?|consulting|conseil|services?|corp|corporation|inc|llc|llp|ltd|limited|sarl|sas|sa|gmbh|bv|ag|plc|company|co|cie|associates?|associés|studios?|school|école|university|foundation|fondation|institute?|agency|agence|motors?|foods?|hotel|hôtel|restaurant|café|pharmacy|pharmacie|law|legal|labs?|systems?|solutions?|technologies|industries|international|capital|insurance|assurances?|transports?|construction|immobilier|shop|store|stores|media|travel|design|sons|fils|brothers|frères|and|et)(?![\p{L}])/iu;

/** "Client: Julien Moreau": the label says company, the words say person. A first and last name is a person. */
function personNotOrg(spans: Span[]): Span[] {
  const people = new Set(spans.filter((s) => s.type === 'PERSON' && s.confidence >= 0.75).map((s) => `${s.start}:${s.end}`));
  return people.size
    ? spans.map((s) => {
        if (s.type !== 'ORG' || s.source !== 'rule' || !people.has(`${s.start}:${s.end}`) || ORG_WORD.test(s.value)) return s;
        const words = s.value.split(' ');
        return words.length >= 2 && words.length <= 3 && isFirstName(words[0]) ? { ...s, type: 'PERSON' as const } : s;
      })
    : spans;
}

export function detectSync(text: string, opts: Omit<DetectOptions, 'useNano'>): Span[] {
  const manual: Span[] = (opts.manual ?? [])
    .filter((m) => m.end > m.start)
    .map((m) => ({ start: m.start, end: m.end, type: m.type ?? 'POLICY', value: text.slice(m.start, m.end), source: 'manual', confidence: 1 }));
  const all = [...manual, ...detectPolicy(text, opts.policy), ...detectRules(text, localeOptions(opts.policy)), ...detectNames(text)];
  return filterIgnored(widenToWords(text, mergeSpans(personNotOrg(all))), opts);
}

export async function detect(text: string, opts: DetectOptions): Promise<{ spans: Span[]; tier: DetectionTier; second?: Span[] }> {
  const base = detectSync(text, { ...opts, keepHealth: undefined });
  if (!opts.useNano) return { spans: filterIgnored(base, opts), tier: 'rules' };
  const nano = await detectNano(text);
  if (nano === null) return { spans: filterIgnored(base, opts), tier: 'rules' };
  // the same words found by both: the rules say what they are ("Client: Julien Moreau" is a person)
  const known = new Set(base.map((s) => `${s.start}:${s.end}`));
  const extra = nano.spans.filter((s) => !known.has(`${s.start}:${s.end}`));
  return { spans: filterIgnored(widenToWords(text, mergeSpans([...base, ...extra])), opts), tier: nano.complete ? 'rules+nano' : 'rules', ...(nano.second ? { second: nano.second } : {}) };
}

function filterIgnored(spans: Span[], { ignored, keepHealth }: Pick<DetectOptions, 'ignored' | 'keepHealth'>) {
  if (!ignored?.length && !keepHealth?.length) return spans;
  const set = new Set((ignored ?? []).map((i) => i.toLowerCase()));
  const health = new Set((keepHealth ?? []).map((i) => i.toLowerCase()));
  return spans.filter((s) => s.source === 'manual' || !(set.has(s.value.toLowerCase()) || (s.type === 'HEALTH' && health.has(s.value.toLowerCase()))));
}

export type { PolicyPack };
