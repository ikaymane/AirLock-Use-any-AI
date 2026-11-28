import type { DetectionTier, EntityType, Span } from '../../types';
import { detectRules } from './rules';
import { detectNames } from './names';
import { detectPolicy, type PolicyPack } from './policy';
import { detectNano } from './nano';

const PRIORITY: EntityType[] = ['SECRET', 'POLICY', 'IBAN', 'CARD', 'EMAIL', 'NATIONAL_ID', 'PHONE', 'IP', 'PERSON', 'ORG', 'ADDRESS', 'DATE'];

/** Overlaps resolve to the longest span; ties go to the higher-priority type. */
export function mergeSpans(spans: Span[]): Span[] {
  const sorted = [...spans].sort(
    (a, b) => b.end - b.start - (a.end - a.start) || PRIORITY.indexOf(a.type) - PRIORITY.indexOf(b.type) || b.confidence - a.confidence,
  );
  const kept: Span[] = [];
  for (const s of sorted) if (!kept.some((k) => s.start < k.end && k.start < s.end)) kept.push(s);
  return kept.sort((a, b) => a.start - b.start);
}

export interface DetectOptions {
  useNano: boolean;
  policy: PolicyPack | null;
  manual?: { start: number; end: number }[];
  ignored?: string[]; // values the user marked as not sensitive
}

export function detectSync(text: string, opts: Omit<DetectOptions, 'useNano'>): Span[] {
  const manual: Span[] = (opts.manual ?? [])
    .filter((m) => m.end > m.start)
    .map((m) => ({ start: m.start, end: m.end, type: 'POLICY', value: text.slice(m.start, m.end), source: 'manual', confidence: 1 }));
  const all = [...manual, ...detectPolicy(text, opts.policy), ...detectRules(text), ...detectNames(text)];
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
