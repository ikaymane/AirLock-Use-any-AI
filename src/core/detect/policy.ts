// Company policy pack: confidential terms that no generic detector can know
// (client names, project codenames, internal hostnames). Stored on the device only.
import type { Span } from '../../types';
import { escapeRe } from './names';

export interface PolicyPack {
  name: string;
  terms: string[];
  patterns: string[]; // regex sources
}

export const DEMO_POLICY: PolicyPack = {
  name: 'Demo Corp (synthetic)',
  terms: ['Project Falcon', 'Atlas Bank', 'ClientCo', 'Operation Sahara'],
  patterns: ['\\b[a-z0-9-]+\\.corp\\.internal\\b', '\\bINV-\\d{6}\\b'],
};

export function detectPolicy(text: string, pack: PolicyPack | null): Span[] {
  if (!pack) return [];
  const out: Span[] = [];
  for (const t of pack.terms.filter(Boolean)) {
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(t)}(?![\\p{L}\\p{N}])`, 'giu');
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
