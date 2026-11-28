// Company policy pack: confidential terms that no generic detector can know
// (client names, project codenames, internal hostnames). Stored on the device only.
import type { Span } from '../../types';
import { escapeRe } from './names';
import { onNormalized } from './normalize';
import type { LocaleId } from './locales';

export interface PolicyPack {
  name: string;
  terms: string[];
  patterns: string[]; // regex sources
  /** Country packs to run (undefined = all six, the safest default). */
  locales?: LocaleId[];
  /** Also mask amounts of money (off by default so the AI can still do the maths). */
  maskAmounts?: boolean;
}

/** Locale options a policy implies, for every detector run (inspect and gate). */
export const localeOptions = (pack: PolicyPack | null | undefined) => ({ locales: pack?.locales, amounts: !!pack?.maskAmounts });

export const DEMO_POLICY: PolicyPack = {
  name: 'Demo Corp (synthetic)',
  terms: ['Project Falcon', 'Atlas Bank', 'ClientCo', 'Operation Sahara'],
  patterns: ['\\b[a-z0-9-]+\\.corp\\.internal\\b', '\\bINV-\\d{6}\\b'],
};

/** "Project Falcon" also matches Project-Falcon, ProjectFalcon, project_falcon and "P r o j e c t  F a l c o n". */
export function termPattern(term: string): string {
  const chars = [...term.normalize('NFKC')].filter((c) => /[\p{L}\p{N}]/u.test(c));
  return chars.map(escapeRe).join("[\\s\\-_.·'’]{0,3}");
}

export function detectPolicy(text: string, pack: PolicyPack | null): Span[] {
  if (!pack) return [];
  return onNormalized(text, (t) => detectPolicyRaw(t, pack));
}

function detectPolicyRaw(text: string, pack: PolicyPack): Span[] {
  const out: Span[] = [];
  for (const t of pack.terms.filter((x) => x && /[\p{L}\p{N}]/u.test(x))) {
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${termPattern(t)}(?![\\p{L}\\p{N}])`, 'giu');
    for (const m of text.matchAll(re))
      out.push({ start: m.index!, end: m.index! + m[0].length, type: 'POLICY', value: m[0], source: 'policy', confidence: 1 });
  }
  for (const p of pack.patterns.filter(Boolean)) {
    let re: RegExp;
    try {
      re = new RegExp(p, 'gi');
    } catch {
      continue;
    }
    for (const m of text.matchAll(re)) {
      if (!m[0]) continue;
      out.push({ start: m.index!, end: m.index! + m[0].length, type: 'POLICY', value: m[0], source: 'policy', confidence: 1 });
    }
  }
  return out;
}
