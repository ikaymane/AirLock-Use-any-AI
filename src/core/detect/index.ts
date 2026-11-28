import type { DetectionTier, EntityType, Span } from '../../types';
import { detectRules } from './rules';
import { detectNames } from './names';
import { detectPolicy, localeOptions, type PolicyPack } from './policy';
import { detectNano } from './nano';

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

export interface DetectOptions {
  useNano: boolean;
  policy: PolicyPack | null;
  /** User-chosen spans; `type` defaults to POLICY (company term). */
  manual?: { start: number; end: number; type?: EntityType }[];
  ignored?: string[]; // values the user marked as not sensitive
}

export function detectSync(text: string, opts: Omit<DetectOptions, 'useNano'>): Span[] {
  const manual: Span[] = (opts.manual ?? [])
    .filter((m) => m.end > m.start)
    .map((m) => ({ start: m.start, end: m.end, type: m.type ?? 'POLICY', value: text.slice(m.start, m.end), source: 'manual', confidence: 1 }));
  const all = [...manual, ...detectPolicy(text, opts.policy), ...detectRules(text, localeOptions(opts.policy)), ...detectNames(text)];
  return filterIgnored(mergeSpans(all), opts.ignored);
}

export async function detect(text: string, opts: DetectOptions): Promise<{ spans: Span[]; tier: DetectionTier }> {
  const base = detectSync(text, opts);
  if (!opts.useNano) return { spans: base, tier: 'rules' };
  const nano = await detectNano(text);
  if (nano === null) return { spans: base, tier: 'rules' };
  return { spans: filterIgnored(mergeSpans([...base, ...nano]), opts.ignored), tier: 'rules+nano' };
}

function filterIgnored(spans: Span[], ignored?: string[]) {
  if (!ignored?.length) return spans;
  const set = new Set(ignored.map((i) => i.toLowerCase()));
  return spans.filter((s) => s.source === 'manual' || !set.has(s.value.toLowerCase()));
}

export type { PolicyPack };
