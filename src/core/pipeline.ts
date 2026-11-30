// The Airlock pipeline. Every step says where it ran and why (the Router).
//   INSPECT (device) -> SEAL (device) -> GATE (device) -> [user reviews] -> PASS (cloud, sealed only)
//   -> RESTORE (device) -> CHECK (device) -> RECEIPT (device)
import type { Content } from 'firebase/ai';
import type { AnswerFlag, EntityType, OutboundImage, Prepared, Receipt, RouterEvent } from '../types';
import { detect, type PolicyPack } from './detect';
import { Vault } from './vault';
import { runGate } from './gate';
import { checkAnswer } from './answerCheck';
import { sealReceipt, sha256 } from './receipt';
import { destroyKey, getSigner, openJSON, sealJSON } from './secureStore';
import { cleanAnswer, stripHidden } from './detect/normalize';

export type SealedImage = OutboundImage;

export interface CloudPort {
  configured(): boolean;
  model: string;
  chat(history: Content[], sealed: string, images?: SealedImage[]): Promise<{ text: string; source: string }>;
  /** Optional streaming variant (sealed text only). `onText` receives the whole sealed answer so far. */
  stream?(history: Content[], sealed: string, onText: (sealedSoFar: string) => void, signal?: AbortSignal, images?: SealedImage[]): Promise<{ text: string; source: string }>;
}

export interface SessionOptions {
  /** localStorage key of this session (default: the dashboard session). ChatLock: `airlock.chat.<id>`. */
  storeKey?: string;
  /** secureStore key namespace (default: the dashboard key). ChatLock: `chat-v1`. */
  keyId?: string;
  /** Idle time after which the stored session is shredded (default IDLE_TTL_MS, 8 h). */
  ttlMs?: number;
}

export interface Settings {
  useNano: boolean;
  policy: PolicyPack | null;
  /** Illnesses the user chose to send as they are (the answer is then about the right one). HEALTH values only. */
  keepHealth?: string[];
}

interface Queued {
  prepared: Prepared;
}

const STORE = 'airlock.session.v2'; // encrypted (see secureStore.ts)
const LEGACY_STORE = 'airlock.session.v1'; // plaintext, migrated then deleted
/** Idle sessions are crypto-shredded: real values don't outlive the work they were for. */
export const IDLE_TTL_MS = 8 * 60 * 60 * 1000;

/** Exactly what left: the sealed text, plus the hash of each image's bytes. */
const outbound = (p: Prepared) => p.sealed + (p.images ?? []).map((i, k) => `\n[image-${k + 1}: ${i.mime}, sha256 ${i.sha256}]`).join('');

const LONG_TEXT = 6000; // characters

/** Wipe the stored dashboard session and its key, whether or not the dashboard is open ("Forget everything"). */
export async function forgetStoredSession(): Promise<void> {
  localStorage.removeItem(STORE);
  localStorage.removeItem(LEGACY_STORE);
  await destroyKey();
}

export class AirlockSession {
  vault = new Vault();
  history: Content[] = []; // sealed conversation only
  receipts: Receipt[] = [];
  queue: Queued[] = [];
  ignored: string[] = [];
  /** Opaque state a UI wants kept with this session (ChatLock: the displayed turns). Encrypted with it. */
  ui: unknown = null;
  /** Resolves once the encrypted session has been loaded (immediately when not persisting). */
  ready: Promise<void>;
  private writing: Promise<void> = Promise.resolve();

  private disposed = false;
  private storeKey: string;
  private keyId: string | undefined;
  private ttlMs: number;

  constructor(private cloud: CloudPort, private persist = true, opts: SessionOptions = {}) {
    this.storeKey = opts.storeKey ?? STORE;
    this.keyId = opts.keyId;
    this.ttlMs = opts.ttlMs ?? IDLE_TTL_MS;
    this.ready = persist ? this.load() : Promise.resolve();
  }

  // ---------- local half: nothing leaves the device ----------
  async prepare(input: string, settings: Settings, manual: { start: number; end: number; type?: EntityType }[] = [], images: OutboundImage[] = []): Promise<Prepared> {
    const events: RouterEvent[] = [];
    let t = performance.now();
    const { spans, tier, second } = await detect(input, { useNano: settings.useNano, policy: settings.policy, manual, ignored: this.ignored, keepHealth: settings.keepHealth });
    events.push({
      step: 'inspect',
      where: 'device',
      ms: performance.now() - t,
      reason:
        tier === 'rules+nano'
          ? `Raw text must stay private → Gemini Nano (on device) + ${spans.length} rule/policy hits`
          : settings.useNano
            ? 'Gemini Nano not ready → rules + policy tier, still 100% on device (never falls back to cloud)'
            : 'Rules + policy tier on device (instant, works offline)',
    });

    t = performance.now();
    const { sealed: whole, used } = this.vault.seal(input, spans, settings.keepHealth);
    // characters nobody sees go here, not on the way out: the gate, the receipt and the screen then hold exactly the
    // text that leaves (models.ts strips again, which changes nothing)
    const sealed = stripHidden(whole);
    events.push({ step: 'seal', where: 'device', ms: performance.now() - t, reason: `${used.length} value(s) swapped for realistic fakes; real↔fake map stays in this browser` });

    t = performance.now();
    // Nano's second opinion (soft: suggestions) is for messages. A long document it has just read in full is
    // not read again: both locks still run on all of it.
    const readInFull = tier === 'rules+nano' && input.length > LONG_TEXT;
    const gate = await runGate(sealed, this.vault, { ...settings, useNano: settings.useNano && !readInFull, ignored: this.ignored, second, keep: settings.keepHealth });
    // the image gate ran when each image was redacted (re-read of the painted copy): it joins this one
    if (images.length) {
      const left = images.flatMap((i) => i.leftover);
      gate.checks.push({
        name: 'Images re-read clean',
        passed: left.length === 0,
        detail: left.length ? `Still legible on a redacted image: ${left.length} item(s)` : `${images.length} redacted image(s) re-read on device: nothing sensitive legible`,
      });
      if (left.length) {
        gate.passed = false;
        gate.hits = [...(gate.hits ?? []), ...left.map((l) => ({ value: l.text, type: l.type }))];
      }
    }
    events.push({
      step: 'gate',
      where: 'device',
      ms: performance.now() - t,
      reason: gate.passed ? 'Double lock passed: no real value, rules re-scan clean' : 'BLOCKED: something sensitive would leave. Fix before sending.',
    });
    this.save();
    return { input, spans, sealed, tier, gate, events, ...(images.length ? { images } : {}) };
  }

  // ---------- cloud half: only sealed text, only after the gate ----------
  async send(
    p: Prepared,
    opts: { onText?: (sealedSoFar: string) => void; signal?: AbortSignal } = {},
  ): Promise<
    | { status: 'done' | 'stopped'; answerSealed: string; answer: string; flags: AnswerFlag[]; receipt: Receipt; events: RouterEvent[] }
    | { status: 'queued' | 'blocked'; events: RouterEvent[] }
  > {
    const events = [...p.events];
    if (!p.gate.passed) return { status: 'blocked', events };
    if (!this.cloud.configured()) throw new Error('Cloud AI is not connected yet (add Firebase config in .env.local).');
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.queue.push({ prepared: p });
      this.save();
      events.push({ step: 'queue', where: 'device', ms: 0, reason: 'Offline → sealed prompt queued on device; sends automatically when back online' });
      return { status: 'queued', events };
    }

    let t = performance.now();
    // Streamed when the caller wants it: the UI gets the SEALED text so far (invisible characters
    // removed) and decides what is safe to show (Vault.streamCut / restoreStreaming), so a
    // placeholder never flashes on screen. The gate above is the same for both paths.
    let streamed = '';
    let answerSealed: string;
    let source: string;
    let stopped = false;
    try {
      ({ text: answerSealed, source } =
        this.cloud.stream && opts.onText
          ? await this.cloud.stream(this.history, p.sealed, (soFar) => opts.onText!(cleanAnswer((streamed = soFar))), opts.signal, p.images)
          : await this.cloud.chat(this.history, p.sealed, p.images));
      if (opts.signal?.aborted) throw new DOMException('Stopped', 'AbortError');
    } catch (e) {
      // The sealed prompt already left the device: the audit trail records it either way.
      const aborted = (e as Error)?.name === 'AbortError';
      await this.writeReceipt(p, { answerSealed: streamed, source: 'in_cloud', flags: [], restored: 0, unrestored: [], status: aborted ? 'stopped' : 'failed' });
      if (!aborted || !streamed) throw e;
      // Stop with a partial answer keeps it, like any chat app: it becomes part of the conversation.
      stopped = true;
      // keep only what was safe to show: a stop in the middle of a fake must not keep half of it
      const clean = this.vault.mend(cleanAnswer(streamed));
      answerSealed = clean.slice(0, this.vault.streamCut(clean));
      source = 'in_cloud';
    }
    events.push({
      step: 'pass',
      where: 'cloud',
      ms: performance.now() - t,
      bytesOut: new TextEncoder().encode(p.sealed).length + (p.images ?? []).reduce((n, i) => n + Math.floor((i.b64.length * 3) / 4), 0),
      reason: `Heavy reasoning needs a large model → ${this.cloud.model} in the cloud, sealed text only (source: ${source})`,
    });
    this.history.push(
      { role: 'user', parts: [{ type: 'text', text: p.sealed }, ...(p.images ?? []).map((i) => ({ type: 'inlineData' as const, inlineData: { mimeType: i.mime, data: i.b64 } }))] },
      { role: 'model', parts: [{ type: 'text', text: answerSealed }] },
    );

    t = performance.now();
    // invisible characters go BEFORE restoring: one hidden char inside a fake would otherwise defeat
    // both the restore and the "came back altered" check (the check below still sees the raw answer)
    const { text: answer, restored, unrestored } = this.vault.restore(this.vault.mend(cleanAnswer(answerSealed)));
    events.push({ step: 'restore', where: 'device', ms: performance.now() - t, reason: `${restored} placeholder(s) swapped back to real data, deterministically (no AI rewrite)` });

    t = performance.now();
    const flags = checkAnswer(answerSealed, p.sealed, unrestored);
    events.push({ step: 'check', where: 'device', ms: performance.now() - t, reason: flags.length ? `${flags.length} warning(s) on the answer` : 'Answer check clean: no altered placeholders, new links or risky instructions' });

    const receipt = stopped
      ? this.receipts.at(-1)!
      : await this.writeReceipt(p, { answerSealed, source, flags, restored, unrestored });
    events.push({ step: 'receipt', where: 'device', ms: 0, reason: `Integrity receipt written: SHA-256 of exactly what left, chained to the previous one${receipt.sig ? `, signed by device key ${receipt.keyId}` : ''}` });
    this.save();
    return { status: stopped ? 'stopped' : 'done', answerSealed, answer, flags, receipt, events };
  }

  private async writeReceipt(
    p: Prepared,
    r: { answerSealed: string; source: string; flags: AnswerFlag[]; restored: number; unrestored: string[]; status?: 'stopped' | 'failed' },
  ): Promise<Receipt> {
    const counts: Partial<Record<EntityType, number>> = {};
    for (const s of p.spans) counts[s.type] = (counts[s.type] ?? 0) + 1;
    const receipt = await sealReceipt(
      {
        id: crypto.randomUUID(),
        time: new Date().toISOString(),
        tier: p.tier,
        counts,
        outboundPayload: outbound(p),
        outboundSha256: await sha256(outbound(p)),
        cloudModel: this.cloud.model,
        inferenceSource: r.source,
        gate: { passed: p.gate.passed, checks: p.gate.checks },
        restore: { restored: r.restored, total: r.restored + r.unrestored.length, unrestored: r.unrestored },
        answerFlags: r.flags,
        prevHash: this.receipts.at(-1)?.hash ?? 'genesis',
        ...(r.status ? { status: r.status } : {}),
      },
      await getSigner().catch(() => undefined),
    );
    this.receipts.push(receipt);
    this.save();
    return receipt;
  }

  takeQueue(): Prepared[] {
    const q = this.queue.map((x) => x.prepared);
    this.queue = [];
    this.save();
    return q;
  }

  /** Start storing an in-memory session under `opts` (a new chat that has just been given its id):
   *  the same vault keeps going, so a person keeps the same fake. */
  persistAs(opts: SessionOptions) {
    this.persist = true;
    this.storeKey = opts.storeKey ?? STORE;
    this.keyId = opts.keyId;
    if (opts.ttlMs) this.ttlMs = opts.ttlMs;
    this.save();
  }

  /** Persist now (after a UI-only change such as `ui`). */
  saveNow() {
    this.save();
  }

  /** Never write again (the chat was deleted or everything was forgotten while work was in flight):
   *  a late save would otherwise re-create a key and re-store real values. */
  dispose() {
    this.disposed = true;
  }

  /** Wipe this session. `shredKey: false` keeps the encryption key (other ChatLock chats share it). */
  forget(opts: { shredKey?: boolean } = {}) {
    this.vault = new Vault();
    this.history = [];
    this.receipts = [];
    this.queue = [];
    this.ignored = [];
    this.ui = null;
    if (!this.persist) return;
    localStorage.removeItem(this.storeKey);
    if (this.storeKey === STORE) localStorage.removeItem(LEGACY_STORE);
    if (opts.shredKey !== false) this.writing = this.writing.then(() => destroyKey(this.keyId));
  }

  private snapshot() {
    return {
      vault: this.vault.toJSON(),
      // redacted images stay in memory for follow-up questions, not in storage (size); the text stays
      history: this.history.map((c) => ({ ...c, parts: c.parts.map((x: any) => (x.inlineData ? { type: 'text', text: '[a redacted image was attached here]' } : x)) })),
      receipts: this.receipts,
      // the offline queue only needs what will leave: sealed text, never the raw input
      queue: this.queue.map((q) => ({ prepared: { ...q.prepared, input: '', spans: q.prepared.spans.map((s) => ({ ...s, value: '' })) } })),
      ignored: this.ignored,
      ui: this.ui,
    };
  }

  private save() {
    if (!this.persist || this.disposed) return;
    // Local to this browser only, encrypted, never synced or sent anywhere. Writes are
    // serialized so an older snapshot can never overwrite a newer one.
    const snap = this.snapshot();
    this.writing = this.writing
      .then(async () => {
        if (this.disposed) return;
        const blob = await sealJSON(snap, this.keyId);
        if (this.disposed) return; // disposed while encrypting
        if (blob) localStorage.setItem(this.storeKey, JSON.stringify({ savedAt: Date.now(), blob }));
        else localStorage.removeItem(this.storeKey); // no WebCrypto: keep it in memory only
      })
      .catch((e) => console.warn('[airlock] could not save session:', (e as Error).message));
  }

  private apply(j: ReturnType<AirlockSession['snapshot']> | any) {
    this.vault = Vault.fromJSON(j.vault);
    this.history = j.history ?? [];
    this.receipts = j.receipts ?? [];
    this.queue = j.queue ?? [];
    this.ignored = j.ignored ?? [];
    this.ui = j.ui ?? null;
  }

  private async load() {
    try {
      // one-time migration of the old plaintext session, which is then deleted
      const legacy = this.storeKey === STORE ? localStorage.getItem(LEGACY_STORE) : null;
      if (legacy) {
        localStorage.removeItem(LEGACY_STORE);
        this.apply(JSON.parse(legacy));
        this.save();
        return;
      }
      const wrapper = JSON.parse(localStorage.getItem(this.storeKey) ?? 'null') as { savedAt: number; blob: string } | null;
      if (!wrapper) return;
      // an expired / unreadable chat is dropped alone; only the dashboard session shreds its key here
      const own = { shredKey: this.storeKey === STORE };
      if (!(Date.now() - wrapper.savedAt < this.ttlMs)) return this.forget(own);
      const j = await openJSON<ReturnType<AirlockSession['snapshot']>>(wrapper.blob, this.keyId);
      if (!j) return this.forget(own); // key gone or data tampered with
      this.apply(j);
    } catch {
      /* fresh session */
    }
  }
}
