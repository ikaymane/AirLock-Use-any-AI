// @vitest-environment happy-dom
// One vault per conversation: same fake inside a conversation, never shared between two.
import { describe, expect, it } from 'vitest';
import type { CloudPort } from '../../src/core/pipeline';
import { Sessions, STORE_PREFIX, storeKey, sweepExpired, wipeStorage } from '../src/panel/sessions';

const cloud: CloudPort = { configured: () => true, model: 'site', chat: async (_h, s) => ({ text: `ok ${s}`, source: 'site' }) };
const settings = { useNano: false, policy: null };
const MSG = 'Email Khadija Bennani at khadija.bennani@example.org about her contract.';

describe('per-conversation vaults', () => {
  it('the same conversation keeps the same fake; another conversation gets another vault', async () => {
    const s = new Sessions(cloud, false);
    const a = s.current('chatgpt', 'conv-aaaaaa');
    const p1 = await a.prepare(MSG, settings);
    const again = s.current('chatgpt', 'conv-aaaaaa');
    expect(again).toBe(a);
    const p2 = await again.prepare(MSG, settings);
    expect(p2.sealed).toBe(p1.sealed);

    const b = s.current('chatgpt', 'conv-bbbbbb');
    expect(b).not.toBe(a);
    expect(b.vault).not.toBe(a.vault);
    expect(b.vault.size).toBe(0);
    // the other conversation cannot restore this one's fakes
    expect(b.vault.restore(p1.sealed).text).toBe(p1.sealed);
    expect(a.vault.restore(p1.sealed).text).toBe(MSG);
  });

  it('the same id on two sites is two conversations', () => {
    const s = new Sessions(cloud, false);
    expect(s.current('chatgpt', 'same-id-1')).not.toBe(s.current('claude', 'same-id-1'));
  });

  it('a new chat gets a fresh vault, and keeps it once the site gives it an id', async () => {
    const s = new Sessions(cloud, false);
    const old = s.current('chatgpt', 'conv-old111');
    await old.prepare(MSG, settings);
    const draft = s.current('chatgpt', null);
    expect(draft).not.toBe(old);
    expect(draft.vault.size).toBe(0);
    s.used(draft);
    await draft.prepare(MSG, settings);
    const saved = s.current('chatgpt', 'conv-new222');
    expect(saved).toBe(draft); // same vault: the same person keeps the same fake
    // another new chat: fresh again
    expect(s.current('chatgpt', null)).not.toBe(draft);
  });

  it('a new chat whose message never left (blocked, failed) is not carried into the next conversation', () => {
    const s = new Sessions(cloud, false);
    const draft = s.current('chatgpt', null);
    s.used(draft);
    s.settled(draft, false);
    expect(s.current('chatgpt', 'conv-y12345')).not.toBe(draft);
  });

  it('a used new chat never overwrites a conversation that has its own stored vault', () => {
    const s = new Sessions(cloud, true);
    localStorage.setItem(storeKey('chatgpt', 'conv-stored1'), JSON.stringify({ savedAt: Date.now(), blob: 'x' }));
    const draft = s.current('chatgpt', null);
    s.used(draft);
    s.settled(draft, true);
    expect(s.current('chatgpt', 'conv-stored1')).not.toBe(draft);
    localStorage.clear();
  });

  it('an unused new chat is not carried into the next conversation', () => {
    const s = new Sessions(cloud, false);
    const draft = s.current('chatgpt', null);
    expect(s.current('chatgpt', 'conv-x12345')).not.toBe(draft);
  });

  it('Forget everything wipes every vault and its storage', async () => {
    localStorage.setItem(storeKey('chatgpt', 'conv-1aaaaa'), 'blob');
    localStorage.setItem(storeKey('claude', 'conv-2aaaaa'), 'blob');
    localStorage.setItem('unrelated', 'keep');
    const s = new Sessions(cloud, false);
    const a = s.current('chatgpt', 'conv-1aaaaa');
    await a.prepare(MSG, settings);
    await s.forgetAll(localStorage);
    expect(a.vault.size).toBe(0);
    expect(Object.keys(localStorage).filter((k) => k.startsWith(STORE_PREFIX))).toEqual([]);
    expect(localStorage.getItem('unrelated')).toBe('keep');
    expect(s.current('chatgpt', 'conv-1aaaaa')).not.toBe(a);
    await wipeStorage(localStorage);
  });

  it('conversations idle past the TTL are swept, even if never opened again', () => {
    const now = 1_800_000_000_000;
    const hour = 3_600_000;
    localStorage.setItem(storeKey('chatgpt', 'fresh-aaaa'), JSON.stringify({ savedAt: now - hour, blob: 'x' }));
    localStorage.setItem(storeKey('claude', 'stale-aaaa'), JSON.stringify({ savedAt: now - 9 * hour, blob: 'x' }));
    localStorage.setItem(storeKey('gemini', 'broken-aaa'), '{not json');
    localStorage.setItem(storeKey('gemini', 'nodate-aaa'), JSON.stringify({ blob: 'x' }));
    localStorage.setItem('unrelated', JSON.stringify({ savedAt: 0 }));
    expect(sweepExpired(localStorage, now)).toBe(3);
    expect(Object.keys(localStorage).filter((k) => k.startsWith(STORE_PREFIX))).toEqual([storeKey('chatgpt', 'fresh-aaaa')]);
    expect(localStorage.getItem('unrelated')).not.toBeNull();
    localStorage.clear();
  });
});
