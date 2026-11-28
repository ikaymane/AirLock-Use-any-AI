// Per-surface encryption keys: shredding the dashboard session must not make ChatLock chats
// unreadable, and the other way round.
import { beforeAll, describe, expect, it } from 'vitest';
import { destroyKey, openJSON, sealJSON } from './secureStore';

/** Just enough IndexedDB for secureStore (open, get, put, delete), in memory. */
function installFakeIndexedDB() {
  const data = new Map<string, unknown>();
  const request = <T,>(run: () => T) => {
    const r: any = {};
    queueMicrotask(() => {
      try {
        r.result = run();
        r.onsuccess?.();
      } catch (e) {
        r.error = e;
        r.onerror?.();
      }
    });
    return r;
  };
  const store = { get: (k: string) => request(() => data.get(k)), put: (v: unknown, k: string) => request(() => void data.set(k, v)), delete: (k: string) => request(() => void data.delete(k)) };
  const db = { createObjectStore() {}, transaction: () => ({ objectStore: () => store }), close() {} };
  (globalThis as any).indexedDB = {
    open: () => {
      const r: any = {};
      queueMicrotask(() => {
        r.result = db;
        r.onupgradeneeded?.();
        r.onsuccess?.();
      });
      return r;
    },
  };
}

describe('secureStore key namespaces', () => {
  beforeAll(installFakeIndexedDB);

  it('a blob opens only with the key it was sealed with', async () => {
    const blob = (await sealJSON({ a: 1 }, 'chat-v1'))!;
    expect(blob).toBeTruthy();
    expect(await openJSON(blob, 'chat-v1')).toEqual({ a: 1 });
    expect(await openJSON(blob, 'session-v1')).toBeNull();
    expect(await openJSON(blob)).toBeNull(); // default = dashboard session key
  });

  it('shredding the dashboard key leaves chats readable, and vice versa', async () => {
    const chat = (await sealJSON('chat', 'chat-v1'))!;
    const dash = (await sealJSON('dash'))!;
    await destroyKey();
    expect(await openJSON(dash)).toBeNull();
    expect(await openJSON(chat, 'chat-v1')).toBe('chat');
    const dash2 = (await sealJSON('dash2'))!;
    await destroyKey('chat-v1');
    expect(await openJSON(chat, 'chat-v1')).toBeNull();
    expect(await openJSON(dash2)).toBe('dash2');
  });
});
