// ChatLock conversation index: encrypted at rest, one key per chat, TTL, shared learned terms.
import { describe, expect, it } from 'vitest';
import { CHAT_TTL_MS, ChatStore, INDEX_KEY, chatKeys, chatTitle, type ChatStoreDeps } from './chatStore';

/** In-memory storage + a toy cipher (base64 tagged with a key that can be shredded). */
function memoryDeps(clock = { t: 1_700_000_000_000 }) {
  const data = new Map<string, string>();
  const keys = new Set<string>();
  const shredded: string[] = [];
  const deps: ChatStoreDeps = {
    storage: {
      getItem: (k) => data.get(k) ?? null,
      setItem: (k, v) => void data.set(k, v),
      removeItem: (k) => void data.delete(k),
      key: (i) => [...data.keys()][i] ?? null,
      get length() {
        return data.size;
      },
    },
    seal: async (v, keyId) => (keys.add(keyId), `${keyId}:${Buffer.from(JSON.stringify(v)).toString('base64')}`),
    open: async <T,>(blob: string, keyId: string) => {
      const [k, b] = blob.split(':');
      return k === keyId && keys.has(keyId) ? (JSON.parse(Buffer.from(b, 'base64').toString()) as T) : null;
    },
    shred: async (keyId) => void (keys.delete(keyId), shredded.push(keyId)),
    now: () => clock.t,
  };
  return { deps, data, shredded, clock };
}

describe('ChatStore', () => {
  it('titles are never stored in plaintext', async () => {
    const { deps, data } = memoryDeps();
    const s = new ChatStore(deps);
    await s.ready;
    const c = s.create();
    s.touch(c.id, 'Draft a reply to Julien Moreau about his sick leave');
    await s.flush();
    expect(s.chats[0].title).toBe('Draft a reply to Julien Moreau');
    expect(data.get(INDEX_KEY)).toBeTruthy();
    expect(data.get(INDEX_KEY)).not.toContain('Julien');
    const again = new ChatStore(deps);
    await again.ready;
    expect(again.chats.map((x) => x.title)).toEqual(['Draft a reply to Julien Moreau']);
  });

  it('deleting a chat removes its blob and shreds only its key', async () => {
    const { deps, data, shredded } = memoryDeps();
    const s = new ChatStore(deps);
    await s.ready;
    const a = s.create();
    const b = s.create();
    data.set(chatKeys(a.id).storeKey, 'blobA');
    data.set(chatKeys(b.id).storeKey, 'blobB');
    await s.remove(a.id);
    expect(data.has(chatKeys(a.id).storeKey)).toBe(false);
    expect(data.get(chatKeys(b.id).storeKey)).toBe('blobB');
    expect(shredded).toEqual([chatKeys(a.id).keyId]);
    expect(s.chats.map((c) => c.id)).toEqual([b.id]);
  });

  it('forget everything wipes every chat, the index and their keys', async () => {
    const { deps, data, shredded } = memoryDeps();
    const s = new ChatStore(deps);
    await s.ready;
    const a = s.create();
    data.set(chatKeys(a.id).storeKey, 'blobA');
    data.set('airlock.chat.orphan', 'blobO'); // a chat the index lost track of
    data.set('airlock.session.v2', 'dashboard'); // the dashboard session is not ChatLock's to delete
    s.learnProtect({ text: 'Quillet', type: 'PERSON' });
    await s.forgetAll();
    expect([...data.keys()]).toEqual(['airlock.session.v2']);
    expect(shredded).toEqual(expect.arrayContaining([chatKeys(a.id).keyId, 'chat-orphan', 'chat-index']));
    expect(s.chats).toEqual([]);
    expect(s.protect).toEqual([]);
  });

  it('chats idle for longer than the TTL are shredded on load', async () => {
    const { deps, data, clock } = memoryDeps();
    const s = new ChatStore(deps);
    await s.ready;
    const old = s.create();
    data.set(chatKeys(old.id).storeKey, 'old');
    await s.flush();
    clock.t += CHAT_TTL_MS / 2;
    const fresh = s.create();
    await s.flush();
    clock.t += CHAT_TTL_MS / 2 + 1;
    const later = new ChatStore(deps);
    await later.ready;
    await later.flush();
    expect(later.chats.map((c) => c.id)).toEqual([fresh.id]);
    expect(data.has(chatKeys(old.id).storeKey)).toBe(false);
  });

  it('learned terms are shared and deduplicated; protecting un-ignores', async () => {
    const { deps } = memoryDeps();
    const s = new ChatStore(deps);
    await s.ready;
    s.learnIgnore('Load Balancer');
    s.learnIgnore('load balancer');
    s.learnIgnore('Quillet');
    s.learnProtect({ text: 'Quillet', type: 'PERSON' });
    expect(s.ignore).toEqual(['Load Balancer']);
    expect(s.protect).toEqual([{ text: 'Quillet', type: 'PERSON' }]);
  });

  it('chatTitle keeps the first words, never more than 48 chars', () => {
    expect(chatTitle('  hello   world ')).toBe('hello world');
    expect(chatTitle('')).toBe('New chat');
    expect(chatTitle('Supercalifragilisticexpialidocious '.repeat(3)).length).toBeLessThanOrEqual(48);
  });
});
