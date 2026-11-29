// One vault per conversation. The same person keeps the same fake for the whole conversation;
// two conversations never share a vault. Stored encrypted in the extension's own storage
// (secureStore: AES-GCM, non-extractable key), never in the host page.
// A new conversation has no id until the site saves it: its session lives in memory and, once
// used, is stored under the id the site gives it (same object, same vault).
import { AirlockSession, IDLE_TTL_MS, type CloudPort } from '../../../src/core/pipeline';
import { destroyKey } from '../../../src/core/secureStore';

export const KEY_ID = 'ext-v1';
export const STORE_PREFIX = 'airlock.ext.';
export const storeKey = (site: string, id: string) => `${STORE_PREFIX}${site}.${id}`;

export class Sessions {
  private map = new Map<string, AirlockSession>();
  private draft: AirlockSession | null = null;
  /** The draft has a message in flight or sent: it belongs to the conversation the site opens next. */
  private draftUsed = false;
  private lastId: string | null | undefined = undefined;

  constructor(
    private cloud: CloudPort,
    private persist = true,
  ) {}

  /** The session for the conversation now shown on the site. */
  current(site: string, conversationId: string | null): AirlockSession {
    const prev = this.lastId;
    this.lastId = conversationId;
    if (conversationId === null) {
      // a fresh "new chat": a fresh vault, never the previous conversation's
      if (!this.draft || (prev !== null && prev !== undefined)) this.newDraft();
      return this.draft!;
    }
    const key = storeKey(site, conversationId);
    let s = this.map.get(key);
    if (s) return s;
    if (prev === null && this.draft && this.draftUsed) {
      s = this.draft;
      if (this.persist) s.persistAs({ storeKey: key, keyId: KEY_ID });
      this.draft = null;
    } else s = new AirlockSession(this.cloud, this.persist, { storeKey: key, keyId: KEY_ID });
    this.map.set(key, s);
    return s;
  }

  private newDraft() {
    this.draft = new AirlockSession(this.cloud, false);
    this.draftUsed = false;
  }

  /** Called when a message starts in a session. */
  used(s: AirlockSession) {
    if (s === this.draft) this.draftUsed = true;
  }

  /** Forget everything: every conversation's vault, its storage and the encryption key. */
  async forgetAll(storage: Storage | null = typeof localStorage !== 'undefined' ? localStorage : null): Promise<void> {
    for (const s of this.map.values()) (s.forget({ shredKey: false }), s.dispose());
    this.draft?.forget({ shredKey: false });
    this.map.clear();
    this.draft = null;
    this.draftUsed = false;
    this.lastId = undefined;
    await wipeStorage(storage);
  }
}

/** Drops every stored conversation idle for longer than the TTL. The engine drops an expired one
 *  only when it is opened again: without this sweep, a conversation never reopened would stay on
 *  the device (encrypted) for good. An entry that cannot be read is dropped too. */
export function sweepExpired(storage: Storage | null, now = Date.now(), ttlMs = IDLE_TTL_MS): number {
  if (!storage) return 0;
  let dropped = 0;
  for (const k of Object.keys(storage)) {
    if (!k.startsWith(STORE_PREFIX)) continue;
    let savedAt = NaN;
    try {
      savedAt = Number((JSON.parse(storage.getItem(k) ?? 'null') as { savedAt?: unknown } | null)?.savedAt);
    } catch {
      /* unreadable: dropped below */
    }
    if (!(now - savedAt < ttlMs)) {
      storage.removeItem(k);
      dropped++;
    }
  }
  return dropped;
}

export async function wipeStorage(storage: Storage | null): Promise<void> {
  if (storage) for (const k of Object.keys(storage)) if (k.startsWith(STORE_PREFIX)) storage.removeItem(k);
  await destroyKey(KEY_ID).catch(() => {});
}
