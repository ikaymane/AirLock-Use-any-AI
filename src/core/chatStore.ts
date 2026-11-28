// ChatLock conversations: an encrypted index of chats plus what the user taught Airlock
// ("protect this", "this is not sensitive"), shared by every chat.
// - Each chat is an AirlockSession stored under `airlock.chat.<id>` with ITS OWN key `chat-<id>`:
//   deleting a chat crypto-shreds exactly that chat, nothing else.
// - The index (titles come from the user's first message, so they hold real data) is encrypted too.
// - Chats idle for CHAT_TTL_MS are shredded on load. The dashboard session keeps its own 8 h rule.
import type { EntityType } from '../types';
import { destroyKey, openJSON, sealJSON } from './secureStore';

export const CHAT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const INDEX_KEY = 'airlock.chats.v1';
const INDEX_KEY_ID = 'chat-index';
const CHAT_PREFIX = 'airlock.chat.';
/** A draft chat younger than this may still be in use in another tab. */
const ORPHAN_GRACE_MS = 10 * 60 * 1000;

export interface ChatMeta {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
}

export interface LearnedTerm {
  text: string;
  type: EntityType;
}

interface Index {
  chats: ChatMeta[];
  protect: LearnedTerm[];
  ignore: string[];
}

export interface ChatStoreDeps {
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;
  seal(value: unknown, keyId: string): Promise<string | null>;
  open<T>(blob: string, keyId: string): Promise<T | null>;
  shred(keyId: string): Promise<void>;
  now(): number;
}

const browserDeps = (): ChatStoreDeps => ({
  storage: localStorage,
  seal: sealJSON,
  open: openJSON,
  shred: destroyKey,
  now: Date.now,
});

/** Where a chat's session lives and which key encrypts it. */
export const chatKeys = (id: string) => ({ storeKey: CHAT_PREFIX + id, keyId: 'chat-' + id, ttlMs: CHAT_TTL_MS });

export const NEW_CHAT_TITLE = 'New chat';

/** First words of the first message, as ChatGPT/Claude do. Stays on this device, encrypted. */
export function chatTitle(text: string): string {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').slice(0, 6).join(' ');
  return (words.length > 48 ? words.slice(0, 47).trimEnd() + '…' : words) || NEW_CHAT_TITLE;
}

export class ChatStore {
  chats: ChatMeta[] = [];
  protect: LearnedTerm[] = [];
  ignore: string[] = [];
  ready: Promise<void>;
  private writing: Promise<void> = Promise.resolve();

  constructor(private deps: ChatStoreDeps = browserDeps()) {
    this.ready = this.load();
  }

  /** Re-read the index (another tab changed it). */
  reload(): Promise<void> {
    this.ready = this.writing.then(() => this.load());
    return this.ready;
  }

  private async load() {
    try {
      const raw = this.deps.storage.getItem(INDEX_KEY);
      if (!raw) return;
      const idx = await this.deps.open<Index>(raw, INDEX_KEY_ID);
      if (!idx) return void this.deps.storage.removeItem(INDEX_KEY); // key gone or tampered
      const now = this.deps.now();
      const expired = idx.chats.filter((c) => !(now - c.updatedAt < CHAT_TTL_MS));
      this.chats = idx.chats.filter((c) => now - c.updatedAt < CHAT_TTL_MS);
      this.protect = idx.protect ?? [];
      this.ignore = idx.ignore ?? [];
      for (const c of expired) await this.dropChat(c.id);
      if (expired.length) this.persist();
    } catch {
      /* fresh start */
    }
    await this.dropOrphans();
  }

  /** A chat blob the index does not know (a draft that was never sent, a tab closed mid-way)
   *  still holds real values: shred it once it is clearly abandoned. */
  private async dropOrphans() {
    const known = new Set(this.chats.map((c) => c.id));
    const orphans: string[] = [];
    for (let i = 0; i < this.deps.storage.length; i++) {
      const k = this.deps.storage.key(i);
      if (!k?.startsWith(CHAT_PREFIX) || known.has(k.slice(CHAT_PREFIX.length))) continue;
      let savedAt = 0;
      try {
        savedAt = (JSON.parse(this.deps.storage.getItem(k) ?? '{}') as { savedAt?: number }).savedAt ?? 0;
      } catch {
        /* unreadable: treat as old */
      }
      if (this.deps.now() - savedAt > ORPHAN_GRACE_MS) orphans.push(k.slice(CHAT_PREFIX.length));
    }
    for (const id of orphans) await this.dropChat(id);
  }

  private persist() {
    const snap: Index = { chats: this.chats, protect: this.protect, ignore: this.ignore };
    this.writing = this.writing
      .then(async () => {
        const blob = await this.deps.seal(snap, INDEX_KEY_ID);
        if (blob) this.deps.storage.setItem(INDEX_KEY, blob);
      })
      .catch((e) => console.warn('[airlock] could not save chats:', (e as Error).message));
  }

  /** Resolves when every pending write has landed. */
  flush(): Promise<void> {
    return this.writing;
  }

  /** Add a chat to the index (ChatLock calls this when its first message is actually sent). */
  create(id: string = crypto.randomUUID()): ChatMeta {
    const now = this.deps.now();
    const c: ChatMeta = { id, title: NEW_CHAT_TITLE, createdAt: now, updatedAt: now };
    this.chats = [c, ...this.chats];
    this.persist();
    return c;
  }

  /** Mark activity (and name the chat from its first message). Most recent first. */
  touch(id: string, firstMessage?: string) {
    const c = this.chats.find((x) => x.id === id);
    if (!c) return;
    const next = { ...c, updatedAt: this.deps.now(), title: c.title === NEW_CHAT_TITLE && firstMessage ? chatTitle(firstMessage) : c.title };
    this.chats = [next, ...this.chats.filter((x) => x.id !== id)];
    this.persist();
  }

  rename(id: string, title: string) {
    const t = title.replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!t) return;
    this.chats = this.chats.map((c) => (c.id === id ? { ...c, title: t } : c));
    this.persist();
  }

  private async dropChat(id: string) {
    this.deps.storage.removeItem(chatKeys(id).storeKey);
    await this.deps.shred(chatKeys(id).keyId);
  }

  /** Delete one chat: its blob goes and its key is destroyed. Other chats are untouched. */
  async remove(id: string) {
    this.chats = this.chats.filter((c) => c.id !== id);
    await this.dropChat(id);
    this.persist();
    await this.flush();
  }

  /** "Protect & send" teaches every chat; "Send as is" too (never asked twice). */
  learnProtect(t: LearnedTerm) {
    if (!t.text.trim() || this.protect.some((p) => p.text.toLowerCase() === t.text.toLowerCase())) return;
    this.protect = [...this.protect, t];
    this.ignore = this.ignore.filter((i) => i.toLowerCase() !== t.text.toLowerCase());
    this.persist();
  }

  learnIgnore(text: string) {
    if (!text.trim() || this.ignore.some((i) => i.toLowerCase() === text.toLowerCase())) return;
    this.ignore = [...this.ignore, text];
    this.persist();
  }

  /** Every chat, the index and every key: gone. */
  async forgetAll() {
    await this.flush();
    const ids = new Set(this.chats.map((c) => c.id));
    const keys: string[] = [];
    for (let i = 0; i < this.deps.storage.length; i++) {
      const k = this.deps.storage.key(i);
      if (k?.startsWith(CHAT_PREFIX)) keys.push(k);
    }
    for (const k of keys) ids.add(k.slice(CHAT_PREFIX.length));
    for (const id of ids) await this.dropChat(id);
    this.deps.storage.removeItem(INDEX_KEY);
    await this.deps.shred(INDEX_KEY_ID);
    this.chats = [];
    this.protect = [];
    this.ignore = [];
  }
}
