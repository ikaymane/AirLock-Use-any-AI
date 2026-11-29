// The Gate: a double lock that runs on the SEALED text right before anything leaves.
//  Lock 1: no real value from the vault (or any part of a real name) may remain.
//  Lock 2: re-scan the sealed text with every rule; anything that is not a known fake blocks.
//  Second opinion: Gemini Nano re-reads the sealed text and suggests anything it finds suspicious.
// Honest limit: the gate can only catch what some detector can see. That's why the user
// also reviews "what Google will see" before sending, and why "Try to break it" exists.
import type { GateResult, EntityType, Span } from '../types';
import type { Vault } from './vault';
import { detectRules } from './detect/rules';
import { detectNames, isStopWord, lookupFirstName, lookupLastName, suggestNamePairs, isBesideName, unknownHalf } from './detect/names';
import { detectPolicy, localeOptions, type PolicyPack } from './detect/policy';
import { detectNano, isEverydayWord } from './detect/nano';
import { decodedViews } from './detect/decode';
import { keyOf, flexiblePattern } from './vault';
import { escapeRe } from './detect/names';

export async function runGate(sealed: string, vault: Vault, opts: { useNano: boolean; policy: PolicyPack | null; ignored?: string[]; second?: Span[]; keep?: string[] }): Promise<GateResult> {
  const checks: GateResult['checks'] = [];
  const suggestions: GateResult['suggestions'] = [];
  const fakes = vault.allFakes();
  const isFake = (v: string, type: EntityType) => fakes.some((f) => keyOf(f, type) === keyOf(v, type) || f.toLowerCase().includes(v.toLowerCase()));

  // Half a name may already be sealed ("George Quorewen"): the user is shown, and can protect or ignore, the words
  // of their own text ("Feniq Quorewen"). The mixture is in no text, so protecting it changed nothing.
  const asTyped = (v: string) => (fakes.some((f) => v.toLowerCase().includes(f.toLowerCase())) ? vault.restore(v).text : v);

  // An illness the user chose to keep readable, for this chat only: never anything but an illness
  const keep = (opts.keep ?? []).map((k) => k.toLowerCase());
  // ("diabetes" is part of the kept "type 2 diabetes")
  const kept = (v: string) => keep.some((k) => k.includes(v.toLowerCase()));

  // Lock 1: every real value in the vault, matched separator-insensitively, must be gone
  let withoutFakes = sealed;
  for (const f of [...fakes].sort((a, b) => b.length - a.length)) withoutFakes = withoutFakes.split(f).join(' ');
  // ...nor be readable once decoded (entities, escapes, base64…)
  const views = [withoutFakes, ...decodedViews(withoutFakes)];
  const leaked: string[] = [];
  const hits: NonNullable<GateResult['hits']> = [];
  for (const e of vault.entries.values()) {
    if (e.real.length < 3 || (e.type === 'HEALTH' && kept(e.real))) continue;
    const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${flexiblePattern(e.real, e.type)})(?![\\p{L}\\p{N}])`, e.type === 'PERSON' ? 'u' : 'iu');
    if (views.some((v) => re.test(v))) (leaked.push(e.real), hits.push({ value: e.real, type: e.type }));
  }
  checks.push({
    name: 'No real value left',
    passed: leaked.length === 0,
    detail: leaked.length ? `Still present: ${leaked.map(mask).join(', ')}` : `${vault.size} protected value(s) checked`,
  });

  // Lock 2: rules re-scan of what would leave. A hit is only excused when it sits INSIDE a fake
  // we placed there (by position), never because its text happens to appear in some fake.
  const fakeRanges: [number, number][] = [];
  const lower = sealed.toLowerCase();
  for (const f of fakes) {
    // inside a link a multi-word fake goes out joined with hyphens ("Alpine-Ski-House")
    for (const fl of new Set([f.toLowerCase(), f.toLowerCase().replace(/\s+/g, '-')]))
      for (let i = lower.indexOf(fl); fl && i !== -1; i = lower.indexOf(fl, i + 1)) fakeRanges.push([i, i + fl.length]);
  }
  const insideFake = (s: { start: number; end: number }) => fakeRanges.some(([a, b]) => s.start >= a && s.end <= b);
  const overlapsFake = (s: { start: number; end: number }) => fakeRanges.some(([a, b]) => s.start < b && a < s.end);
  /** The part of a hit that is NOT one of our fakes (fake characters blanked out). */
  const outsideFakes = (s: { start: number; end: number }) => {
    const cs = [...sealed.slice(s.start, s.end)];
    for (const [a, b] of fakeRanges) for (let i = Math.max(a, s.start); i < Math.min(b, s.end); i++) cs[i - s.start] = ' ';
    return cs.join('');
  };
  // A hit that only sticks out of a fake by a couple of characters ("UK " + a fake phone, read as a
  // Moroccan CIN) carries no real value: fewer than 3 letters/digits outside our fakes can't hold one.
  // A name hit made of a fake name and a form word ("Andrew Information", "Name: Karim Bennani Signature")
  // carries nothing real. Any other word sticking out still blocks: it may be a real surname left behind.
  const onlyFormWords = (s: { start: number; end: number }) => {
    const words = outsideFakes(s).match(/\p{L}[\p{L}'’-]*/gu) ?? [];
    return words.length > 0 && words.every((w) => isStopWord(w));
  };
  const excused = (s: { start: number; end: number; type: EntityType }) =>
    insideFake(s) ||
    (overlapsFake(s) && (outsideFakes(s).replace(/[^\p{L}\p{N}]/gu, '').length < 3 || (s.type === 'PERSON' && onlyFormWords(s))));
  const rescans = [...detectRules(sealed, localeOptions(opts.policy)), ...detectPolicy(sealed, opts.policy)].filter((s) => !excused(s) && s.type !== 'DATE' && !(s.type === 'HEALTH' && kept(s.value)));
  for (const s of rescans) hits.push({ value: asTyped(s.value), type: s.type });
  checks.push({
    name: 'Rules re-scan clean',
    passed: rescans.length === 0,
    detail: rescans.length ? `Found ${rescans.map((s) => `${s.type}: ${mask(s.value)}`).join(', ')}` : 'Secrets, IDs, cards, phones, emails: none unprotected',
  });

  // Soft check: names heuristic (suggest, don't block: higher false-positive rate).
  // A name-shaped hit that touches one of our fakes ("Herr Emma", "Manager Sarah", "Walker's") is the
  // fake plus a title or cue word: it is only kept when what sticks out is itself a known name.
  const ignored = new Set([...(opts.ignored ?? []), ...keep].map((i) => i.toLowerCase()));
  const isIgnored = (v: string) => ignored.has(v.toLowerCase()) || ignored.has(asTyped(v).toLowerCase());
  // Half of a name is sealed and the word beside it is in no list ("Ulbett <twin>"): it would leave next to a twin
  const halves: { start: number; end: number }[] = [];
  const oneWord = [...new Set([...vault.entries.values()].filter((e) => e.type === 'PERSON').flatMap((e) => [e.fake, ...Object.keys(e.forms ?? {})]))].filter((f) => /^\p{Lu}[\p{L}'’-]+$/u.test(f));
  if (oneWord.length) {
    const longer = fakeRanges.filter(([a, b]) => /\s/.test(sealed.slice(a, b)));
    const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${oneWord.map(escapeRe).join('|')})(?![\\p{L}\\p{N}])`, 'gu');
    for (const m of sealed.matchAll(re)) {
      const at: [number, number] = [m.index!, m.index! + m[0].length];
      if (longer.some(([a, b]) => at[0] < b && a < at[1])) continue;
      for (const h of unknownHalf(sealed, at, isEverydayWord)) {
        const side = { start: h.start === at[0] ? at[1] + 1 : h.start, end: h.start === at[0] ? h.end : at[0] - 1 };
        if (overlapsFake(side) || isIgnored(h.word)) continue;
        halves.push(side);
        const text = asTyped(sealed.slice(h.start, h.end));
        if (!isIgnored(text)) suggestions.push({ text, type: 'PERSON', by: 'rule' });
      }
    }
  }
  for (const s of [...detectNames(sealed), ...suggestNamePairs(sealed)].filter((s) => !insideFake(s))) {
    // "Then Ulbett" when "Ulbett <twin>" is already asked about: the first word is no part of a name
    if (halves.some((h) => s.start < h.end && h.start < s.end) && isBesideName(s.value.split(' ')[0])) continue;
    if (isFake(s.value, 'PERSON') || isIgnored(s.value)) continue;
    if (overlapsFake(s) && !(outsideFakes(s).match(/\p{L}[\p{L}'’-]*/gu) ?? []).some((w) => lookupFirstName(w) || lookupLastName(w))) continue;
    suggestions.push({ text: asTyped(s.value), type: 'PERSON', by: 'rule' });
  }

  // Second opinion from Gemini Nano, on device
  if (opts.second) {
    // already given in the background, on the same text: only what is still readable in the sealed text counts
    const left = opts.second.filter((s) => withoutFakes.includes(s.value) && !isFake(s.value, s.type) && !isIgnored(s.value));
    for (const s of left) suggestions.push({ text: asTyped(s.value), type: s.type, by: 'nano' });
    checks.push({ name: 'Nano second opinion', passed: true, detail: left.length ? 'Suggestions below' : 'Nothing suspicious' });
  } else if (opts.useNano) {
    const nano = await detectNano(sealed, { ignore: fakes, timeoutMs: 8000, budgetMs: 15_000 });
    if (nano) {
      for (const s of nano.spans) if (!isFake(s.value, s.type) && !isIgnored(s.value)) suggestions.push({ text: asTyped(s.value), type: s.type, by: 'nano' });
      if (nano.complete) checks.push({ name: 'Nano second opinion', passed: true, detail: nano.spans.length ? 'Suggestions below' : 'Nothing suspicious' });
    }
  }

  const uniq = new Map(suggestions.map((s) => [s.text.toLowerCase(), s]));
  return { passed: checks.every((c) => c.passed), checks, suggestions: [...uniq.values()], hits };
}

export function mask(v: string) {
  if (v.length <= 4) return '•'.repeat(v.length);
  return v.slice(0, 2) + '•'.repeat(Math.min(8, v.length - 4)) + v.slice(-2);
}
