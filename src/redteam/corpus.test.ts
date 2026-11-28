// Real-world corpus: 42 HR / legal / medical / banking texts from six regions (US, UK, EU, FR,
// MA, IN), written by Nassime for his engine and kept as plain JSON. Every listed value must be
// gone from what leaves the device, the gate must pass, and restoring must give the text back.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AirlockSession, type CloudPort } from '../core/pipeline';
import type { PolicyPack } from '../core/detect/policy';

interface Fixture {
  id: string;
  locale: string;
  text: string;
  mustMask: string[];
  customTerms?: string[];
  roundTrip?: 'exact' | 'values';
}

const dir = join(__dirname, 'fixtures');
const fixtures: Fixture[] = readdirSync(dir)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));

const cloud: CloudPort = { configured: () => true, model: 'mock', chat: async (_h, s) => ({ text: s, source: 'mock' }) };
// strictest company policy: every locale pack and amounts masked too
const policyFor = (f: Fixture): PolicyPack => ({ name: 'corpus', terms: f.customTerms ?? [], patterns: [], maskAmounts: true });

async function run(f: Fixture) {
  const s = new AirlockSession(cloud, false);
  const p = await s.prepare(f.text, { useNano: false, policy: policyFor(f) });
  return { p, restored: s.vault.restore(p.sealed).text };
}

describe('corpus: 42 real-world texts, six regions', () => {
  it('has the six regions', () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(40);
    expect([...new Set(fixtures.map((f) => f.locale))].sort()).toEqual(['EU', 'FR', 'IN', 'MA', 'UK', 'US']);
  });

  it.each(fixtures)('$id: nothing sensitive leaves, gate passes, text comes back', async (f) => {
    const { p, restored } = await run(f);
    const leaked = f.mustMask.filter((v) => p.sealed.includes(v));
    expect(leaked, `sealed: ${p.sealed}`).toEqual([]);
    expect(p.gate.passed, JSON.stringify(p.gate.checks)).toBe(true);
    if (f.roundTrip === 'values') for (const v of f.mustMask) expect(restored).toContain(v);
    else expect(restored).toBe(f.text);
  });
});
