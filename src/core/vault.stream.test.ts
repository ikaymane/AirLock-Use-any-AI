// Streaming restore: whatever is on screen while an answer streams in must be a prefix of the
// final restored answer. So a fake (placeholder) never flashes before its real value.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AirlockSession, type CloudPort } from './pipeline';

const cloud: CloudPort = { configured: () => true, model: 'mock', chat: async (_h, s) => ({ text: s, source: 'mock' }) };
const dir = join(__dirname, '../redteam/fixtures');
const fixtures = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));

describe('Vault.restoreStreaming', () => {
  it.each(fixtures.map((f) => [f.id, f]))('%s: every streamed view is a prefix of the final answer', async (_id, f) => {
    const s = new AirlockSession(cloud, false);
    const p = await s.prepare(f.text, { useNano: false, policy: { name: 'c', terms: f.customTerms ?? [], patterns: [], maskAmounts: true } });
    // the "answer" repeats the sealed text twice, as a model quoting the user would
    const answer = `Sure. ${p.sealed}\n\nTo recap: ${p.sealed}`;
    const final = s.vault.restore(answer).text;
    const cuts = new Set<number>();
    for (let i = 0; i <= answer.length; i += 7) cuts.add(i);
    for (let i = 0; i < 40; i++) cuts.add(Math.floor(Math.random() * answer.length));
    for (const i of cuts) {
      const shown = s.vault.restoreStreaming(answer.slice(0, i), false);
      expect(final.startsWith(shown), `cut ${i}: ${JSON.stringify(shown.slice(-40))}`).toBe(true);
    }
    expect(s.vault.restoreStreaming(answer, true)).toBe(final);
  });

  it('a long fake (private key) in the vault does not stall unrelated text', async () => {
    const s = new AirlockSession(cloud, false);
    const key = `-----BEGIN PRIVATE KEY-----\n${'MIIEvQIBADANBgkqhkiG9w0BAQEFAASC'.repeat(12)}\n-----END PRIVATE KEY-----`;
    await s.prepare(`Store this key safely: ${key}`, { useNano: false, policy: null });
    const answer = 'Here is how to rotate a key in your CI pipeline without downtime: first create the new key, then deploy it.';
    for (let i = 20; i <= answer.length; i += 13) expect(s.vault.restoreStreaming(answer.slice(0, i), false).length).toBeGreaterThan(i - 12);
  });

  it('a fake the model reformats ("06.83.…") never flashes while it streams in', async () => {
    const s = new AirlockSession(cloud, false);
    await s.prepare('Call Youssef on 06 61 23 45 67 tomorrow', { useNano: false, policy: null });
    const fake = s.vault.lookup('06 61 23 45 67', 'PHONE')!.fake;
    const dotted = fake.replace(/\s/g, '.');
    const answer = `Sure, I'll remind you to call him on ${dotted} at 10:00.`;
    const final = s.vault.restore(answer).text;
    expect(final).toContain('06 61 23 45 67');
    for (let i = 0; i <= answer.length; i++) expect(final.startsWith(s.vault.restoreStreaming(answer.slice(0, i), false))).toBe(true);
  });

  it('with an empty vault it shows the stream as is', async () => {
    const s = new AirlockSession(cloud, false);
    expect(s.vault.restoreStreaming('Hello wor', false)).toBe('Hello wor');
  });
});
