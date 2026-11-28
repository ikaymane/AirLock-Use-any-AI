// The Airlock pipeline. Every step says where it ran and why (the Router).
//   INSPECT (device) -> SEAL (device) -> GATE (device) -> [user reviews] -> PASS (cloud, sealed only)
//   -> RESTORE (device) -> CHECK (device) -> RECEIPT (device)
import type { Content } from 'firebase/ai';
import type { AnswerFlag, EntityType, Prepared, Receipt, RouterEvent } from '../types';
import { detect, type PolicyPack } from './detect';
import { Vault } from './vault';
import { runGate } from './gate';
import { checkAnswer } from './answerCheck';
import { sealReceipt, sha256 } from './receipt';
import { destroyKey, getSigner, openJSON, sealJSON } from './secureStore';
import { stripInvisible } from './detect/normalize';

export interface CloudPort {
  configured(): boolean;
  model: string;
  chat(history: Content[], sealed: string): Promise<{ text: string; source: string }>;
}

export interface Settings {
  useNano: boolean;
  policy: PolicyPack | null;
}

interface Queued {
  prepared: Prepared;
}

const STORE = 'airlock.session.v2'; // encrypted (see secureStore.ts)
const LEGACY_STORE = 'airlock.session.v1'; // plaintext, migrated then deleted
/** Idle sessions are crypto-shredded: real values don't outlive the work they were for. */
export const IDLE_TTL_MS = 8 * 60 * 60 * 1000;

export class AirlockSession {
  vault = new Vault();
  history: Content[] = []; // sealed conversation only
  receipts: Receipt[] = [];
  queue: Queued[] = [];
  ignored: string[] = [];
  /** Resolves once the encrypted session has been loaded (immediately when not persisting). */
  ready: Promise<void>;
  private writing: Promise<void> = Promise.resolve();

  constructor(private cloud: CloudPort, private persist = true) {
    this.ready = persist ? this.load() : Promise.resolve();
  }

  // ---------- local half: nothing leaves the device ----------
  async prepare(input: string, settings: Settings, manual: { start: number; end: number }[] = []): Promise<Prepared> {
    const events: RouterEvent[] = [];
    let t = performance.now();
    const { spans, tier } = await detect(input, { useNano: settings.useNano, policy: settings.policy, manual, ignored: this.ignored });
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
    const { sealed, used } = this.vault.seal(input, spans);
    events.push({ step: 'seal', where: 'device', ms: performance.now() - t, reason: `${used.length} value(s) swapped for realistic fakes; real↔fake map stays in this browser` });

    t = performance.now();
    const gate = await runGate(sealed, this.vault, settings);
    events.push({
      step: 'gate',
      where: 'device',
      ms: performance.now() - t,
      reason: gate.passed ? 'Double lock passed: no real value, rules re-scan clean' : 'BLOCKED: something sensitive would leave. Fix before sending.',
    });
    this.save();
    return { input, spans, sealed, tier, gate, events };
  }

  // ---------- cloud half: only sealed text, only after the gate ----------
  async send(p: Prepared): Promise<
    | { status: 'done'; answerSealed: string; answer: string; flags: AnswerFlag[]; receipt: Receipt; events: RouterEvent[] }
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
    const { text: answerSealed, source } = await this.cloud.chat(this.history, p.sealed);
    events.push({
      step: 'pass',
      where: 'cloud',
      ms: performance.now() - t,
      bytesOut: new TextEncoder().encode(p.sealed).length,
      reason: `Heavy reasoning needs a large model → ${this.cloud.model} in the cloud, sealed text only (source: ${source})`,
    });
    this.history.push({ role: 'user', parts: [{ type: 'text', text: p.sealed }] }, { role: 'model', parts: [{ type: 'text', text: answerSealed }] });

    t = performance.now();
    const restoredAnswer = this.vault.restore(answerSealed);
    const { restored, unrestored } = restoredAnswer;
    const answer = stripInvisible(restoredAnswer.text); // hidden instructions are flagged, never shown or copied
    events.push({ step: 'restore', where: 'device', ms: performance.now() - t, reason: `${restored} placeholder(s) swapped back to real data, deterministically (no AI rewrite)` });

    t = performance.now();
    const flags = checkAnswer(answerSealed, p.sealed, unrestored);
    events.push({ step: 'check', where: 'device', ms: performance.now() - t, reason: flags.length ? `${flags.length} warning(s) on the answer` : 'Answer check clean: no altered placeholders, new links or risky instructions' });

    const counts: Partial<Record<EntityType, number>> = {};
    for (const s of p.spans) counts[s.type] = (counts[s.type] ?? 0) + 1;
    const receipt = await sealReceipt({
      id: crypto.randomUUID(),
      time: new Date().toISOString(),
      tier: p.tier,
      counts,
      outboundPayload: p.sealed,
      outboundSha256: await sha256(p.sealed),
      cloudModel: this.cloud.model,
      inferenceSource: source,
      gate: { passed: p.gate.passed, checks: p.gate.checks },
      restore: { restored, total: restored + unrestored.length, unrestored },
      answerFlags: flags,
      prevHash: this.receipts.at(-1)?.hash ?? 'genesis',
    }, await getSigner().catch(() => undefined));
    this.receipts.push(receipt);
    events.push({ step: 'receipt', where: 'device', ms: 0, reason: `Integrity receipt written: SHA-256 of exactly what left, chained to the previous one${receipt.sig ? `, signed by device key ${receipt.keyId}` : ''}` });
    this.save();
    return { status: 'done', answerSealed, answer, flags, receipt, events };
  }

  takeQueue(): Prepared[] {
    const q = this.queue.map((x) => x.prepared);
    this.queue = [];
    this.save();
    return q;
  }

  forget() {
    this.vault = new Vault();
    this.history = [];
    this.receipts = [];
    this.queue = [];
    this.ignored = [];
    if (!this.persist) return;
    localStorage.removeItem(STORE);
    localStorage.removeItem(LEGACY_STORE);
    this.writing = this.writing.then(() => destroyKey());
  }

  private snapshot() {
    return {
      vault: this.vault.toJSON(),
      history: this.history,
      receipts: this.receipts,
      // the offline queue only needs what will leave: sealed text, never the raw input
      queue: this.queue.map((q) => ({ prepared: { ...q.prepared, input: '', spans: q.prepared.spans.map((s) => ({ ...s, value: '' })) } })),
      ignored: this.ignored,
    };
  }

  private save() {
    if (!this.persist) return;
    // Local to this browser only, encrypted, never synced or sent anywhere. Writes are
    // serialized so an older snapshot can never overwrite a newer one.
    const snap = this.snapshot();
    this.writing = this.writing
      .then(async () => {
        const blob = await sealJSON(snap);
        if (blob) localStorage.setItem(STORE, JSON.stringify({ savedAt: Date.now(), blob }));
        else localStorage.removeItem(STORE); // no WebCrypto: keep it in memory only
      })
      .catch((e) => console.warn('[airlock] could not save session:', (e as Error).message));
  }

  private apply(j: ReturnType<AirlockSession['snapshot']> | any) {
    this.vault = Vault.fromJSON(j.vault);
    this.history = j.history ?? [];
    this.receipts = j.receipts ?? [];
    this.queue = j.queue ?? [];
    this.ignored = j.ignored ?? [];
  }

  private async load() {
    try {
      // one-time migration of the old plaintext session, which is then deleted
      const legacy = localStorage.getItem(LEGACY_STORE);
      if (legacy) {
        localStorage.removeItem(LEGACY_STORE);
        this.apply(JSON.parse(legacy));
        this.save();
        return;
      }
      const wrapper = JSON.parse(localStorage.getItem(STORE) ?? 'null') as { savedAt: number; blob: string } | null;
      if (!wrapper) return;
      if (!(Date.now() - wrapper.savedAt < IDLE_TTL_MS)) return this.forget();
      const j = await openJSON<ReturnType<AirlockSession['snapshot']>>(wrapper.blob);
      if (!j) return this.forget(); // key gone or data tampered with
      this.apply(j);
    } catch {
      /* fresh session */
    }
  }
}
