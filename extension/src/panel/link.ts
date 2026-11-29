// The panel's link to the content script of its own tab, and the CloudPort the engine sends
// through. "The cloud" here is the host site's AI: we hand it SEALED text and get its sealed
// answer back. AirlockSession runs the gate before calling us, so nothing unsealed reaches here.
import type { CloudPort } from '../../../src/core/pipeline';
import { parseToPanel, PORT_NAME, type SiteState, type ToContent, type ToPanel } from '../protocol';

export interface PanelPort {
  postMessage(m: ToContent): void;
  onMessage: { addListener(cb: (m: unknown) => void): void };
  onDisconnect: { addListener(cb: () => void): void };
}

type Pending = { onText?: (s: string) => void; resolve: (r: { text: string; source: string }) => void; reject: (e: Error) => void; last: string; sent: boolean };

/** An error after the site already got the sealed text carries `sent: true`. */
const failure = (msg: string, sent: boolean) => Object.assign(new Error(msg), { sent });
const stopped = (sent: boolean) => Object.assign(new DOMException('Stopped', 'AbortError'), { sent });

export class SiteLink {
  state: SiteState | null = null;
  private pending = new Map<string, Pending>();
  private listeners = new Set<(m: ToPanel) => void>();
  private connected = true;

  constructor(private port: PanelPort) {
    port.onMessage.addListener((raw) => this.receive(raw));
    port.onDisconnect.addListener(() => {
      this.connected = false;
      for (const p of this.pending.values()) p.reject(failure('The page was closed or reloaded.', p.sent));
      this.pending.clear();
      this.emit({ t: 'state', ...(this.state ?? { site: 'chatgpt', label: 'this site', conversationId: null, missing: [], enabled: true }), ready: false });
    });
  }

  on(cb: (m: ToPanel) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit(m: ToPanel) {
    if (m.t === 'state') this.state = m;
    for (const l of this.listeners) l(m);
  }

  private receive(raw: unknown) {
    const m = parseToPanel(raw);
    if (!m) return;
    if (m.t === 'sent' || m.t === 'failed' || m.t === 'answer') {
      const p = this.pending.get(m.id);
      if (!p) return; // not a message we sent: ignored
      if (m.t === 'sent') p.sent = true;
      else if (m.t === 'failed') {
        this.pending.delete(m.id);
        p.reject(failure(m.reason, p.sent));
      } else if (m.t === 'answer') {
        p.last = m.sealed;
        p.onText?.(m.sealed);
        if (m.done) {
          this.pending.delete(m.id);
          p.resolve({ text: m.sealed, source: 'site' });
        }
      }
      return;
    }
    this.emit(m);
  }

  send(m: ToContent) {
    if (this.connected) this.port.postMessage(m);
  }

  /** Ready = connected, protection on, and every part of the site found. */
  ready() {
    return Boolean(this.connected && this.state?.ready && this.state.enabled);
  }

  ask(sealed: string, onText?: (s: string) => void, signal?: AbortSignal): Promise<{ text: string; source: string }> {
    // Stop pressed while the message was still being checked: it never leaves
    if (signal?.aborted) return Promise.reject(stopped(false));
    if (!this.ready()) return Promise.reject(new Error('Protection paused on this site: nothing was sent.'));
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const p: Pending = { onText, resolve, reject, last: '', sent: false };
      this.pending.set(id, p);
      signal?.addEventListener('abort', () => {
        this.send({ t: 'stop', id });
        // the stop says whether the site already had the message
        if (this.pending.delete(id)) reject(stopped(p.sent));
      }, { once: true });
      this.send({ t: 'send', id, sealed });
    });
  }

  cloud(): CloudPort {
    return {
      // "configured" means a backend exists, and the site always does: a paused site is refused by
      // ask() with its own message (not the engine's "add Firebase config" one)
      configured: () => true,
      get model() {
        return 'host-site';
      },
      chat: (_h, sealed) => this.ask(sealed),
      stream: (_h, sealed, onText, signal) => this.ask(sealed, onText, signal),
    };
  }
}

export { PORT_NAME };
