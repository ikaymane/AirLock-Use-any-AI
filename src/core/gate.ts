// The Gate: a double lock that runs on the SEALED text right before anything leaves.
//  Lock 1: no real value from the vault (or any part of a real name) may remain.
//  Lock 2: re-scan the sealed text with every rule; anything that is not a known fake blocks.
//  Second opinion: Gemini Nano re-reads the sealed text and suggests anything it finds suspicious.
// Honest limit: the gate can only catch what some detector can see. That's why the user
// also reviews "what Google will see" before sending, and why "Try to break it" exists.
import type { GateResult, EntityType } from '../types';
import type { Vault } from './vault';
import { detectRules } from './detect/rules';
import { detectNames, suggestNamePairs } from './detect/names';
import { detectPolicy, localeOptions, type PolicyPack } from './detect/policy';
import { detectNano } from './detect/nano';
import { keyOf, flexiblePattern } from './vault';

export async function runGate(sealed: string, vault: Vault, opts: { useNano: boolean; policy: PolicyPack | null }): Promise<GateResult> {
  const checks: GateResult['checks'] = [];
  const suggestions: GateResult['suggestions'] = [];
  const fakes = vault.allFakes();
  const isFake = (v: string, type: EntityType) => fakes.some((f) => keyOf(f, type) === keyOf(v, type) || f.toLowerCase().includes(v.toLowerCase()));

  // Lock 1: every real value in the vault, matched separator-insensitively, must be gone
  let withoutFakes = sealed;
  for (const f of [...fakes].sort((a, b) => b.length - a.length)) withoutFakes = withoutFakes.split(f).join(' ');
  const leaked: string[] = [];
  for (const e of vault.entries.values()) {
    if (e.real.length < 3) continue;
    const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${flexiblePattern(e.real, e.type)})(?![\\p{L}\\p{N}])`, e.type === 'PERSON' ? 'u' : 'iu');
    if (re.test(withoutFakes)) leaked.push(e.real);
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
    const fl = f.toLowerCase();
    for (let i = lower.indexOf(fl); fl && i !== -1; i = lower.indexOf(fl, i + 1)) fakeRanges.push([i, i + fl.length]);
  }
  const insideFake = (s: { start: number; end: number }) => fakeRanges.some(([a, b]) => s.start >= a && s.end <= b);
  const rescans = [...detectRules(sealed, localeOptions(opts.policy)), ...detectPolicy(sealed, opts.policy)].filter((s) => !insideFake(s) && s.type !== 'DATE');
  checks.push({
    name: 'Rules re-scan clean',
    passed: rescans.length === 0,
    detail: rescans.length ? `Found ${rescans.map((s) => `${s.type}: ${mask(s.value)}`).join(', ')}` : 'Secrets, IDs, cards, phones, emails: none unprotected',
  });

  // Soft check: names heuristic (suggest, don't block: higher false-positive rate)
  for (const s of [...detectNames(sealed), ...suggestNamePairs(sealed)].filter((s) => !insideFake(s)))
    if (!isFake(s.value, 'PERSON')) suggestions.push({ text: s.value, type: 'PERSON', by: 'rule' });

  // Second opinion from Gemini Nano, on device
  if (opts.useNano) {
    const nano = await detectNano(sealed, { ignore: fakes, timeoutMs: 6000 });
    if (nano) {
      for (const s of nano) if (!isFake(s.value, s.type)) suggestions.push({ text: s.value, type: s.type, by: 'nano' });
      checks.push({ name: 'Nano second opinion', passed: true, detail: nano.length ? 'Suggestions below' : 'Nothing suspicious' });
    }
  }

  const uniq = new Map(suggestions.map((s) => [s.text.toLowerCase(), s]));
  return { passed: checks.every((c) => c.passed), checks, suggestions: [...uniq.values()] };
}

export function mask(v: string) {
  if (v.length <= 4) return '•'.repeat(v.length);
  return v.slice(0, 2) + '•'.repeat(Math.min(8, v.length - 4)) + v.slice(-2);
}
