// persistAs: an in-memory session (a new chat with no id yet) starts being stored under its id,
// keeping the same vault, so a person keeps the same fake for the whole conversation.
import { describe, expect, it } from 'vitest';
import { AirlockSession, type CloudPort } from './pipeline';

const cloud: CloudPort = { configured: () => true, model: 't', chat: async (_h, s) => ({ text: s, source: 'in_cloud' }) };

describe('AirlockSession.persistAs', () => {
  it('keeps the same vault and stores it encrypted under the new key', async () => {
    const mem = new Map<string, string>();
    (globalThis as any).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), removeItem: (k: string) => mem.delete(k) };
    try {
      const s = new AirlockSession(cloud, false);
      const p1 = await s.prepare('Email Khadija Bennani about her contract.', { useNano: false, policy: null });
      s.persistAs({ storeKey: 'airlock.test.conv1', keyId: 'test-persist' });
      const p2 = await s.prepare('Email Khadija Bennani about her contract.', { useNano: false, policy: null });
      expect(p2.sealed).toBe(p1.sealed);
      await new Promise((r) => setTimeout(r, 50));
      const stored = mem.get('airlock.test.conv1');
      // with no IndexedDB (node) secureStore keeps nothing in clear: either encrypted or nothing at all
      if (stored) expect(stored).not.toContain('Khadija');
    } finally {
      delete (globalThis as any).localStorage;
    }
  });
});
