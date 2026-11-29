// Drives the host site for one sealed message: writes the SEALED text into the site's box, presses
// the site's own send, then reads the site's (sealed) answer as it streams. It never receives,
// holds or writes a real value: restoring happens in the panel, which the page cannot read.
import { findAll, findFirst, missingParts, type SiteAdapter } from '../sites/types';
import type { SiteState, ToPanel } from '../protocol';
import { clearTextbox, readTextbox, sameText, writeTextbox } from './textbox';

export interface DriverTiming {
  poll: number;
  sendWait: number;
  firstAnswer: number;
  settle: number;
  total: number;
  /** Wait after writing the sealed text, before checking it is still there. */
  settleWrite: number;
}
export const TIMING: DriverTiming = { poll: 150, sendWait: 4000, firstAnswer: 60_000, settle: 1200, total: 300_000, settleWrite: 500 };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** One part of an answer as text. A form field (a draft card's subject or body) is read by its
 *  value, with its label when it has one: innerText never shows what is in a field. */
function partText(p: HTMLElement): string {
  if (p instanceof HTMLTextAreaElement || p instanceof HTMLInputElement) {
    const v = p.value.trim();
    const label = p.previousElementSibling instanceof HTMLLabelElement ? p.previousElementSibling.textContent?.trim() : '';
    return v && label ? `${label} ${v}` : v;
  }
  return (p.innerText ?? p.textContent ?? '').trim();
}

export class SiteDriver {
  /** True while we write into the site's box ourselves (the guards must not take it for the user). */
  writing = false;
  private stopped = new Set<string>();
  busy: string | null = null;

  constructor(
    private doc: Document,
    private site: SiteAdapter,
    private timing: DriverTiming = TIMING,
  ) {}

  textbox(): HTMLElement | null {
    return findFirst<HTMLElement>(this.doc, this.site.textbox);
  }

  state(enabled: boolean, pathname = this.doc.defaultView?.location.pathname ?? '/'): SiteState {
    const missing = missingParts(this.doc, this.site);
    return { site: this.site.id, label: this.site.label, conversationId: this.site.conversationId(pathname), ready: missing.length === 0, missing, enabled };
  }

  private replies(): Element[] {
    // nested matches (Claude: a streaming wrapper inside a message) count once: keep the outermost
    const all = findAll<Element>(this.doc, this.site.replies);
    return all.filter((el) => !all.some((o) => o !== el && o.contains(el)));
  }

  private answerText(el: Element): string {
    const found = this.site.replyBody ? findAll<HTMLElement>(el, this.site.replyBody) : [];
    // nested matches count once (the outer one holds the inner one's text)
    const parts = found.length ? found.filter((p) => !found.some((o) => o !== p && o.contains(p))) : [el as HTMLElement];
    return parts
      .map(partText)
      .filter(Boolean)
      .join('\n\n')
      .replace(/\u00a0/g, ' ')
      .trim();
  }

  private streaming(): boolean {
    return Boolean(findFirst(this.doc, this.site.streaming));
  }

  private sendButton(): HTMLButtonElement | null {
    const b = findFirst<HTMLButtonElement>(this.doc, this.site.send);
    return b && !b.disabled && b.getAttribute('aria-disabled') !== 'true' ? b : null;
  }

  stop(id: string) {
    if (this.busy !== id) return;
    this.stopped.add(id);
    // the streaming list also holds non-buttons (Claude's message container, ChatGPT's unfinished
    // answer): only a real button is clicked, never an answer element
    for (const s of this.site.streaming) {
      let el: Element | null = null;
      try {
        el = this.doc.querySelector(s);
      } catch {
        continue;
      }
      if (el instanceof HTMLButtonElement) {
        el.click();
        return;
      }
    }
  }

  private stoppedBeforeSending(id: string, box: Element, emit: (m: ToPanel) => void): boolean {
    if (!this.stopped.has(id)) return false;
    this.clear(box);
    emit({ t: 'failed', id, reason: 'Stopped. Nothing was sent.' });
    return true;
  }

  /** Fail closed: any problem before the click clears the box and reports, nothing is sent. */
  async send(id: string, sealed: string, emit: (m: ToPanel) => void): Promise<void> {
    if (this.busy) return emit({ t: 'failed', id, reason: 'Wait for the current answer to finish.' });
    const box = this.textbox();
    if (!box) return emit({ t: 'failed', id, reason: `${this.site.label} changed: its text box was not found. Protection paused, nothing was sent.` });
    this.busy = id;
    try {
      const before = new Set(this.replies());
      this.writing = true;
      try {
        writeTextbox(box, sealed);
      } finally {
        this.writing = false;
      }
      // A site may restore a saved draft or re-render its editor right after our write (seen live on
      // claude.ai: an old draft went out instead). Let it settle, then the box must still hold exactly
      // the sealed text, nothing else.
      await sleep(this.timing.settleWrite);
      if (this.stoppedBeforeSending(id, box, emit)) return;
      if (!sameText(readTextbox(box), sealed) || this.textbox() !== box) {
        this.clear(box);
        return emit({ t: 'failed', id, reason: `Could not write into ${this.site.label}'s box. Nothing was sent.` });
      }
      let button: HTMLButtonElement | null = null;
      for (let waited = 0; !(button = this.sendButton()) && waited < this.timing.sendWait; waited += this.timing.poll) await sleep(this.timing.poll);
      if (!button) {
        this.clear(box);
        return emit({ t: 'failed', id, reason: `${this.site.label} changed: its send button was not found. Nothing was sent.` });
      }
      if (this.stoppedBeforeSending(id, box, emit)) return;
      // last look right before the click: the box still holds only the sealed text
      if (!sameText(readTextbox(box), sealed)) {
        this.clear(box);
        return emit({ t: 'failed', id, reason: `${this.site.label}'s box changed before sending. Nothing was sent.` });
      }
      button.click();
      emit({ t: 'sent', id });
      await this.watch(id, before, emit);
    } finally {
      this.busy = null;
      this.stopped.delete(id);
    }
  }

  private clear(box: Element) {
    this.writing = true;
    try {
      clearTextbox(box);
    } finally {
      this.writing = false;
    }
  }

  private conversation(): string | null {
    return this.site.conversationId(this.doc.defaultView?.location.pathname ?? '/');
  }

  /** The newest answer that was not on the page before sending. */
  private newest(before: Set<Element>): Element | null {
    return this.replies().filter((r) => !before.has(r)).at(-1) ?? null;
  }

  private async watch(id: string, before: Set<Element>, emit: (m: ToPanel) => void) {
    const t0 = Date.now();
    const conv = this.conversation();
    let last = '';
    let stableSince = Date.now();
    let reply: Element | null = null;
    while (Date.now() - t0 < this.timing.total) {
      await sleep(this.timing.poll);
      // the user opened another conversation (a new chat getting its id is not a change): the
      // answers on the page now are not this message's
      const now = this.conversation();
      if (conv !== null && now !== conv) return emit({ t: 'failed', id, reason: `You left the conversation on ${this.site.label} before the answer finished.` });
      if (!reply) {
        reply = this.newest(before);
        if (!reply) {
          if (Date.now() - t0 > this.timing.firstAnswer) return emit({ t: 'failed', id, reason: `No answer found on ${this.site.label} (the page may have changed).` });
          continue;
        }
      }
      // a site may re-render the answer element: follow the newest one
      if (!reply.isConnected) reply = this.newest(before) ?? reply;
      const text = this.answerText(reply);
      if (text !== last) {
        last = text;
        stableSince = Date.now();
        emit({ t: 'answer', id, sealed: text, done: false });
      }
      const settled = !this.streaming() && last && Date.now() - stableSince >= this.timing.settle;
      if (settled || (this.stopped.has(id) && !this.streaming())) return emit({ t: 'answer', id, sealed: last, done: true });
    }
    // never pass a cut-off answer as a finished one
    emit({ t: 'failed', id, reason: `The answer on ${this.site.label} took too long; Airlock stopped reading it.` });
  }
}
